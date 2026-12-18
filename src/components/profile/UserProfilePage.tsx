import React, { useState, useEffect } from 'react';
import {
  User, Mail, Phone, ShieldCheck, Building2, Stethoscope,
  Award, MapPin, Calendar, Edit3, Save, X, AlertCircle,
  CheckCircle2, Clock, ShieldAlert, FileText, Lock
} from 'lucide-react';
import { User as UserType } from '../../types';
import { Avatar } from '../ui/Avatar';
import { LoadingSpinner, InfoBox } from '../ui/Primitives';
import { DoctorHospitalAffiliationSection } from '../doctor/DoctorHospitalAffiliationSection';
import { getAuthToken } from '../../utils/authStorage';

interface UserProfilePageProps {
  currentUser: UserType;
  onUpdateCurrentUser?: (updatedUser: Partial<UserType>) => void;
  onClose?: () => void;
}

export const UserProfilePage: React.FC<UserProfilePageProps> = ({
  currentUser,
  onUpdateCurrentUser,
  onClose,
}) => {
  const isDoctor = currentUser.role === 'doctor';
  const isHospital = currentUser.role === 'hospital';

  // State loaded from backend
  const [name, setName] = useState(currentUser.name);
  const [email, setEmail] = useState(currentUser.email);
  const [phone, setPhone] = useState(currentUser.phone || '');
  const [createdAt, setCreatedAt] = useState<string | null>(null);

  // Doctor-specific fields
  const [specialization, setSpecialization] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [hospitalAffiliation, setHospitalAffiliation] = useState('');
  const [experienceYears, setExperienceYears] = useState<number | string>(0);
  const [verificationStatus, setVerificationStatus] = useState<'pending' | 'approved' | 'rejected'>('pending');

  // Hospital-specific fields
  const [hospitalName, setHospitalName] = useState(currentUser.name);
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [address, setAddress] = useState('');
  const [orgType, setOrgType] = useState('Multi-Specialty Hospital');
  const [contactPerson, setContactPerson] = useState('');

  // UI state
  const [isLoading, setIsLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Form edit state
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formSpecialization, setFormSpecialization] = useState('');
  const [formHospitalAffiliation, setFormHospitalAffiliation] = useState('');
  const [formExperienceYears, setFormExperienceYears] = useState<number | string>(0);
  const [formHospitalName, setFormHospitalName] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formOrgType, setFormOrgType] = useState('');
  const [formContactPerson, setFormContactPerson] = useState('');

  // Fetch current user's profile from /api/auth/profile
  useEffect(() => {
    const fetchProfile = async () => {
      setIsLoading(true);
      setErrorMessage('');
      try {
        const token = getAuthToken();
        if (!token) return;

        const res = await fetch('/api/auth/profile', {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (!res.ok) {
          throw new Error('Failed to load profile details.');
        }

        const data = await res.json();
        const p = data.profile || {};

        setName(p.name || currentUser.name);
        setEmail(p.email || currentUser.email);
        setPhone(p.phone || currentUser.phone || '');
        setCreatedAt(p.createdAt || null);

        if (isDoctor) {
          setSpecialization(p.specialization || '');
          setLicenseNumber(p.licenseNumber || '');
          setHospitalAffiliation(p.hospitalName || '');
          setExperienceYears(p.experienceYears || 0);
          setVerificationStatus(p.verificationStatus || 'pending');
        }

        if (isHospital) {
          setHospitalName(p.hospitalName || p.name || currentUser.name);
          setRegistrationNumber(p.registrationNumber || '');
          setAddress(p.address || '');
          setOrgType(p.orgType || 'Multi-Specialty Hospital');
          setContactPerson(p.contactPerson || '');
          setVerificationStatus(p.verificationStatus || 'pending');
        }
      } catch (err: any) {
        setErrorMessage('Unable to load server profile details. Displaying session data.');
      } finally {
        setIsLoading(false);
      }
    };

    fetchProfile();
  }, [currentUser, isDoctor, isHospital]);

  // Start edit mode
  const handleStartEdit = () => {
    setFormName(name);
    setFormPhone(phone);
    if (isDoctor) {
      setFormSpecialization(specialization);
      setFormHospitalAffiliation(hospitalAffiliation);
      setFormExperienceYears(experienceYears);
    }
    if (isHospital) {
      setFormHospitalName(hospitalName);
      setFormAddress(address);
      setFormOrgType(orgType);
      setFormContactPerson(contactPerson);
    }
    setIsEditing(true);
    setSuccessMessage('');
    setErrorMessage('');
  };

  // Save changes to /api/auth/profile
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setErrorMessage('');
    setSuccessMessage('');

    const token = getAuthToken();
    const payload: Record<string, any> = {
      phone: formPhone.trim(),
    };

    if (isDoctor) {
      payload.specialization = formSpecialization.trim();
      payload.hospitalName = formHospitalAffiliation.trim();
      payload.experienceYears = Number(formExperienceYears) || 0;
    }

    if (isHospital) {
      payload.address = formAddress.trim();
      payload.orgType = formOrgType.trim();
      payload.contactPerson = formContactPerson.trim();
    }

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

      // Update local state
      if (isHospital) {
        setAddress(formAddress.trim());
        setOrgType(formOrgType.trim());
        setContactPerson(formContactPerson.trim());
        onUpdateCurrentUser?.({ phone: formPhone.trim() });
      } else {
        setSpecialization(formSpecialization.trim());
        setHospitalAffiliation(formHospitalAffiliation.trim());
        setExperienceYears(Number(formExperienceYears) || 0);
        onUpdateCurrentUser?.({ phone: formPhone.trim() });
      }
      setPhone(formPhone.trim());

      setIsEditing(false);
      setSuccessMessage('Profile updated successfully.');
      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err: any) {
      setErrorMessage(err.message || 'Error updating profile.');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-12 bg-slate-50">
        <LoadingSpinner size="lg" />
        <span className="text-xs text-slate-500 mt-3">Loading your profile...</span>
      </div>
    );
  }

  const renderVerificationBadge = () => {
    if (verificationStatus === 'approved') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3.5 h-3.5" /> Verified & Approved
        </span>
      );
    }
    if (verificationStatus === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
          <ShieldAlert className="w-3.5 h-3.5" /> Verification Rejected
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
        <Clock className="w-3.5 h-3.5" /> Pending Verification
      </span>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-slate-50 space-y-6">
      {/* Messages */}
      {successMessage && <InfoBox variant="success">{successMessage}</InfoBox>}
      {errorMessage && <InfoBox variant="danger">{errorMessage}</InfoBox>}

      {/* Profile Overview Card */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          <Avatar
            name={isHospital ? hospitalName : name}
            role={currentUser.role}
            size="lg"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold text-slate-900">
                {isHospital ? hospitalName : name}
              </h1>
              {renderVerificationBadge()}
              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 border border-slate-200">
                {isDoctor ? 'Doctor / Physician' : isHospital ? 'Healthcare Facility' : currentUser.role}
              </span>
            </div>

            <p className="text-xs text-slate-500 mt-1">
              {isDoctor && (
                <span>
                  {specialization ? `${specialization} Specialist` : 'Medical Practitioner'}
                  {hospitalAffiliation ? ` • Affiliated with ${hospitalAffiliation}` : ''}
                </span>
              )}
              {isHospital && (
                <span>
                  {orgType} • {contactPerson ? `Lead Contact: ${contactPerson}` : 'Accredited Healthcare Provider'}
                </span>
              )}
            </p>

            <div className="flex flex-wrap items-center gap-4 mt-2.5 text-xs text-slate-600">
              <span className="flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-400" /> {email}
              </span>
              <span className="flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-slate-400" /> {phone || 'No phone registered'}
              </span>
              {createdAt && (
                <span className="flex items-center gap-1.5 text-slate-400">
                  <Calendar className="w-3.5 h-3.5" /> Registered {new Date(createdAt).toLocaleDateString()}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Action Button */}
        {!isEditing && (
          <button
            type="button"
            onClick={handleStartEdit}
            className="px-4 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold shadow-xs transition flex items-center justify-center gap-1.5 shrink-0 self-start sm:self-auto"
          >
            <Edit3 className="w-3.5 h-3.5" /> Edit Profile
          </button>
        )}
      </div>

      {/* Edit Form */}
      {isEditing && (
        <form onSubmit={handleSave} className="bg-white rounded-3xl border-2 border-teal-500 shadow-md p-6 space-y-6">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Edit {isDoctor ? 'Doctor Professional Profile' : 'Hospital Facility Profile'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Keep your regulatory and contact details up-to-date across clinical operations.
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
            {/* Doctor: Full Name (Locked / Non-editable after registration) */}
            {isDoctor && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-semibold text-slate-700">Full Name (Dr.)</label>
                  <span className="flex items-center gap-1 text-[10px] text-slate-400 font-medium">
                    <Lock className="w-3 h-3 text-slate-400" /> Locked
                  </span>
                </div>
                <input
                  type="text"
                  disabled
                  readOnly
                  value={formName}
                  className="w-full px-3 py-2 border border-slate-200 bg-slate-100 text-slate-500 rounded-xl text-xs cursor-not-allowed outline-none select-none"
                  title="Doctor name is verified and cannot be changed after registration"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Doctor name cannot be changed after registration.
                </p>
              </div>
            )}

            {/* Hospital: Hospital Name (Locked / Non-editable after registration) */}
            {isHospital && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-semibold text-slate-700">Hospital / Facility Name</label>
                  <span className="flex items-center gap-1 text-[10px] text-slate-400 font-medium">
                    <Lock className="w-3 h-3 text-slate-400" /> Locked
                  </span>
                </div>
                <input
                  type="text"
                  disabled
                  readOnly
                  value={formHospitalName}
                  className="w-full px-3 py-2 border border-slate-200 bg-slate-100 text-slate-500 rounded-xl text-xs cursor-not-allowed outline-none select-none"
                  title="Hospital name is verified and cannot be changed after registration"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Hospital name cannot be changed after registration.
                </p>
              </div>
            )}

            {/* Phone */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {isHospital ? 'Official / Emergency Phone' : 'Contact Phone (10 Digits)'}
              </label>
              <input
                type="tel"
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
                placeholder="7667163466"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-teal-500 outline-none"
              />
            </div>

            {/* Doctor: Specialization */}
            {isDoctor && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Medical Specialization</label>
                <input
                  type="text"
                  value={formSpecialization}
                  onChange={(e) => setFormSpecialization(e.target.value)}
                  placeholder="e.g. Cardiology, General Medicine, Pediatrics"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>
            )}

            {/* Doctor: Hospital Affiliation */}
            {isDoctor && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Hospital / Clinic Affiliation</label>
                <input
                  type="text"
                  value={formHospitalAffiliation}
                  onChange={(e) => setFormHospitalAffiliation(e.target.value)}
                  placeholder="e.g. City General Hospital"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>
            )}

            {/* Doctor: Experience Years */}
            {isDoctor && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Years of Experience</label>
                <input
                  type="number"
                  min="0"
                  max="70"
                  value={formExperienceYears}
                  onChange={(e) => setFormExperienceYears(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>
            )}

            {/* Hospital: Contact Person */}
            {isHospital && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Contact Person / Administrator</label>
                <input
                  type="text"
                  value={formContactPerson}
                  onChange={(e) => setFormContactPerson(e.target.value)}
                  placeholder="e.g. Dr. Ramesh Kumar (Medical Superintendent)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>
            )}

            {/* Hospital: Organization Type */}
            {isHospital && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Organization / Facility Type</label>
                <select
                  value={formOrgType}
                  onChange={(e) => setFormOrgType(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-teal-500 outline-none bg-white"
                >
                  <option value="Multi-Specialty Hospital">Multi-Specialty Hospital</option>
                  <option value="Super Specialty Hospital">Super Specialty Hospital</option>
                  <option value="General Hospital">General Hospital</option>
                  <option value="Diagnostic & Pathology Center">Diagnostic & Pathology Center</option>
                  <option value="Clinic & Daycare Center">Clinic & Daycare Center</option>
                  <option value="Nursing Home">Nursing Home</option>
                </select>
              </div>
            )}

            {/* Hospital: Address */}
            {isHospital && (
              <div className="sm:col-span-2 md:col-span-3">
                <label className="block font-semibold text-slate-700 mb-1">Official Facility Address</label>
                <textarea
                  rows={2}
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  placeholder="Plot No., Street, City, State, PIN Code"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-teal-500 outline-none"
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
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
              Save Profile Changes
            </button>
          </div>
        </form>
      )}

      {/* Details Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Card 1: Regulatory & Credential Details */}
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center gap-2 text-teal-700 pb-2 border-b border-slate-100">
            <Award className="w-4 h-4" />
            <h3 className="text-xs font-bold uppercase tracking-wider">
              {isDoctor ? 'Medical Licensure & Regulatory Registry' : 'Hospital Registration & Accreditation'}
            </h3>
          </div>

          <div className="space-y-3 text-xs">
            <div className="flex justify-between items-center py-1 border-b border-slate-50">
              <span className="text-slate-500">
                {isDoctor ? 'State / National Medical Council ID' : 'Regulatory Registration Number'}
              </span>
              <span className="font-mono font-bold text-slate-900 bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                {isDoctor ? (licenseNumber || 'Under Review') : (registrationNumber || 'Under Review')}
              </span>
            </div>

            <div className="flex justify-between items-center py-1 border-b border-slate-50">
              <span className="text-slate-500">Verification Status</span>
              {renderVerificationBadge()}
            </div>

            <div className="flex justify-between items-center py-1 border-b border-slate-50">
              <span className="text-slate-500">Security Clearance</span>
              <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                <Lock className="w-3.5 h-3.5 text-teal-600" /> End-to-End Cryptographic Audit
              </span>
            </div>

            {isDoctor && (
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-500">Clinical Experience</span>
                <span className="font-bold text-slate-800">
                  {experienceYears} {Number(experienceYears) === 1 ? 'Year' : 'Years'}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Card 2: Affiliation / Operational Details */}
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center gap-2 text-teal-700 pb-2 border-b border-slate-100">
            {isDoctor ? <Stethoscope className="w-4 h-4" /> : <Building2 className="w-4 h-4" />}
            <h3 className="text-xs font-bold uppercase tracking-wider">
              {isDoctor ? 'Clinical Affiliation & Practice' : 'Facility & Operational Information'}
            </h3>
          </div>

          <div className="space-y-3 text-xs">
            {isDoctor ? (
              <>
                <div className="flex justify-between items-center py-1 border-b border-slate-50">
                  <span className="text-slate-500">Specialization</span>
                  <span className="font-semibold text-slate-900">
                    {specialization || 'General Practice'}
                  </span>
                </div>
                <div className="flex justify-between items-center py-1 border-b border-slate-50">
                  <span className="text-slate-500">Primary Hospital / Clinic</span>
                  <span className="font-semibold text-slate-900">
                    {hospitalAffiliation || 'Not Specified'}
                  </span>
                </div>
                <div className="flex justify-between items-center py-1">
                  <span className="text-slate-500">Clinical Consent Scope</span>
                  <span className="text-slate-700 font-medium">Mandatory Patient OTP</span>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between items-center py-1 border-b border-slate-50">
                  <span className="text-slate-500">Facility Type</span>
                  <span className="font-semibold text-slate-900">{orgType}</span>
                </div>
                <div className="flex justify-between items-center py-1 border-b border-slate-50">
                  <span className="text-slate-500">Administrative Contact</span>
                  <span className="font-semibold text-slate-900">{contactPerson || 'Hospital Admin'}</span>
                </div>
                <div className="py-1">
                  <span className="text-slate-500 block mb-1">Official Address:</span>
                  <p className="text-slate-800 font-medium leading-relaxed bg-slate-50 p-2 rounded-xl border border-slate-100">
                    {address || 'Address pending update'}
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Doctor Hospital Affiliations & Practice Section */}
      {isDoctor && (
        <DoctorHospitalAffiliationSection doctorName={name} />
      )}
    </div>
  );
};
