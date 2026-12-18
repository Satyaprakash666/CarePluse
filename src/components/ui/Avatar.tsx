import React from 'react';
import { Role } from '../../types';
import { User, Stethoscope, Building2, Shield } from 'lucide-react';

interface AvatarProps {
  name: string;
  role?: Role | 'ai' | 'diagnostic';
  imageUrl?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  role = 'patient',
  imageUrl,
  size = 'md',
  className = '',
}) => {
  const sizeClasses = {
    sm: 'w-7 h-7 text-xs',
    md: 'w-9 h-9 text-sm',
    lg: 'w-12 h-12 text-base',
  }[size];

  const roleBadgeIcon = {
    patient: User,
    doctor: Stethoscope,
    hospital: Building2,
    admin: Shield,
    ai: Shield,
    diagnostic: Building2,
  }[role];

  const RoleIcon = roleBadgeIcon || User;

  const initials = name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const roleBg = {
    patient: 'bg-blue-100 text-blue-700',
    doctor: 'bg-teal-100 text-teal-700',
    hospital: 'bg-indigo-100 text-indigo-700',
    admin: 'bg-rose-100 text-rose-700',
    ai: 'bg-purple-100 text-purple-700',
    diagnostic: 'bg-amber-100 text-amber-700',
  }[role];

  return (
    <div className="relative inline-block shrink-0">
      {imageUrl ? (
        <img
          src={imageUrl}
          alt={name}
          className={`rounded-full object-cover border border-slate-200 ${sizeClasses} ${className}`}
        />
      ) : (
        <div
          className={`rounded-full flex items-center justify-center font-bold font-mono select-none ${roleBg} ${sizeClasses} ${className}`}
        >
          {initials || <RoleIcon className="w-4 h-4" />}
        </div>
      )}
    </div>
  );
};
