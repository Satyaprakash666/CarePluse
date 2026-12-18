import React, { useState, useEffect } from 'react';
import {
  Users, UserCheck, Clock, History, Search, Check, X,
  Trash2, AlertTriangle, ShieldCheck, Stethoscope, Mail,
  Phone, Award, ArrowLeft, RefreshCw, Calendar, FileText
} from 'lucide-react';
import { User as UserType, HospitalAssociatedDoctor } from '../../types';
import { LoadingSpinner, InfoBox } from '../ui/Primitives';
import { getAuthToken } from '../../utils/authStorage';

interface ManageDoctorsViewProps {
  currentUser: UserType;
  onBack: () => void;
}

export const ManageDoctorsView: React.FC<ManageDoctorsViewProps> = ({
  currentUser,
  onBack,
}) => {
  const [activeTab, setActiveTab] = useState<'associated' | 'requested' | 'history'>('associated');
  const [associatedDoctors, setAssociatedDoctors] = useState<HospitalAssociatedDoctor[]>([]);
  const [requestedDoctors, setRequestedDoctors] = useState<HospitalAssociatedDoctor[]>([]);
  const [historyDoctors, setHistoryDoctors] = useState<HospitalAssociatedDoctor[]>([]);
  const [totalAssociated, setTotalAssociated] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Confirmation modal state for doctor removal
  const [doctorToRemove, setDoctorToRemove] = useState<HospitalAssociatedDoctor | null>(null);
  const [isRemoving, setIsRemoving] = useState<boolean>(false);

  // Action status state
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const fetchAffiliations = async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const token = getAuthToken();
      if (!token) return;

      const res = await fetch('/api/affiliations/hospital', {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to fetch doctor affiliations.');
      }

      const data = await res.json();
      setAssociatedDoctors(data.associated || []);
      setRequestedDoctors(data.requested || []);
      setHistoryDoctors(data.history || []);
      setTotalAssociated(data.totalAssociated || (data.associated ? data.associated.length : 0));
    } catch (err: any) {
      setErrorMsg(err.message || 'Error loading doctor affiliations.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAffiliations();
  }, []);

  const handleRespond = async (affiliationId: string, action: 'approve' | 'reject') => {
    setActionLoadingId(affiliationId);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/affiliations/${affiliationId}/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Failed to ${action} doctor request.`);
      }

      setSuccessMsg(data.message || `Request ${action}d successfully.`);
      await fetchAffiliations();
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err: any) {
      setErrorMsg(err.message || 'Action failed.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleConfirmRemove = async () => {
    if (!doctorToRemove) return;
    setIsRemoving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/affiliations/${doctorToRemove.id}/remove`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to remove associated doctor.');
      }

      setSuccessMsg(data.message || `Dr. ${doctorToRemove.doctorName} has been removed.`);
      setDoctorToRemove(null);
      await fetchAffiliations();
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error removing doctor.');
    } finally {
      setIsRemoving(false);
    }
  };

  const formatDate = (isoString?: string | null) => {
    if (!isoString) return 'N/A';
    try {
      return new Date(isoString).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return isoString;
    }
  };

  // Filter doctors by search query
  const filteredAssociated = associatedDoctors.filter((doc) =>
    `${doc.doctorName} ${doc.specialization} ${doc.licenseNumber}`.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredRequested = requestedDoctors.filter((doc) =>
    `${doc.doctorName} ${doc.specialization} ${doc.licenseNumber}`.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredHistory = historyDoctors.filter((doc) =>
    `${doc.doctorName} ${doc.specialization} ${doc.licenseNumber}`.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex-1 overflow-y-auto p-6 md:p-8 bg-slate-50 space-y-6">
      {/* Top Navigation & Header */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onBack}
            className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl transition flex items-center justify-center shrink-0"
            title="Back to Hospital Overview"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl md:text-2xl font-bold text-slate-900">
                Manage Associated Doctors
              </h1>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-teal-50 text-teal-700 border border-teal-200">
                <Users className="w-3.5 h-3.5" />
                {totalAssociated} Total {totalAssociated === 1 ? 'Doctor' : 'Doctors'} Associated
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Review doctor affiliation applications, manage active medical staff, and inspect clinical history.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={fetchAffiliations}
          disabled={isLoading}
          className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 shrink-0 self-start md:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Messages */}
      {successMsg && <InfoBox variant="success">{successMsg}</InfoBox>}
      {errorMsg && <InfoBox variant="danger">{errorMsg}</InfoBox>}

      {/* Tabs and Search Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-2 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
        {/* 3 Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('associated')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
              activeTab === 'associated'
                ? 'bg-teal-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <UserCheck className="w-4 h-4" />
            Already Associated Doctors
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                activeTab === 'associated' ? 'bg-teal-700 text-white' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {associatedDoctors.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('requested')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
              activeTab === 'requested'
                ? 'bg-teal-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Clock className="w-4 h-4" />
            Requested
            {requestedDoctors.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500 text-white animate-pulse">
                {requestedDoctors.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
              activeTab === 'history'
                ? 'bg-teal-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <History className="w-4 h-4" />
            Association History
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                activeTab === 'history' ? 'bg-teal-700 text-white' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {historyDoctors.length}
            </span>
          </button>
        </div>

        {/* Search Bar */}
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search doctors..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>
      </div>

      {/* Loading Indicator */}
      {isLoading ? (
        <div className="p-12 text-center bg-white rounded-3xl border border-slate-200 flex flex-col items-center justify-center">
          <LoadingSpinner size="lg" />
          <span className="text-xs text-slate-500 mt-3">Loading associated doctors...</span>
        </div>
      ) : (
        <>
          {/* TAB 1: Already Associated Doctors */}
          {activeTab === 'associated' && (
            <div className="space-y-4">
              {filteredAssociated.length === 0 ? (
                <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                    <Users className="w-7 h-7" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-700">No Associated Doctors Found</h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {searchQuery
                      ? 'No associated doctors match your search query.'
                      : 'There are currently no doctors associated with this hospital. Doctors can apply to associate from their profile page.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredAssociated.map((doc) => (
                    <div
                      key={doc.id}
                      className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs hover:border-teal-300 transition-all flex flex-col justify-between space-y-4 group"
                    >
                      <div>
                        {/* Header with Avatar and Status */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-2xl bg-teal-50 border border-teal-100 text-teal-700 flex items-center justify-center font-bold text-sm shrink-0">
                              {doc.doctorName
                                .replace('Dr.', '')
                                .trim()
                                .split(' ')
                                .map((n) => n[0])
                                .slice(0, 2)
                                .join('')
                                .toUpperCase()}
                            </div>
                            <div>
                              <h3 className="text-sm font-bold text-slate-900 group-hover:text-teal-700 transition-colors">
                                {doc.doctorName}
                              </h3>
                              <span className="text-xs font-semibold text-teal-700">
                                {doc.specialization}
                              </span>
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0 flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3" /> Active Staff
                          </span>
                        </div>

                        {/* Regulatory & Contact Details */}
                        <div className="mt-4 space-y-2 text-xs text-slate-600 bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <div className="flex justify-between items-center">
                            <span className="text-slate-400">Medical License:</span>
                            <span className="font-mono font-bold text-slate-800 bg-white px-2 py-0.5 rounded border border-slate-200 text-[11px]">
                              {doc.licenseNumber}
                            </span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="text-slate-400">Experience:</span>
                            <span className="font-semibold text-slate-800">
                              {doc.experienceYears} {doc.experienceYears === 1 ? 'Year' : 'Years'}
                            </span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="text-slate-400">Associated Since:</span>
                            <span className="font-semibold text-slate-800 flex items-center gap-1">
                              <Calendar className="w-3 h-3 text-slate-400" />
                              {formatDate(doc.startDate)}
                            </span>
                          </div>
                          {doc.phone && (
                            <div className="flex justify-between items-center pt-1 border-t border-slate-200/60">
                              <span className="text-slate-400">Phone:</span>
                              <span className="font-medium text-slate-700">{doc.phone}</span>
                            </div>
                          )}
                          {doc.email && (
                            <div className="flex justify-between items-center">
                              <span className="text-slate-400">Email:</span>
                              <span className="font-medium text-slate-700 truncate max-w-[150px]">{doc.email}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Remove Doctor Action */}
                      <div className="pt-2 border-t border-slate-100 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setDoctorToRemove(doc)}
                          className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 w-full justify-center border border-rose-200"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove Doctor
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Requested (Pending Association Requests) */}
          {activeTab === 'requested' && (
            <div className="space-y-4">
              {filteredRequested.length === 0 ? (
                <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                    <Clock className="w-7 h-7" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-700">No Pending Requests</h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    There are no doctors currently waiting for association approval. When doctors apply to associate with your facility, their requests will appear here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredRequested.map((req) => (
                    <div
                      key={req.id}
                      className="bg-white rounded-3xl p-5 border-2 border-amber-300 shadow-sm flex flex-col justify-between space-y-4"
                    >
                      <div className="space-y-3">
                        {/* Header */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center font-bold text-sm shrink-0">
                              <Stethoscope className="w-6 h-6" />
                            </div>
                            <div>
                              <h3 className="text-sm font-bold text-slate-900">{req.doctorName}</h3>
                              <span className="text-xs font-semibold text-amber-700">
                                {req.specialization} Specialist
                              </span>
                            </div>
                          </div>
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 shrink-0 flex items-center gap-1">
                            <Clock className="w-3 h-3" /> Pending Review
                          </span>
                        </div>

                        {/* Doctor Credential Details */}
                        <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-2xl border border-slate-100">
                          <div>
                            <span className="text-slate-400 block text-[11px]">Medical Council ID:</span>
                            <span className="font-mono font-bold text-slate-900">{req.licenseNumber}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 block text-[11px]">Experience:</span>
                            <span className="font-bold text-slate-900">{req.experienceYears} Years</span>
                          </div>
                          <div>
                            <span className="text-slate-400 block text-[11px]">Contact Phone:</span>
                            <span className="font-medium text-slate-700">{req.phone || 'N/A'}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 block text-[11px]">Requested On:</span>
                            <span className="font-medium text-slate-700">{formatDate(req.requestedAt)}</span>
                          </div>
                          {req.email && (
                            <div className="col-span-2 pt-1 border-t border-slate-200/60">
                              <span className="text-slate-400 block text-[11px]">Email Address:</span>
                              <span className="font-semibold text-teal-700">{req.email}</span>
                            </div>
                          )}
                        </div>

                        {/* Doctor's Notes */}
                        {req.notes && (
                          <div className="bg-amber-50/50 p-3 rounded-xl border border-amber-100 text-xs text-amber-900">
                            <span className="font-semibold block mb-0.5">Doctor's Statement:</span>
                            <p className="italic">{req.notes}</p>
                          </div>
                        )}
                      </div>

                      {/* Action Buttons: Approve / Reject */}
                      <div className="pt-3 border-t border-slate-100 flex items-center gap-2.5">
                        <button
                          type="button"
                          disabled={actionLoadingId === req.id}
                          onClick={() => handleRespond(req.id, 'reject')}
                          className="flex-1 py-2.5 bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-700 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 border border-slate-200 hover:border-rose-200"
                        >
                          <X className="w-4 h-4" />
                          Decline Request
                        </button>
                        <button
                          type="button"
                          disabled={actionLoadingId === req.id}
                          onClick={() => handleRespond(req.id, 'approve')}
                          className="flex-1 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold shadow-xs transition flex items-center justify-center gap-1.5"
                        >
                          {actionLoadingId === req.id ? (
                            <LoadingSpinner size="sm" />
                          ) : (
                            <Check className="w-4 h-4" />
                          )}
                          Approve Affiliation
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Association History */}
          {activeTab === 'history' && (
            <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Physician Association Log</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Historical record showing when doctors were affiliated with this hospital.
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-500">
                  {filteredHistory.length} Total Records
                </span>
              </div>

              {filteredHistory.length === 0 ? (
                <div className="p-12 text-center text-slate-400 text-xs italic">
                  No association history logged yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-600">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px] font-bold tracking-wider">
                      <tr>
                        <th className="px-5 py-3">Doctor</th>
                        <th className="px-5 py-3">Specialization</th>
                        <th className="px-5 py-3">License Number</th>
                        <th className="px-5 py-3">Status</th>
                        <th className="px-5 py-3">From (Start Date)</th>
                        <th className="px-5 py-3">To (End Date)</th>
                        <th className="px-5 py-3">Duration / Timeline</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredHistory.map((item) => {
                        const isCurrentlyActive = item.status === 'active';
                        const isRemoved = item.status === 'removed';
                        const isRejected = item.status === 'rejected';
                        const isPending = item.status === 'pending';

                        return (
                          <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="px-5 py-3.5 font-bold text-slate-900">
                              {item.doctorName}
                            </td>
                            <td className="px-5 py-3.5">{item.specialization}</td>
                            <td className="px-5 py-3.5 font-mono text-slate-700">
                              {item.licenseNumber}
                            </td>
                            <td className="px-5 py-3.5">
                              {isCurrentlyActive && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <ShieldCheck className="w-3 h-3" /> Active
                                </span>
                              )}
                              {isRemoved && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                  <History className="w-3 h-3" /> Removed
                                </span>
                              )}
                              {isRejected && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                  <X className="w-3 h-3" /> Rejected
                                </span>
                              )}
                              {isPending && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  <Clock className="w-3 h-3" /> Pending
                                </span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 font-medium text-slate-800">
                              {item.startDate ? formatDate(item.startDate) : formatDate(item.requestedAt)}
                            </td>
                            <td className="px-5 py-3.5 font-medium">
                              {isCurrentlyActive ? (
                                <span className="text-emerald-700 font-bold">Present (Active)</span>
                              ) : item.endDate ? (
                                <span className="text-slate-800">{formatDate(item.endDate)}</span>
                              ) : isRejected ? (
                                <span className="text-slate-400">Application Declined</span>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 text-slate-500 font-mono text-[11px]">
                              {item.startDate ? (
                                `${formatDate(item.startDate)} → ${item.endDate ? formatDate(item.endDate) : 'Present'}`
                              ) : (
                                `Applied ${formatDate(item.requestedAt)}`
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* CONFIRMATION POPUP MODAL FOR DOCTOR REMOVAL */}
      {doctorToRemove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 p-6 space-y-5 animate-in zoom-in-95 duration-200">
            {/* Warning Icon and Title */}
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Confirm Doctor Removal
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Revoke hospital association
                </p>
              </div>
            </div>

            {/* Warning Content */}
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2 text-xs text-slate-700">
              <p>
                Are you sure you want to remove{' '}
                <strong className="text-slate-900">{doctorToRemove.doctorName}</strong> from{' '}
                <strong className="text-slate-900">{currentUser.name}</strong>?
              </p>
              <p className="text-slate-500 text-[11px] leading-relaxed">
                This will end their active medical staff privileges at your hospital. The start date ({formatDate(doctorToRemove.startDate)}) and removal date (today) will be permanently preserved in your hospital's association history.
              </p>
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isRemoving}
                onClick={() => setDoctorToRemove(null)}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRemoving}
                onClick={handleConfirmRemove}
                className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold shadow-xs transition flex items-center gap-1.5"
              >
                {isRemoving ? <LoadingSpinner size="sm" /> : <Trash2 className="w-4 h-4" />}
                Confirm & Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
