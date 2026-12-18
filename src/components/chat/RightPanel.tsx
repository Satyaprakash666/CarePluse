import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Sparkles, Plus, ArrowRight, Send, CheckCircle2,
  Bot, User, ShieldAlert, History, Cpu, Wrench, Lock
} from 'lucide-react';
import { Case, User as UserType, AIMessage, AIConversation, DoctorAccessSession } from '../../types';
import { LoadingSpinner } from '../ui/Primitives';
import { getAuthToken } from '../../utils/authStorage';
import { renderFormattedMarkdown } from '../../utils/formatMarkdown';

interface RightPanelProps {
  activeCase: Case | null;
  currentUser: UserType;
  doctorAccessSession?: DoctorAccessSession | null;
  onCommitToHistory: (content: string, entryType?: string, committedEntry?: any) => void;
  onEditHistoryEntry?: (entryId: string, newContent: string, reason: string, aiMessageId?: string) => Promise<boolean | void> | void;
  onCaseActivity?: (caseId: string) => void;
}

const MAX_RETAINED_CONVERSATIONS = 5;

export const RightPanel: React.FC<RightPanelProps> = ({
  activeCase,
  currentUser,
  doctorAccessSession,
  onCommitToHistory,
  onEditHistoryEntry,
  onCaseActivity,
}) => {
  const isLockedForDoctor = currentUser.role === 'doctor' && !doctorAccessSession;
  const caseKey = activeCase ? (activeCase.caseCode || activeCase.id) : '';
  const getToken = () => getAuthToken();
  const getHeaders = (withJson = false): Record<string, string> => {
    const h: Record<string, string> = {
      Authorization: `Bearer ${getToken()}`,
    };
    if (withJson) h['Content-Type'] = 'application/json';
    if (doctorAccessSession?.sessionToken) {
      h['X-Doctor-Access-Session'] = doctorAccessSession.sessionToken;
    }
    return h;
  };

  const [conversations, setConversations] = useState<AIConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string>('');
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [showHistoryList, setShowHistoryList] = useState(false);
  const [committedIds, setCommittedIds] = useState<Record<string, boolean>>({});
  const [committingIds, setCommittingIds] = useState<Record<string, boolean>>({});
  const [activeModel, setActiveModel] = useState<string>('gemini-1.5-flash');
  const [apiError, setApiError] = useState<string>('');
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  // Default welcome message generator
  const getInitialWelcomeMessage = useCallback((convId: string): AIMessage => ({
    id: `ai-welcome-${Date.now()}`,
    conversationId: convId,
    role: 'assistant',
    content:
      currentUser.role === 'doctor'
        ? `Dr. ${currentUser.name}, I am your CarePluse Clinical Co-Pilot for Case ${activeCase?.caseCode || ''}. I can cross-check differential diagnoses, review patient vitals (BP ${activeCase?.vitals?.bloodPressure || 'N/A'}, Pulse ${activeCase?.vitals?.pulseRate || 'N/A'}), check drug contraindications against documented allergies (${activeCase?.vitals?.allergies?.join(', ') || 'none recorded'}), and prepare structured SOAP notes for your review.`
        : `Hello ${currentUser.name}, I am your CarePluse Health Assistant for Case ${activeCase?.caseCode || ''}. You can ask about your symptoms or report health updates. I will organize them for your doctor's review.`,
    createdAt: new Date().toISOString(),
    modelUsed: activeModel,
  }), [currentUser, activeCase, activeModel]);

  // Fetch model configuration
  const loadModelConfig = useCallback(async () => {
    if (!caseKey || isLockedForDoctor) return;
    try {
      const res = await fetch(`/api/cases/${caseKey}/ai/config`, {
        headers: getHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.activeModel) setActiveModel(data.activeModel);
      }
    } catch {}
  }, [caseKey, isLockedForDoctor, doctorAccessSession?.sessionToken]);

  // Fetch messages for a specific conversation
  const loadMessages = useCallback(async (convId: string) => {
    if (!convId || !caseKey || isLockedForDoctor) return;
    try {
      const res = await fetch(`/api/cases/${caseKey}/ai/conversations/${convId}/messages`, {
        headers: getHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.messages && data.messages.length > 0) {
          setMessages(data.messages);
        } else {
          // Empty conversation, provide welcome message
          setMessages([getInitialWelcomeMessage(convId)]);
        }
      } else {
        setMessages([getInitialWelcomeMessage(convId)]);
      }
    } catch {
      setMessages([getInitialWelcomeMessage(convId)]);
    }
  }, [caseKey, isLockedForDoctor, doctorAccessSession?.sessionToken, getInitialWelcomeMessage]);

  // Load conversations list for this case & user
  const loadConversations = useCallback(async () => {
    if (!activeCase || !caseKey || isLockedForDoctor) {
      setConversations([]);
      setActiveConvId('');
      setMessages([]);
      return;
    }
    setApiError('');
    try {
      const res = await fetch(`/api/cases/${caseKey}/ai/conversations`, {
        headers: getHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        const convList: AIConversation[] = (data.conversations || []).map((c: any) => ({
          id: c.id,
          caseId: activeCase.id,
          userId: currentUser.id,
          title: c.title,
          messages: [],
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
        }));

        if (convList.length > 0) {
          setConversations(convList);
          const firstId = convList[0].id;
          setActiveConvId(firstId);
          await loadMessages(firstId);
        } else {
          // Create initial conversation on backend
          await handleStartNewChat(true);
        }
      } else {
        // Fallback local init if API returns error
        initLocalFallback();
      }
    } catch {
      initLocalFallback();
    }
  }, [caseKey, activeCase?.id, currentUser.id, isLockedForDoctor, doctorAccessSession?.sessionToken, loadMessages]);

  const initLocalFallback = () => {
    if (!activeCase || isLockedForDoctor) return;
    const fallbackId = `conv-${Date.now()}`;
    const initialConv: AIConversation = {
      id: fallbackId,
      caseId: activeCase.id,
      userId: currentUser.id,
      title: `Case ${activeCase.caseCode} Consultation`,
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setConversations([initialConv]);
    setActiveConvId(fallbackId);
    setMessages([getInitialWelcomeMessage(fallbackId)]);
  };

  // Re-fetch conversations whenever activeCase or doctorAccessSession changes
  useEffect(() => {
    if (isLockedForDoctor || !activeCase) {
      setConversations([]);
      setActiveConvId('');
      setMessages([]);
      return;
    }
    loadModelConfig();
    loadConversations();
  }, [activeCase?.caseCode, activeCase?.id, currentUser.id, isLockedForDoctor, doctorAccessSession?.sessionToken]);

  // Always keep AI chat scrolled to the latest message when loaded or updated
  useEffect(() => {
    if (showHistoryList) return;
    const container = messagesContainerRef.current;
    if (!container) return;
    const rafId = window.requestAnimationFrame(() => {
      container.scrollTop = container.scrollHeight;
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [messages, showHistoryList, isThinking, activeConvId]);

  if (isLockedForDoctor) {
    return (
      <div className="w-full h-full bg-white p-6 flex flex-col items-center justify-center text-center">
        <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center mb-3">
          <Lock className="w-6 h-6" />
        </div>
        <h4 className="text-xs font-bold text-slate-800">AI Clinical Assistant Locked</h4>
        <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
          Fresh patient email OTP consent is required after each sign-in before accessing case AI chat or clinical history.
        </p>
      </div>
    );
  }

  if (!activeCase) {
    return (
      <div className="w-full h-full bg-white p-6 flex flex-col items-center justify-center text-center">
        <div className="w-12 h-12 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center mb-3">
          <Sparkles className="w-6 h-6" />
        </div>
        <h4 className="text-xs font-bold text-slate-800">CarePluse AI Assistant</h4>
        <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
          Select or create a clinical case to activate the AI clinical assistant.
        </p>
      </div>
    );
  }

  // Start new conversation (Requirement F: max 5 retained)
  const handleStartNewChat = async (isInitial = false) => {
    setApiError('');
    const newTitle = isInitial
      ? `Case ${activeCase.caseCode} Consultation`
      : `Consultation ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

    try {
      const res = await fetch(`/api/cases/${caseKey}/ai/conversations`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ title: newTitle }),
      });

      if (res.ok) {
        const data = await res.json();
        const created = data.conversation;
        const newConv: AIConversation = {
          id: created.id,
          caseId: activeCase.id,
          userId: currentUser.id,
          title: created.title,
          messages: [],
          createdAt: created.createdAt,
          updatedAt: created.updatedAt || created.createdAt,
        };

        setConversations((prev) => [newConv, ...prev].slice(0, MAX_RETAINED_CONVERSATIONS));
        setActiveConvId(newConv.id);
        setMessages([getInitialWelcomeMessage(newConv.id)]);
        setShowHistoryList(false);
        return;
      }
    } catch {}

    // Fallback if network issue
    initLocalFallback();
    setShowHistoryList(false);
  };

  // Switch conversation from history list
  const handleSelectConversation = (convId: string) => {
    setActiveConvId(convId);
    loadMessages(convId);
    setShowHistoryList(false);
  };

  // Send query to AI agent
  const handleSendQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || isThinking) return;

    const query = inputText.trim();
    setInputText('');
    setApiError('');

    const userMsg: AIMessage = {
      id: `msg-u-${Date.now()}`,
      conversationId: activeConvId,
      role: 'user',
      content: query,
      createdAt: new Date().toISOString(),
    };

    // Optimistically update message stream
    setMessages((prev) => [...prev, userMsg]);
    setIsThinking(true);

    try {
      const res = await fetch(`/api/cases/${caseKey}/ai/chat`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({
          query,
          conversationId: activeConvId,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const aiMsg: AIMessage = {
          id: data.ai_message_id || `msg-ai-${Date.now()}`,
          conversationId: data.conversation_id || activeConvId,
          role: 'assistant',
          content: data.response,
          createdAt: new Date().toISOString(),
          canCommit: Boolean(data.can_commit && data.proposed_commit),
          isCommitted: Boolean(data.is_committed),
          proposedCommit: data.proposed_commit || null,
          toolsUsed: data.tools_used || [],
          modelUsed: data.model_used || activeModel,
        };

        if (data.model_used) setActiveModel(data.model_used);
        if (data.conversation_id && data.conversation_id !== activeConvId) {
          setActiveConvId(data.conversation_id);
        }

        setMessages((prev) => [...prev, aiMsg]);
        if (activeCase?.id) {
          onCaseActivity?.(activeCase.id);
        }

        // Update conversation title and order in list
        setConversations((prev) =>
          prev.map((c) =>
            c.id === (data.conversation_id || activeConvId)
              ? {
                  ...c,
                  title: c.title.startsWith('Consultation') || c.title.startsWith('Case')
                    ? query.slice(0, 36)
                    : c.title,
                  updatedAt: new Date().toISOString(),
                }
              : c
          )
        );
      } else {
        const errData = await res.json().catch(() => ({}));
        setApiError(errData.error || 'AI service encounter a processing issue.');
      }
    } catch (err: any) {
      setApiError(err?.message || 'Unable to reach AI service.');
    } finally {
      setIsThinking(false);
    }
  };

  // Requirement F & D: Explicitly commit AI-proposed creation or audited edit to Medical History
  const handleCommit = async (msg: AIMessage) => {
    if (msg.isCommitted || committedIds[msg.id] || committingIds[msg.id]) return;

    const proposal = msg.proposedCommit;
    const commitContent = proposal?.content || msg.content;
    const markCommitted = () => {
      setCommittedIds((prev) => ({ ...prev, [msg.id]: true }));
      setMessages((prev) =>
        prev.map((item) => (item.id === msg.id ? { ...item, isCommitted: true } : item))
      );
    };

    setCommittingIds((prev) => ({ ...prev, [msg.id]: true }));
    try {
      // Case 1: Audited Edit of an existing Medical History entry
      if (proposal?.action === 'edit' && proposal.entryId) {
        const reason = proposal.reason || 'AI-assisted clinical amendment';
        try {
          if (onEditHistoryEntry) {
            const ok = await onEditHistoryEntry(proposal.entryId, commitContent, reason, msg.id);
            if (ok !== false) {
              markCommitted();
            }
            return;
          }
          const res = await fetch(`/api/cases/${caseKey}/history/${proposal.entryId}`, {
            method: 'PUT',
            headers: getHeaders(true),
            body: JSON.stringify({ content: commitContent, reason, aiMessageId: msg.id }),
          });
          if (res.ok || res.status === 409) {
            markCommitted();
          }
        } catch {
          setApiError('Unable to apply edit to Medical History.');
        }
        return;
      }

      // Case 2: Commit new finalized entry to Medical History
      const entryType =
        (proposal?.entryType as any) ||
        (currentUser.role === 'doctor' ? 'doctor_note' : currentUser.role === 'hospital' ? 'hospital_update' : 'symptom');
      try {
        const res = await fetch(`/api/cases/${caseKey}/ai/commit-to-history`, {
          method: 'POST',
          headers: getHeaders(true),
          body: JSON.stringify({
            content: commitContent,
            entryType,
            aiMessageId: msg.id,
          }),
        });

        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          onCommitToHistory(commitContent, entryType, data.entry);
          markCommitted();
        } else if (res.status === 409) {
          markCommitted();
        }
      } catch {
        setApiError('Unable to commit entry to Medical History.');
      }
    } finally {
      setCommittingIds((prev) => ({ ...prev, [msg.id]: false }));
    }
  };

  const activeConv = conversations.find((c) => c.id === activeConvId) || conversations[0];

  return (
    <aside className="w-full bg-white flex flex-col h-full shadow-xs">
      {/* Top Header with New Chat and History Arrow (Requirement F) */}
      <header className="h-16 border-b border-slate-200 px-4 flex items-center justify-between shrink-0 bg-white">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h3 className="text-xs font-bold text-slate-900 leading-tight">
                {currentUser.role === 'doctor' ? 'Clinical AI Co-Pilot' : 'AI Health Assistant'}
              </h3>
              <span className="font-mono text-[9px] font-bold text-teal-700 bg-teal-50 px-1 py-0.2 rounded border border-teal-200">
                #{activeCase.caseCode}
              </span>
            </div>
            <span className="text-[10px] text-slate-400 block mt-0.5">
              AI Clinical Support & Decision Engine
            </span>
          </div>
        </div>

        {/* Controls: New Chat (left) and History Arrow (right) per Requirement F */}
        <div className="flex items-center gap-1.5">
          {/* New Chat Control positioned to the left of history arrow */}
          <button
            type="button"
            onClick={() => handleStartNewChat(false)}
            title="Start new temporary AI chat"
            className="px-2.5 py-1 text-xs font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg transition flex items-center gap-1 border border-teal-200 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>

          {/* History Control represented by an arrow at top of AI panel */}
          <button
            type="button"
            onClick={() => setShowHistoryList(!showHistoryList)}
            title="Browse retained AI chats (max 5)"
            className={`p-1.5 rounded-lg border transition flex items-center gap-1 text-xs font-semibold cursor-pointer ${
              showHistoryList
                ? 'bg-teal-600 text-white border-teal-600'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Retained 5-Chat History Drawer (Requirement F) */}
      {showHistoryList ? (
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/70">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              Recent AI Conversations ({conversations.length}/{MAX_RETAINED_CONVERSATIONS})
            </h4>
            <span className="text-[10px] text-slate-400">Max 5 Retained</span>
          </div>

          <div className="space-y-2">
            {conversations.map((c, idx) => {
              const isActive = c.id === activeConvId;
              return (
                <div
                  key={c.id}
                  onClick={() => handleSelectConversation(c.id)}
                  className={`p-3 rounded-xl border cursor-pointer transition text-left ${
                    isActive
                      ? 'bg-teal-50 border-teal-400 text-teal-900 shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold truncate max-w-[180px]">{c.title}</span>
                    <span className="text-[10px] text-slate-400">#{idx + 1}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                    <span>Case {activeCase.caseCode}</span>
                    <span>
                      {c.updatedAt
                        ? new Date(c.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={() => handleStartNewChat(false)}
              className="w-full py-2 bg-white border border-dashed border-teal-400 text-teal-700 rounded-xl text-xs font-semibold hover:bg-teal-50 transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Start New Conversation
            </button>
          </div>
        </div>
      ) : (
        /* Active AI Chat Stream */
        <div ref={messagesContainerRef} className="flex-1 overflow-y-auto p-4 space-y-4">
          {apiError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
              {apiError}
            </div>
          )}

          {messages.map((m) => {
            const isUser = m.role === 'user';
            const isCommitted = Boolean(m.isCommitted || committedIds[m.id]);
            const isCommitting = Boolean(committingIds[m.id]);

            return (
              <div
                key={m.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-1`}
              >
                <div
                  className={`flex items-start gap-2 max-w-[90%] ${
                    isUser ? 'flex-row-reverse' : 'flex-row'
                  }`}
                >
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-xs ${
                      isUser ? 'bg-teal-600 text-white' : 'bg-purple-100 text-purple-700'
                    }`}
                  >
                    {isUser ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
                  </div>

                  <div
                    className={`p-3 rounded-2xl text-xs leading-relaxed ${
                      isUser
                        ? 'bg-teal-600 text-white rounded-tr-xs'
                        : 'bg-slate-100 text-slate-800 rounded-tl-xs'
                    }`}
                  >
                    {isUser ? (
                      <div className="whitespace-pre-wrap">{m.content}</div>
                    ) : (
                      renderFormattedMarkdown(m.content)
                    )}

                    {/* Tool-Triggered Commit / Edit Card (Only rendered when AI calls propose_medical_history_commit or propose_medical_history_edit) */}
                    {m.canCommit && m.proposedCommit && (
                      <div
                        className={`mt-3 p-2.5 bg-white rounded-xl border shadow-xs space-y-2 ${
                          m.proposedCommit.action === 'edit' ? 'border-amber-300' : 'border-teal-200'
                        }`}
                      >
                        <div
                          className={`text-[10px] font-bold uppercase tracking-wider ${
                            m.proposedCommit.action === 'edit' ? 'text-amber-700' : 'text-teal-700'
                          }`}
                        >
                          {m.proposedCommit.action === 'edit'
                            ? 'Ready to Amend Existing Entry'
                            : 'Ready to Record Summary'}
                        </div>
                        {m.proposedCommit.action === 'edit' && m.proposedCommit.reason && (
                          <div className="text-[10px] text-amber-800 bg-amber-50 px-2 py-1 rounded border border-amber-100">
                            Reason: {m.proposedCommit.reason}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-700 bg-teal-50/50 p-2 rounded-lg border border-teal-100">
                          {renderFormattedMarkdown(m.proposedCommit.content)}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          {isCommitted ? (
                            <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {m.proposedCommit.action === 'edit'
                                ? 'Amended in Medical History'
                                : 'Committed to Medical History'}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isCommitting}
                              onClick={() => handleCommit(m)}
                              className={`px-3 py-1.5 text-white font-semibold rounded-lg text-[11px] shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                                m.proposedCommit.action === 'edit'
                                  ? 'bg-amber-600 hover:bg-amber-700'
                                  : 'bg-teal-600 hover:bg-teal-700'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {m.proposedCommit.action === 'edit'
                                ? 'Apply Edit to Medical History'
                                : 'Commit to Medical History'}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {isThinking && (
            <div className="flex items-center gap-2 text-xs text-slate-400 p-2">
              <LoadingSpinner size="sm" />
              <span>Analyzing clinical case parameters...</span>
            </div>
          )}
        </div>
      )}

      {/* AI Query Input */}
      <footer className="p-3 bg-slate-50 border-t border-slate-200 shrink-0">
        <form onSubmit={handleSendQuery} className="flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={isThinking}
            placeholder={
              currentUser.role === 'doctor'
                ? `Ask clinical query for Case ${activeCase.caseCode}...`
                : 'Describe symptom or question...'
            }
            className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none bg-white"
          />
          <button
            type="submit"
            disabled={!inputText.trim() || isThinking}
            className="p-2 bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 text-white rounded-xl shadow-xs transition shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </footer>
    </aside>
  );
};
