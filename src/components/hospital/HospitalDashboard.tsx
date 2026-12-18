import React, { useState, useEffect } from 'react';
import {
  Building2, FileText, FolderHeart, ArrowRight, ShieldCheck,
  CheckCircle2, Clock, Users, Activity, Plus, Stethoscope,
  ChevronRight, Calendar, UserCheck, Shield, Lock, Unlock
} from 'lucide-react';
import { Case, User as UserType } from '../../types';
import { VerificationBadge, LifecycleBadge } from '../ui/StatusBadge';
import { ConfirmDialog } from '../ui/Primitives';
import { ManageDoctorsView } from './ManageDoctorsView';
import { getAuthToken } from '../../utils/authStorage';

interface HospitalDashboardProps {
  currentUser: UserType;
  cases: Case[];
  activeCase: Case | null;
  onOpenPatientCases: (caseCode?: string) => void;
  onSelectCase: (caseCode: string) => void;
  onEditProfile?: () => void;
  onRequestAccess?: () => void;
  onVerifyCase?: (caseId: string) => void;
  onCloseCase?: (caseId: string) => void;
  onReopenCase?: (caseId: string) => void;
}

export const HospitalDashboard: React.FC<HospitalDashboardProps> = ({
  currentUser,
  cases,
  activeCase,
  onOpenPatientCases,
  onSelectCase,
  onEditProfile,
  onRequestAccess,
  onVerifyCase,
  onCloseCase,
  onReopenCase,
}) => {
  const [currentView, setCurrentView] = useState<'overview' | 'manage_doctors'>('overview');
  const [totalAssociatedDocs, setTotalAssociatedDocs] = useState<number>(0);
  const [pendingRequestsCount, setPendingRequestsCount] = useState<number>(0);
  const [closingCaseId, setClosingCaseId] = useState<string | null>(null);

  const fetchDoctorCounts = async () => {
    try {
      const token = getAuthToken();
      if (!token) return;
      const res = await fetch('/api/affiliations/hospital', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setTotalAssociatedDocs(data.totalAssociated || 0);
        setPendingRequestsCount((data.requested || []).length);
      }
    } catch {
      // Ignore background count failure
    }
  };

  useEffect(() => {
    fetchDoctorCounts();
  }, []);

  if (currentView === 'manage_doctors') {
    return (
      <ManageDoctorsView
        currentUser={currentUser}
        onBack={() => {
          setCurrentView('overview');
          fetchDoctorCounts();
        }}
      />
    );
  }

  const verifiedCasesCount = cases.filter((c) => c.verificationStatus === 'VERIFIED').length;
  const openCasesCount = cases.filter((c) => c.lifecycleStatus === 'OPEN').length;

  return (
    <div className="flex-1 overflow-y-auto p-6 md:p-8 bg-slate-50 space-y-8">
      {/* Hospital Welcome Header */}
      <div className="bg-white rounded-3xl p-6 md:p-8 border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div className="w-16 h-16 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0 shadow-xs">
            <Building2 className="w-8 h-8" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl md:text-2xl font-bold text-slate-900">
                {currentUser.name}
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                <ShieldCheck className="w-3.5 h-3.5" /> Accredited Provider
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-xl leading-relaxed">
              Hospital clinical operations hub. Manage patient admissions, diagnostic case records, and verified clinical histories.
            </p>
          </div>
        </div>

        {/* Quick Profile Action */}
        {onEditProfile && (
          <button
            type="button"
            onClick={onEditProfile}
            className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition shrink-0 self-start md:self-auto flex items-center gap-1.5"
          >
            Manage Facility Profile
          </button>
        )}
      </div>

      {/* Active Case Review & Hospital Clinical Authority Actions */}
      {activeCase && (
        <div className="bg-white rounded-3xl p-6 border border-teal-200 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <span className="font-mono text-sm font-black px-2.5 py-1 rounded-md bg-teal-50 text-teal-700 border border-teal-200">
                #{activeCase.caseCode}
              </span>
              <div>
                <h3 className="text-sm font-bold text-slate-900">{activeCase.title}</h3>
                <span className="text-[11px] text-slate-400">Current Selected Case for Clinical Review</span>
              </div>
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

          {/* Hospital Clinical Authority Actions: Verify to the left of Close Case */}
          <div className="pt-2 flex flex-wrap items-center gap-3">
            {activeCase.verificationStatus !== 'VERIFIED' && onVerifyCase && (
              <button
                type="button"
                onClick={() => onVerifyCase(activeCase.id)}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" /> Verify Case
              </button>
            )}

            {activeCase.lifecycleStatus === 'OPEN' && onCloseCase ? (
              <button
                type="button"
                onClick={() => setClosingCaseId(activeCase.id)}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-4 h-4 text-slate-500" /> Close Case
              </button>
            ) : onReopenCase ? (
              <button
                type="button"
                onClick={() => onReopenCase(activeCase.id)}
                className="px-3.5 py-2 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-300 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer"
              >
                <Unlock className="w-4 h-4 text-teal-600" /> Reopen Closed Case
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => onOpenPatientCases(activeCase.caseCode)}
              className="px-3.5 py-2 bg-teal-50 hover:bg-teal-100 text-teal-700 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 ml-auto cursor-pointer"
            >
              Open Medi History <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Overview Stat Badges */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-slate-500">Active Patient Cases</span>
            <div className="text-2xl font-bold text-slate-900 mt-1">{cases.length}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
            <FileText className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-slate-500">Verified Clinical Records</span>
            <div className="text-2xl font-bold text-slate-900 mt-1">{verifiedCasesCount}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        {/* Total Associated Doctors Stat Card */}
        <div
          onClick={() => setCurrentView('manage_doctors')}
          className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between cursor-pointer hover:border-indigo-300 hover:shadow-sm transition-all group"
        >
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-slate-500">Associated Doctors</span>
              {pendingRequestsCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500 text-white animate-pulse">
                  {pendingRequestsCount} new
                </span>
              )}
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1 group-hover:text-indigo-600 transition-colors">
              {totalAssociatedDocs}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center group-hover:scale-105 transition-transform">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-slate-500">Open Consultations</span>
            <div className="text-2xl font-bold text-slate-900 mt-1">{openCasesCount}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Activity className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Main Feature Section: Home Screen Modules */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Hospital Modules & Services</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select an operational feature to launch clinical workflows and staff management.
            </p>
          </div>
        </div>

        {/* Feature Buttons Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {/* Requirement: 1 Square Button for Patient Case */}
          <button
            type="button"
            onClick={() => onOpenPatientCases()}
            className="aspect-square w-full max-w-[280px] p-6 bg-white hover:bg-teal-50/40 border-2 border-slate-200 hover:border-teal-500 rounded-3xl shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col items-center justify-center text-center group cursor-pointer text-left relative overflow-hidden"
          >
            {/* Top Tag */}
            <span className="absolute top-4 right-4 px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-700 border border-teal-200 group-hover:bg-teal-600 group-hover:text-white transition-colors">
              Active Module
            </span>

            {/* Icon Container */}
            <div className="w-16 h-16 rounded-2xl bg-teal-50 group-hover:bg-teal-600 text-teal-600 group-hover:text-white flex items-center justify-center mb-4 transition-all duration-300 shadow-xs group-hover:scale-105">
              <FolderHeart className="w-8 h-8" />
            </div>

            {/* Title & Description */}
            <h3 className="text-base font-bold text-slate-900 group-hover:text-teal-900 transition-colors">
              Patient Case
            </h3>
            <p className="text-xs text-slate-500 mt-1.5 line-clamp-2 px-2">
              Open patient cases, inspect clinical notes, and manage medical records.
            </p>

            {/* Bottom Button Pill */}
            <div className="mt-4 flex items-center gap-1 text-xs font-bold text-teal-600 group-hover:text-teal-700">
              <span>Open Features</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          {/* Feature Button: Manage Doctors */}
          <button
            type="button"
            onClick={() => setCurrentView('manage_doctors')}
            className="aspect-square w-full max-w-[280px] p-6 bg-white hover:bg-indigo-50/40 border-2 border-slate-200 hover:border-indigo-500 rounded-3xl shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col items-center justify-center text-center group cursor-pointer text-left relative overflow-hidden"
          >
            {/* Top Tag */}
            <span className="absolute top-4 right-4 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 group-hover:bg-indigo-600 group-hover:text-white transition-colors flex items-center gap-1">
              <Users className="w-3 h-3" />
              Staff Management
            </span>

            {/* Icon Container */}
            <div className="w-16 h-16 rounded-2xl bg-indigo-50 group-hover:bg-indigo-600 text-indigo-600 group-hover:text-white flex items-center justify-center mb-4 transition-all duration-300 shadow-xs group-hover:scale-105">
              <Stethoscope className="w-8 h-8" />
            </div>

            {/* Title & Description */}
            <h3 className="text-base font-bold text-slate-900 group-hover:text-indigo-900 transition-colors">
              Manage Doctors
            </h3>
            <p className="text-xs text-slate-500 mt-1.5 line-clamp-2 px-2">
              Review doctor association requests, active medical staff, and physician history.
            </p>

            {/* Bottom Button Pill */}
            <div className="mt-4 flex items-center gap-1 text-xs font-bold text-indigo-600 group-hover:text-indigo-700">
              <span>
                {pendingRequestsCount > 0
                  ? `${pendingRequestsCount} Pending Requests`
                  : `View Doctors (${totalAssociatedDocs})`}
              </span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          {/* Placeholders for future features */}
          <div className="aspect-square w-full max-w-[280px] p-6 rounded-3xl border-2 border-dashed border-slate-200 bg-slate-50/50 flex flex-col items-center justify-center text-center text-slate-400 select-none">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center mb-3 text-slate-400">
              <Plus className="w-6 h-6" />
            </div>
            <span className="text-xs font-bold text-slate-500">More Features</span>
            <span className="text-[11px] text-slate-400 mt-1 max-w-[180px]">
              Additional hospital modules can be added here
            </span>
          </div>
        </div>
      </div>

      {/* Associated Cases Preview */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Recent Hospital Cases</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Direct access to clinical records associated with this hospital.
            </p>
          </div>
          {cases.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenPatientCases()}
              className="text-xs font-bold text-teal-600 hover:text-teal-700 flex items-center gap-1"
            >
              View All ({cases.length}) <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {cases.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-xs italic bg-slate-50 rounded-2xl border border-slate-100">
            No patient cases registered under this hospital yet. Click Request Access or use Patient Cases module to begin.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {cases.slice(0, 6).map((c) => (
              <div
                key={c.id}
                onClick={() => {
                  onSelectCase(c.caseCode);
                  onOpenPatientCases(c.caseCode);
                }}
                className="p-4 bg-slate-50 hover:bg-teal-50/50 hover:border-teal-300 transition-all rounded-2xl border border-slate-200 flex items-center justify-between cursor-pointer group"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-teal-700 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                      #{c.caseCode}
                    </span>
                    <span className="text-xs font-bold text-slate-900 group-hover:text-teal-700 transition-colors">
                      {c.title}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Patient: <span className="font-semibold text-slate-700">{c.patientName}</span>
                    {c.patientMobile && ` • ${c.patientMobile}`}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                    {c.verificationStatus}
                  </span>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-teal-600 group-hover:translate-x-0.5 transition-all" />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Close Case Confirmation Modal */}
      {closingCaseId && activeCase && (
        <ConfirmDialog
          isOpen={true}
          title={`Close Case ${activeCase.caseCode}?`}
          message={`Are you sure you want to close Case ${activeCase.caseCode} ("${activeCase.title}")? Closing marks the medical episode concluded while fully preserving its verification status (${activeCase.verificationStatus}) and complete audit trail.`}
          confirmLabel="Yes, Close Case"
          confirmVariant="danger"
          onConfirm={() => {
            if (onCloseCase && closingCaseId) {
              onCloseCase(closingCaseId);
            }
            setClosingCaseId(null);
          }}
          onCancel={() => setClosingCaseId(null)}
        />
      )}
    </div>
  );
};
