import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck, CheckCircle2, AlertCircle, X,
  Phone, Hash, Info, RefreshCw, Lock
} from 'lucide-react';
import { OTPInput, LoadingSpinner, InfoBox } from '../ui/Primitives';
import { normalizeCaseId, isValidCaseId } from '../../utils/caseId';
import { DoctorAccessScope } from '../../types';
import { getAuthToken } from '../../utils/authStorage';

export interface CaseAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAccessGranted: (scope: DoctorAccessScope, sessionToken: string, selectedCaseCode?: string, patientProfile?: any) => void;
  requesterRole: 'doctor' | 'hospital';
  initialScope?: DoctorAccessScope;
  initialIdentifier?: string;
}

type TabMode = 'case' | 'patient';
type Step = 'input' | 'otp';

export const CaseAccessModal: React.FC<CaseAccessModalProps> = ({
  isOpen,
  onClose,
  onAccessGranted,
  requesterRole,
  initialScope = 'case',
  initialIdentifier = '',
}) => {
  const [activeTab, setActiveTab] = useState<TabMode>(initialScope);
  const [step, setStep] = useState<Step>('input');

  // Input states
  const [caseCodeInput, setCaseCodeInput] = useState('');
  const [mobileInput, setMobileInput] = useState('');
  const [otpValue, setOtpValue] = useState('');

  // Loading & error
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  // Verified payload session data
  const [sessionData, setSessionData] = useState<{
    scope: DoctorAccessScope;
    sessionToken: string;
    patientMaskedName: string;
    maskedEmail: string;
    targetCaseCode?: string;
    patientProfile?: any;
    identifier: string;
  } | null>(null);

  // Cooldown countdown
  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setTimeout(() => setResendCooldown(resendCooldown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [resendCooldown]);

  // Get the JWT token for authenticated requests
  const getToken = () => getAuthToken();

  // Request OTP for Case ID
  const requestCaseOtp = useCallback(async (code: string) => {
    const normalized = normalizeCaseId(code.trim());
    if (!isValidCaseId(normalized)) {
      setErrorMessage('Please enter a valid 8-character alphanumeric Case ID (e.g. MC7X9K2P).');
      setStep('input');
      return;
    }

    setIsLoading(true);
    setErrorMessage('');

    try {
      const res = await fetch('/api/cases/access/case/request-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${getToken()}`,
        },
        body: JSON.stringify({ caseCode: normalized }),
      });
      let data: any = {};
      try {
        data = await res.json();
      } catch {
        setErrorMessage('Server returned an invalid response. Please try again.');
        setStep('input');
        return;
      }
      setIsLoading(false);

      if (res.ok && data.success) {
        setSessionData({
          scope: 'case',
          sessionToken: '',
          patientMaskedName: data.patientMaskedName || 'Patient',
          maskedEmail: data.maskedEmail || 'p***@example.com',
          targetCaseCode: normalized,
          identifier: normalized,
        });
        setOtpValue('');
        setResendCooldown(30);
        setStep('otp');
      } else {
        setErrorMessage(data.error || 'Case ID not found or restricted. Please check the ID.');
        setStep('input');
      }
    } catch {
      setIsLoading(false);
      setErrorMessage('Unable to connect to the authorization server. Please check your connection and try again.');
      setStep('input');
    }
  }, []);

  // Request OTP for Patient Mobile
  const requestPatientOtp = useCallback(async (mobile: string) => {
    const rawMobile = mobile.trim();
    const digits = rawMobile.replace(/[^0-9]/g, '');
    if (digits.length < 10) {
      setErrorMessage('Please enter a valid 10-digit registered mobile number.');
      setStep('input');
      return;
    }

    setIsLoading(true);
    setErrorMessage('');

    try {
      const res = await fetch('/api/cases/access/patient/request-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${getToken()}`,
        },
        body: JSON.stringify({ mobile: rawMobile }),
      });
      let data: any = {};
      try {
        data = await res.json();
      } catch {
        setErrorMessage('Server returned an invalid response. Please try again.');
        setStep('input');
        return;
      }
      setIsLoading(false);

      if (res.ok && data.success) {
        setSessionData({
          scope: 'patient',
          sessionToken: '',
          patientMaskedName: data.patientMaskedName || 'Patient',
          maskedEmail: data.maskedEmail || 'p***@example.com',
          patientProfile: { patientId: data.patientId },
          identifier: rawMobile,
        });
        setOtpValue('');
        setResendCooldown(30);
        setStep('otp');
      } else {
        setErrorMessage(data.error || 'No registered patient account found with this mobile number.');
        setStep('input');
      }
    } catch {
      setIsLoading(false);
      setErrorMessage('Unable to connect to the authorization server. Please check your connection and try again.');
      setStep('input');
    }
  }, []);

  // Initialize modal state on open
  useEffect(() => {
    if (isOpen) {
      setErrorMessage('');
      setOtpValue('');
      if (initialIdentifier && initialIdentifier.trim()) {
        const scope = initialScope || 'case';
        setActiveTab(scope);
        if (scope === 'case') {
          setCaseCodeInput(initialIdentifier.trim());
          requestCaseOtp(initialIdentifier.trim());
        } else {
          setMobileInput(initialIdentifier.trim());
          requestPatientOtp(initialIdentifier.trim());
        }
      } else {
        setStep('input');
        setSessionData(null);
        setActiveTab(initialScope || 'case');
        setCaseCodeInput('');
        setMobileInput('');
      }
    }
  }, [isOpen, initialIdentifier, initialScope, requestCaseOtp, requestPatientOtp]);

  if (!isOpen) return null;

  // Submit from Step 1 form
  const handleInitiateRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (activeTab === 'case') {
      requestCaseOtp(caseCodeInput);
    } else {
      requestPatientOtp(mobileInput);
    }
  };

  // Step 2: Verify OTP — only real backend verification accepted
  const handleVerifyOtp = async () => {
    if (!sessionData) return;
    setErrorMessage('');

    if (otpValue.length < 6) {
      setErrorMessage('Please enter the complete 6-digit OTP code.');
      return;
    }

    setIsLoading(true);

    try {
      const endpoint =
        sessionData.scope === 'case'
          ? '/api/cases/access/case/verify-otp'
          : '/api/cases/access/patient/verify-otp';

      const payload =
        sessionData.scope === 'case'
          ? { caseCode: sessionData.targetCaseCode, otp: otpValue }
          : { mobile: sessionData.identifier, otp: otpValue };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${getToken()}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      setIsLoading(false);

      if (res.ok && data.success) {
        const token = data.sessionToken;
        // Extract the real patient profile from the backend response
        const patientProfile = data.patient || sessionData.patientProfile;
        onAccessGranted(
          sessionData.scope,
          token,
          sessionData.targetCaseCode,
          patientProfile
        );
        onClose();
      } else {
        setErrorMessage(data.error || 'Invalid or expired OTP. Patient consent verification failed.');
      }
    } catch {
      setIsLoading(false);
      setErrorMessage('Unable to connect to the authorization server. Please check your connection and try again.');
    }
  };

  // Resend OTP
  const handleResendOtp = async () => {
    if (!sessionData || resendCooldown > 0) return;
    setResendCooldown(30);
    setErrorMessage('');

    try {
      const endpoint =
        sessionData.scope === 'case'
          ? '/api/cases/access/case/request-otp'
          : '/api/cases/access/patient/request-otp';

      const payload =
        sessionData.scope === 'case'
          ? { caseCode: sessionData.targetCaseCode }
          : { mobile: sessionData.identifier };

      await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${getToken()}`,
        },
        body: JSON.stringify(payload),
      });
    } catch {}
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs px-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 animate-fade-in relative border border-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Step 1: Input (Case ID or Mobile No.) */}
        {step === 'input' && (
          <div>
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center border border-teal-200">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Doctor Access Verification</h3>
                  <p className="text-xs text-slate-500 capitalize">
                    {requesterRole} Clinical Access Portal
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 mb-4 leading-relaxed">
              CarePluse requires fresh patient email-OTP verification for every clinical access attempt.
              Choose an access method below:
            </p>

            {/* Access Mode Tabs */}
            <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl mb-4 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('case');
                  setErrorMessage('');
                }}
                className={`py-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
                  activeTab === 'case'
                    ? 'bg-white text-teal-700 shadow-xs font-bold'
                    : 'text-slate-600 hover:text-slate-800'
                }`}
              >
                <Hash className="w-3.5 h-3.5" /> Option A: Case ID
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('patient');
                  setErrorMessage('');
                }}
                className={`py-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
                  activeTab === 'patient'
                    ? 'bg-white text-blue-700 shadow-xs font-bold'
                    : 'text-slate-600 hover:text-slate-800'
                }`}
              >
                <Phone className="w-3.5 h-3.5" /> Option B: Patient Mobile
              </button>
            </div>

            <form onSubmit={handleInitiateRequest} className="space-y-4">
              {activeTab === 'case' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    8-Character Case ID
                  </label>
                  <input
                    type="text"
                    value={caseCodeInput}
                    onChange={(e) => setCaseCodeInput(normalizeCaseId(e.target.value))}
                    placeholder="e.g. MC7X9K2P"
                    maxLength={8}
                    className="w-full px-3.5 py-2.5 text-xs font-mono font-bold uppercase tracking-wider border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition bg-slate-50 focus:bg-white"
                    autoFocus
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Accepts case-insensitive input. Restricts access strictly to this case.
                  </p>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Patient Registered Mobile Number
                  </label>
                  <input
                    type="tel"
                    value={mobileInput}
                    onChange={(e) => setMobileInput(e.target.value)}
                    placeholder="e.g. +91 98765 43210"
                    className="w-full px-3.5 py-2.5 text-xs font-semibold border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition bg-slate-50 focus:bg-white"
                    autoFocus
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Grants access to full patient profile & eligible non-hidden cases.
                  </p>
                </div>
              )}

              {errorMessage && (
                <div>
                  <InfoBox variant="danger">{errorMessage}</InfoBox>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading || (activeTab === 'case' ? !caseCodeInput.trim() : !mobileInput.trim())}
                className="w-full py-2.5 bg-teal-600 text-white rounded-xl text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 transition flex items-center justify-center gap-2 shadow-xs"
              >
                {isLoading ? (
                  <LoadingSpinner size="sm" className="text-white" />
                ) : activeTab === 'case' ? (
                  'Verify and View Case'
                ) : (
                  'Verify and View Patient'
                )}
              </button>
            </form>
          </div>
        )}

        {/* Step 2: Patient Consent Email OTP Verification */}
        {step === 'otp' && sessionData && (
          <div>
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center border border-teal-200">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Patient Consent Verification</h3>
                  <p className="text-xs text-teal-700 font-semibold font-mono">
                    {sessionData.scope === 'case'
                      ? `Option A: Case ${sessionData.targetCaseCode}`
                      : 'Option B: Patient Roster'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl mb-4 text-xs text-blue-900 leading-relaxed flex items-start gap-2.5">
              <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <div>
                An authorization code has been dispatched to patient{' '}
                <strong>{sessionData.patientMaskedName}</strong>'s registered email address{' '}
                <strong className="underline font-mono">{sessionData.maskedEmail}</strong>.
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs text-slate-600 block mb-2 text-center">
                  Ask the patient for the 6-digit code delivered to their email inbox:
                </label>
                <OTPInput value={otpValue} onChange={setOtpValue} disabled={isLoading} />
              </div>

              {errorMessage && (
                <div>
                  <InfoBox variant="danger">{errorMessage}</InfoBox>
                </div>
              )}

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={resendCooldown > 0}
                  className="text-slate-500 hover:text-teal-700 disabled:text-slate-400 flex items-center gap-1 text-[11px]"
                >
                  <RefreshCw className={`w-3 h-3 ${resendCooldown > 0 ? 'animate-spin' : ''}`} />
                  {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend Email OTP'}
                </button>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    if (initialIdentifier) {
                      onClose();
                    } else {
                      setStep('input');
                    }
                  }}
                  className="flex-1 py-2.5 border border-slate-200 text-slate-600 hover:bg-slate-50 rounded-xl text-xs font-semibold transition"
                >
                  {initialIdentifier ? 'Cancel' : 'Back'}
                </button>
                <button
                  type="button"
                  onClick={handleVerifyOtp}
                  disabled={isLoading || otpValue.length < 6}
                  className="flex-1 py-2.5 bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 shadow-xs"
                >
                  {isLoading ? <LoadingSpinner size="sm" /> : <CheckCircle2 className="w-4 h-4" />}
                  Verify & Unlock
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
