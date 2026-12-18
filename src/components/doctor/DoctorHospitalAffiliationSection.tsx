import React, { useState, useEffect } from 'react';
import {
  Building2, Search, Plus, CheckCircle2, Clock, X,
  History, ShieldCheck, MapPin, Phone, Mail, Award,
  AlertCircle, ChevronDown, RefreshCw, Send, Trash2, Calendar
} from 'lucide-react';
import { HospitalItem, DoctorAffiliationItem } from '../../types';
import { LoadingSpinner, InfoBox } from '../ui/Primitives';
import { getAuthToken } from '../../utils/authStorage';

interface DoctorHospitalAffiliationSectionProps {
  doctorName: string;
}

export const DoctorHospitalAffiliationSection: React.FC<DoctorHospitalAffiliationSectionProps> = ({
  doctorName,
}) => {
  const [activeTab, setActiveTab] = useState<'associated' | 'pending' | 'history'>('associated');
  const [hospitals, setHospitals] = useState<HospitalItem[]>([]);
  const [activeAffiliations, setActiveAffiliations] = useState<DoctorAffiliationItem[]>([]);
  const [pendingAffiliations, setPendingAffiliations] = useState<DoctorAffiliationItem[]>([]);
  const [historyAffiliations, setHistoryAffiliations] = useState<DoctorAffiliationItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Application form state
  const [selectedHospitalId, setSelectedHospitalId] = useState<string>('');
  const [applicationNotes, setApplicationNotes] = useState<string>('');
  const [hospitalSearchTerm, setHospitalSearchTerm] = useState<string>('');
  const [isDropdownOpen, setIsDropdownOpen] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // Feedback messages
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Fetch all registered hospitals and doctor affiliations
  const loadData = async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const token = getAuthToken();
      if (!token) return;

      const [hospRes, affRes] = await Promise.all([
        fetch('/api/hospitals', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/affiliations/doctor', { headers: { Authorization: `Bearer ${token}` } }),
      ]);

      if (hospRes.ok) {
        const hospData = await hospRes.json();
        setHospitals(hospData.hospitals || []);
      }

      if (affRes.ok) {
        const affData = await affRes.json();
        setActiveAffiliations(affData.active || []);
        setPendingAffiliations(affData.pending || []);
        setHistoryAffiliations(affData.history || []);
      }
    } catch (err: any) {
      setErrorMsg('Unable to load hospital affiliation data.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedHospitalId) {
      setErrorMsg('Please select a registered hospital from the dropdown.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const token = getAuthToken();
      const res = await fetch('/api/affiliations/apply', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          hospital_id: selectedHospitalId,
          notes: applicationNotes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit affiliation application.');
      }

      setSuccessMsg(data.message || 'Affiliation application submitted successfully.');
      setSelectedHospitalId('');
      setApplicationNotes('');
      setHospitalSearchTerm('');
      setIsDropdownOpen(false);
      setActiveTab('pending');
      await loadData();
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to apply.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancel = async (affiliationId: string) => {
    setCancellingId(affiliationId);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/affiliations/${affiliationId}/cancel`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to cancel application.');
      }

      setSuccessMsg(data.message || 'Application cancelled.');
      await loadData();
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to cancel.');
    } finally {
      setCancellingId(null);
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

  // Filter hospitals in dropdown
  const filteredHospitals = hospitals.filter((h) =>
    `${h.name} ${h.orgType} ${h.address} ${h.registrationNumber}`
      .toLowerCase()
      .includes(hospitalSearchTerm.toLowerCase())
  );

  const selectedHospital = hospitals.find((h) => h.id === selectedHospitalId);

  // Check if doctor is already associated or pending with the selected hospital
  const isAlreadyActive = activeAffiliations.some((a) => a.hospitalId === selectedHospitalId);
  const isAlreadyPending = pendingAffiliations.some((a) => a.hospitalId === selectedHospitalId);

  return (
    <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-teal-50 border border-teal-100 text-teal-600 flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Hospital Affiliations & Clinical Practice
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Apply to associate with accredited healthcare facilities, track active affiliations, and review practice history.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={isLoading}
          className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Messages */}
      {successMsg && <InfoBox variant="success">{successMsg}</InfoBox>}
      {errorMsg && <InfoBox variant="danger">{errorMsg}</InfoBox>}

      {/* SECTION 1: Apply to Associate with a Hospital */}
      <div className="bg-gradient-to-br from-teal-50/50 to-slate-50 p-5 rounded-2xl border border-teal-100/80 space-y-4">
        <div className="flex items-center gap-2 text-teal-800">
          <Plus className="w-4 h-4 text-teal-600" />
          <h3 className="text-xs font-bold uppercase tracking-wider">
            Apply to Associate with a Registered Hospital
          </h3>
        </div>

        <form onSubmit={handleApply} className="space-y-3">
          <div className="relative">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Select Registered Hospital
            </label>

            {/* Custom Searchable Dropdown */}
            <div className="relative">
              <div
                onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                className={`w-full px-3 py-2.5 bg-white border ${
                  selectedHospital ? 'border-teal-400 ring-1 ring-teal-400' : 'border-slate-300'
                } rounded-xl text-xs flex items-center justify-between cursor-pointer hover:border-teal-500 transition shadow-2xs`}
              >
                {selectedHospital ? (
                  <div className="flex items-center gap-2 truncate">
                    <Building2 className="w-4 h-4 text-teal-600 shrink-0" />
                    <span className="font-bold text-slate-900 truncate">
                      {selectedHospital.name}
                    </span>
                    <span className="text-[11px] text-slate-500 truncate">
                      • {selectedHospital.orgType} ({selectedHospital.address || 'Address registered'})
                    </span>
                  </div>
                ) : (
                  <span className="text-slate-400 flex items-center gap-2">
                    <Search className="w-4 h-4 text-slate-400" />
                    Search and choose from registered hospitals...
                  </span>
                )}
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 ml-2" />
              </div>

              {/* Dropdown Menu */}
              {isDropdownOpen && (
                <div className="absolute z-30 left-0 right-0 mt-1.5 bg-white rounded-2xl border border-slate-200 shadow-xl max-h-64 overflow-y-auto p-2 space-y-1 animate-in fade-in zoom-in-95 duration-150">
                  {/* Search Input inside Dropdown */}
                  <div className="p-1 sticky top-0 bg-white border-b border-slate-100 pb-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        autoFocus
                        placeholder="Search hospital name, city, or accreditation number..."
                        value={hospitalSearchTerm}
                        onChange={(e) => setHospitalSearchTerm(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                  </div>

                  {filteredHospitals.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400 italic">
                      No matching registered hospitals found.
                    </div>
                  ) : (
                    filteredHospitals.map((hosp) => {
                      const isSelected = hosp.id === selectedHospitalId;
                      const isActive = activeAffiliations.some((a) => a.hospitalId === hosp.id);
                      const isPending = pendingAffiliations.some((a) => a.hospitalId === hosp.id);

                      return (
                        <div
                          key={hosp.id}
                          onClick={() => {
                            setSelectedHospitalId(hosp.id);
                            setIsDropdownOpen(false);
                          }}
                          className={`p-2.5 rounded-xl text-xs cursor-pointer transition flex items-center justify-between ${
                            isSelected
                              ? 'bg-teal-50 text-teal-900 font-semibold'
                              : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <div className="space-y-0.5 truncate pr-2">
                            <div className="flex items-center gap-1.5">
                              <Building2 className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                              <span className="font-bold text-slate-900">{hosp.name}</span>
                              {hosp.registrationNumber && (
                                <span className="font-mono text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded border border-slate-200">
                                  {hosp.registrationNumber}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate flex items-center gap-1">
                              <span>{hosp.orgType}</span>
                              {hosp.address && <span>• {hosp.address}</span>}
                            </div>
                          </div>

                          <div className="shrink-0 flex items-center gap-1">
                            {isActive && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Associated
                              </span>
                            )}
                            {isPending && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                                Pending
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Warning if already active or pending */}
          {selectedHospital && isAlreadyActive && (
            <div className="p-2.5 bg-emerald-50 rounded-xl border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>You are already actively associated with <strong>{selectedHospital.name}</strong>.</span>
            </div>
          )}

          {selectedHospital && isAlreadyPending && (
            <div className="p-2.5 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600 shrink-0" />
              <span>An association request to <strong>{selectedHospital.name}</strong> is currently pending review.</span>
            </div>
          )}

          {/* Optional Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Clinical Statement / Department Notes (Optional)
            </label>
            <input
              type="text"
              value={applicationNotes}
              onChange={(e) => setApplicationNotes(e.target.value)}
              placeholder="e.g. Attending Consultant in Cardiology / Outpatient Clinic hours"
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-teal-500 shadow-2xs"
            />
          </div>

          {/* Submit Button */}
          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={isSubmitting || !selectedHospitalId || isAlreadyActive || isAlreadyPending}
              className={`px-5 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs ${
                !selectedHospitalId || isAlreadyActive || isAlreadyPending
                  ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  : 'bg-teal-600 hover:bg-teal-700 text-white cursor-pointer'
              }`}
            >
              {isSubmitting ? (
                <LoadingSpinner size="sm" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              Apply for Hospital Affiliation
            </button>
          </div>
        </form>
      </div>

      {/* SECTION 2: Doctor's Affiliations (Tabs) */}
      <div className="space-y-4">
        {/* Tab Controls */}
        <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
          <button
            type="button"
            onClick={() => setActiveTab('associated')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
              activeTab === 'associated'
                ? 'bg-teal-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            Associated Hospitals
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                activeTab === 'associated' ? 'bg-teal-700 text-white' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {activeAffiliations.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
              activeTab === 'pending'
                ? 'bg-teal-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Clock className="w-4 h-4" />
            Pending Applications
            {pendingAffiliations.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500 text-white">
                {pendingAffiliations.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
              activeTab === 'history'
                ? 'bg-teal-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <History className="w-4 h-4" />
            Affiliation History
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                activeTab === 'history' ? 'bg-teal-700 text-white' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {historyAffiliations.length}
            </span>
          </button>
        </div>

        {/* TAB 1: Associated Hospitals */}
        {activeTab === 'associated' && (
          <div className="space-y-3">
            {activeAffiliations.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-100 text-slate-400 text-xs italic">
                You are not currently actively associated with any registered hospital. Choose a hospital above and apply to associate.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeAffiliations.map((aff) => (
                  <div
                    key={aff.id}
                    className="p-5 rounded-2xl border border-slate-200 bg-white shadow-xs hover:border-teal-300 transition-all space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-100 text-teal-700 flex items-center justify-center shrink-0">
                          <Building2 className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-slate-900">{aff.hospitalName}</h4>
                          <span className="text-xs text-slate-500">{aff.orgType}</span>
                        </div>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1 shrink-0">
                        <ShieldCheck className="w-3 h-3" /> Active Staff
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 space-y-1.5 bg-slate-50 p-3 rounded-xl border border-slate-100">
                      {aff.registrationNumber && (
                        <div className="flex justify-between">
                          <span className="text-slate-400">Accreditation:</span>
                          <span className="font-mono font-bold text-slate-800">{aff.registrationNumber}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span className="text-slate-400">Associated Since:</span>
                        <span className="font-semibold text-slate-800 flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-slate-400" />
                          {formatDate(aff.startDate)}
                        </span>
                      </div>
                      {aff.address && (
                        <div className="flex justify-between">
                          <span className="text-slate-400">Address:</span>
                          <span className="font-medium text-slate-700 truncate max-w-[200px]">{aff.address}</span>
                        </div>
                      )}
                      {aff.email && (
                        <div className="flex justify-between items-center">
                          <span className="text-slate-400">Hospital Email:</span>
                          <span className="font-semibold text-teal-700 truncate max-w-[200px]">{aff.email}</span>
                        </div>
                      )}
                      {aff.phone && (
                        <div className="flex justify-between">
                          <span className="text-slate-400">Hospital Phone:</span>
                          <span className="font-medium text-slate-700">{aff.phone}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Pending Applications */}
        {activeTab === 'pending' && (
          <div className="space-y-3">
            {pendingAffiliations.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-100 text-slate-400 text-xs italic">
                No applications currently pending. When you apply to associate with a hospital, your application appears here until approved.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {pendingAffiliations.map((aff) => (
                  <div
                    key={aff.id}
                    className="p-5 rounded-2xl border-2 border-amber-200 bg-white shadow-xs space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                          <Building2 className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-slate-900">{aff.hospitalName}</h4>
                          <span className="text-xs text-amber-700 font-medium">{aff.orgType}</span>
                        </div>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1 shrink-0">
                        <Clock className="w-3 h-3" /> Under Review
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 space-y-1.5 bg-slate-50 p-3 rounded-xl border border-slate-100">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Application Date:</span>
                        <span className="font-semibold text-slate-800">{formatDate(aff.requestedAt)}</span>
                      </div>
                      {aff.notes && (
                        <div>
                          <span className="text-slate-400 block text-[11px]">Submitted Notes:</span>
                          <span className="italic text-slate-700">{aff.notes}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        disabled={cancellingId === aff.id}
                        onClick={() => handleCancel(aff.id)}
                        className="px-3 py-1.5 bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 border border-slate-200 hover:border-rose-200"
                      >
                        {cancellingId === aff.id ? (
                          <LoadingSpinner size="sm" />
                        ) : (
                          <X className="w-3.5 h-3.5" />
                        )}
                        Cancel Application
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Complete Affiliation History */}
        {activeTab === 'history' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">Practice & Hospital Tenure Timeline</span>
              <span className="text-xs text-slate-500 font-medium">{historyAffiliations.length} Historical Records</span>
            </div>

            {historyAffiliations.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs italic">
                No affiliation history logged yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-600">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px] font-bold tracking-wider">
                    <tr>
                      <th className="px-4 py-3">Hospital</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">From (Start Date)</th>
                      <th className="px-4 py-3">To (End Date)</th>
                      <th className="px-4 py-3">Duration / Timeline</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historyAffiliations.map((item) => {
                      const isCurrentlyActive = item.status === 'active';
                      const isRemoved = item.status === 'removed';
                      const isRejected = item.status === 'rejected';
                      const isPending = item.status === 'pending';

                      return (
                        <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="px-4 py-3 font-bold text-slate-900">{item.hospitalName}</td>
                          <td className="px-4 py-3">{item.orgType}</td>
                          <td className="px-4 py-3">
                            {isCurrentlyActive && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <ShieldCheck className="w-3 h-3" /> Active
                              </span>
                            )}
                            {isRemoved && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                <History className="w-3 h-3" /> Association Ended
                              </span>
                            )}
                            {isRejected && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                <X className="w-3 h-3" /> Declined
                              </span>
                            )}
                            {isPending && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                <Clock className="w-3 h-3" /> Under Review
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-800">
                            {item.startDate ? formatDate(item.startDate) : formatDate(item.requestedAt)}
                          </td>
                          <td className="px-4 py-3 font-medium">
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
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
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
      </div>
    </div>
  );
};
