import React from 'react';
import { VerificationStatus, LifecycleStatus, Role } from '../../types';
import { ShieldCheck, ShieldAlert, Clock, Lock, CheckCircle2, XCircle, AlertTriangle } from 'lucide-react';

interface VerificationBadgeProps {
  status: VerificationStatus;
  size?: 'sm' | 'md';
}

export const VerificationBadge: React.FC<VerificationBadgeProps> = ({ status, size = 'sm' }) => {
  const isSm = size === 'sm';
  const sizeClasses = isSm ? 'text-xs px-2 py-0.5' : 'text-sm px-2.5 py-1';

  switch (status) {
    case 'VERIFIED':
      return (
        <span className={`inline-flex items-center gap-1 font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 ${sizeClasses}`}>
          <ShieldCheck className={isSm ? 'w-3 h-3' : 'w-4 h-4'} />
          Verified
        </span>
      );
    case 'UNVERIFIED':
      return (
        <span className={`inline-flex items-center gap-1 font-medium rounded-full bg-amber-50 text-amber-700 border border-amber-200 ${sizeClasses}`}>
          <ShieldAlert className={isSm ? 'w-3 h-3' : 'w-4 h-4'} />
          Unverified
        </span>
      );
    case 'TEMPORARY':
      return (
        <span className={`inline-flex items-center gap-1 font-medium rounded-full bg-purple-50 text-purple-700 border border-purple-200 ${sizeClasses}`}>
          <Clock className={isSm ? 'w-3 h-3' : 'w-4 h-4'} />
          Temporary
        </span>
      );
    default:
      return null;
  }
};

interface LifecycleBadgeProps {
  status: LifecycleStatus;
  size?: 'sm' | 'md';
}

export const LifecycleBadge: React.FC<LifecycleBadgeProps> = ({ status, size = 'sm' }) => {
  const isSm = size === 'sm';
  const sizeClasses = isSm ? 'text-xs px-2 py-0.5' : 'text-sm px-2.5 py-1';

  switch (status) {
    case 'OPEN':
      return (
        <span className={`inline-flex items-center gap-1 font-semibold rounded-full bg-teal-50 text-teal-700 border border-teal-200 ${sizeClasses}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-teal-500 animate-pulse"></span>
          Open
        </span>
      );
    case 'CLOSED':
      return (
        <span className={`inline-flex items-center gap-1 font-medium rounded-full bg-slate-100 text-slate-600 border border-slate-300 ${sizeClasses}`}>
          <Lock className={isSm ? 'w-3 h-3' : 'w-4 h-4'} />
          Closed
        </span>
      );
    default:
      return null;
  }
};

interface RoleBadgeProps {
  role: Role;
}

export const RoleBadge: React.FC<RoleBadgeProps> = ({ role }) => {
  switch (role) {
    case 'patient':
      return <span className="text-xs px-2 py-0.5 font-medium rounded-full bg-blue-50 text-blue-700 border border-blue-200">Patient</span>;
    case 'doctor':
      return <span className="text-xs px-2 py-0.5 font-medium rounded-full bg-teal-50 text-teal-700 border border-teal-200">Doctor</span>;
    case 'hospital':
      return <span className="text-xs px-2 py-0.5 font-medium rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">Hospital</span>;
    case 'admin':
      return <span className="text-xs px-2 py-0.5 font-medium rounded-full bg-rose-50 text-rose-700 border border-rose-200">Admin</span>;
    default:
      return null;
  }
};

interface ApplicationStatusBadgeProps {
  status: 'pending' | 'approved' | 'rejected';
}

export const ApplicationStatusBadge: React.FC<ApplicationStatusBadgeProps> = ({ status }) => {
  switch (status) {
    case 'pending':
      return (
        <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 font-medium rounded-full bg-amber-50 text-amber-700 border border-amber-200">
          <AlertTriangle className="w-3 h-3" />
          Pending Review
        </span>
      );
    case 'approved':
      return (
        <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 font-medium rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3" />
          Approved
        </span>
      );
    case 'rejected':
      return (
        <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 font-medium rounded-full bg-rose-50 text-rose-700 border border-rose-200">
          <XCircle className="w-3 h-3" />
          Rejected
        </span>
      );
  }
};
