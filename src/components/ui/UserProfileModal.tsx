import React from 'react';
import { UserProfilePage } from '../profile/UserProfilePage';
import { User as UserType } from '../../types';
import { X } from 'lucide-react';

interface UserProfileModalProps {
  isOpen: boolean;
  currentUser: UserType;
  onClose: () => void;
  onUpdateCurrentUser?: (updatedUser: Partial<UserType>) => void;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  isOpen,
  currentUser,
  onClose,
  onUpdateCurrentUser,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-slate-50 w-full max-w-4xl max-h-[90vh] rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
          <h2 className="text-sm font-bold text-slate-800">Account & Profile Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition"
          >
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          <UserProfilePage
            currentUser={currentUser}
            onUpdateCurrentUser={onUpdateCurrentUser}
            onClose={onClose}
          />
        </div>
      </div>
    </div>
  );
};

export default UserProfileModal;
