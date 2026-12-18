import React from 'react';
import { User, Stethoscope, Building2, Shield, ArrowRight, HeartPulse, Sparkles, CheckCircle2 } from 'lucide-react';
import { Role } from '../../types';

interface LandingPageProps {
  onSelectRole: (role: Role | null, mode: 'signin' | 'signup') => void;
  onNavigateAdmin: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onSelectRole, onNavigateAdmin }) => {
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-teal-50/20 to-white flex flex-col justify-between">
      {/* Top Navigation */}
      <header className="max-w-7xl mx-auto w-full px-6 py-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-600 flex items-center justify-center text-white shadow-md shadow-teal-600/20">
            <HeartPulse className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xl font-black tracking-tight text-slate-900">
              Care<span className="text-teal-600">Pluse</span>
            </span>
            <span className="block text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              Patient Case-Taking Software
            </span>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs">
          <button
            type="button"
            onClick={() => onSelectRole(null, 'signin')}
            className="px-4 py-2 font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg transition"
          >
            Sign In
          </button>
        </div>
      </header>

      {/* Hero Section */}
      <main className="max-w-5xl mx-auto px-6 py-10 flex-1 flex flex-col items-center text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-teal-100/70 text-teal-800 text-xs font-medium mb-6">
          <Sparkles className="w-3.5 h-3.5 text-teal-600" />
          Consent-Gated Patient Case-Taking & Lifelong Medi History
        </div>

        <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black text-slate-900 tracking-tight max-w-3xl leading-[1.15]">
          A unified clinical ledger connecting <span className="text-teal-600">Patients</span>, <span className="text-teal-600">Doctors</span> & <span className="text-teal-600">Hospitals</span>.
        </h1>

        <p className="mt-5 text-base sm:text-lg text-slate-600 max-w-2xl leading-relaxed">
          Chronological medical history records, patient Gmail / Email OTP consent verification, independent case lifecycle states, and role-specialized AI assistants.
        </p>

        {/* Role Onboarding Selection Cards (Requirement B) */}
        <div className="mt-12 w-full grid grid-cols-1 md:grid-cols-3 gap-6 text-left">
          {/* Patient Card */}
          <div className="group bg-white rounded-2xl border-2 border-slate-200 hover:border-teal-500 hover:shadow-xl transition-all duration-200 p-6 flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center mb-4 group-hover:scale-105 transition">
                <User className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Patient / Individual</h3>
              <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                Take control of your case history, record daily symptoms, protect private cases behind a password, and consent-gate doctor access with OTP.
              </p>
              <ul className="mt-4 space-y-2 text-xs text-slate-600">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" /> 8-character unique case IDs
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" /> Hidden cases password vault
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" /> Gmail / Email OTP registration
                </li>
              </ul>
            </div>
            <div className="mt-6 pt-4 border-t border-slate-100 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onSelectRole('patient', 'signin')}
                className="w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs transition flex items-center justify-center gap-2"
              >
                Sign In as Patient <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onSelectRole('patient', 'signup')}
                className="w-full py-2 text-xs font-medium text-slate-600 hover:text-teal-700 text-center"
              >
                Register as Patient
              </button>
            </div>
          </div>

          {/* Doctor Card */}
          <div className="group bg-white rounded-2xl border-2 border-slate-200 hover:border-teal-500 hover:shadow-xl transition-all duration-200 p-6 flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center mb-4 group-hover:scale-105 transition">
                <Stethoscope className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Doctor / Clinician</h3>
              <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                Review case timelines, verify clinical findings, record notes and prescriptions, and manage case verification and closure lifecycles.
              </p>
              <ul className="mt-4 space-y-2 text-xs text-slate-600">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" /> OTP-verified patient consent
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" /> Exclusive case closure authority
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" /> Clinical AI decision support
                </li>
              </ul>
            </div>
            <div className="mt-6 pt-4 border-t border-slate-100 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onSelectRole('doctor', 'signin')}
                className="w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs transition flex items-center justify-center gap-2"
              >
                Doctor Sign In <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onSelectRole('doctor', 'signup')}
                className="w-full py-2 text-xs font-medium text-slate-600 hover:text-teal-700 text-center"
              >
                Join as Doctor
              </button>
            </div>
          </div>

          {/* Hospital Card */}
          <div className="group bg-white rounded-2xl border-2 border-slate-200 hover:border-teal-500 hover:shadow-xl transition-all duration-200 p-6 flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center mb-4 group-hover:scale-105 transition">
                <Building2 className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Hospital / Provider</h3>
              <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                Connect healthcare departments, upload diagnostic reports and laboratory findings, and collaborate with verified medical staff.
              </p>
              <ul className="mt-4 space-y-2 text-xs text-slate-600">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" /> Diagnostic report uploads
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" /> Departmental integration
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" /> Mandatory admin verification
                </li>
              </ul>
            </div>
            <div className="mt-6 pt-4 border-t border-slate-100 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onSelectRole('hospital', 'signin')}
                className="w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs transition flex items-center justify-center gap-2"
              >
                Hospital Sign In <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onSelectRole('hospital', 'signup')}
                className="w-full py-2 text-xs font-medium text-slate-600 hover:text-teal-700 text-center"
              >
                Register Hospital
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Footer with subtle /admin link per Requirement I */}
      <footer className="max-w-7xl mx-auto w-full px-6 py-6 border-t border-slate-200/80 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-400 gap-4">
        <div>
          © 2026 CarePluse Platform. All rights reserved.
        </div>
        <div className="flex items-center gap-4">
          <span>Compliant with ABDM & HIPAA standards</span>
          <span>•</span>
          {/* Subtle direct navigation to /admin route without disruptive UI buttons */}
          <button
            type="button"
            onClick={onNavigateAdmin}
            className="hover:text-slate-600 transition flex items-center gap-1"
          >
            <Shield className="w-3 h-3" />
            Portal Admin
          </button>
        </div>
      </footer>
    </div>
  );
};
