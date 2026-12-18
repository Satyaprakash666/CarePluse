import React, { useState, useEffect } from 'react';
import {
  User, Heart, ShieldAlert, Activity, FileText, Phone, Mail,
  Calendar, Edit3, X, Plus, Save, Lock, Stethoscope, Building2,
  UserX, ArrowRight, ShieldCheck
} from 'lucide-react';
import { User as UserType, Case } from '../../types';
import { Avatar } from '../ui/Avatar';
import { LoadingSpinner, InfoBox } from '../ui/Primitives';
import { getAuthToken } from '../../utils/authStorage';

interface PatientProfilePageProps {
  currentUser: UserType;
  cases: Case[];
  activeCase?: Case | null;
  patientProfile?: any;
  onOpenPatientCases?: () => void;
  onOpenDoctorDashboard?: () => void;
  onRequestAccess?: () => void;
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

export const PatientProfilePage: React.FC<PatientProfilePageProps> = ({
  currentUser,
  cases,
  activeCase,
  patientProfile,
  onOpenPatientCases,
  onOpenDoctorDashboard,
  onRequestAccess,
}) => {
  // Determine if viewing an authorized external patient (Doctor or Hospital) or self (Patient)
  const isDoctorOrHospital = currentUser.role === 'doctor' || currentUser.role === 'hospital';
  const hasCaseOpen = currentUser.role === 'doctor'
    ? Boolean(patientProfile || activeCase)
    : Boolean(activeCase);

  // Profile data states
  const [profileData, setProfileData] = useState<{
    name: string;
    email: string;
    phone: string;
    dob: string;
    bloodGroup: string;
    allergies: string[];
    ongoingConditions: string[];
    vitals: {
      bloodPressure?: string;
      height?: string;
      weight?: string;
      bmi?: string;
    };
  }>({
    name: '',
    email: '',
    phone: '',
    dob: '',
    bloodGroup: '',
    allergies: [],
    ongoingConditions: [],
    vitals: {},
  });

  const [isLoading, setIsLoading] = useState(currentUser.role === 'patient');
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Edit form states (Patient only)
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editDob, setEditDob] = useState('');
  const [editBloodGroup, setEditBloodGroup] = useState('');
  const [editBloodPressure, setEditBloodPressure] = useState('');
  const [editHeight, setEditHeight] = useState('');
  const [editWeight, setEditWeight] = useState('');
  const [editAllergies, setEditAllergies] = useState<string[]>([]);
  const [newAllergyInput, setNewAllergyInput] = useState('');
  const [editConditions, setEditConditions] = useState<string[]>([]);
  const [newConditionInput, setNewConditionInput] = useState('');

  // Populate or fetch profile
  useEffect(() => {
    // Case 1: Doctor or Hospital viewing an authorized patient case
    if (isDoctorOrHospital) {
      if (!hasCaseOpen) {
        setIsLoading(false);
        return;
      }

      // Patient profile information extracted strictly from patient consent/session or active case
      let allergiesArr: string[] = [];
      if (Array.isArray(patientProfile?.allergies)) {
        allergiesArr = patientProfile.allergies;
      } else if (typeof patientProfile?.allergies === 'string') {
        try { allergiesArr = JSON.parse(patientProfile.allergies); } catch { allergiesArr = []; }
      }

      let conditionsArr: string[] = [];
      if (Array.isArray(patientProfile?.ongoingConditions)) {
        conditionsArr = patientProfile.ongoingConditions;
      } else if (typeof patientProfile?.ongoingConditions === 'string') {
        try { conditionsArr = JSON.parse(patientProfile.ongoingConditions); } catch { conditionsArr = []; }
      }

      const patientName = patientProfile?.name || patientProfile?.patientName || activeCase?.patientName || 'Patient';
      const patientPhone = patientProfile?.maskedMobile || patientProfile?.phone || activeCase?.patientMobile || '';
      const patientEmail = patientProfile?.email || 'Confidential (ABHA ID Protected)';

      setProfileData({
        name: patientName,
        email: patientEmail,
        phone: patientPhone,
        dob: patientProfile?.dob || '',
        bloodGroup: patientProfile?.bloodGroup || '',
        allergies: allergiesArr,
        ongoingConditions: conditionsArr,
        vitals: patientProfile?.vitals || {},
      });
      setIsLoading(false);
      return;
    }

    // Case 2: Patient viewing and editing their own profile
    const loadPatientProfile = async () => {
      setIsLoading(true);
      setErrorMessage('');
      try {
        const token = getAuthToken();
        if (!token) return;

        const res = await fetch('/api/auth/profile', {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (!res.ok) {
          throw new Error('Failed to load profile.');
        }

        const data = await res.json();
        const p = data.profile || {};
        setProfileData({
          name: p.name || currentUser.name,
          email: p.email || currentUser.email,
          phone: p.phone || currentUser.phone || '',
          dob: p.dob || '',
          bloodGroup: p.bloodGroup || '',
          allergies: Array.isArray(p.allergies) ? p.allergies : [],
          ongoingConditions: Array.isArray(p.ongoingConditions) ? p.ongoingConditions : [],
          vitals: p.vitals || {},
        });
      } catch (err: any) {
        setErrorMessage('Unable to retrieve medical profile. Showing local data.');
      } finally {
        setIsLoading(false);
      }
    };

    loadPatientProfile();
  }, [currentUser, isDoctorOrHospital, hasCaseOpen, patientProfile, activeCase]);

  // Open edit modal / form with current values (patient only)
  const handleStartEdit = () => {
    setEditName(profileData.name);
    setEditPhone(profileData.phone);
    setEditDob(profileData.dob);
    setEditBloodGroup(profileData.bloodGroup);
    setEditBloodPressure(profileData.vitals.bloodPressure || '');
    setEditHeight(profileData.vitals.height || '');
    setEditWeight(profileData.vitals.weight || '');
    setEditAllergies([...profileData.allergies]);
    setEditConditions([...profileData.ongoingConditions]);
    setIsEditing(true);
    setSuccessMessage('');
    setErrorMessage('');
  };

  const handleAddAllergy = () => {
    const val = newAllergyInput.trim();
    if (val && !editAllergies.includes(val)) {
      setEditAllergies([...editAllergies, val]);
      setNewAllergyInput('');
    }
  };

  const handleRemoveAllergy = (idx: number) => {
    setEditAllergies(editAllergies.filter((_, i) => i !== idx));
  };

  const handleAddCondition = () => {
    const val = newConditionInput.trim();
    if (val && !editConditions.includes(val)) {
      setEditConditions([...editConditions, val]);
      setNewConditionInput('');
    }
  };

  const handleRemoveCondition = (idx: number) => {
    setEditConditions(editConditions.filter((_, i) => i !== idx));
  };

  const calculateBmi = (hStr: string, wStr: string): string => {
    const h = parseFloat(hStr);
    const w = parseFloat(wStr);
    if (!h || !w || h <= 0 || w <= 0) return '';
    const heightInMeters = h / 100;
    const bmiVal = (w / (heightInMeters * heightInMeters)).toFixed(1);
    let category = 'Normal';
    const num = parseFloat(bmiVal);
    if (num < 18.5) category = 'Underweight';
    else if (num >= 25 && num < 30) category = 'Overweight';
    else if (num >= 30) category = 'Obese';
    return `${bmiVal} (${category})`;
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setErrorMessage('');
    setSuccessMessage('');

    const token = getAuthToken();
    const calculatedBmi = calculateBmi(editHeight, editWeight);

    const updatedVitals = {
      bloodPressure: editBloodPressure.trim() || undefined,
      height: editHeight.trim() || undefined,
      weight: editWeight.trim() || undefined,
      bmi: calculatedBmi || undefined,
    };

    const payload = {
      name: editName.trim() || currentUser.name,
      phone: editPhone.trim(),
      dob: editDob,
      bloodGroup: editBloodGroup,
      allergies: editAllergies,
      ongoingConditions: editConditions,
      vitals: updatedVitals,
    };

    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to update profile.');
      }

      setProfileData({
        name: payload.name,
        email: profileData.email,
        phone: payload.phone,
        dob: payload.dob,
        bloodGroup: payload.bloodGroup,
        allergies: payload.allergies,
        ongoingConditions: payload.ongoingConditions,
        vitals: updatedVitals,
      });

      setIsEditing(false);
      setSuccessMessage('Medical baseline profile updated successfully.');
      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err: any) {
      setErrorMessage(err.message || 'Error saving profile.');
    } finally {
      setIsSaving(false);
    }
  };

  // State A: Loading
  if (isLoading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-12 bg-slate-50">
        <LoadingSpinner size="lg" />
        <span className="text-xs text-slate-500 mt-3">Loading patient medical baseline profile...</span>
      </div>
    );
  }

  // State B: Doctor or Hospital viewing Patient Profile, but NO user case is open!
  // Requirement: if a user case is not open then that page should not show the doc or hospital details
  if (isDoctorOrHospital && !hasCaseOpen) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-slate-50 text-center">
        <div className="max-w-md w-full bg-white rounded-3xl p-8 border border-slate-200 shadow-sm text-center">
          <div className="w-16 h-16 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-amber-200 shadow-xs">
            <UserX size={30} />
          </div>
          <h2 className="text-lg font-bold text-slate-800 mb-1">
            No Patient Case Open
          </h2>
          <p className="text-xs text-slate-500 mb-6 leading-relaxed">
            {currentUser.role === 'doctor'
              ? 'Patient profiles and baseline records are protected under clinical consent. Please select an authorized patient case from the sidebar or verify access on the Clinical Dashboard.'
              : 'No patient case is currently open. Select a patient case from the sidebar or open the Patient Cases module to inspect the patient medical profile.'}
          </p>

          <div className="flex flex-col sm:flex-row gap-2.5">
            {currentUser.role === 'doctor' ? (
              <>
                {onOpenDoctorDashboard && (
                  <button
                    type="button"
                    onClick={onOpenDoctorDashboard}
                    className="flex-1 py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold shadow-xs transition flex items-center justify-center gap-1.5"
                  >
                    <Stethoscope size={14} /> Open Doctor Dashboard
                  </button>
                )}
                {onRequestAccess && (
                  <button
                    type="button"
                    onClick={onRequestAccess}
                    className="flex-1 py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5"
                  >
                    <ShieldCheck size={14} /> Request Case Access
                  </button>
                )}
              </>
            ) : (
              <>
                {onOpenPatientCases && (
                  <button
                    type="button"
                    onClick={onOpenPatientCases}
                    className="flex-1 py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold shadow-xs transition flex items-center justify-center gap-1.5"
                  >
                    <FileText size={14} /> Open Patient Cases
                  </button>
                )}
                {onRequestAccess && (
                  <button
                    type="button"
                    onClick={onRequestAccess}
                    className="flex-1 py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5"
                  >
                    <ShieldCheck size={14} /> Request Access (OTP)
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  const computedBmi = profileData.vitals.bmi || calculateBmi(profileData.vitals.height || '', profileData.vitals.weight || '');

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-slate-50 space-y-6">
      {/* Doctor Authorized View Banner */}
      {currentUser.role === 'doctor' && (
        <div className="bg-teal-50 border border-teal-200 rounded-2xl p-4 flex items-center justify-between text-xs text-teal-800">
          <div className="flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-teal-600" />
            <span>
              Viewing authorized patient medical baseline for Case <strong>#{activeCase?.caseCode || 'Active'}</strong> under <strong>Clinical Consent</strong>.
            </span>
          </div>
          <span className="bg-teal-100 text-teal-800 px-2 py-0.5 rounded-md font-semibold text-[10px]">
            Consent Verified
          </span>
        </div>
      )}

      {/* Hospital Authorized View Banner */}
      {currentUser.role === 'hospital' && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 flex items-center justify-between text-xs text-indigo-800">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-indigo-600" />
            <span>
              Viewing patient baseline records for Case <strong>#{activeCase?.caseCode || 'Active'}</strong> ({activeCase?.title || 'Patient Case'}).
            </span>
          </div>
          <span className="bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-md font-semibold text-[10px]">
            Hospital Provider View
          </span>
        </div>
      )}

      {/* Notifications */}
      {successMessage && <InfoBox variant="success">{successMessage}</InfoBox>}
      {errorMessage && <InfoBox variant="danger">{errorMessage}</InfoBox>}

      {/* Profile Header */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Avatar name={profileData.name} role="patient" size="lg" />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900">{profileData.name}</h1>
              {profileData.bloodGroup && (
                <span className="px-2 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold rounded-md">
                  {profileData.bloodGroup}
                </span>
              )}
              {activeCase && (
                <span className="px-2 py-0.5 bg-teal-50 text-teal-700 border border-teal-200 text-[11px] font-mono font-bold rounded-md">
                  #{activeCase.caseCode}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              CarePluse Patient Health Identifier (ABHA Compliant)
            </p>
            <div className="flex flex-wrap items-center gap-4 mt-2 text-xs text-slate-600">
              <span className="flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-400" /> {profileData.email || 'No email registered'}
              </span>
              <span className="flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-slate-400" /> {profileData.phone || 'No phone registered'}
              </span>
              {profileData.dob && (
                <span className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" /> DOB: {profileData.dob}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Action Button: Edit (ONLY available for patient self-view) */}
        {!isDoctorOrHospital && currentUser.role === 'patient' && (
          <button
            type="button"
            onClick={handleStartEdit}
            className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold shadow-xs transition flex items-center justify-center gap-1.5 shrink-0 self-start sm:self-auto"
          >
            <Edit3 className="w-3.5 h-3.5" /> Edit Profile
          </button>
        )}
      </div>

      {/* Edit Form Card (Only visible when patient is editing their own baseline) */}
      {isEditing && !isDoctorOrHospital && (
        <form onSubmit={handleSaveProfile} className="bg-white rounded-2xl border-2 border-teal-500 shadow-md p-6 space-y-6">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Edit Clinical Baseline Profile</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Update your physiological baseline, drug allergies, and chronic health history.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="text-slate-400 hover:text-slate-600 text-xs flex items-center gap-1"
            >
              <X className="w-4 h-4" /> Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-teal-500 outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Mobile Phone (10 Digits)</label>
              <input
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="7667163466"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-teal-500 outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Date of Birth</label>
              <input
                type="date"
                value={editDob}
                onChange={(e) => setEditDob(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-teal-500 outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Blood Group</label>
              <select
                value={editBloodGroup}
                onChange={(e) => setEditBloodGroup(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-teal-500 outline-none bg-white"
              >
                <option value="">Select Blood Group</option>
                {BLOOD_GROUPS.map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Resting Blood Pressure</label>
              <input
                type="text"
                value={editBloodPressure}
                onChange={(e) => setEditBloodPressure(e.target.value)}
                placeholder="e.g. 120/80 mmHg"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-teal-500 outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Height (cm) & Weight (kg)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  placeholder="Height cm"
                  value={editHeight}
                  onChange={(e) => setEditHeight(e.target.value)}
                  className="w-1/2 px-2.5 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-teal-500 outline-none"
                />
                <input
                  type="number"
                  placeholder="Weight kg"
                  value={editWeight}
                  onChange={(e) => setEditWeight(e.target.value)}
                  className="w-1/2 px-2.5 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <label className="block font-semibold text-xs text-slate-700">
              Drug Allergies (Safeguards against contraindicated prescriptions)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={newAllergyInput}
                onChange={(e) => setNewAllergyInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddAllergy();
                  }
                }}
                placeholder="e.g. Penicillin, Sulfa drugs, Aspirin (press Enter or Add)"
                className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-teal-500 outline-none"
              />
              <button
                type="button"
                onClick={handleAddAllergy}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {editAllergies.length === 0 ? (
                <span className="text-slate-400 text-xs italic">No allergies added yet.</span>
              ) : (
                editAllergies.map((alg, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-xs font-medium"
                  >
                    {alg}
                    <button
                      type="button"
                      onClick={() => handleRemoveAllergy(idx)}
                      className="hover:text-rose-900"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))
              )}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <label className="block font-semibold text-xs text-slate-700">
              Ongoing Chronic Conditions
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={newConditionInput}
                onChange={(e) => setNewConditionInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCondition();
                  }
                }}
                placeholder="e.g. Hypertension, Type 2 Diabetes, Asthma (press Enter or Add)"
                className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-teal-500 outline-none"
              />
              <button
                type="button"
                onClick={handleAddCondition}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {editConditions.length === 0 ? (
                <span className="text-slate-400 text-xs italic">No ongoing conditions added yet.</span>
              ) : (
                editConditions.map((cond, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg text-xs font-medium"
                  >
                    {cond}
                    <button
                      type="button"
                      onClick={() => handleRemoveCondition(idx)}
                      className="hover:text-blue-900"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-xl shadow-xs transition flex items-center gap-1.5"
            >
              {isSaving ? <LoadingSpinner size="sm" /> : <Save className="w-4 h-4" />}
              Save Medical Baseline
            </button>
          </div>
        </form>
      )}

      {/* Health Profile Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Clinical Baseline */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-3 text-teal-700">
              <Activity className="w-4 h-4" />
              <h3 className="text-xs font-bold uppercase tracking-wider">Clinical Baseline</h3>
            </div>
            <div className="space-y-2.5 text-xs text-slate-700">
              <div className="flex justify-between border-b border-slate-100 pb-1.5">
                <span className="text-slate-400">Blood Group</span>
                {profileData.bloodGroup ? (
                  <span className="font-bold text-slate-900">{profileData.bloodGroup}</span>
                ) : (
                  <span className="text-slate-400 italic">Not specified</span>
                )}
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-1.5">
                <span className="text-slate-400">Resting Blood Pressure</span>
                {profileData.vitals.bloodPressure ? (
                  <span className="font-semibold text-slate-900">{profileData.vitals.bloodPressure}</span>
                ) : (
                  <span className="text-slate-400 italic">Not recorded</span>
                )}
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-1.5">
                <span className="text-slate-400">Height / Weight</span>
                {profileData.vitals.height || profileData.vitals.weight ? (
                  <span className="font-semibold text-slate-900">
                    {profileData.vitals.height ? `${profileData.vitals.height} cm` : '—'} /{' '}
                    {profileData.vitals.weight ? `${profileData.vitals.weight} kg` : '—'}
                  </span>
                ) : (
                  <span className="text-slate-400 italic">Not recorded</span>
                )}
              </div>
              <div className="flex justify-between pb-1">
                <span className="text-slate-400">BMI</span>
                {computedBmi ? (
                  <span className="font-semibold text-teal-700">{computedBmi}</span>
                ) : (
                  <span className="text-slate-400 italic">Not calculated</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Drug Allergies Alert */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-3 text-rose-700">
              <ShieldAlert className="w-4 h-4" />
              <h3 className="text-xs font-bold uppercase tracking-wider">Drug Allergies Alert</h3>
            </div>
            <div className="space-y-2">
              {profileData.allergies && profileData.allergies.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {profileData.allergies.map((allergy, idx) => (
                    <span
                      key={idx}
                      className="inline-block px-2.5 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold"
                    >
                      {allergy}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="p-3 bg-slate-50 rounded-xl text-xs text-slate-500 italic">
                  No known drug allergies reported.
                </div>
              )}
            </div>
          </div>
          <p className="text-[10px] text-slate-400 mt-3 pt-2 border-t border-slate-100">
            Referenced by AI and physicians when cross-checking prescriptions.
          </p>
        </div>

        {/* Ongoing Conditions */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-3 text-blue-700">
              <Heart className="w-4 h-4" />
              <h3 className="text-xs font-bold uppercase tracking-wider">Ongoing Conditions</h3>
            </div>
            {profileData.ongoingConditions && profileData.ongoingConditions.length > 0 ? (
              <ul className="space-y-1.5 text-xs text-slate-700">
                {profileData.ongoingConditions.map((condition, idx) => (
                  <li key={idx} className="flex items-center gap-1.5 font-medium">
                    <span className="w-1.5 h-1.5 rounded-full bg-teal-500"></span> {condition}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="p-3 bg-slate-50 rounded-xl text-xs text-slate-500 italic">
                No active chronic conditions reported.
              </div>
            )}
          </div>
          <p className="text-[10px] text-slate-400 mt-3 pt-2 border-t border-slate-100">
            Documented for lifelong clinical history continuity.
          </p>
        </div>
      </div>

      {/* Case History Summary */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-bold text-slate-900">
            Patient Medical Cases ({cases.length})
          </h3>
          <span className="text-xs text-slate-400">
            ABDM Longitudinal Ledger
          </span>
        </div>
        {cases.length === 0 ? (
          <div className="p-6 text-center text-slate-400 text-xs italic bg-slate-50 rounded-xl">
            No clinical cases recorded yet.
          </div>
        ) : (
          <div className="space-y-2">
            {cases.map((c) => (
              <div
                key={c.id}
                className="p-3 bg-slate-50 hover:bg-slate-100/80 transition rounded-xl border border-slate-200 flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-teal-700 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                    {c.caseCode}
                  </span>
                  <span className="font-semibold text-slate-800">{c.title}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                    {c.verificationStatus}
                  </span>
                  <span className="text-slate-400 text-[11px]">
                    {new Date(c.updatedAt).toLocaleDateString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
