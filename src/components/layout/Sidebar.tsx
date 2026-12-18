import React, { useState } from 'react';
import {
  FolderOpen, Plus, MoreVertical, EyeOff, Lock, Unlock,
  Shield, CheckCircle2, AlertCircle, Phone, KeyRound, X,
  LogOut, HeartPulse, ChevronRight, Eye, Stethoscope, Building2,
  Copy, Check, Mail
} from 'lucide-react';
import { Case, User as UserType, DoctorAccessSession } from '../../types';
import { VerificationBadge, LifecycleBadge } from '../ui/StatusBadge';
import { ConfirmDialog, OTPInput, LoadingSpinner, InfoBox } from '../ui/Primitives';
import { generateCaseId } from '../../utils/caseId';
import { Avatar } from '../ui/Avatar';
import { getAuthToken } from '../../utils/authStorage';

interface SidebarProps {
  cases: Case[];
  activeCaseId: string;
  currentUser: UserType;
  accessSession?: DoctorAccessSession | null;
  onSelectCase: (caseId: string) => void;
  onCreateCase: (title: string, complaint: string) => void;
  onHideCase: (caseId: string) => void;
  onUnhideCase: (caseId: string) => void;
  onSignOut: () => void;
  onOpenDoctorAccessModal?: () => void;
  onEndSession?: () => void;
  onOpenProfile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  cases,
  activeCaseId,
  currentUser,
  accessSession,
  onSelectCase,
  onCreateCase,
  onHideCase,
  onUnhideCase,
  onSignOut,
  onOpenDoctorAccessModal,
  onEndSession,
  onOpenProfile,
}) => {
  // Case hiding state (Requirement H)
  const [caseToHide, setCaseToHide] = useState<Case | null>(null);
  const [openMenuCaseId, setOpenMenuCaseId] = useState<string | null>(null);
  const [copiedCaseId, setCopiedCaseId] = useState<string | null>(null);
  const [copyToast, setCopyToast] = useState<string | null>(null);

  const handleCopyCaseNo = async (caseCode: string, caseId: string) => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(caseCode);
      } else {
        const el = document.createElement('textarea');
        el.value = caseCode;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
    } catch {
      const el = document.createElement('textarea');
      el.value = caseCode;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopiedCaseId(caseId);
    setCopyToast(`Case number ${caseCode} copied to clipboard!`);
    setTimeout(() => {
      setCopiedCaseId((prev) => (prev === caseId ? null : prev));
    }, 2000);
    setTimeout(() => {
      setCopyToast(null);
    }, 2500);
    setOpenMenuCaseId(null);
  };

  // Hidden section unlocking state (Requirement H)
  const [isVaultUnlocked, setIsVaultUnlocked] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [vaultPassword, setVaultPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');

  // Password Change & Reset Sub-modals (Requirement H)
  const [subModalMode, setSubModalMode] = useState<'none' | 'change' | 'reset_otp'>('none');
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [resetEmail, setResetEmail] = useState(currentUser.email || '');
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetConfirmPw, setResetConfirmPw] = useState('');
  const [resetStep, setResetStep] = useState<'enter_email' | 'enter_otp' | 'new_password'>('enter_otp');
  const [vaultMaskedEmail, setVaultMaskedEmail] = useState('');
  const [subModalSuccess, setSubModalSuccess] = useState('');
  const [subModalError, setSubModalError] = useState('');
  const [subModalLoading, setSubModalLoading] = useState(false);

  // New Case Creation Dialog
  const [showNewCaseModal, setShowNewCaseModal] = useState(false);
  const [newCaseTitle, setNewCaseTitle] = useState('');
  const [newCaseComplaint, setNewCaseComplaint] = useState('');

  // Filter and sort cases by most recent message/update time (Requirement H)
  const sortByUpdated = (list: Case[]) =>
    [...list].sort(
      (a, b) =>
        new Date(b.updatedAt || b.createdAt || 0).getTime() -
        new Date(a.updatedAt || a.createdAt || 0).getTime()
    );
  const normalCases = sortByUpdated(cases.filter((c) => !c.isHidden));
  const hiddenCases = sortByUpdated(cases.filter((c) => c.isHidden));

  // Requirement H: Unlock Hidden section using account password — verified via backend
  const handleUnlockVault = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    if (!vaultPassword) {
      setPasswordError('Please enter your account password.');
      return;
    }
    const token = getAuthToken();
    try {
      const res = await fetch('/api/cases/hidden/unlock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ password: vaultPassword }),
      });
      if (res.ok) {
        setIsVaultUnlocked(true);
        setShowPasswordModal(false);
        setVaultPassword('');
      } else {
        const data = await res.json();
        setPasswordError(data.error || 'Incorrect password. Access denied.');
      }
    } catch {
      setPasswordError('Unable to reach the server. Please try again.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubModalError('');
    setSubModalSuccess('');

    if (!currentPw || !newPw || !confirmPw) {
      setSubModalError('Please fill in all password fields.');
      return;
    }
    if (newPw !== confirmPw) {
      setSubModalError('New passwords do not match.');
      return;
    }
    if (newPw.length < 6) {
      setSubModalError('Password must be at least 6 characters.');
      return;
    }

    const token = getAuthToken();
    setSubModalLoading(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          currentPassword: currentPw,
          newPassword: newPw,
          role: currentUser.role,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubModalError(data.error || 'Password change failed. Please check your current password.');
        return;
      }
      setSubModalSuccess('Account password updated successfully.');
      setTimeout(() => {
        setSubModalMode('none');
        setCurrentPw('');
        setNewPw('');
        setConfirmPw('');
        setSubModalSuccess('');
      }, 1200);
    } catch {
      setSubModalError('Unable to reach the server. Please try again.');
    } finally {
      setSubModalLoading(false);
    }
  };

  const handleStartVaultReset = async () => {
    setShowPasswordModal(false);
    setSubModalMode('reset_otp');
    setResetStep('enter_otp');
    setSubModalError('');
    setSubModalSuccess('');
    setResetOtp('');
    setResetNewPw('');
    setResetConfirmPw('');

    const targetEmail = (currentUser.email || '').trim().toLowerCase();
    if (!targetEmail) {
      setSubModalError('No registered email found for this account.');
      return;
    }

    setSubModalLoading(true);
    try {
      const res = await fetch('/api/auth/password-reset/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: targetEmail,
          role: currentUser.role,
          section: currentUser.role,
          purpose: 'hidden_case_reset',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubModalError(data.error || 'Could not send verification code. Please check your connection.');
        return;
      }
      const masked = data.masked_email || (targetEmail.includes('@') ? (targetEmail.slice(0, 2) + '****@' + targetEmail.split('@')[1]) : targetEmail);
      setVaultMaskedEmail(masked);
      setSubModalSuccess(`A 6-digit reset code has been dispatched directly to your registered email: ${masked}`);
    } catch {
      setSubModalError('Unable to reach the server. Please try again.');
    } finally {
      setSubModalLoading(false);
    }
  };

  const handleVerifyResetOtp = (e: React.FormEvent) => {
    e.preventDefault();
    setSubModalError('');
    if (resetOtp.length < 6) {
      setSubModalError('Please enter the complete 6-digit OTP.');
      return;
    }
    // Advance to new-password step; OTP + new password submitted together
    setResetStep('new_password');
    setSubModalSuccess('');
  };

  const handleSetNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubModalError('');
    if (resetNewPw.length < 8) {
      setSubModalError('New password must be at least 8 characters.');
      return;
    }
    if (resetNewPw !== resetConfirmPw) {
      setSubModalError('Passwords do not match. Please re-enter.');
      return;
    }
    setSubModalLoading(true);
    try {
      const res = await fetch('/api/auth/password-reset/verify-and-change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: (currentUser.email || '').trim().toLowerCase(),
          otp: resetOtp,
          newPassword: resetNewPw,
          role: currentUser.role,
          purpose: 'hidden_case_reset',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubModalError(data.error || 'Password reset failed. Please check your OTP and try again.');
        return;
      }
      setSubModalSuccess('Password reset successfully! Please use your new password next time.');
      setTimeout(() => {
        setSubModalMode('none');
        setResetStep('enter_otp');
        setResetOtp('');
        setResetNewPw('');
        setResetConfirmPw('');
        setVaultMaskedEmail('');
        setSubModalSuccess('');
      }, 1800);
    } catch {
      setSubModalError('Unable to reach the server. Please try again.');
    } finally {
      setSubModalLoading(false);
    }
  };

  const handleConfirmHide = () => {
    if (caseToHide) {
      onHideCase(caseToHide.id);
      setCaseToHide(null);
    }
  };

  const handleCreateCaseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCaseTitle.trim()) return;
    onCreateCase(newCaseTitle.trim(), newCaseComplaint.trim());
    setShowNewCaseModal(false);
    setNewCaseTitle('');
    setNewCaseComplaint('');
  };

  return (
    <aside className="w-72 lg:w-80 bg-slate-900 text-slate-200 flex flex-col h-full shrink-0 select-none border-r border-slate-800">
      {/* Brand & New Case Bar */}
      <div className="p-4 border-b border-slate-800/80">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-teal-500 flex items-center justify-center text-white shadow-xs">
              <HeartPulse className="w-5 h-5" />
            </div>
            <div>
              <span className="font-black text-sm tracking-tight text-white">
                Care<span className="text-teal-400">Pluse</span>
              </span>
              <span className="block text-[9px] text-teal-400 uppercase font-mono font-semibold">
                {currentUser.role} workspace
              </span>
            </div>
          </div>

          {currentUser.role === 'patient' && (
            <button
              type="button"
              onClick={() => setShowNewCaseModal(true)}
              title="Create New Case"
              className="p-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white transition shadow-xs flex items-center gap-1 text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Active Doctor Session Banner */}
        {currentUser.role === 'doctor' && accessSession && (
          <div className="mb-2 p-2.5 rounded-xl bg-teal-950/60 border border-teal-800/80 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-teal-300 flex items-center gap-1 text-[11px]">
                <Shield className="w-3 h-3 text-teal-400" />
                {accessSession.scope === 'case'
                  ? `Case: ${accessSession.caseCode}`
                  : `Patient: ${accessSession.patientName || 'Verified'}`}
              </span>
              {onEndSession && (
                <button
                  type="button"
                  onClick={onEndSession}
                  title="End Clinical Access Session"
                  className="text-[10px] px-1.5 py-0.5 rounded bg-rose-950/80 hover:bg-rose-900 text-rose-300 border border-rose-800 font-semibold transition"
                >
                  End Session
                </button>
              )}
            </div>
            <p className="text-[10px] text-teal-400/80 mt-1">
              {accessSession.scope === 'case' ? 'Option A: Single Case Scope' : 'Option B: Patient Scope'}
            </p>
          </div>
        )}

        {/* Doctor/Hospital Lookup Action */}
        {(currentUser.role === 'doctor' || currentUser.role === 'hospital') && onOpenDoctorAccessModal && (
          <button
            type="button"
            onClick={onOpenDoctorAccessModal}
            className="w-full py-2 px-3 bg-teal-600/20 hover:bg-teal-600/30 text-teal-300 border border-teal-500/30 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition"
          >
            <Shield className="w-3.5 h-3.5" /> Request Access (Email OTP)
          </button>
        )}
      </div>

      {/* ChatGPT-style Case Sidebar List (Requirement G) */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1">
        <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
          Active Cases ({normalCases.length})
        </div>

        {currentUser.role === 'doctor' && normalCases.length === 0 && (
          <div className="p-4 text-center text-slate-500 text-xs">
            <Lock className="w-6 h-6 mx-auto mb-2 text-slate-600" />
            <p className="font-semibold text-slate-400">Access Verification Required</p>
            <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
              Authenticate patient consent via Case ID or Patient Mobile on the dashboard to access clinical records.
            </p>
          </div>
        )}

        {normalCases.map((c) => {
          const isActive = c.id === activeCaseId || c.caseCode === activeCaseId;
          const isMenuOpen = openMenuCaseId === c.id;

          return (
            <div
              key={c.id}
              className={`group relative rounded-xl transition flex items-center justify-between p-2.5 cursor-pointer ${isActive
                ? 'bg-slate-800 text-white shadow-xs border border-slate-700'
                : 'hover:bg-slate-800/50 text-slate-300 hover:text-white'
                }`}
              onClick={() => onSelectCase(c.caseCode)}
            >
              <div className="flex-1 min-w-0 pr-2">
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="font-mono text-[10px] font-bold px-1.5 py-0.2 rounded bg-slate-950 text-teal-400 border border-slate-700">
                    {c.caseCode}
                  </span>
                  <VerificationBadge status={c.verificationStatus} size="sm" />
                  <LifecycleBadge status={c.lifecycleStatus} size="sm" />
                </div>
                <h4 className="text-xs font-medium truncate leading-tight">{c.title}</h4>
              </div>

              {/* Three-dot menu on hover with Copy Case No & Hide Case options */}
              <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  title="Case options"
                  onClick={() => setOpenMenuCaseId(isMenuOpen ? null : c.id)}
                  className={`p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-700/60 transition ${isMenuOpen ? 'opacity-100 bg-slate-700/60 text-white' : 'opacity-0 group-hover:opacity-100'
                    }`}
                >
                  <MoreVertical className="w-3.5 h-3.5" />
                </button>

                {/* Dropdown Menu */}
                {isMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setOpenMenuCaseId(null)}
                    />
                    <div className="absolute right-0 top-6 z-30 w-40 bg-slate-950 border border-slate-800 rounded-xl shadow-xl py-1 text-xs overflow-hidden">
                      <button
                        type="button"
                        onClick={() => handleCopyCaseNo(c.caseCode, c.id)}
                        className="w-full px-3 py-1.5 text-left text-slate-300 hover:bg-slate-800 hover:text-white flex items-center gap-2 transition"
                      >
                        {copiedCaseId === c.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                            <span className="text-teal-400 font-medium">Copied!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>Copy Case No</span>
                          </>
                        )}
                      </button>

                      {currentUser.role === 'patient' && (
                        <button
                          type="button"
                          onClick={() => {
                            setCaseToHide(c);
                            setOpenMenuCaseId(null);
                          }}
                          className="w-full px-3 py-1.5 text-left text-slate-300 hover:bg-slate-800 hover:text-white flex items-center gap-2 transition border-t border-slate-800/80 mt-0.5 pt-1.5"
                        >
                          <EyeOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>Hide Case</span>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}

        {/* Requirement H: Separate Hidden Section */}
        {currentUser.role === 'patient' && (
          <div className="pt-4 mt-4 border-t border-slate-800/80">
            <div className="flex items-center justify-between px-2 py-1">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-amber-400" />
                Hidden Cases ({hiddenCases.length})
              </span>

              {isVaultUnlocked ? (
                <button
                  type="button"
                  onClick={() => setIsVaultUnlocked(false)}
                  className="text-[10px] text-slate-400 hover:text-white flex items-center gap-1"
                >
                  <Lock className="w-2.5 h-2.5" /> Lock
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowPasswordModal(true)}
                  className="text-[10px] text-teal-400 hover:underline flex items-center gap-1 font-semibold"
                >
                  <Unlock className="w-2.5 h-2.5" /> Unlock
                </button>
              )}
            </div>

            {isVaultUnlocked ? (
              <div className="mt-2 space-y-1">
                {hiddenCases.length === 0 ? (
                  <p className="text-[11px] text-slate-500 italic px-2 py-1">No hidden cases.</p>
                ) : (
                  hiddenCases.map((c) => (
                    <div
                      key={c.id}
                      onClick={() => onSelectCase(c.caseCode)}
                      className="p-2 rounded-xl bg-slate-950/80 border border-slate-800 hover:border-slate-700 cursor-pointer flex items-center justify-between"
                    >
                      <div className="truncate flex-1 pr-2">
                        <div className="flex items-center gap-1 mb-0.5">
                          <span className="font-mono text-[9px] text-amber-400 font-bold">{c.caseCode}</span>
                          <span className="text-[9px] px-1 bg-amber-950/60 text-amber-300 rounded border border-amber-900">Hidden</span>
                        </div>
                        <span className="text-xs text-slate-300 truncate block">{c.title}</span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUnhideCase(c.id);
                        }}
                        title="Restore to active cases"
                        className="text-[10px] text-slate-400 hover:text-teal-400"
                      >
                        Unhide
                      </button>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div
                onClick={() => setShowPasswordModal(true)}
                className="mt-2 p-3 rounded-xl bg-slate-950/50 border border-slate-800/80 hover:border-slate-700 cursor-pointer text-center text-xs text-slate-500 hover:text-slate-300 transition"
              >
                <Lock className="w-4 h-4 mx-auto mb-1 text-slate-600" />
                <span>Protected by account password</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* User Session Footer with Avatar Circle */}
      <div className="p-3 border-t border-slate-800/80 bg-slate-950/50 flex items-center justify-between">
        <div
          onClick={onOpenProfile}
          className="flex items-center gap-2.5 truncate flex-1 pr-2 cursor-pointer group hover:opacity-90 transition"
          title="Click circle to view your profile card"
        >
          <div className="w-8 h-8 rounded-full overflow-hidden ring-2 ring-teal-500/40 group-hover:ring-teal-400 transition-all shrink-0 flex items-center justify-center">
            <Avatar name={currentUser.name} role={currentUser.role} size="sm" />
          </div>
          <div className="truncate flex-1">
            <span className="text-xs font-semibold text-white truncate block group-hover:text-teal-300 transition-colors">
              {currentUser.name}
            </span>
            <span className="text-[10px] text-slate-400 truncate block">{currentUser.email}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          title="Sign Out"
          className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>

      {/* Requirement H: Hide Case Confirmation Popup ("Yes, Hide" & "Cancel") */}
      <ConfirmDialog
        isOpen={Boolean(caseToHide)}
        title="Hide Case from Active Views?"
        message={`Are you sure you want to hide Case ${caseToHide?.caseCode} ("${caseToHide?.title}")? It will be removed from ordinary lists and will require your account password in the Hidden Cases section.`}
        confirmLabel="Yes, Hide"
        cancelLabel="Cancel"
        confirmVariant="danger"
        onConfirm={handleConfirmHide}
        onCancel={() => setCaseToHide(null)}
      />

      {/* Requirement H: Hidden Section Password Popup */}
      {showPasswordModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-slate-900 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center">
                  <Lock className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-bold">Unlock Hidden Cases</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowPasswordModal(false);
                  setPasswordError('');
                }}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 mt-2">
              Enter your CarePluse account password to access protected confidential cases.
            </p>

            {passwordError && (
              <div className="mt-2">
                <InfoBox variant="danger">{passwordError}</InfoBox>
              </div>
            )}

            <form onSubmit={handleUnlockVault} className="mt-4 space-y-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-1">Account Password</label>
                <input
                  type="password"
                  required
                  value={vaultPassword}
                  onChange={(e) => setVaultPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs transition"
              >
                Unlock Hidden Cases
              </button>
            </form>

            {/* Requirement H: Change Password & Reset Password Options */}
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-teal-600 font-medium">
              <button
                type="button"
                onClick={() => {
                  setShowPasswordModal(false);
                  setSubModalMode('change');
                }}
                className="hover:underline flex items-center gap-1"
              >
                <KeyRound className="w-3 h-3" /> Change Password
              </button>

              <button
                type="button"
                onClick={handleStartVaultReset}
                className="hover:underline flex items-center gap-1"
              >
                <Mail className="w-3 h-3" /> Reset via Email OTP
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Requirement H: Change Password Modal */}
      {subModalMode === 'change' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-slate-900 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-teal-600" /> Change Account Password
              </h3>
              <button type="button" onClick={() => setSubModalMode('none')} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            {subModalError && <div className="mt-2"><InfoBox variant="danger">{subModalError}</InfoBox></div>}
            {subModalSuccess && <div className="mt-2"><InfoBox variant="success">{subModalSuccess}</InfoBox></div>}

            <form onSubmit={handleChangePassword} className="mt-4 space-y-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-1">Current Password</label>
                <input
                  type="password"
                  required
                  value={currentPw}
                  onChange={(e) => setCurrentPw(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-1">New Password</label>
                <input
                  type="password"
                  required
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-1">Confirm New Password</label>
                <input
                  type="password"
                  required
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setSubModalMode('none')} className="px-3 py-1.5 text-xs text-slate-600">Cancel</button>
                <button type="submit" className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg">Save Password</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Requirement H: Reset Hidden-Case Password via Email OTP */}
      {subModalMode === 'reset_otp' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-slate-900 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Mail className="w-4 h-4 text-teal-600" /> Reset Password via Email OTP
              </h3>
              <button
                type="button"
                onClick={() => {
                  setSubModalMode('none');
                  setResetStep('enter_otp');
                  setResetOtp('');
                  setResetNewPw('');
                  setResetConfirmPw('');
                  setVaultMaskedEmail('');
                  setSubModalError('');
                  setSubModalSuccess('');
                }}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {subModalError && <div className="mt-2"><InfoBox variant="danger">{subModalError}</InfoBox></div>}
            {subModalSuccess && <div className="mt-2"><InfoBox variant="success">{subModalSuccess}</InfoBox></div>}

            {resetStep === 'enter_otp' ? (
              <form onSubmit={handleVerifyResetOtp} className="mt-4 space-y-3">
                <p className="text-xs text-slate-500">
                  Enter the 6-digit cryptographic verification code sent to:
                </p>
                {vaultMaskedEmail && (
                  <div className="font-mono font-bold text-xs text-teal-700 bg-teal-50 py-1.5 px-3 rounded-lg text-center">
                    {vaultMaskedEmail}
                  </div>
                )}
                <div className="py-2">
                  <OTPInput value={resetOtp} onChange={setResetOtp} />
                </div>
                <button
                  type="submit"
                  disabled={subModalLoading}
                  className="w-full py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs"
                >
                  Verify Code
                </button>
                <div className="text-center pt-2">
                  <button
                    type="button"
                    disabled={subModalLoading}
                    onClick={handleStartVaultReset}
                    className="text-[11px] text-teal-600 hover:text-teal-800 font-medium"
                  >
                    Resend Code {vaultMaskedEmail ? `(${vaultMaskedEmail})` : ''}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSetNewPassword} className="mt-4 space-y-3">
                <p className="text-xs text-slate-500">Choose a new password (minimum 8 characters).</p>
                <div>
                  <label className="text-[11px] font-semibold text-slate-700 block mb-1">New Password</label>
                  <input
                    type="password"
                    required
                    value={resetNewPw}
                    onChange={(e) => setResetNewPw(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-700 block mb-1">Confirm New Password</label>
                  <input
                    type="password"
                    required
                    value={resetConfirmPw}
                    onChange={(e) => setResetConfirmPw(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                  />
                </div>
                <button type="submit" disabled={subModalLoading} className="w-full py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs transition flex items-center justify-center gap-2">
                  {subModalLoading ? <LoadingSpinner size="sm" /> : null}
                  Set New Password
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* New Case Creation Modal */}
      {showNewCaseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 text-slate-900 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-teal-600" /> Start New Medical Case
              </h3>
              <button type="button" onClick={() => setShowNewCaseModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 mt-2">
              A unique 8-character uppercase alphanumeric case ID will be automatically generated.
            </p>

            <form onSubmit={handleCreateCaseSubmit} className="mt-4 space-y-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-1">Case Title</label>
                <input
                  type="text"
                  required
                  value={newCaseTitle}
                  onChange={(e) => setNewCaseTitle(e.target.value)}
                  placeholder="e.g. Acute Bronchitis Evaluation"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-1">Chief Complaint / Initial Symptoms</label>
                <textarea
                  rows={3}
                  value={newCaseComplaint}
                  onChange={(e) => setNewCaseComplaint(e.target.value)}
                  placeholder="Describe onset, duration, and key symptoms..."
                  className="w-full p-2.5 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none resize-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewCaseModal(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs"
                >
                  Create Case
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Copy Toast Notification */}
      {copyToast && (
        <div className="fixed bottom-5 left-5 z-50 bg-slate-900/95 text-teal-300 border border-teal-500/40 px-3.5 py-2.5 rounded-xl shadow-2xl text-xs flex items-center gap-2.5 backdrop-blur-md animate-fade-in">
          <Check className="w-4 h-4 text-teal-400 shrink-0" />
          <span className="font-medium">{copyToast}</span>
        </div>
      )}
    </aside>
  );
};
