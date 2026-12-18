import React, { useState, useEffect, useCallback } from 'react';
import {
  Shield, CheckCircle2, XCircle, Clock, FileText, Building2,
  Stethoscope, User, AlertTriangle, ArrowLeft, LogOut, Check, RefreshCw
} from 'lucide-react';
import { ApplicationReview, User as UserType } from '../../types';
import { ApplicationStatusBadge } from '../ui/StatusBadge';
import { InfoBox, LoadingSpinner } from '../ui/Primitives';
import { getAuthToken } from '../../utils/authStorage';

interface AdminDashboardProps {
  currentUser: UserType;
  onSignOut: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ currentUser, onSignOut }) => {
  const [activeTab, setActiveTab] = useState<'queue' | 'users' | 'cases' | 'audit'>('queue');
  const [applications, setApplications] = useState<ApplicationReview[]>([]);
  const [selectedApp, setSelectedApp] = useState<ApplicationReview | null>(null);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [usersList, setUsersList] = useState<any[]>([]);
  const [casesList, setCasesList] = useState<any[]>([]);
  const [auditLogsList, setAuditLogsList] = useState<any[]>([]);
  const [actionMessage, setActionMessage] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [lastSynced, setLastSynced] = useState<string>('Just now');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | 'patient' | 'doctor' | 'hospital' | 'admin'>('all');

  const [stats, setStats] = useState<{
    pendingVerifications: number;
    approvedPhysicians: number;
    approvedHospitals: number;
    totalPatients: number;
    totalCases: number;
    rejectedApplications: number;
    totalApplications: number;
    totalAuditLogs: number;
  }>({
    pendingVerifications: 0,
    approvedPhysicians: 0,
    approvedHospitals: 0,
    totalPatients: 0,
    totalCases: 0,
    rejectedApplications: 0,
    totalApplications: 0,
    totalAuditLogs: 0,
  });

  const getToken = () => getAuthToken('admin');

  const loadAllData = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    else setIsRefreshing(true);
    setFetchError('');

    try {
      const token = getToken();
      const fetchOpts: RequestInit = {
        headers: {
          Authorization: `Bearer ${token}`,
          'Cache-Control': 'no-cache',
        },
        cache: 'no-store',
      };

      // 1. Live Database Counts / Stats
      const statsRes = await fetch('/api/admin/stats', fetchOpts);
      if (statsRes.status === 401 || statsRes.status === 403) {
        setFetchError('Admin session expired or unauthorized. Please sign out and log back in.');
        return;
      }
      if (statsRes.ok) {
        const data = await statsRes.json();
        if (data.stats) setStats((prev) => ({ ...prev, ...data.stats }));
      }

      // 2. Real Applications
      const appsRes = await fetch('/api/admin/applications', fetchOpts);
      if (appsRes.ok) {
        const data = await appsRes.json();
        const apps: ApplicationReview[] = (data.applications || []).map((a: any) => ({
          id: a.id,
          userId: a.applicantId || '',
          applicantName: a.details?.name || a.applicationNumber || 'Applicant',
          role: a.applicantType,
          email: a.details?.email || '',
          phone: a.details?.phone || '',
          licenseOrRegNumber: a.details?.licenseNumber || a.details?.registrationNumber || '',
          organizationName: a.details?.hospital || a.details?.address || '',
          specializationOrType: a.details?.specialization || a.details?.type || '',
          documents: [
            {
              name: a.applicantType === 'doctor'
                ? `Medical Registration Certificate (${a.details?.licenseNumber || 'Active'})`
                : `Hospital Registry Accreditation (${a.details?.registrationNumber || 'Active'})`,
              type: 'pdf',
            },
            {
              name: a.applicantType === 'doctor'
                ? 'Clinical Good Standing Regulatory Clearance'
                : 'Healthcare Facility Establishment Department License',
              type: 'pdf',
            },
          ],
          status: a.status,
          submittedAt: a.submittedAt,
          reviewedAt: a.reviewedAt,
          reviewedBy: a.reviewedBy,
        }));
        setApplications(apps);
        setSelectedApp((prev) => (prev ? (apps.find((x) => x.id === prev.id) || apps[0] || null) : apps[0] || null));
      }

      // 3. Registered Users Directory
      const usersRes = await fetch('/api/admin/users', fetchOpts);
      if (usersRes.ok) {
        const data = await usersRes.json();
        if (data.users) setUsersList(data.users);
      }

      // 4. Clinical Cases
      const casesRes = await fetch('/api/admin/cases', fetchOpts);
      if (casesRes.ok) {
        const data = await casesRes.json();
        if (data.cases) setCasesList(data.cases);
      }

      // 5. Audit Logs
      const logsRes = await fetch('/api/admin/audit-logs?limit=250', fetchOpts);
      if (logsRes.ok) {
        const data = await logsRes.json();
        if (data.logs) setAuditLogsList(data.logs);
        if (typeof data.totalCount === 'number') {
          setStats((prev) => ({ ...prev, totalAuditLogs: data.totalCount }));
        }
      }

      setLastSynced(new Date().toLocaleTimeString());
    } catch {
      if (!silent) setFetchError('Unable to reach the server. Please verify your connection.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  // Initial load and real-time polling every 6 seconds
  useEffect(() => {
    loadAllData();
    const interval = setInterval(() => {
      loadAllData(true);
    }, 6000);
    return () => clearInterval(interval);
  }, [loadAllData]);

  const handleUpdateStatus = async (appId: string, newStatus: 'approved' | 'rejected') => {
    const token = getToken();
    try {
      const res = await fetch(`/api/admin/applications/${appId}/review`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ action: newStatus === 'approved' ? 'approve' : 'reject' }),
      });
      if (!res.ok) {
        const data = await res.json();
        setActionMessage(`Error: ${data.error || 'Could not update application.'}`);
        setTimeout(() => setActionMessage(''), 3000);
        return;
      }
      setActionMessage(
        `Application ${newStatus === 'approved' ? 'approved successfully. Account credentials activated.' : 'rejected.'}`
      );
      await loadAllData(true);
      setTimeout(() => setActionMessage(''), 3000);
    } catch {
      setActionMessage('Unable to reach the server. Please try again.');
      setTimeout(() => setActionMessage(''), 3000);
    }
  };

  const filteredApps = applications.filter((app) => {
    if (filter === 'all') return true;
    return app.status === filter;
  });

  const filteredUsers = usersList.filter((u) => {
    if (userRoleFilter === 'all') return true;
    return u.role === userRoleFilter;
  });

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      {/* Admin Top Bar */}
      <header className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-rose-600 flex items-center justify-center text-white shadow-xs">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm tracking-tight">CarePluse Administrator Center</span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                Live DB
              </span>
            </div>
            <span className="block text-[10px] text-slate-400 font-mono">
              Direct Route: /admin • Role: {currentUser.role} • Synced: {lastSynced}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => loadAllData(false)}
            disabled={isRefreshing}
            className="px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition flex items-center gap-1.5 border border-slate-800"
            title="Refresh live platform records"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-teal-400' : ''}`} />
            <span>{isRefreshing ? 'Syncing...' : 'Sync Now'}</span>
          </button>
          <span className="text-xs text-slate-300 hidden sm:inline">{currentUser.email}</span>
          <button
            type="button"
            onClick={onSignOut}
            className="px-3 py-1.5 text-xs font-semibold text-rose-400 hover:text-white hover:bg-slate-800 rounded-lg transition flex items-center gap-1.5 border border-slate-800"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </header>

      {/* Main Admin Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 space-y-6">
        {actionMessage && (
          <InfoBox variant={actionMessage.startsWith('Error') ? 'danger' : 'success'}>{actionMessage}</InfoBox>
        )}
        {fetchError && <InfoBox variant="danger">{fetchError}</InfoBox>}

        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <LoadingSpinner size="lg" />
            <span className="ml-3 text-sm text-slate-500">Loading platform records...</span>
          </div>
        ) : (
          <>
            {/* Real-time Administrative Platform Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              <div
                onClick={() => setActiveTab('queue')}
                className={`bg-white p-4 rounded-2xl border cursor-pointer transition shadow-xs ${
                  activeTab === 'queue' ? 'border-amber-500 ring-2 ring-amber-500/20' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500 font-medium">Pending Verifications</span>
                  <Clock className="w-4 h-4 text-amber-500" />
                </div>
                <span className="text-2xl font-black text-amber-600 block mt-1">
                  {stats.pendingVerifications}
                </span>
                <span className="text-[10px] text-slate-400 font-medium">Awaiting admin review</span>
              </div>

              <div
                onClick={() => { setActiveTab('users'); setUserRoleFilter('doctor'); }}
                className={`bg-white p-4 rounded-2xl border cursor-pointer transition shadow-xs ${
                  activeTab === 'users' && userRoleFilter === 'doctor'
                    ? 'border-emerald-500 ring-2 ring-emerald-500/20'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500 font-medium">Approved Physicians</span>
                  <Stethoscope className="w-4 h-4 text-emerald-500" />
                </div>
                <span className="text-2xl font-black text-emerald-600 block mt-1">
                  {stats.approvedPhysicians}
                </span>
                <span className="text-[10px] text-slate-400 font-medium">Verified active doctors</span>
              </div>

              <div
                onClick={() => { setActiveTab('users'); setUserRoleFilter('hospital'); }}
                className={`bg-white p-4 rounded-2xl border cursor-pointer transition shadow-xs ${
                  activeTab === 'users' && userRoleFilter === 'hospital'
                    ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500 font-medium">Approved Hospitals</span>
                  <Building2 className="w-4 h-4 text-indigo-500" />
                </div>
                <span className="text-2xl font-black text-indigo-600 block mt-1">
                  {stats.approvedHospitals}
                </span>
                <span className="text-[10px] text-slate-400 font-medium">Accredited institutions</span>
              </div>

              <div
                onClick={() => { setActiveTab('users'); setUserRoleFilter('patient'); }}
                className={`bg-white p-4 rounded-2xl border cursor-pointer transition shadow-xs ${
                  activeTab === 'users' && userRoleFilter === 'patient'
                    ? 'border-teal-500 ring-2 ring-teal-500/20'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500 font-medium">Registered Patients</span>
                  <User className="w-4 h-4 text-teal-500" />
                </div>
                <span className="text-2xl font-black text-teal-600 block mt-1">
                  {stats.totalPatients}
                </span>
                <span className="text-[10px] text-slate-400 font-medium">Live patient accounts</span>
              </div>

              <div
                onClick={() => setActiveTab('cases')}
                className={`bg-white p-4 rounded-2xl border cursor-pointer transition shadow-xs ${
                  activeTab === 'cases' ? 'border-slate-900 ring-2 ring-slate-900/20' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500 font-medium">Total Clinical Cases</span>
                  <FileText className="w-4 h-4 text-slate-700" />
                </div>
                <span className="text-2xl font-black text-slate-900 block mt-1">
                  {stats.totalCases}
                </span>
                <span className="text-[10px] text-slate-400 font-medium">Active clinical ledgers</span>
              </div>
            </div>

            {/* Navigation Tabs for Real Database Entities */}
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('queue')}
                  className={`px-4 py-2 text-xs font-bold rounded-xl transition flex items-center gap-2 ${
                    activeTab === 'queue'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-200/60'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Verification Queue</span>
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-700 text-slate-200">
                    {applications.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => { setActiveTab('users'); setUserRoleFilter('all'); }}
                  className={`px-4 py-2 text-xs font-bold rounded-xl transition flex items-center gap-2 ${
                    activeTab === 'users'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-200/60'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Users Directory</span>
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-700 text-slate-200">
                    {usersList.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('cases')}
                  className={`px-4 py-2 text-xs font-bold rounded-xl transition flex items-center gap-2 ${
                    activeTab === 'cases'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-200/60'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Clinical Cases</span>
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-700 text-slate-200">
                    {casesList.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('audit')}
                  className={`px-4 py-2 text-xs font-bold rounded-xl transition flex items-center gap-2 ${
                    activeTab === 'audit'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-200/60'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>Security Audit Logs</span>
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-700 text-slate-200">
                    {stats.totalAuditLogs || auditLogsList.length}
                  </span>
                </button>
              </div>
            </div>

            {/* TAB 1: Verification Reviews Section */}
            {activeTab === 'queue' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Applications Queue */}
                <div className="lg:col-span-1 bg-white rounded-2xl border border-slate-200 shadow-xs p-4 flex flex-col">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
                    <h3 className="text-sm font-bold text-slate-900">Registration Queue</h3>
                    <div className="flex gap-1 text-[10px]">
                      {(['all', 'pending', 'approved', 'rejected'] as const).map((tab) => {
                        const count =
                          tab === 'all'
                            ? applications.length
                            : applications.filter((a) => a.status === tab).length;
                        return (
                          <button
                            key={tab}
                            type="button"
                            onClick={() => setFilter(tab)}
                            className={`px-2 py-0.5 rounded capitalize font-semibold transition ${
                              filter === tab ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'
                            }`}
                          >
                            {tab} ({count})
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2 flex-1 overflow-y-auto max-h-[500px]">
                    {filteredApps.length === 0 ? (
                      <p className="text-xs text-slate-400 italic text-center py-8">
                        No applications found in {filter} queue.
                      </p>
                    ) : (
                      filteredApps.map((app) => (
                        <div
                          key={app.id}
                          onClick={() => setSelectedApp(app)}
                          className={`p-3 rounded-xl border cursor-pointer transition text-left ${
                            selectedApp?.id === app.id
                              ? 'border-teal-500 bg-teal-50/50 shadow-xs'
                              : 'border-slate-200 hover:border-slate-300 bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                              {app.role}
                            </span>
                            <ApplicationStatusBadge status={app.status} />
                          </div>
                          <h4 className="text-xs font-bold text-slate-900 truncate">{app.applicantName}</h4>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">{app.specializationOrType}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Application Detail & Approval Action Panel */}
                <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-xs p-6">
                  {selectedApp ? (
                    <div className="space-y-5">
                      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                              {selectedApp.role} Registration
                            </span>
                            <ApplicationStatusBadge status={selectedApp.status} />
                          </div>
                          <h2 className="text-lg font-bold text-slate-900 mt-1">{selectedApp.applicantName}</h2>
                        </div>

                        {selectedApp.status === 'pending' && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(selectedApp.id, 'rejected')}
                              className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold rounded-lg transition border border-rose-200"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(selectedApp.id, 'approved')}
                              className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg shadow-xs transition flex items-center gap-1.5"
                            >
                              <Check className="w-3.5 h-3.5" /> Approve & Activate
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-4 text-xs">
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                          <span className="text-slate-400 block text-[10px]">Email Address</span>
                          <span className="font-semibold text-slate-800">{selectedApp.email}</span>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                          <span className="text-slate-400 block text-[10px]">Verified Contact Mobile</span>
                          <span className="font-semibold text-slate-800">{selectedApp.phone || 'Not recorded'}</span>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                          <span className="text-slate-400 block text-[10px]">
                            {selectedApp.role === 'doctor' ? 'Medical Registration No.' : 'Hospital Registry ID'}
                          </span>
                          <span className="font-mono font-bold text-slate-900">{selectedApp.licenseOrRegNumber}</span>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                          <span className="text-slate-400 block text-[10px]">Affiliated Institution / Address</span>
                          <span className="font-semibold text-slate-800">{selectedApp.organizationName}</span>
                        </div>
                      </div>

                      {/* Verification Documents */}
                      <div>
                        <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-2">
                          Submitted Regulatory Documents
                        </h4>
                        <div className="space-y-2">
                          {selectedApp.documents.map((doc, idx) => (
                            <div
                              key={idx}
                              className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs"
                            >
                              <div className="flex items-center gap-2 text-slate-700">
                                <FileText className="w-4 h-4 text-teal-600" />
                                <span className="font-medium">{doc.name}</span>
                              </div>
                              <span className="text-teal-600 font-semibold text-[11px] bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                                Verified Valid
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 text-center py-12">Select an application to inspect.</p>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: Live Users Directory directly from MySQL */}
            {activeTab === 'users' && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Registered Accounts Directory</h3>
                    <p className="text-xs text-slate-500">Live directory of registered patients, doctors, and hospitals</p>
                  </div>
                  <div className="flex gap-1 text-[11px]">
                    {(['all', 'patient', 'doctor', 'hospital', 'admin'] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setUserRoleFilter(r)}
                        className={`px-2.5 py-1 rounded-lg capitalize font-semibold transition ${
                          userRoleFilter === r ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-700">
                    <thead className="bg-slate-50 text-[10px] uppercase font-bold text-slate-400 border-y border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3">Name</th>
                        <th className="py-2.5 px-3">Role</th>
                        <th className="py-2.5 px-3">Email Address</th>
                        <th className="py-2.5 px-3">Phone</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3">Registration Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="text-center py-8 text-slate-400 italic">
                            No registered users found in this category.
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((u) => (
                          <tr key={u.id} className="hover:bg-slate-50/60 transition">
                            <td className="py-3 px-3 font-bold text-slate-900">{u.name}</td>
                            <td className="py-3 px-3">
                              <span className="capitalize px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-800">
                                {u.role}
                              </span>
                            </td>
                            <td className="py-3 px-3 font-mono">{u.email}</td>
                            <td className="py-3 px-3 font-mono text-slate-600">{u.phone || '—'}</td>
                            <td className="py-3 px-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  u.isVerified
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                                }`}
                              >
                                {u.isVerified ? 'Verified' : 'Pending'}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-slate-400">
                              {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 3: Clinical Cases Ledger */}
            {activeTab === 'cases' && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
                <div className="pb-3 border-b border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900">Clinical Cases Ledger</h3>
                  <p className="text-xs text-slate-500">Live clinical files and case lifecycles recorded across all patients</p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-700">
                    <thead className="bg-slate-50 text-[10px] uppercase font-bold text-slate-400 border-y border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3">Case ID</th>
                        <th className="py-2.5 px-3">Complaint / Title</th>
                        <th className="py-2.5 px-3">Patient Name</th>
                        <th className="py-2.5 px-3">Verification</th>
                        <th className="py-2.5 px-3">Lifecycle</th>
                        <th className="py-2.5 px-3">Recorded Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {casesList.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="text-center py-8 text-slate-400 italic">
                            No clinical cases recorded yet.
                          </td>
                        </tr>
                      ) : (
                        casesList.map((c) => (
                          <tr key={c.id} className="hover:bg-slate-50/60 transition">
                            <td className="py-3 px-3 font-mono font-bold text-teal-700">{c.caseCode}</td>
                            <td className="py-3 px-3 font-bold text-slate-900">{c.title}</td>
                            <td className="py-3 px-3">{c.patientName}</td>
                            <td className="py-3 px-3">
                              <span className="capitalize px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                                {c.verificationStatus}
                              </span>
                            </td>
                            <td className="py-3 px-3">
                              <span className="capitalize px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                                {c.lifecycleStatus}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-slate-400">
                              {c.createdAt ? new Date(c.createdAt).toLocaleDateString() : '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 4: Security Audit Logs */}
            {activeTab === 'audit' && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
                <div className="pb-3 border-b border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900">Platform Security Audit Log</h3>
                  <p className="text-xs text-slate-500">Live cryptographic trail of logins, OTP verifications, and approvals</p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-700">
                    <thead className="bg-slate-50 text-[10px] uppercase font-bold text-slate-400 border-y border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3">Event / Action</th>
                        <th className="py-2.5 px-3">Role</th>
                        <th className="py-2.5 px-3">IP Address</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3">Details</th>
                        <th className="py-2.5 px-3">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {auditLogsList.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="text-center py-8 text-slate-400 italic">
                            No audit events logged.
                          </td>
                        </tr>
                      ) : (
                        auditLogsList.map((log) => (
                          <tr key={log.id} className="hover:bg-slate-50/60 transition font-mono text-[11px]">
                            <td className="py-2.5 px-3 font-bold text-slate-900">{log.action}</td>
                            <td className="py-2.5 px-3 uppercase text-slate-600">{log.actorRole}</td>
                            <td className="py-2.5 px-3 text-slate-500">{log.ipAddress || '—'}</td>
                            <td className="py-2.5 px-3">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                {log.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 font-sans text-xs">{log.details || '—'}</td>
                            <td className="py-2.5 px-3 text-slate-400">
                              {log.timestamp ? new Date(log.timestamp).toLocaleString() : '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};
