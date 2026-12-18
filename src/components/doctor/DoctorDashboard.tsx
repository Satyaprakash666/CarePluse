import React, { useState, useEffect } from 'react';
import {
  Stethoscope, CheckCircle2, Lock, Unlock, AlertTriangle,
  Search, ShieldCheck, ShieldAlert, ArrowRight, UserCheck, Clock,
  FileText, Phone, Hash, LogOut, RefreshCw, X, Shield, Building2
} from 'lucide-react';
import { Case, User as UserType, DoctorAccessScope, DoctorAccessSession } from '../../types';
import { VerificationBadge, LifecycleBadge } from '../ui/StatusBadge';
import { ConfirmDialog, InfoBox, LoadingSpinner } from '../ui/Primitives';
import { normalizeCaseId, isValidCaseId } from '../../utils/caseId';

interface DoctorDashboardProps {
  cases: Case[];
  activeCase: Case | null;
  currentUser: UserType;
  accessSession?: DoctorAccessSession | null;
  onSelectCase: (caseCode: string) => void;
  onCloseCase: (caseId: string) => void;
  onReopenCase: (caseId: string) => void;
  onVerifyCase: (caseId: string) => void;
  onAccessGranted: (scope: DoctorAccessScope, sessionToken: string, selectedCaseCode?: string, patientProfile?: any) => void;
  onEndSession: () => void;
  onRequestAccess?: (scope: DoctorAccessScope, identifier: string) => void;
  onOpenProfile?: () => void;
}

export const DoctorDashboard: React.FC<DoctorDashboardProps> = ({
  cases,
  activeCase,
  currentUser,
  accessSession,
  onSelectCase,
  onCloseCase,
  onReopenCase,
  onVerifyCase,
  onAccessGranted,
  onEndSession,
  onRequestAccess,
  onOpenProfile,
}) => {
  // Option A State (Case No.)
  const [caseCodeInput, setCaseCodeInput] = useState('');
  const [isOptionALoading, setIsOptionALoading] = useState(false);
  const [optionAError, setOptionAError] = useState('');

  // Option B State (Patient Mobile No.)
  const [mobileInput, setMobileInput] = useState('');
  const [isOptionBLoading, setIsOptionBLoading] = useState(false);
  const [optionBError, setOptionBError] = useState('');

  // Close Case Confirmation State
  const [closingCaseId, setClosingCaseId] = useState<string | null>(null);

  // Option A: Use Case No. to View
  const handleOptionASubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setOptionAError('');
    const normalized = normalizeCaseId(caseCodeInput.trim());

    if (!isValidCaseId(normalized)) {
      setOptionAError('Please enter a valid 8-character alphanumeric Case ID (e.g. MC7X9K2P).');
      return;
    }

    if (onRequestAccess) {
      onRequestAccess('case', normalized);
    }
  };

  // Option B: Use Patient Mobile No. to View
  const handleOptionBSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setOptionBError('');
    const rawMobile = mobileInput.trim();

    if (!rawMobile || rawMobile.replace(/[^0-9]/g, '').length < 10) {
      setOptionBError('Please enter a valid 10-digit registered mobile number.');
      return;
    }

    if (onRequestAccess) {
      onRequestAccess('patient', rawMobile);
    }
  };

  const handleConfirmClose = () => {
    if (closingCaseId) {
      onCloseCase(closingCaseId);
      setClosingCaseId(null);
    }
  };

  const caseToClose = cases.find((c) => c.id === closingCaseId);

  // Filter cases visible to doctor:
  // If accessSession is 'case', doctor sees ONLY activeCase
  // If accessSession is 'patient', doctor sees all non-hidden cases
  const visibleCases = accessSession?.scope === 'case'
    ? cases.filter((c) => c.caseCode === accessSession.caseCode || (activeCase && c.id === activeCase.id))
    : cases.filter((c) => !c.isHidden);

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-slate-50 space-y-6">
      {/* Top Clinical Header & Active Access Session Banner */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-teal-100 text-teal-700 flex items-center justify-center">
              <Stethoscope className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-bold text-slate-900">Clinical Case Management</h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Attending Physician: <span className="font-semibold text-slate-800">{currentUser.name}</span> ({currentUser.specialization || 'Internal Medicine'})
          </p>
        </div>

        {/* Right Action / Controls */}
        <div className="flex flex-wrap items-center gap-3">
          {onOpenProfile && (
            <button
              type="button"
              onClick={onOpenProfile}
              className="px-3.5 py-2 bg-slate-100 hover:bg-teal-50 hover:text-teal-700 hover:border-teal-300 text-slate-700 rounded-xl text-xs font-semibold transition border border-slate-200 flex items-center gap-1.5 shrink-0"
              title="Manage your affiliated hospitals and practice details"
            >
              <Building2 className="w-3.5 h-3.5 text-teal-600" />
              Hospital Affiliations
            </button>
          )}

          {/* Active Access Session Pill & End Session Control */}
          {accessSession ? (
            <div className="flex items-center gap-3 bg-teal-50 border border-teal-200 p-2.5 rounded-xl">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <div className="text-xs">
                  <span className="font-bold text-teal-900 block leading-tight">
                    {accessSession.scope === 'case'
                      ? `Active Session: Case ${accessSession.caseCode}`
                      : `Active Session: Patient Roster`}
                  </span>
                  <span className="text-[10px] text-teal-700">
                    {accessSession.scope === 'case' ? 'Scoped to selected case only' : 'All eligible non-hidden cases unlocked'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onEndSession}
                title="Terminate current patient access session"
                className="ml-2 px-3 py-1.5 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold transition flex items-center gap-1 shadow-2xs"
              >
                <LogOut className="w-3.5 h-3.5" /> End Session
              </button>
            </div>
          ) : (
            <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
              <span>No Active Session. Verification via Email OTP required to view patient records.</span>
            </div>
          )}
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* SECTION 1: TWO DISTINCT PATIENT-ACCESS CARDS                          */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Option A: Use Case No. to View */}
        <div className="bg-white rounded-2xl p-6 border-2 border-slate-200 hover:border-teal-500/80 transition-all shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 mb-2">
              <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center font-bold">
                <Hash className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-teal-600 block">Option A</span>
                <h3 className="text-base font-bold text-slate-900 leading-tight">Use Case No. to View</h3>
              </div>
            </div>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Enter an <strong>8-character Case ID</strong>. The system will retrieve the patient's registered email via centralized lookup and dispatch an authorization OTP. Grants access <em>strictly to the selected case</em>.
            </p>

            <form onSubmit={handleOptionASubmit} className="mt-4 space-y-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                  8-Character Alphanumeric Case ID
                </label>
                <input
                  type="text"
                  maxLength={8}
                  value={caseCodeInput}
                  onChange={(e) => setCaseCodeInput(normalizeCaseId(e.target.value))}
                  placeholder="e.g. MC7X9K2P"
                  className="w-full px-3.5 py-2.5 text-xs font-mono font-bold uppercase tracking-wider border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition bg-slate-50 focus:bg-white"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Case-insensitive. Try demo case: <code className="text-teal-700 font-bold">MC7X9K2P</code>
                </span>
              </div>

              {optionAError && (
                <div className="mt-2">
                  <InfoBox variant="danger">{optionAError}</InfoBox>
                </div>
              )}

              <button
                type="submit"
                disabled={isOptionALoading || !caseCodeInput.trim()}
                className="w-full py-2.5 bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 text-white text-xs font-semibold rounded-xl shadow-xs transition flex items-center justify-center gap-2"
              >
                {isOptionALoading ? <LoadingSpinner size="sm" /> : <ShieldCheck className="w-4 h-4" />}
                Verify and View Case
              </button>
            </form>
          </div>
        </div>

        {/* Option B: Use Patient Mobile No. to View */}
        <div className="bg-white rounded-2xl p-6 border-2 border-slate-200 hover:border-teal-500/80 transition-all shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 mb-2">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center font-bold">
                <Phone className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 block">Option B</span>
                <h3 className="text-base font-bold text-slate-900 leading-tight">Use Patient Mobile No. to View</h3>
              </div>
            </div>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Enter the patient's <strong>registered mobile number</strong>. The centralized lookup resolves their registered email to deliver a consent OTP. Grants access to the <em>complete patient profile and all eligible cases</em>.
            </p>

            <form onSubmit={handleOptionBSubmit} className="mt-4 space-y-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                  Patient Registered Mobile Number
                </label>
                <input
                  type="tel"
                  value={mobileInput}
                  onChange={(e) => setMobileInput(e.target.value)}
                  placeholder="e.g. +91 98765 43210"
                  className="w-full px-3.5 py-2.5 text-xs font-semibold border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition bg-slate-50 focus:bg-white"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Try demo patient mobile: <code className="text-blue-700 font-bold">+91 98765 43210</code>
                </span>
              </div>

              {optionBError && (
                <div className="mt-2">
                  <InfoBox variant="danger">{optionBError}</InfoBox>
                </div>
              )}

              <button
                type="submit"
                disabled={isOptionBLoading || !mobileInput.trim()}
                className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-semibold rounded-xl shadow-xs transition flex items-center justify-center gap-2"
              >
                {isOptionBLoading ? <LoadingSpinner size="sm" /> : <UserCheck className="w-4 h-4" />}
                Verify and View Patient
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* ACTIVE AUTHORIZED CLINICAL CASE OVERVIEW                               */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      {accessSession && activeCase ? (
        <>
          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-300">
                  {activeCase.caseCode}
                </span>
                <h2 className="text-base font-bold text-slate-900">{activeCase.title}</h2>
              </div>

              <div className="flex items-center gap-2">
                <VerificationBadge status={activeCase.verificationStatus} />
                <LifecycleBadge status={activeCase.lifecycleStatus} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-slate-400 block text-[10px]">Patient</span>
                <span className="font-bold text-slate-800">{activeCase.patientName}</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-slate-400 block text-[10px]">Contact Mobile</span>
                <span className="font-bold text-slate-800">{activeCase.patientMobile || '+91 ••••• •••••'}</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-slate-400 block text-[10px]">Chief Complaint</span>
                <span className="font-medium text-slate-700 truncate block">{activeCase.chiefComplaint || 'Under investigation'}</span>
              </div>
            </div>

            {/* Clinical Authority Actions */}
            <div className="pt-2 flex flex-wrap items-center gap-3">
              {activeCase.verificationStatus !== 'VERIFIED' && (
                <button
                  type="button"
                  onClick={() => onVerifyCase(activeCase.id)}
                  className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-semibold transition flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-600" /> Verify Clinical Findings
                </button>
              )}

              {activeCase.lifecycleStatus === 'OPEN' ? (
                <button
                  type="button"
                  onClick={() => setClosingCaseId(activeCase.id)}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl text-xs font-semibold transition flex items-center gap-1.5"
                >
                  <Lock className="w-4 h-4 text-slate-500" /> Close Case
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onReopenCase(activeCase.id)}
                  className="px-3.5 py-2 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-300 rounded-xl text-xs font-semibold transition flex items-center gap-1.5"
                >
                  <Unlock className="w-4 h-4 text-teal-600" /> Reopen Closed Case
                </button>
              )}
            </div>
          </div>

          {/* Patient Cases Roster */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {accessSession.scope === 'case' ? 'Authorized Case' : 'Patient Cases Roster'}
                </h3>
                <span className="text-xs text-slate-500">
                  {accessSession.scope === 'case'
                    ? 'Access strictly limited to verified Case No.'
                    : `${visibleCases.length} eligible cases (Hidden cases protected)`}
                </span>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                {visibleCases.length} Total
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider text-[10px] border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Case ID</th>
                    <th className="py-3 px-4">Patient Name</th>
                    <th className="py-3 px-4">Case Title</th>
                    <th className="py-3 px-4">Verification</th>
                    <th className="py-3 px-4">Lifecycle</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {visibleCases.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => onSelectCase(c.caseCode)}
                      className={`hover:bg-slate-50/80 cursor-pointer transition ${activeCase && c.id === activeCase.id ? 'bg-teal-50/40' : ''
                        }`}
                    >
                      <td className="py-3 px-4 font-mono font-bold text-slate-900">{c.caseCode}</td>
                      <td className="py-3 px-4 font-semibold text-slate-800">{c.patientName}</td>
                      <td className="py-3 px-4 max-w-xs truncate">{c.title}</td>
                      <td className="py-3 px-4">
                        <VerificationBadge status={c.verificationStatus} />
                      </td>
                      <td className="py-3 px-4">
                        <LifecycleBadge status={c.lifecycleStatus} />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectCase(c.caseCode);
                          }}
                          className="px-2.5 py-1 text-[11px] font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg transition"
                        >
                          Open in Workspace
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-md mx-auto shadow-xs">
          <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
            <Lock className="w-6 h-6" />
          </div>
          <h4 className="text-sm font-bold text-slate-800">Doctor Access Requires Patient Consent</h4>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            Per ABDM and healthcare privacy regulations, doctor accounts do not maintain permanent access to patient records. Please use Option A or Option B above to initiate a fresh patient Email OTP.
          </p>
        </div>
      )}

      {/* Case Close Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(closingCaseId)}
        title="Confirm Clinical Case Closure"
        message={`Are you sure you want to close Case ${caseToClose?.caseCode} ("${caseToClose?.title}")? Closing marks the medical episode concluded while fully preserving its verification status (${caseToClose?.verificationStatus}) and complete audit trail. Authorized doctors can reopen this case at any time.`}
        confirmLabel="Yes, Close Case"
        cancelLabel="Cancel"
        confirmVariant="primary"
        onConfirm={handleConfirmClose}
        onCancel={() => setClosingCaseId(null)}
      />
    </div>
  );
};
