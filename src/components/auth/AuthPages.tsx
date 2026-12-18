import React, { useState } from 'react';
import {
  HeartPulse, Shield, Lock, Mail, Phone, User, Stethoscope, Building2,
  ArrowLeft, ArrowRight, CheckCircle2, AlertCircle, FileText, Clock, KeyRound
} from 'lucide-react';
import { Role, User as UserType } from '../../types';
import { OTPInput, LoadingSpinner, InfoBox } from '../ui/Primitives';
import { setAuthToken } from '../../utils/authStorage';

interface AuthPagesProps {
  role?: Role | null;
  mode: 'signin' | 'signup';
  onSuccess: (user: UserType) => void;
  onBack: () => void;
  onSwitchMode: (mode: 'signin' | 'signup') => void;
}

export const AuthPages: React.FC<AuthPagesProps> = ({
  role,
  mode,
  onSuccess,
  onBack,
  onSwitchMode,
}) => {
  // Common fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');

  // Doctor specific
  const [specialization, setSpecialization] = useState('General Medicine');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [hospitalAffiliation, setHospitalAffiliation] = useState('');
  const [experienceYears, setExperienceYears] = useState('5');

  // Hospital specific
  const [hospitalName, setHospitalName] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [address, setAddress] = useState('');
  const [orgType, setOrgType] = useState('Multi-Specialty Hospital');
  const [contactPerson, setContactPerson] = useState('');

  // OTP Verification state (Requirement B)
  const [step, setStep] = useState<'form' | 'otp' | 'pending_approval'>('form');
  const [otpCode, setOtpCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // Forgot / Reset password state
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [resetStep, setResetStep] = useState<'contact' | 'otp' | 'newpass'>('contact');
  const [resetContact, setResetContact] = useState(''); // email or phone
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resetTarget, setResetTarget] = useState(''); // what the backend wants back
  const [resetEmail, setResetEmail] = useState(''); // Authoritative email returned by backend
  const [resetMaskedEmail, setResetMaskedEmail] = useState('');

  const roleTitles: Record<string, string> = {
    patient: 'Patient Portal',
    doctor: 'Doctor / Clinician Portal',
    hospital: 'Hospital / Healthcare Provider',
    admin: 'Administrator Control Center',
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setIsLoading(true);

    try {
      const payload: Record<string, any> = {
        email: email.trim().toLowerCase(),
        password,
      };
      if (role) {
        payload.role = role;
        payload.section = role;
      }

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        setErrorMessage(data.error || 'Sign-in failed. Please check your credentials and try again.');
        return;
      }

      // Verify returned role matches current portal section (if role is explicitly locked)
      if (role && data.user && data.user.role !== role) {
        setErrorMessage(
          `Access denied: This account is registered under the ${data.user.role} section, not the ${role} section. Please sign in via the ${data.user.role} portal.`
        );
        return;
      }

      // Store JWT for authenticated requests (isolated per tab and role)
      if (data.access_token) {
        setAuthToken(data.access_token, data.user?.role || role || undefined);
      }

      const apiUser = data.user;
      const user: UserType = {
        id: apiUser.id,
        name: apiUser.name,
        email: apiUser.email,
        role: apiUser.role as Role,
        isVerified: true,
        createdAt: new Date().toISOString(),
      };

      onSuccess(user);
    } catch {
      setErrorMessage('Unable to connect right now. Please check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  // ── Forgot Password handlers ──────────────────────────────────────────────

  const handleResetRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    if (!resetContact.trim()) {
      setErrorMessage('Please enter your registered email address.');
      return;
    }
    setIsLoading(true);

    // Always send by email — if user entered phone, the backend resolves it to their email
    const isEmail = resetContact.includes('@');
    const cleanDigits = resetContact.replace(/\D/g, '');
    const phoneVal = cleanDigits.length === 12 && cleanDigits.startsWith('91') ? cleanDigits.slice(2) : cleanDigits;
    const body: Record<string, any> = isEmail
      ? { email: resetContact.trim().toLowerCase() }
      : { phone: phoneVal };
    if (role) {
      body.role = role;
      body.section = role;
    }

    try {
      const res = await fetch('/api/auth/password-reset/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Could not send OTP. Please check the contact details and try again.');
        return;
      }
      const masked = data.masked_email || (isEmail && resetContact.includes('@') ? (resetContact.trim().slice(0, 2) + '****@' + resetContact.trim().split('@')[1]) : 'your registered email');
      setResetMaskedEmail(masked);
      if (data.email || data.destination_email) {
        setResetEmail(data.email || data.destination_email);
      }
      setResetTarget(isEmail ? resetContact.trim().toLowerCase() : resetContact.trim());
      setResetStep('otp');
      setSuccessMessage(`A 6-digit reset code has been sent to ${masked}`);
    } catch {
      setErrorMessage('Unable to reach the server. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetVerifyOtp = async () => {
    setErrorMessage('');
    if (resetOtp.length < 6) {
      setErrorMessage('Please enter the complete 6-digit OTP.');
      return;
    }
    // We don't hit the backend yet — just advance the UI step.
    // The final step will send otp + new password together.
    setResetStep('newpass');
    setSuccessMessage('');
  };

  const handleResetChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    if (resetNewPassword.length < 8) {
      setErrorMessage('New password must be at least 8 characters.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setErrorMessage('Passwords do not match. Please re-enter.');
      return;
    }
    setIsLoading(true);

    const isEmail = resetTarget.includes('@');
    const cleanDigits = resetTarget.replace(/\D/g, '');
    const phoneVal = cleanDigits.length === 12 && cleanDigits.startsWith('91') ? cleanDigits.slice(2) : cleanDigits;
    const body: Record<string, any> = {
      ...(isEmail ? { email: resetTarget } : { phone: phoneVal }),
      ...(resetEmail ? { email: resetEmail } : {}),
      otp: resetOtp,
      newPassword: resetNewPassword,
    };
    if (role) {
      body.role = role;
      body.section = role;
    }

    try {
      const res = await fetch('/api/auth/password-reset/verify-and-change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Password reset failed. Please check your OTP and try again.');
        return;
      }
      // Success — go back to sign-in with a success hint
      setShowForgotPassword(false);
      setResetStep('contact');
      setResetContact('');
      setResetOtp('');
      setResetNewPassword('');
      setResetConfirmPassword('');
      setResetMaskedEmail('');
      setResetEmail('');
      setSuccessMessage('Password reset successfully. Please sign in with your new password.');
    } catch {
      setErrorMessage('Unable to reach the server. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancelForgotPassword = () => {
    setShowForgotPassword(false);
    setResetStep('contact');
    setResetContact('');
    setResetOtp('');
    setResetNewPassword('');
    setResetConfirmPassword('');
    setResetMaskedEmail('');
    setResetEmail('');
    setErrorMessage('');
    setSuccessMessage('');
  };

  const handleInitiateSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!email || !password) {
      setErrorMessage('Please fill in your email address and password.');
      return;
    }

    const cleanPhone = phone.replace(/\D/g, '');
    const isTenDigit = cleanPhone.length === 10 || (cleanPhone.length === 12 && cleanPhone.startsWith('91'));
    if (!isTenDigit) {
      setErrorMessage('Mobile number must be of exactly 10 digits.');
      return;
    }

    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters long.');
      return;
    }

    if (role === 'doctor' && !licenseNumber) {
      setErrorMessage('Medical License / Registration number is required for clinician registration.');
      return;
    }

    if (role === 'hospital' && (!hospitalName || !registrationNumber)) {
      setErrorMessage('Hospital Name and Regulatory Registration Number are required.');
      return;
    }

    setIsLoading(true);

    try {
      const normalizedPhone = cleanPhone.length === 12 ? cleanPhone.slice(2) : cleanPhone;
      const res = await fetch('/api/auth/signup/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          phone: normalizedPhone,
          name: role === 'hospital' ? hospitalName.trim() : (name.trim() || 'User'),
          role,
          section: role,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Failed to dispatch verification code. Please check your email and try again.');
        return;
      }

      setStep('otp');
      setSuccessMessage(data.message || `A 6-digit verification code has been dispatched to your Gmail inbox: ${email.trim().toLowerCase()}`);
    } catch {
      setErrorMessage('Unable to connect right now. Please check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOTPAndRegister = async () => {
    setErrorMessage('');
    if (otpCode.length < 6) {
      setErrorMessage('Please enter the complete 6-digit OTP.');
      return;
    }

    const cleanPhone = phone.replace(/\D/g, '');
    const normalizedPhone = cleanPhone.length === 12 ? cleanPhone.slice(2) : cleanPhone;

    setIsLoading(true);

    try {
      const payload: Record<string, any> = {
        email: email.trim().toLowerCase(),
        phone: normalizedPhone,
        otp: otpCode.trim(),
        password,
        role,
        section: role,
        name: role === 'hospital' ? hospitalName.trim() : (name.trim() || 'New User'),
      };

      if (role === 'doctor') {
        payload.licenseNumber = licenseNumber.trim();
        payload.specialization = specialization.trim();
        payload.hospital = hospitalAffiliation.trim();
        payload.experience = experienceYears;
      } else if (role === 'hospital') {
        payload.hospitalName = hospitalName.trim();
        payload.registrationNumber = registrationNumber.trim();
        payload.address = address.trim();
        payload.type = orgType;
        payload.contactPerson = contactPerson.trim() || hospitalName.trim();
      }

      const res = await fetch('/api/auth/signup/verify-and-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      let data: any = {};
      try {
        data = await res.json();
      } catch {
        setErrorMessage('Server returned an unexpected response. Please try again.');
        return;
      }

      if (!res.ok) {
        setErrorMessage(data.error || 'OTP verification failed. Please check your code and try again.');
        return;
      }

      if (role === 'doctor' || role === 'hospital') {
        // Requirement B: Doctor and hospital registration requires admin verification
        setStep('pending_approval');
      } else {
        // Patient account becomes fully registered upon successful Gmail OTP
        if (data.access_token) {
          setAuthToken(data.access_token, 'patient');
        }
        const apiUser = data.user || {};
        const newPatient: UserType = {
          id: apiUser.id || `user-pat-${Date.now().toString().slice(-4)}`,
          name: apiUser.name || name || 'New Patient',
          email: apiUser.email || email,
          phone: apiUser.phone || phone,
          role: 'patient',
          isVerified: true,
          createdAt: new Date().toISOString(),
        };
        onSuccess(newPatient);
      }
    } catch {
      setErrorMessage('Unable to reach the server. Please check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 transition mb-6"
        >
          <ArrowLeft className="w-4 h-4" /> {role ? 'Back to Role Selection' : 'Back to Home'}
        </button>

        <div className="flex items-center justify-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-teal-600 flex items-center justify-center text-white shadow-md shadow-teal-600/20">
            <HeartPulse className="w-6 h-6" />
          </div>
          <span className="text-2xl font-black tracking-tight text-slate-900">
            Care<span className="text-teal-600">Pluse</span>
          </span>
        </div>

        <h2 className="mt-4 text-center text-xl font-bold tracking-tight text-slate-900">
          {role ? roleTitles[role] : 'CarePluse Portal Sign In'}
        </h2>
        <p className="mt-1 text-center text-xs text-slate-500">
          {role
            ? mode === 'signin'
              ? 'Sign in to access your authorized workspace'
              : 'Complete registration with Gmail OTP verification'
            : 'Sign in to access your authorized workspace (Patient, Doctor, Hospital, or Admin)'}
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4 sm:px-0">
        <div className="bg-white py-8 px-6 shadow-sm border border-slate-200 rounded-2xl sm:px-10">
          {errorMessage && (
            <div className="mb-4">
              <InfoBox variant="danger">{errorMessage}</InfoBox>
            </div>
          )}

          {successMessage && !showForgotPassword && step === 'form' && (
            <div className="mb-4">
              <InfoBox variant="success">{successMessage}</InfoBox>
            </div>
          )}

          {/* ── Forgot Password Flow ───────────────────────────────────── */}
          {showForgotPassword ? (
            <div className="space-y-5">
              <div className="text-center">
                <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-2">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-slate-900">Reset Your Password</h3>
                <p className="text-xs text-slate-500 mt-1">
                  {resetStep === 'contact' && 'Enter your registered email address. The OTP will be sent to that email.'}
                  {resetStep === 'otp' && (
                    <>
                      Enter the 6-digit code sent to:{' '}
                      <span className="font-semibold text-teal-700">{resetMaskedEmail}</span>
                    </>
                  )}
                  {resetStep === 'newpass' && 'Choose a strong new password.'}
                </p>
              </div>

              {resetStep === 'contact' && (
                <form onSubmit={handleResetRequestOtp} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Registered Email Address
                    </label>
                    <div className="mt-1 relative rounded-md shadow-xs">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Mail className="h-4 w-4" />
                      </div>
                      <input
                        type="text"
                        required
                        value={resetContact}
                        onChange={(e) => setResetContact(e.target.value)}
                        placeholder="user@example.com or +91 98765 43210"
                        className="block w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs transition flex items-center justify-center gap-2"
                  >
                    {isLoading ? <LoadingSpinner size="sm" /> : <ArrowRight className="w-4 h-4" />}
                    Send Reset Code
                  </button>
                </form>
              )}

              {resetStep === 'otp' && (
                <div className="space-y-4">
                  {successMessage && (
                    <InfoBox variant="success">{successMessage}</InfoBox>
                  )}
                  {resetMaskedEmail && (
                    <div className="text-center">
                      <div className="font-mono font-bold text-xs text-teal-700 bg-teal-50 py-1.5 px-3 rounded-lg inline-block">
                        {resetMaskedEmail}
                      </div>
                    </div>
                  )}
                  <OTPInput value={resetOtp} onChange={setResetOtp} disabled={isLoading} />
                  <button
                    type="button"
                    onClick={handleResetVerifyOtp}
                    disabled={isLoading}
                    className="w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs transition flex items-center justify-center gap-2"
                  >
                    {isLoading ? <LoadingSpinner size="sm" /> : <CheckCircle2 className="w-4 h-4" />}
                    Verify Code
                  </button>
                </div>
              )}

              {resetStep === 'newpass' && (
                <form onSubmit={handleResetChangePassword} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">New Password</label>
                    <div className="mt-1 relative rounded-md shadow-xs">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Lock className="h-4 w-4" />
                      </div>
                      <input
                        type="password"
                        required
                        value={resetNewPassword}
                        onChange={(e) => setResetNewPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        className="block w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Confirm New Password</label>
                    <div className="mt-1 relative rounded-md shadow-xs">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Lock className="h-4 w-4" />
                      </div>
                      <input
                        type="password"
                        required
                        value={resetConfirmPassword}
                        onChange={(e) => setResetConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="block w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs transition flex items-center justify-center gap-2"
                  >
                    {isLoading ? <LoadingSpinner size="sm" /> : <CheckCircle2 className="w-4 h-4" />}
                    Set New Password
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={handleCancelForgotPassword}
                className="w-full text-xs text-slate-500 hover:text-slate-800 text-center pt-2"
              >
                ← Back to Sign In
              </button>
            </div>
          ) : (
            <>
          {step === 'pending_approval' ? (
            <div className="text-center py-4">
              <div className="w-14 h-14 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-4">
                <Clock className="w-8 h-8" />
              </div>
              <h3 className="text-base font-bold text-slate-900">Application Submitted for Review</h3>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                Thank you for verifying your contact details. As a {role === 'doctor' ? 'licensed physician' : 'healthcare organization'}, your credentials have been forwarded to the portal administrator for verification per healthcare regulatory compliance.
              </p>
              <div className="mt-4 p-3 bg-slate-50 rounded-xl border border-slate-200 text-left text-xs space-y-1 text-slate-600">
                <div><span className="font-semibold">Registered Entity:</span> {role === 'doctor' ? name : hospitalName}</div>
                <div><span className="font-semibold">Identifier:</span> {role === 'doctor' ? licenseNumber : registrationNumber}</div>
                <div><span className="font-semibold">Status:</span> <span className="text-amber-600 font-bold">Pending Admin Verification</span></div>
              </div>
              <button
                type="button"
                onClick={onBack}
                className="mt-6 w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs transition"
              >
                Return to Home
              </button>
            </div>
          ) : step === 'otp' ? (
            /* OTP Verification Step (Gmail Verification) */
            <div className="space-y-6">
              <div className="text-center">
                <div className="w-12 h-12 rounded-full bg-teal-50 text-teal-600 flex items-center justify-center mx-auto mb-2">
                  <Mail className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-slate-900">Verify Gmail / Email OTP</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Enter the 6-digit cryptographic verification code sent to your Gmail inbox:
                </p>
                <div className="mt-1 font-mono font-bold text-xs text-teal-700 bg-teal-50 py-1 px-3 rounded-lg inline-block">
                  {email}
                </div>
              </div>

              <div className="py-2">
                <OTPInput value={otpCode} onChange={setOtpCode} disabled={isLoading} />
              </div>

              <p className="text-[11px] text-center text-slate-400">
                Check your Gmail inbox (or spam folder) for the verification code. No SMS is sent.
              </p>

              <button
                type="button"
                onClick={handleVerifyOTPAndRegister}
                disabled={isLoading}
                className="w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs transition flex items-center justify-center gap-2"
              >
                {isLoading ? <LoadingSpinner size="sm" /> : <CheckCircle2 className="w-4 h-4" />}
                Verify Email OTP & Complete Registration
              </button>

              <button
                type="button"
                onClick={() => setStep('form')}
                className="w-full text-xs text-slate-500 hover:text-slate-800 text-center"
              >
                Edit Registration Details
              </button>
            </div>
          ) : mode === 'signin' ? (
            /* Sign In Form */
            <form onSubmit={handleSignIn} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Email Address</label>
                <div className="mt-1 relative rounded-md shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Mail className="h-4 w-4" />
                  </div>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={role === 'admin' ? 'admin@carepluse.in' : 'user@example.com'}
                    className="block w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Password</label>
                <div className="mt-1 relative rounded-md shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Lock className="h-4 w-4" />
                  </div>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="block w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                  />
                </div>
              </div>

              {role === 'admin' && (
                <div className="text-[11px] text-slate-500 bg-slate-50 p-2 rounded-lg border border-slate-200">
                  Administrator access is restricted to authorised system administrators only.
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs transition flex items-center justify-center gap-2 mt-4"
              >
                {isLoading ? <LoadingSpinner size="sm" /> : <ArrowRight className="w-4 h-4" />}
                Sign In
              </button>

              <div className="text-center pt-3 border-t border-slate-100 space-y-2">
                {role ? (
                  role !== 'admin' && (
                    <button
                      type="button"
                      onClick={() => onSwitchMode('signup')}
                      className="text-xs text-teal-600 hover:text-teal-800 font-medium block w-full"
                    >
                      Don't have an account? Sign Up with Gmail OTP
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={onBack}
                    className="text-xs text-teal-600 hover:text-teal-800 font-medium block w-full"
                  >
                    Don't have an account? Choose your role to register
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowForgotPassword(true);
                    setErrorMessage('');
                    setSuccessMessage('');
                  }}
                  className="text-xs text-slate-500 hover:text-slate-700 font-medium"
                >
                  Forgot password?
                </button>
              </div>
            </form>
          ) : (
            /* Sign Up Form */
            <form onSubmit={handleInitiateSignup} className="space-y-4">
              {role === 'hospital' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Hospital / Facility Name</label>
                  <div className="mt-1 relative rounded-md shadow-xs">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Building2 className="h-4 w-4" />
                    </div>
                    <input
                      type="text"
                      required
                      value={hospitalName}
                      onChange={(e) => setHospitalName(e.target.value)}
                      placeholder="e.g. Apollo Specialty Hospital"
                      className="block w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Full Name</label>
                  <div className="mt-1 relative rounded-md shadow-xs">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <User className="h-4 w-4" />
                    </div>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={role === 'doctor' ? 'e.g. Dr. Rajesh Deshmukh' : 'e.g. Arjun Mehta'}
                      className="block w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Gmail / Email Address <span className="text-teal-600 font-normal">(Verification OTP delivered here)</span>
                </label>
                <div className="mt-1 relative rounded-md shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Mail className="h-4 w-4" />
                  </div>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="user@gmail.com"
                    className="block w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Mobile Number <span className="text-red-500">*</span>
                  <span className="text-teal-600 font-normal ml-1">(Must be 10 digits)</span>
                </label>
                <div className="mt-1 relative rounded-md shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Phone className="h-4 w-4" />
                  </div>
                  <input
                    type="tel"
                    required
                    maxLength={10}
                    value={phone}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                      setPhone(digits);
                    }}
                    placeholder="10-digit mobile number (e.g. 9876543210)"
                    className="block w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                  />
                </div>
                {phone && phone.replace(/\D/g, '').length < 10 && (
                  <p className="mt-1 text-[11px] text-amber-600">
                    {10 - phone.replace(/\D/g, '').length} more digit{10 - phone.replace(/\D/g, '').length > 1 ? 's' : ''} required (must be exactly 10 digits)
                  </p>
                )}
                {phone && phone.replace(/\D/g, '').length === 10 && (
                  <p className="mt-1 text-[11px] text-teal-600 flex items-center gap-1 font-medium">
                    <CheckCircle2 className="w-3 h-3" /> Valid 10-digit mobile number
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Password</label>
                <div className="mt-1 relative rounded-md shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Lock className="h-4 w-4" />
                  </div>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="block w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                  />
                </div>
              </div>

              {/* Doctor specific fields */}
              {role === 'doctor' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Medical Council Registration / License No.</label>
                    <input
                      type="text"
                      required
                      value={licenseNumber}
                      onChange={(e) => setLicenseNumber(e.target.value)}
                      placeholder="e.g. MCI-2018-84729"
                      className="mt-1 block w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Clinical Specialization</label>
                    <input
                      type="text"
                      value={specialization}
                      onChange={(e) => setSpecialization(e.target.value)}
                      placeholder="e.g. Internal Medicine, Pulmonology"
                      className="mt-1 block w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                    />
                  </div>
                </>
              )}

              {/* Hospital specific fields */}
              {role === 'hospital' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Registration / Clinical Establishment No.</label>
                    <input
                      type="text"
                      required
                      value={registrationNumber}
                      onChange={(e) => setRegistrationNumber(e.target.value)}
                      placeholder="e.g. HOSP-REG-2023-891"
                      className="mt-1 block w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Facility Address</label>
                    <input
                      type="text"
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="City, State, PIN"
                      className="mt-1 block w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-xs transition flex items-center justify-center gap-2 mt-4"
              >
                {isLoading ? <LoadingSpinner size="sm" /> : <Mail className="w-4 h-4" />}
                Send Gmail Verification OTP
              </button>

              <div className="text-center pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onSwitchMode('signin')}
                  className="text-xs text-teal-600 hover:text-teal-800 font-medium"
                >
                  Already have an account? Sign In
                </button>
              </div>
            </form>
          )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
