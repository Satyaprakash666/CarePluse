import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  MessageSquare, Stethoscope, Calendar, User, FileText,
  Search, Shield, Lock, ShieldCheck, Building2, UserCog
} from 'lucide-react';
import { Case, Message, User as UserType, DoctorAccessScope, DoctorAccessSession } from '../../types';
import { Sidebar } from './Sidebar';
import { ConversationPanel } from '../chat/ConversationPanel';
import { RightPanel } from '../chat/RightPanel';
import { DoctorDashboard } from '../doctor/DoctorDashboard';
import { HospitalDashboard } from '../hospital/HospitalDashboard';
import { PatientProfilePage } from '../patient/PatientProfilePage';
import { UserProfilePage } from '../profile/UserProfilePage';
import { TimelinePage } from '../timeline/TimelinePage';
import { CaseAccessModal } from '../doctor/CaseAccessModal';
import { Avatar } from '../ui/Avatar';
import { ProfilePopupCard } from '../profile/ProfilePopupCard';

interface MainWorkspaceProps {
  currentUser: UserType;
  cases: Case[];
  activeCase: Case | null;
  messages: Message[];
  doctorAccessSession?: DoctorAccessSession | null;
  onSelectCase: (caseCode: string) => void;
  onCreateCase: (title: string, complaint: string) => void;
  onHideCase: (caseId: string) => void;
  onUnhideCase: (caseId: string) => void;
  onCloseCase: (caseId: string) => void;
  onReopenCase: (caseId: string) => void;
  onVerifyCase: (caseId: string) => void;
  onTakeResponsibility?: (caseId: string) => Promise<void> | void;
  onSendMessage: (content: string, entryType: Message['entryType'], attachment?: any) => void;
  onEditMessage: (messageId: string, newContent: string, reason: string, aiMessageId?: string) => Promise<boolean | void> | void;
  onAppendAiCommittedEntry?: (entry: Message) => void;
  onCaseActivity?: (caseId: string) => void;
  onDoctorAccessGranted: (scope: DoctorAccessScope, sessionToken: string, selectedCaseCode?: string, patientProfile?: any) => void;
  onDoctorEndSession: () => void;
  onSignOut: () => void;
  onUpdateCurrentUser?: (updatedUser: Partial<UserType>) => void;
}

type WorkspaceView = 'history' | 'doctor_dashboard' | 'hospital_dashboard' | 'timeline' | 'profile' | 'my_profile';

const DEFAULT_RIGHT_PANEL_WIDTH = 384;
const MIN_RIGHT_PANEL_WIDTH = 280;
const MIN_CENTER_PANEL_WIDTH = 320;
const RIGHT_PANEL_WIDTH_STORAGE_KEY = 'carepluse_right_panel_width';

export const MainWorkspace: React.FC<MainWorkspaceProps> = ({
  currentUser,
  cases,
  activeCase,
  messages,
  doctorAccessSession,
  onSelectCase,
  onCreateCase,
  onHideCase,
  onUnhideCase,
  onCloseCase,
  onReopenCase,
  onVerifyCase,
  onTakeResponsibility,
  onSendMessage,
  onEditMessage,
  onAppendAiCommittedEntry,
  onCaseActivity,
  onDoctorAccessGranted,
  onDoctorEndSession,
  onSignOut,
  onUpdateCurrentUser,
}) => {
  const [activeView, setActiveView] = useState<WorkspaceView>(() => {
    if (currentUser.role === 'doctor' && !doctorAccessSession) return 'doctor_dashboard';
    if (currentUser.role === 'hospital') return 'hospital_dashboard';
    return 'history';
  });

  const [accessModalConfig, setAccessModalConfig] = useState<{
    isOpen: boolean;
    scope?: DoctorAccessScope;
    identifier?: string;
  }>({ isOpen: false });

  // Profile Popup Card State
  const [profileCardUser, setProfileCardUser] = useState<any | null>(null);

  // Resizable splitter between Medi History (center) and Chatbot (right)
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const [isResizing, setIsResizing] = useState(false);
  const [rightPanelWidth, setRightPanelWidth] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem(RIGHT_PANEL_WIDTH_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= MIN_RIGHT_PANEL_WIDTH) {
        return saved;
      }
    } catch { }
    return DEFAULT_RIGHT_PANEL_WIDTH;
  });

  const clampRightPanelWidth = useCallback((desiredWidth: number) => {
    const containerWidth = splitContainerRef.current?.getBoundingClientRect().width;
    if (!containerWidth || containerWidth <= 0) {
      return Math.max(MIN_RIGHT_PANEL_WIDTH, Math.round(desiredWidth));
    }
    const maxWidth = Math.max(MIN_RIGHT_PANEL_WIDTH, containerWidth - MIN_CENTER_PANEL_WIDTH);
    return Math.round(Math.min(maxWidth, Math.max(MIN_RIGHT_PANEL_WIDTH, desiredWidth)));
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(RIGHT_PANEL_WIDTH_STORAGE_KEY, String(rightPanelWidth));
    } catch { }
  }, [rightPanelWidth]);

  useEffect(() => {
    const handleWindowResize = () => {
      setRightPanelWidth((prev) => clampRightPanelWidth(prev));
    };
    handleWindowResize();
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, [clampRightPanelWidth]);

  useEffect(() => {
    if (!isResizing) return;

    const updateWidthFromClientX = (clientX: number) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const desired = rect.right - clientX;
      setRightPanelWidth(clampRightPanelWidth(desired));
    };

    const handleMouseMove = (e: MouseEvent) => {
      updateWidthFromClientX(e.clientX);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) {
        updateWidthFromClientX(e.touches[0].clientX);
      }
    };

    const stopResizing = () => setIsResizing(false);

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', stopResizing);
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', stopResizing);

    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', stopResizing);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', stopResizing);
    };
  }, [isResizing, clampRightPanelWidth]);

  const handleDividerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setRightPanelWidth((prev) => clampRightPanelWidth(prev + 24));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setRightPanelWidth((prev) => clampRightPanelWidth(prev - 24));
    }
  };

  const handleAccessGranted = (
    scope: DoctorAccessScope,
    sessionToken: string,
    selectedCaseCode?: string,
    patientProfile?: any
  ) => {
    onDoctorAccessGranted(scope, sessionToken, selectedCaseCode, patientProfile);
    if (selectedCaseCode) {
      onSelectCase(selectedCaseCode);
    }
    setActiveView('history');
  };

  return (
    <div className="flex h-screen w-full bg-slate-100 overflow-hidden text-slate-800 antialiased font-sans">
      {/* ChatGPT-style Case Sidebar (Requirement G & H) */}
      <Sidebar
        cases={cases}
        activeCaseId={activeCase?.caseCode || ''}
        currentUser={currentUser}
        accessSession={doctorAccessSession}
        onSelectCase={onSelectCase}
        onCreateCase={onCreateCase}
        onHideCase={onHideCase}
        onUnhideCase={onUnhideCase}
        onSignOut={onSignOut}
        onOpenDoctorAccessModal={() => setAccessModalConfig({ isOpen: true, scope: 'case' })}
        onEndSession={onDoctorEndSession}
        onOpenProfile={() => setProfileCardUser(currentUser)}
      />

      {/* Center + Right Stage */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Workspace Sub-Header Navigation */}
        <div className="h-12 bg-white border-b border-slate-200 px-6 flex items-center justify-between shrink-0 text-xs">
          {/* View Mode Tabs */}
          <div className="flex items-center gap-1 font-semibold">
            {currentUser.role === 'hospital' && (
              <button
                type="button"
                onClick={() => setActiveView('hospital_dashboard')}
                className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${activeView === 'hospital_dashboard'
                  ? 'bg-teal-50 text-teal-700 font-bold border border-teal-200'
                  : 'text-slate-600 hover:bg-slate-50'
                  }`}
              >
                <Building2 className="w-3.5 h-3.5" /> Hospital Home
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveView('history')}
              className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${activeView === 'history'
                ? 'bg-teal-50 text-teal-700 font-bold border border-teal-200'
                : 'text-slate-600 hover:bg-slate-50'
                }`}
            >
              <MessageSquare className="w-3.5 h-3.5" /> Medi History
            </button>

            {currentUser.role === 'doctor' && (
              <button
                type="button"
                onClick={() => setActiveView('doctor_dashboard')}
                className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${activeView === 'doctor_dashboard'
                  ? 'bg-teal-50 text-teal-700 font-bold border border-teal-200'
                  : 'text-slate-600 hover:bg-slate-50'
                  }`}
              >
                <Stethoscope className="w-3.5 h-3.5" /> Clinical Dashboard
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveView('timeline')}
              className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${activeView === 'timeline'
                ? 'bg-teal-50 text-teal-700 font-bold border border-teal-200'
                : 'text-slate-600 hover:bg-slate-50'
                }`}
            >
              <Calendar className="w-3.5 h-3.5" /> Timeline
            </button>

            <button
              type="button"
              onClick={() => setActiveView('profile')}
              className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${activeView === 'profile'
                ? 'bg-teal-50 text-teal-700 font-bold border border-teal-200'
                : 'text-slate-600 hover:bg-slate-50'
                }`}
            >
              <User className="w-3.5 h-3.5" /> Patient Profile
            </button>

            {/* Profile Button beside Patient Profile for Doctor and Hospital */}
            {(currentUser.role === 'doctor' || currentUser.role === 'hospital') && (
              <button
                type="button"
                onClick={() => setActiveView('my_profile')}
                className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${activeView === 'my_profile'
                  ? 'bg-teal-50 text-teal-700 font-bold border border-teal-200'
                  : 'text-slate-600 hover:bg-slate-50'
                  }`}
              >
                <UserCog className="w-3.5 h-3.5" /> Profile
              </button>
            )}
          </div>

          {/* User Profile Avatar Circle (Clicking opens Profile Popup Card) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setProfileCardUser(currentUser)}
              className="flex items-center gap-2 p-1 pl-2 pr-3 rounded-full bg-slate-50 hover:bg-slate-100 border border-slate-200 transition cursor-pointer group shadow-2xs"
              title="Click avatar circle to view profile data"
            >
              <div className="w-7 h-7 rounded-full overflow-hidden ring-2 ring-teal-500/30 group-hover:ring-teal-500 transition-all flex items-center justify-center">
                <Avatar name={currentUser.name} role={currentUser.role} size="sm" />
              </div>
              <div className="text-left hidden sm:block">
                <span className="text-xs font-bold text-slate-800 block leading-tight max-w-[130px] truncate">
                  {currentUser.name}
                </span>
                <span className="text-[9px] text-teal-600 font-semibold uppercase block leading-none">
                  {currentUser.role}
                </span>
              </div>
            </button>
          </div>
        </div>

        {/* Center Main Stage + Right AI Assistant */}
        <div ref={splitContainerRef} className="flex-1 flex min-h-0 overflow-hidden">
          <div className="flex-1 min-w-0 flex min-h-0 overflow-hidden">
          {activeView === 'history' && (
            currentUser.role === 'doctor' && !doctorAccessSession ? (
              <div className="flex-1 flex items-center justify-center p-8 bg-slate-50">
                <div className="max-w-md w-full bg-white rounded-2xl p-6 border border-slate-200 shadow-sm text-center">
                  <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center mx-auto mb-3 border border-amber-200">
                    <Lock size={24} />
                  </div>
                  <h3 className="text-base font-bold text-slate-800 mb-1">
                    Patient Consent Verification Required
                  </h3>
                  <p className="text-xs text-slate-500 mb-5 leading-relaxed">
                    CarePluse enforces mandatory fresh OTP verification. Authenticated doctors cannot
                    access patient records without patient email OTP consent.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveView('doctor_dashboard')}
                      className="flex-1 py-2.5 bg-teal-600 text-white rounded-xl text-xs font-semibold hover:bg-teal-700 transition flex items-center justify-center gap-1.5"
                    >
                      <Stethoscope size={14} /> Open Doctor Dashboard
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAccessModalConfig({
                          isOpen: true,
                          scope: 'case',
                          identifier: activeCase?.caseCode,
                        })
                      }
                      className="flex-1 py-2.5 bg-slate-100 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-200 transition flex items-center justify-center gap-1.5"
                    >
                      <ShieldCheck size={14} /> Request Case Access
                    </button>
                  </div>
                </div>
              </div>
            ) : activeCase ? (
              <ConversationPanel
                activeCase={activeCase}
                messages={messages}
                currentUser={currentUser}
                onSendMessage={onSendMessage}
                onEditMessage={onEditMessage}
                onVerifyCase={onVerifyCase}
                onTakeResponsibility={onTakeResponsibility}
                onOpenProfileCard={(u) => setProfileCardUser(u)}
              />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-8 bg-slate-50/50">
                <div className="w-14 h-14 rounded-full bg-teal-50 text-teal-600 flex items-center justify-center mb-4 shadow-xs">
                  <FileText className="w-7 h-7" />
                </div>
                <h3 className="text-base font-bold text-slate-800">
                  {currentUser.role === 'doctor'
                    ? 'No Active Patient Case Selected'
                    : currentUser.role === 'hospital'
                    ? 'No Active Patient Case Selected'
                    : 'No Clinical Cases Yet'}
                </h3>
                <p className="text-xs text-slate-500 max-w-sm mt-1 leading-relaxed">
                  {currentUser.role === 'doctor'
                    ? 'Open the Doctor Dashboard or select an authorized case to begin consultation.'
                    : currentUser.role === 'hospital'
                    ? 'Select a case from the sidebar or click "Patient Cases" on the Hospital Home Screen.'
                    : 'Click "New Case" in the sidebar to start your medical record.'}
                </p>
              </div>
            )
          )}

          {activeView === 'hospital_dashboard' && currentUser.role === 'hospital' && (
            <HospitalDashboard
              currentUser={currentUser}
              cases={cases}
              activeCase={activeCase}
              onOpenPatientCases={(code) => {
                if (code) onSelectCase(code);
                setActiveView('history');
              }}
              onSelectCase={onSelectCase}
              onEditProfile={() => setActiveView('my_profile')}
              onRequestAccess={() =>
                setAccessModalConfig({ isOpen: true, scope: 'case' })
              }
              onVerifyCase={onVerifyCase}
              onCloseCase={onCloseCase}
              onReopenCase={onReopenCase}
            />
          )}

          {activeView === 'doctor_dashboard' && currentUser.role === 'doctor' && (
            <DoctorDashboard
              cases={cases}
              activeCase={activeCase}
              currentUser={currentUser}
              accessSession={doctorAccessSession}
              onSelectCase={onSelectCase}
              onCloseCase={onCloseCase}
              onReopenCase={onReopenCase}
              onVerifyCase={onVerifyCase}
              onAccessGranted={handleAccessGranted}
              onEndSession={onDoctorEndSession}
              onOpenProfile={() => setActiveView('my_profile')}
              onRequestAccess={(scope, identifier) =>
                setAccessModalConfig({ isOpen: true, scope, identifier })
              }
            />
          )}

          {activeView === 'timeline' && (
            activeCase ? (
              <TimelinePage activeCase={activeCase} messages={messages} />
            ) : (
              <div className="flex-1 flex items-center justify-center text-slate-400 text-xs p-8">
                No active case selected for timeline view.
              </div>
            )
          )}

          {activeView === 'profile' && (
            <PatientProfilePage
              currentUser={currentUser}
              cases={cases}
              activeCase={activeCase}
              patientProfile={doctorAccessSession?.patientProfile}
              onOpenPatientCases={() => setActiveView('history')}
              onOpenDoctorDashboard={() => setActiveView('doctor_dashboard')}
              onRequestAccess={() =>
                setAccessModalConfig({
                  isOpen: true,
                  scope: 'case',
                  identifier: activeCase?.caseCode,
                })
              }
            />
          )}

          {activeView === 'my_profile' && (currentUser.role === 'doctor' || currentUser.role === 'hospital') && (
            <UserProfilePage
              currentUser={currentUser}
              onUpdateCurrentUser={onUpdateCurrentUser}
            />
          )}
          </div>

          {/* Draggable Middle Divider between Medi History and AI Chatbot */}
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize Medi History and AI Assistant panels"
            aria-valuenow={rightPanelWidth}
            onMouseDown={(e) => {
              e.preventDefault();
              setIsResizing(true);
            }}
            onTouchStart={() => setIsResizing(true)}
            onDoubleClick={() => setRightPanelWidth(clampRightPanelWidth(DEFAULT_RIGHT_PANEL_WIDTH))}
            onKeyDown={handleDividerKeyDown}
            title="Drag to resize Medi History and Chatbot (double-click to reset)"
            className={`w-1 shrink-0 cursor-col-resize relative group flex items-center justify-center transition-colors select-none focus:outline-none focus:bg-teal-500 ${
              isResizing ? 'bg-teal-500' : 'bg-slate-200 hover:bg-teal-400'
            }`}
          >
            {/* Wider invisible grab area so dragging the divider is effortless */}
            <div className="absolute inset-y-0 -left-1.5 -right-1.5 z-10" />
            <div
              className={`w-1 h-8 rounded-full transition-colors ${
                isResizing ? 'bg-white' : 'bg-slate-400/70 group-hover:bg-white'
              }`}
            />
          </div>

          {/* Right-Side AI Assistant Panel (Requirement F) — Strictly gated by doctor consent session */}
          <div
            style={{ width: `${rightPanelWidth}px` }}
            className="h-full shrink-0 flex flex-col min-w-0 overflow-hidden"
          >
            <RightPanel
              activeCase={currentUser.role === 'doctor' && !doctorAccessSession ? null : activeCase}
              currentUser={currentUser}
              doctorAccessSession={doctorAccessSession}
              onEditHistoryEntry={onEditMessage}
              onCaseActivity={onCaseActivity}
              onCommitToHistory={(content, entryType, committedEntry) => {
                if (committedEntry && onAppendAiCommittedEntry) {
                  onAppendAiCommittedEntry(committedEntry as Message);
                } else {
                  onSendMessage(content, (entryType as Message['entryType']) || 'note');
                }
              }}
            />
          </div>
        </div>
      </div>

      {/* Unified Patient Consent OTP Case Access Modal */}
      <CaseAccessModal
        isOpen={accessModalConfig.isOpen}
        onClose={() => setAccessModalConfig({ isOpen: false })}
        onAccessGranted={handleAccessGranted}
        requesterRole={currentUser.role === 'hospital' ? 'hospital' : 'doctor'}
        initialScope={accessModalConfig.scope}
        initialIdentifier={accessModalConfig.identifier}
      />

      {/* Profile Popup Card (opened by clicking avatar circle) */}
      <ProfilePopupCard
        isOpen={!!profileCardUser}
        targetUser={profileCardUser}
        currentUser={currentUser}
        onClose={() => setProfileCardUser(null)}
        onNavigateToFullProfile={() => {
          setActiveView(currentUser.role === 'patient' ? 'profile' : 'my_profile');
          setProfileCardUser(null);
        }}
      />
    </div>
  );
};
