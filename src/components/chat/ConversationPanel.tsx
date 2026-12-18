import React, { useState, useRef } from 'react';
import {
  Info, Paperclip, Send, Clock, User, Stethoscope, Building2,
  Sparkles, CheckCircle2, AlertTriangle, FileText, X, Edit3, ShieldAlert,
  UploadCloud, Image, Download, Trash2
} from 'lucide-react';
import { Message, Case, User as UserType, Role } from '../../types';
import { VerificationBadge, LifecycleBadge } from '../ui/StatusBadge';
import { Avatar } from '../ui/Avatar';
import { LoadingSpinner } from '../ui/Primitives';
import { getAuthToken } from '../../utils/authStorage';

interface ConversationPanelProps {
  activeCase: Case | null;
  messages: Message[];
  currentUser: UserType;
  onSendMessage: (content: string, entryType: Message['entryType'], attachment?: any) => void;
  onEditMessage?: (messageId: string, newContent: string, reason: string) => void;
  onVerifyCase?: (caseId: string) => void;
  onTakeResponsibility?: (caseId: string) => Promise<void> | void;
  onOpenProfileCard?: (user: { name: string; role: Role | 'ai' | 'diagnostic'; id?: string }) => void;
}

export const ConversationPanel: React.FC<ConversationPanelProps> = ({
  activeCase,
  messages,
  currentUser,
  onSendMessage,
  onEditMessage,
  onVerifyCase,
  onTakeResponsibility,
  onOpenProfileCard,
}) => {
  const [inputText, setInputText] = useState('');
  const [entryType, setEntryType] = useState<Message['entryType']>(
    currentUser.role === 'doctor' ? 'doctor_note' : currentUser.role === 'hospital' ? 'hospital_update' : 'symptom'
  );
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editReason, setEditReason] = useState('');
  const [showAttachmentModal, setShowAttachmentModal] = useState(false);
  const [attachmentName, setAttachmentName] = useState('');

  // MongoDB File Upload State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [isUploadingFile, setIsUploadingFile] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!activeCase) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center p-8 bg-slate-50/50">
        <div className="w-14 h-14 rounded-full bg-teal-50 text-teal-600 flex items-center justify-center mb-4 shadow-xs">
          <FileText className="w-7 h-7" />
        </div>
        <h3 className="text-base font-bold text-slate-800">No Clinical Case Selected</h3>
        <p className="text-xs text-slate-500 max-w-sm mt-1 leading-relaxed">
          Select a case from the sidebar to view medical history and clinical records.
        </p>
      </div>
    );
  }

  const formatTimestamp = (isoString: string) => {
    try {
      const date = new Date(isoString);
      return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return isoString;
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;
    onSendMessage(inputText.trim(), entryType);
    setInputText('');
  };

  const handleOpenEdit = (msg: Message) => {
    setEditingMessage(msg);
    setEditContent(msg.content);
    setEditReason('');
  };

  const handleSaveEdit = () => {
    if (!editingMessage || !editContent.trim()) return;
    if (onEditMessage) {
      onEditMessage(editingMessage.id, editContent.trim(), editReason || 'Correction');
    }
    setEditingMessage(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setAttachmentName(file.name);
    setUploadError('');

    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => setFilePreview(reader.result as string);
      reader.readAsDataURL(file);
    } else {
      setFilePreview(null);
    }
  };

  const handleAddAttachment = async () => {
    if (!selectedFile && !attachmentName.trim()) return;
    setIsUploadingFile(true);
    setUploadError('');

    try {
      let attachmentObj: any = null;

      if (selectedFile) {
        // Upload real binary file to MongoDB via backend endpoint
        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('name', attachmentName.trim() || selectedFile.name);
        const token = getAuthToken();

        const res = await fetch(`/api/cases/${activeCase.caseCode}/attachments/upload`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || 'Failed to upload document. Please try again.');
        }

        const data = await res.json();
        attachmentObj = data.attachment;
      } else {
        attachmentObj = {
          id: `att-${Date.now()}`,
          name: attachmentName.trim(),
          fileType: 'application/pdf',
          url: '#',
          sizeBytes: 1024 * 100,
          uploadedBy: currentUser.name,
          uploadedAt: new Date().toISOString(),
        };
      }

      onSendMessage(
        `Uploaded medical file: ${attachmentName.trim() || selectedFile?.name}`,
        currentUser.role === 'patient' ? 'symptom' : currentUser.role === 'hospital' ? 'hospital_update' : 'doctor_note',
        attachmentObj
      );

      setShowAttachmentModal(false);
      setSelectedFile(null);
      setFilePreview(null);
      setAttachmentName('');
    } catch (err: any) {
      setUploadError(err.message || 'File upload failed. Please try again.');
    } finally {
      setIsUploadingFile(false);
    }
  };

  const getEntryTypeColor = (type: Message['entryType']) => {
    switch (type) {
      case 'symptom':
        return 'text-blue-700 bg-blue-50 border-blue-200';
      case 'doctor_note':
        return 'text-teal-700 bg-teal-50 border-teal-200';
      case 'diagnosis':
        return 'text-purple-700 bg-purple-50 border-purple-200';
      case 'prescription':
        return 'text-emerald-700 bg-emerald-50 border-emerald-200';
      case 'hospital_update':
        return 'text-indigo-700 bg-indigo-50 border-indigo-200';
      case 'treatment':
      case 'medicine':
        return 'text-amber-700 bg-amber-50 border-amber-200';
      default:
        return 'text-slate-700 bg-slate-50 border-slate-200';
    }
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-slate-50/50">
      {/* Medi History Header */}
      <header className="h-16 border-b border-slate-200 bg-white px-6 flex items-center justify-between shrink-0 shadow-xs">
        <div className="flex items-center gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-300">
                {activeCase.caseCode}
              </span>
              <h2 className="text-sm font-bold text-slate-900 truncate max-w-md">
                {activeCase.title}
              </h2>
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <VerificationBadge status={activeCase.verificationStatus} />
              <LifecycleBadge status={activeCase.lifecycleStatus} />
              <span className="text-[11px] text-slate-400">
                Patient: <span className="text-slate-600 font-medium">{activeCase.patientName}</span>
              </span>
            </div>
          </div>
        </div>

        {/* Top-Right Controls */}
        <div className="flex items-center gap-2">
          {/* Requirement D: Information (i) Control */}
          <button
            type="button"
            onClick={() => setShowInfoModal(true)}
            title="View Case Details & Vitals (i)"
            className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center transition shadow-xs hover:border-teal-400 hover:text-teal-700"
          >
            <Info className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Authoritative Medi History Feed */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-8">
            <div className="w-12 h-12 rounded-full bg-teal-50 text-teal-600 flex items-center justify-center mb-3">
              <FileText className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-bold text-slate-800">Permanent Medical History is Empty</h4>
            <p className="text-xs text-slate-500 max-w-sm mt-1">
              Finalized medical records, doctor clinical notes, prescriptions, and verified symptoms will be recorded here chronologically.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            // Requirement D: Viewer-specific alignment
            // Current viewer: RIGHT; All others: LEFT
            const isViewer = msg.authorId === currentUser.id;

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isViewer ? 'items-end' : 'items-start'} max-w-full`}
              >
                {/* Requirement D: Display the last-update timestamp ABOVE each entry */}
                <div
                  className={`text-[10px] font-medium text-slate-400 mb-1 flex items-center gap-1.5 ${isViewer ? 'pr-2' : 'pl-2'
                    }`}
                  title={`Created: ${formatTimestamp(msg.createdAt)} | Updated: ${formatTimestamp(msg.updatedAt)}`}
                >
                  <Clock className="w-3 h-3" />
                  <span>{formatTimestamp(msg.updatedAt)}</span>
                  {msg.isEdited && (
                    <span className="text-amber-600 font-semibold">(edited)</span>
                  )}
                  {msg.isAiGenerated && (
                    <span className="text-purple-600 font-semibold flex items-center gap-0.5">
                      <Sparkles className="w-2.5 h-2.5" /> AI Finalized
                    </span>
                  )}
                </div>

                {/* Message Bubble Container */}
                <div
                  className={`flex items-start gap-2 max-w-[85%] sm:max-w-[75%] ${isViewer ? 'flex-row-reverse' : 'flex-row'
                    }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      onOpenProfileCard?.({
                        id: msg.authorId,
                        name: msg.authorName,
                        role: msg.authorRole,
                      })
                    }
                    className="shrink-0 transition-transform hover:scale-105 focus:outline-none rounded-full ring-2 ring-transparent hover:ring-teal-400 cursor-pointer"
                    title={`View ${msg.authorName}'s Profile Card`}
                  >
                    <Avatar name={msg.authorName} role={msg.authorRole} size="sm" />
                  </button>

                  <div
                    className={`rounded-2xl p-4 shadow-xs text-xs leading-relaxed ${isViewer
                      ? 'bg-teal-600 text-white rounded-tr-xs'
                      : 'bg-white text-slate-800 border border-slate-200 rounded-tl-xs'
                      }`}
                  >
                    {/* Header info inside bubble */}
                    <div
                      className={`flex items-center justify-between gap-3 pb-1.5 mb-2 border-b ${isViewer ? 'border-teal-500/50 text-teal-100' : 'border-slate-100 text-slate-400'
                        }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold">{msg.authorName}</span>
                        <span
                          className={`text-[9px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded ${isViewer
                            ? 'bg-teal-700 text-teal-100'
                            : 'bg-slate-100 text-slate-600'
                            }`}
                        >
                          {msg.authorRole}
                        </span>
                      </div>

                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${isViewer
                          ? 'bg-teal-700/60 border-teal-400/40 text-teal-100'
                          : getEntryTypeColor(msg.entryType)
                          }`}
                      >
                        {msg.entryType.replace('_', ' ')}
                      </span>
                    </div>

                    {/* Entry Content */}
                    <div className="whitespace-pre-wrap font-normal">{msg.content}</div>

                    {/* Attachments */}
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="mt-3 pt-2 border-t border-slate-100/30 space-y-2">
                        {msg.attachments.map((att) => (
                          <div
                            key={att.id}
                            className={`flex items-center gap-2.5 p-2 rounded-lg text-xs ${isViewer ? 'bg-teal-700/50 text-teal-100' : 'bg-slate-50 border border-slate-200 text-slate-700'
                              }`}
                          >
                            <FileText className="w-4 h-4 shrink-0 text-teal-500" />
                            <div className="flex-1 min-w-0">
                              <span className="font-medium block truncate">{att.name}</span>
                              <span className="text-[10px] opacity-75">{Math.round(att.sizeBytes / 1024)} KB</span>
                            </div>
                            <a
                              href={att.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`text-[10px] px-2 py-1 rounded font-semibold transition flex items-center gap-1 ${
                                isViewer
                                  ? 'bg-teal-800 hover:bg-teal-900 text-teal-100'
                                  : 'bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200'
                              }`}
                              title="Download / View document"
                            >
                              <Download className="w-3 h-3" /> View
                            </a>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Edit Audits / History */}
                    {msg.editAudits && msg.editAudits.length > 0 && (
                      <div className="mt-2 text-[10px] opacity-80 pt-1.5 border-t border-slate-100/20">
                        {msg.editAudits.map((audit) => (
                          <div key={audit.id} className="italic">
                            Amended by {audit.editedByName} ({formatTimestamp(audit.editedAt)}): "{audit.reason}"
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Quick Edit Trigger for author or doctor */}
                    {(isViewer || currentUser.role === 'doctor') && (
                      <div className="mt-2 text-right">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(msg)}
                          className={`text-[10px] font-medium opacity-70 hover:opacity-100 transition inline-flex items-center gap-1 ${isViewer ? 'text-teal-100' : 'text-slate-500'
                            }`}
                        >
                          <Edit3 className="w-3 h-3" /> Edit Entry
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Input Bar for Finalized Medi History Updates */}
      <footer className="p-4 bg-white border-t border-slate-200 shrink-0">
        <form onSubmit={handleSend} className="space-y-3">
          <div className="flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-600">Recording as:</span>
              <select
                value={entryType}
                onChange={(e) => setEntryType(e.target.value as Message['entryType'])}
                className="text-xs bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1 text-slate-700 font-medium focus:ring-2 focus:ring-teal-500 outline-none"
              >
                {currentUser.role === 'patient' && (
                  <>
                    <option value="symptom">Patient Symptom Report</option>
                    <option value="note">General Patient Note</option>
                  </>
                )}
                {currentUser.role === 'doctor' && (
                  <>
                    <option value="doctor_note">Doctor Clinical Observation</option>
                    <option value="diagnosis">Official Diagnosis</option>
                    <option value="prescription">Rx Prescription & Dosage</option>
                    <option value="treatment">Treatment / Procedure Plan</option>
                  </>
                )}
                {currentUser.role === 'hospital' && (
                  <>
                    <option value="hospital_update">Hospital / Diagnostic Update</option>
                    <option value="medicine">Pharmacy Dispensation</option>
                  </>
                )}
                {currentUser.role === 'admin' && (
                  <option value="note">Administrative Note</option>
                )}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setShowAttachmentModal(true)}
              className="text-xs text-slate-600 hover:text-teal-700 font-medium flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 hover:border-teal-400 bg-white transition"
            >
              <Paperclip className="w-3.5 h-3.5" /> Attach Document / Report
            </button>
          </div>

          <div className="flex items-center gap-2">
            <textarea
              rows={2}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={`Write finalized medical entry to record into case ${activeCase.caseCode}...`}
              className="flex-1 p-3 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none resize-none leading-relaxed"
            />
            <button
              type="submit"
              disabled={!inputText.trim()}
              className="h-full px-5 py-3 bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 text-white rounded-xl shadow-xs transition flex flex-col items-center justify-center gap-1 shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="text-[10px] font-bold">Record</span>
            </button>
          </div>
        </form>
      </footer>

      {/* Requirement D: Information (i) Modal */}
      {showInfoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-lg w-full p-6 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-sm font-black px-2.5 py-1 rounded-md bg-teal-50 text-teal-700 border border-teal-200">
                  {activeCase.caseCode}
                </span>
                <h3 className="text-base font-bold text-slate-900">Case Overview & Clinical Context</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowInfoModal(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div>
                <span className="font-semibold text-slate-400 uppercase tracking-wider text-[10px] block">Title</span>
                <span className="text-sm font-bold text-slate-900">{activeCase.title}</span>
              </div>

              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
                <div>
                  <span className="text-slate-400 block text-[10px]">Verification State</span>
                  <VerificationBadge status={activeCase.verificationStatus} />
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Lifecycle State</span>
                  <LifecycleBadge status={activeCase.lifecycleStatus} />
                </div>
              </div>

              <div>
                <span className="font-semibold text-slate-400 uppercase tracking-wider text-[10px] block">Chief Complaint</span>
                <p className="text-slate-700 mt-0.5 leading-relaxed bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                  {activeCase.chiefComplaint || 'None recorded.'}
                </p>
              </div>

              {activeCase.vitals && (
                <div>
                  <span className="font-semibold text-slate-400 uppercase tracking-wider text-[10px] block mb-1">Patient Vitals & Baseline</span>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="p-2 bg-slate-50 rounded-lg border border-slate-200 text-center">
                      <span className="text-[10px] text-slate-400 block">Blood Pressure</span>
                      <span className="font-bold text-slate-800">{activeCase.vitals.bloodPressure || 'N/A'}</span>
                    </div>
                    <div className="p-2 bg-slate-50 rounded-lg border border-slate-200 text-center">
                      <span className="text-[10px] text-slate-400 block">Pulse Rate</span>
                      <span className="font-bold text-slate-800">{activeCase.vitals.pulseRate || 'N/A'}</span>
                    </div>
                    <div className="p-2 bg-slate-50 rounded-lg border border-slate-200 text-center">
                      <span className="text-[10px] text-slate-400 block">Blood Group</span>
                      <span className="font-bold text-slate-800">{activeCase.vitals.bloodGroup || 'N/A'}</span>
                    </div>
                  </div>
                </div>
              )}

              {activeCase.vitals?.allergies && activeCase.vitals.allergies.length > 0 && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold block">Documented Drug Allergies:</span>
                    <span>{activeCase.vitals.allergies.join(', ')}</span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                <div>
                  <span className="text-[10px] text-slate-400 block">Responsible Doctor</span>
                  <span className="font-semibold text-slate-800 block truncate">{activeCase.responsibleDoctorName || 'Pending Assignment'}</span>
                  {activeCase.responsibleDoctorEmail && (
                    <span className="text-[10px] text-teal-700 font-medium block truncate mt-0.5">
                      ✉ {activeCase.responsibleDoctorEmail}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">Associated Facility</span>
                  <span className="font-semibold text-slate-800 block truncate">{activeCase.hospitalName || 'Not Affiliated'}</span>
                  {activeCase.hospitalEmail && (
                    <span className="text-[10px] text-indigo-700 font-medium block truncate mt-0.5">
                      ✉ {activeCase.hospitalEmail}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap justify-end gap-2">
              {currentUser.role === 'doctor' && onTakeResponsibility && (
                <button
                  type="button"
                  disabled={activeCase.responsibleDoctorId === currentUser.id}
                  onClick={() => onTakeResponsibility(activeCase.id)}
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-semibold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                >
                  <Stethoscope className="w-4 h-4" /> Take Responsibility
                </button>
              )}
              {(currentUser.role === 'doctor' || currentUser.role === 'hospital') && activeCase.verificationStatus !== 'VERIFIED' && (
                <button
                  type="button"
                  onClick={() => {
                    if (onVerifyCase) {
                      onVerifyCase(activeCase.id);
                    }
                  }}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" /> Verify Case
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowInfoModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs cursor-pointer"
              >
                Close Case Overview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Entry Modal */}
      {editingMessage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Edit3 className="w-4 h-4 text-teal-600" /> Amend Medical History Entry
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              To preserve medical-legal integrity, changes will be recorded with an audit trail and your user attribution.
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-1">Amended Content</label>
                <textarea
                  rows={4}
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  className="w-full p-2.5 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-1">Reason for Amendment</label>
                <input
                  type="text"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="e.g. Dosage clarification, typo correction"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingMessage(null)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs"
              >
                Save Amendment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Attachment Upload Modal (MongoDB GridFS Storage) */}
      {showAttachmentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <UploadCloud className="w-4 h-4 text-teal-600" /> Upload Medical File / Report
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowAttachmentModal(false);
                  setSelectedFile(null);
                  setFilePreview(null);
                  setUploadError('');
                }}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 mt-2">
              Files are securely encrypted and stored with a permanent audit reference in your clinical record.
            </p>

            {uploadError && (
              <div className="mt-3 p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{uploadError}</span>
              </div>
            )}

            <div className="mt-4 space-y-3">
              {/* File Dropzone */}
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept="image/*,.pdf,.doc,.docx,.txt"
                className="hidden"
              />

              {!selectedFile ? (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-slate-300 hover:border-teal-500 rounded-xl p-6 text-center cursor-pointer transition bg-slate-50 hover:bg-teal-50/30 group"
                >
                  <div className="w-10 h-10 rounded-full bg-teal-100 text-teal-700 flex items-center justify-center mx-auto mb-2 group-hover:scale-105 transition">
                    <UploadCloud className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-semibold text-slate-700 block">
                    Click to browse or drop medical files here
                  </span>
                  <span className="text-[10px] text-slate-400 block mt-1">
                    Supports Photos, Scans, PDF, Word, and Lab Reports (Max 16 MB)
                  </span>
                </div>
              ) : (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 min-w-0">
                      {filePreview ? (
                        <img
                          src={filePreview}
                          alt="File Preview"
                          className="w-10 h-10 rounded-lg object-cover border border-slate-200"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-teal-100 text-teal-700 flex items-center justify-center">
                          <FileText className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-slate-800 block truncate">
                          {selectedFile.name}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {Math.round(selectedFile.size / 1024)} KB &bull; {selectedFile.type || 'Document'}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFile(null);
                        setFilePreview(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition"
                      title="Remove selected file"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Title / Description */}
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                  Document Title / Description
                </label>
                <input
                  type="text"
                  value={attachmentName}
                  onChange={(e) => setAttachmentName(e.target.value)}
                  placeholder="e.g. Blood Test Result, Chest X-Ray Feb 2026"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowAttachmentModal(false);
                  setSelectedFile(null);
                  setFilePreview(null);
                  setUploadError('');
                }}
                disabled={isUploadingFile}
                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddAttachment}
                disabled={(!attachmentName.trim() && !selectedFile) || isUploadingFile}
                className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                {isUploadingFile ? (
                  <>
                    <LoadingSpinner size="sm" />
                    <span>Uploading document...</span>
                  </>
                ) : (
                  <>
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>Attach to Case</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
