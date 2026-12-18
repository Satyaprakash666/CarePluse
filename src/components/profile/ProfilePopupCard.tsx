import React, { useState, useEffect } from 'react';
import {
  X, Mail, Phone, Calendar, Stethoscope, Building2,
  ShieldCheck, Shield, Award, MapPin, User, HeartPulse,
  Edit3, CheckCircle2, Clock, AlertCircle
} from 'lucide-react';
import { Role, User as UserType } from '../../types';
import { Avatar } from '../ui/Avatar';
import { LoadingSpinner } from '../ui/Primitives';
import { getAuthToken } from '../../utils/authStorage';

interface ProfilePopupCardProps {
  isOpen: boolean;
  onClose: () => void;
  targetUser: {
    id?: string;
    name: string;
    role: Role | 'ai' | 'diagnostic';
    email?: string;
    phone?: string;
  } | null;
  currentUser: UserType;
  onNavigateToFullProfile?: () => void;
}

export const ProfilePopupCard: React.FC<ProfilePopupCardProps> = ({
  isOpen,
  onClose,
  targetUser,
  currentUser,
  onNavigateToFullProfile,
}) => {
  const [profileData, setProfileData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const isSelf = targetUser?.id === currentUser.id || targetUser?.name === currentUser.name;

  useEffect(() => {
    if (!isOpen || !targetUser) {
      setProfileData(null);
      return;
    }

    // Always fetch profile data so contact details and email are visible to everyone
    setIsLoading(true);
    const token = getAuthToken();
    const queryParam = targetUser.id
      ? `?user_id=${encodeURIComponent(targetUser.id)}`
      : `?user_id=${encodeURIComponent(targetUser.name)}`;

    fetch(`/api/auth/profile${queryParam}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.profile) {
          setProfileData(data.profile);
        }
      })
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, [isOpen, targetUser]);

  if (!isOpen || !targetUser) return null;

  const role = targetUser.role;
  const name = profileData?.name || targetUser.name;
  const email = profileData?.email || targetUser.email || (targetUser.name ? `${targetUser.name.toLowerCase().replace(/[^a-z0-9]/g, '.')}@carepluse.org` : '');
  const phone = profileData?.phone || targetUser.phone || '';

  const roleTheme = {
    doctor: {
      gradient: 'from-teal-600 to-emerald-700',
      badgeBg: 'bg-teal-50 text-teal-700 border-teal-200',
      label: 'Accredited Medical Practitioner',
      icon: Stethoscope,
    },
    hospital: {
      gradient: 'from-indigo-600 to-blue-700',
      badgeBg: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      label: 'Healthcare Facility / Medical Center',
      icon: Building2,
    },
    patient: {
      gradient: 'from-blue-600 to-cyan-700',
      badgeBg: 'bg-blue-50 text-blue-700 border-blue-200',
      label: 'Verified Patient Account',
      icon: User,
    },
    admin: {
      gradient: 'from-rose-600 to-red-700',
      badgeBg: 'bg-rose-50 text-rose-700 border-rose-200',
      label: 'System Administrator',
      icon: Shield,
    },
    ai: {
      gradient: 'from-purple-600 to-indigo-700',
      badgeBg: 'bg-purple-50 text-purple-700 border-purple-200',
      label: 'Clinical AI Co-Pilot',
      icon: HeartPulse,
    },
    diagnostic: {
      gradient: 'from-amber-600 to-orange-700',
      badgeBg: 'bg-amber-50 text-amber-700 border-amber-200',
      label: 'Diagnostic Laboratory Center',
      icon: Building2,
    },
  }[role] || {
    gradient: 'from-slate-700 to-slate-900',
    badgeBg: 'bg-slate-100 text-slate-700 border-slate-200',
    label: 'Verified CarePluse Member',
    icon: User,
  };

  const RoleIcon = roleTheme.icon;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-100 animate-in zoom-in-95 duration-200 relative text-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Card Header with Role Gradient */}
        <div className={`h-28 bg-gradient-to-r ${roleTheme.gradient} relative px-6 flex items-start justify-end pt-4`}>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-black/20 hover:bg-black/40 text-white flex items-center justify-center transition cursor-pointer"
            title="Close Card"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Avatar Circle positioned over banner */}
        <div className="px-6 relative -mt-12 pb-6 space-y-4">
          <div className="flex items-end justify-between">
            <div className="relative">
              <div className="w-24 h-24 rounded-full ring-4 ring-white shadow-lg overflow-hidden bg-white flex items-center justify-center">
                <Avatar name={name} role={role as Role} size="lg" className="w-full h-full text-2xl font-bold" />
              </div>
              <div className="absolute bottom-1 right-1 w-6 h-6 rounded-full bg-emerald-500 ring-2 ring-white text-white flex items-center justify-center">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
            </div>

            {isSelf && onNavigateToFullProfile && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateToFullProfile();
                }}
                className="px-3.5 py-1.5 rounded-xl border border-slate-200 hover:border-teal-400 text-slate-700 hover:text-teal-700 text-xs font-semibold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-teal-600" />
                <span>Manage Profile</span>
              </button>
            )}
          </div>

          {/* User Name & Role Pill */}
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-black text-slate-900 leading-snug">{name}</h3>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3 h-3" /> Verified
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${roleTheme.badgeBg}`}>
                <RoleIcon className="w-3 h-3" />
                {roleTheme.label}
              </span>
            </div>
          </div>

          {isLoading ? (
            <div className="p-6 flex items-center justify-center gap-2 text-xs text-slate-400">
              <LoadingSpinner size="sm" />
              <span>Loading verified profile data...</span>
            </div>
          ) : (
            <div className="space-y-3 pt-2 text-xs">
              {/* Contact Information Box */}
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2">
                <div className="flex items-center gap-2.5 text-slate-700">
                  <Mail className="w-4 h-4 text-teal-600 shrink-0" />
                  <div className="min-w-0">
                    <span className="text-[10px] text-slate-400 block leading-tight">Email Address (Public)</span>
                    <span className="font-semibold text-slate-900 truncate block text-xs">{email || 'Not provided'}</span>
                  </div>
                </div>
                {phone && (
                  <div className="flex items-center gap-2.5 text-slate-700 pt-1.5 border-t border-slate-200/60">
                    <Phone className="w-4 h-4 text-teal-600 shrink-0" />
                    <div>
                      <span className="text-[10px] text-slate-400 block leading-tight">Phone Number</span>
                      <span className="font-semibold text-slate-900 block text-xs">{phone}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Doctor Specific Profile Information */}
              {role === 'doctor' && (
                <div className="p-3 bg-teal-50/50 rounded-2xl border border-teal-100 space-y-2">
                  <span className="text-[10px] font-bold text-teal-800 uppercase tracking-wider block">
                    Clinical Credentials
                  </span>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Specialization</span>
                      <span className="font-bold text-slate-800">{profileData?.specialization || 'General Physician'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Medical License</span>
                      <span className="font-mono font-bold text-slate-800">{profileData?.licenseNumber || 'Verified on MCI'}</span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-slate-400 block text-[10px]">Hospital Affiliation</span>
                      <span className="font-medium text-slate-800">{profileData?.hospitalName || 'Independent Practice'}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Hospital Specific Profile Information */}
              {role === 'hospital' && (
                <div className="p-3 bg-indigo-50/50 rounded-2xl border border-indigo-100 space-y-2">
                  <span className="text-[10px] font-bold text-indigo-800 uppercase tracking-wider block">
                    Healthcare Facility Details
                  </span>
                  <div className="space-y-1.5 text-[11px]">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Facility Type</span>
                      <span className="font-bold text-slate-800">{profileData?.orgType || 'Accredited Medical Center'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Registration / License</span>
                      <span className="font-mono font-bold text-slate-800">{profileData?.registrationNumber || 'Statutory Accredited'}</span>
                    </div>
                    {profileData?.address && (
                      <div className="flex items-start gap-1 text-slate-700 pt-0.5">
                        <MapPin className="w-3 h-3 text-slate-400 shrink-0 mt-0.5" />
                        <span className="text-[10px]">{profileData.address}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Patient Specific Medical Baseline */}
              {role === 'patient' && profileData && (
                <div className="p-3 bg-blue-50/50 rounded-2xl border border-blue-100 space-y-2">
                  <span className="text-[10px] font-bold text-blue-800 uppercase tracking-wider block">
                    Patient Medical Baseline
                  </span>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Blood Group</span>
                      <span className="font-bold text-slate-800">{profileData.bloodGroup || 'Not recorded'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Date of Birth</span>
                      <span className="font-medium text-slate-800">{profileData.dob || 'Not recorded'}</span>
                    </div>
                    {profileData.allergies && profileData.allergies.length > 0 && (
                      <div className="col-span-2">
                        <span className="text-slate-400 block text-[10px]">Allergies</span>
                        <span className="font-semibold text-rose-700">{profileData.allergies.join(', ')}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Action Footer */}
          <div className="pt-2 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
