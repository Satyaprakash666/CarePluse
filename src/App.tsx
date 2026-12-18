import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { User, Case, Message, Role, DoctorAccessScope, DoctorAccessSession } from './types';
import { LandingPage } from './components/auth/LandingPage';
import { AuthPages } from './components/auth/AuthPages';
import { MainWorkspace } from './components/layout/MainWorkspace';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { getAuthToken, clearAuthToken } from './utils/authStorage';

// Helper: get the JWT token stored for this tab
function getToken(): string {
  return getAuthToken();
}

export const App: React.FC = () => {
  // Check if current route is /admin
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => {
    return window.location.pathname === '/admin' || window.location.hash === '#/admin';
  });

  // Authentication session state
  const [currentUser, setCurrentUser] = useState<User | null>(null);

  const [authRole, setAuthRole] = useState<Role | null>('patient');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [isAuthOpen, setIsAuthOpen] = useState(false);

  // Cases state — starts empty; populated from backend after login
  const [cases, setCases] = useState<Case[]>([]);
  const [activeCaseCode, setActiveCaseCode] = useState<string>('');

  // Doctor Access Session State (Mandatory Fresh OTP verification)
  const [doctorAccessSession, setDoctorAccessSession] = useState<DoctorAccessSession | null>(null);

  // Medical history state (indexed by caseCode) — populated from backend
  const [historyRecords, setHistoryRecords] = useState<Record<string, Message[]>>({});

  // Listen to browser URL changes
  useEffect(() => {
    const handlePopState = () => {
      const isAdm = window.location.pathname === '/admin' || window.location.hash === '#/admin';
      setIsAdminRoute(isAdm);
      if (isAdm && (!currentUser || currentUser.role !== 'admin')) {
        setAuthRole('admin');
        setAuthMode('signin');
        setIsAuthOpen(true);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [currentUser]);

  // Fetch cases for current user from backend
  const fetchCases = useCallback(async (user: User, sessionToken?: string) => {
    const token = getToken();
    if (!token) return;
    try {
      const headers: Record<string, string> = {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      };
      if (sessionToken) {
        headers['X-Doctor-Access-Session'] = sessionToken;
      }
      const res = await fetch('/api/cases', { headers });
      if (!res.ok) return;
      const data = await res.json();
      const fetchedCases: Case[] = (data.cases || []).map((c: any) => ({
        id: c.id,
        caseCode: c.caseCode,
        title: c.title,
        patientId: c.patientId,
        patientName: c.patientName,
        patientMobile: c.patientMobile || '',
        patientEmail: c.patientEmail || '',
        responsibleDoctorId: c.responsibleDoctorId || undefined,
        responsibleDoctorName: c.responsibleDoctorName || '',
        responsibleDoctorEmail: c.responsibleDoctorEmail || '',
        hospitalName: c.hospitalName || '',
        hospitalEmail: c.hospitalEmail || '',
        verificationStatus: (c.verificationStatus || 'unverified').toUpperCase() as Case['verificationStatus'],
        lifecycleStatus: (c.lifecycleStatus || 'open').toUpperCase() as Case['lifecycleStatus'],
        isHidden: false,
        chiefComplaint: c.chiefComplaint || '',
        summary: c.chiefComplaint || '',
        tags: [],
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      }));
      setCases(fetchedCases);
      if (fetchedCases.length > 0 && !activeCaseCode) {
        setActiveCaseCode(fetchedCases[0].caseCode);
      }
    } catch {
      // Network error — cases stay empty
    }
  }, [activeCaseCode]);

  // Fetch history for a specific case from backend
  const fetchHistory = useCallback(async (caseId: string, sessionToken?: string) => {
    const token = getToken();
    if (!token || !caseId) return;
    try {
      const headers: Record<string, string> = {
        'Authorization': `Bearer ${token}`,
      };
      if (sessionToken) {
        headers['X-Doctor-Access-Session'] = sessionToken;
      }
      const res = await fetch(`/api/cases/${caseId}/history`, { headers });
      if (!res.ok) return;
      const data = await res.json();
      const msgs: Message[] = (data.entries || []).map((e: any) => ({
        id: e.id,
        caseId: e.caseId,
        caseCode: e.caseCode,
        authorId: e.authorId,
        authorRole: e.authorRole,
        authorName: e.authorName,
        content: e.content,
        entryType: e.entryType,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
        isEdited: e.isEdited,
        isAiGenerated: e.isAiGenerated,
        editAudits: e.editAudits || [],
        attachments: e.attachments || [],
      }));
      const caseCode = data.caseCode;
      if (caseCode) {
        setHistoryRecords(prev => ({ ...prev, [caseCode]: msgs }));
      }
    } catch {
      // Network error — history stays empty
    }
  }, []);

  // Handle direct /admin navigation from landing or URL
  const handleNavigateAdmin = () => {
    window.history.pushState({}, '', '/admin');
    setIsAdminRoute(true);
    setAuthRole('admin');
    setAuthMode('signin');
    setIsAuthOpen(true);
  };

  const handleSelectRoleFromLanding = (role: Role | null, mode: 'signin' | 'signup') => {
    setAuthRole(role);
    setAuthMode(mode);
    setIsAuthOpen(true);
  };

  const handleAuthSuccess = async (user: User) => {
    setCurrentUser(user);
    setIsAuthOpen(false);
    // Fetch the real cases for this user immediately after login
    if (user.role !== 'admin') {
      await fetchCases(user);
    }
  };

  const handleSignOut = () => {
    const signingOutRole = currentUser?.role;
    setCurrentUser(null);
    setDoctorAccessSession(null);
    setCases([]);
    setHistoryRecords({});
    setActiveCaseCode('');
    clearAuthToken(signingOutRole);
    setIsAuthOpen(false);
    if (isAdminRoute) {
      window.history.pushState({}, '', '/');
      setIsAdminRoute(false);
    }
  };

  // Doctor Access Granted Callback
  const handleDoctorAccessGranted = async (
    scope: DoctorAccessScope,
    sessionToken: string,
    selectedCaseCode?: string,
    patientProfile?: any
  ) => {
    if (!patientProfile?.id && !patientProfile?.patientId) {
      console.error('Doctor access granted but patient profile is missing.');
      return;
    }
    const session: DoctorAccessSession = {
      sessionToken,
      scope,
      patientId: patientProfile.id || patientProfile.patientId,
      patientName: patientProfile.name || patientProfile.patientName,
      patientMobile: patientProfile.phone || patientProfile.patientMobile || '',
      caseCode: scope === 'case' ? selectedCaseCode : undefined,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      patientProfile,
    };
    setDoctorAccessSession(session);
    if (selectedCaseCode) {
      setActiveCaseCode(selectedCaseCode);
    }
    // Fetch the real patient cases using the new session token
    if (currentUser) {
      await fetchCases(currentUser, sessionToken);
    }
  };

  // Doctor End Session Callback
  const handleDoctorEndSession = async () => {
    if (doctorAccessSession?.sessionToken) {
      try {
        const token = getToken();
        await fetch('/api/cases/access/end-session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            'X-Doctor-Access-Session': doctorAccessSession.sessionToken,
          },
          body: JSON.stringify({ session_token: doctorAccessSession.sessionToken }),
        });
      } catch { }
    }
    setDoctorAccessSession(null);
    setCases([]);
    setHistoryRecords({});
    setActiveCaseCode('');
  };

  // Filter and sort cases visible to the active user (most recent activity first)
  const visibleCases = useMemo(() => {
    const sortByRecent = (list: Case[]) =>
      [...list].sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
      );

    if (currentUser?.role === 'patient') {
      return sortByRecent(cases);
    }

    if (currentUser?.role === 'doctor') {
      // Mandatory Fresh OTP rule: doctor login session does not automatically authorize viewing patient records
      if (!doctorAccessSession) {
        return [];
      }
      // Option A: Specific Case Access Only
      if (doctorAccessSession.scope === 'case') {
        return sortByRecent(
          cases.filter(
            (c) => c.caseCode.toUpperCase() === (doctorAccessSession.caseCode || '').toUpperCase() && !c.isHidden
          )
        );
      }
      // Option B: Patient Scope (all eligible non-hidden cases for patient)
      if (doctorAccessSession.scope === 'patient') {
        return sortByRecent(
          cases.filter((c) => {
            if (c.isHidden) return false;
            if (doctorAccessSession.patientId && c.patientId) {
              return c.patientId === doctorAccessSession.patientId;
            }
            return true;
          })
        );
      }
      return [];
    }

    if (currentUser?.role === 'hospital') {
      return sortByRecent(cases.filter((c) => !c.isHidden));
    }

    return sortByRecent(cases);
  }, [cases, currentUser, doctorAccessSession]);

  const activeCase: Case | null =
    visibleCases.find((c) => c.caseCode === activeCaseCode) ||
    visibleCases[0] ||
    cases.find((c) => c.caseCode === activeCaseCode) ||
    cases[0] ||
    null;

  const activeMessages = historyRecords[activeCase?.caseCode || ''] || [];

  // Fetch history when active case changes
  useEffect(() => {
    if (activeCase?.id) {
      fetchHistory(activeCase.id, doctorAccessSession?.sessionToken);
    }
  }, [activeCase?.id, doctorAccessSession?.sessionToken, fetchHistory]);

  // Case operations — all hit the backend
  const handleCreateCase = async (title: string, complaint: string) => {
    const token = getToken();
    if (!token || !currentUser) return;
    try {
      const res = await fetch('/api/cases', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ title, chiefComplaint: complaint }),
      });
      if (!res.ok) return;
      const data = await res.json();
      const newCase: Case = {
        id: data.case.id,
        caseCode: data.case.caseCode,
        title: data.case.title,
        patientId: currentUser.id,
        patientName: currentUser.name,
        patientMobile: currentUser.phone || '',
        verificationStatus: (data.case.verificationStatus || 'UNVERIFIED').toUpperCase() as Case['verificationStatus'],
        lifecycleStatus: 'OPEN',
        isHidden: false,
        chiefComplaint: complaint,
        summary: complaint,
        tags: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setCases((prev) => [newCase, ...prev]);
      setActiveCaseCode(data.case.caseCode);
    } catch { }
  };

  // Hiding a case — backend call
  const handleHideCase = async (caseId: string) => {
    const token = getToken();
    if (!token) return;
    try {
      const res = await fetch(`/api/cases/${caseId}/hide`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
      });
      if (res.ok) {
        setCases((prev) => prev.map((c) => (c.id === caseId ? { ...c, isHidden: true } : c)));
      }
    } catch { }
  };

  const handleUnhideCase = async (caseId: string) => {
    const token = getToken();
    if (!token) return;
    try {
      const res = await fetch(`/api/cases/${caseId}/unhide`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
      });
      if (res.ok) {
        setCases((prev) => prev.map((c) => (c.id === caseId ? { ...c, isHidden: false } : c)));
      }
    } catch { }
  };

  // Only a doctor can close a case
  const handleCloseCase = async (caseId: string) => {
    const token = getToken();
    if (!token) return;
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      };
      if (doctorAccessSession?.sessionToken) {
        headers['X-Doctor-Access-Session'] = doctorAccessSession.sessionToken;
      }
      const res = await fetch(`/api/cases/${caseId}/close`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ reason: 'Clinical resolution by physician' }),
      });
      if (res.ok) {
        setCases((prev) =>
          prev.map((c) =>
            c.id === caseId ? { ...c, lifecycleStatus: 'CLOSED', updatedAt: new Date().toISOString() } : c
          )
        );
      }
    } catch { }
  };

  const handleReopenCase = async (caseId: string) => {
    const token = getToken();
    if (!token) return;
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      };
      if (doctorAccessSession?.sessionToken) {
        headers['X-Doctor-Access-Session'] = doctorAccessSession.sessionToken;
      }
      const res = await fetch(`/api/cases/${caseId}/reopen`, {
        method: 'POST',
        headers,
      });
      if (res.ok) {
        setCases((prev) =>
          prev.map((c) =>
            c.id === caseId ? { ...c, lifecycleStatus: 'OPEN', updatedAt: new Date().toISOString() } : c
          )
        );
      }
    } catch { }
  };

  const handleVerifyCase = async (caseId: string) => {
    // Verification is a clinical action done by doctor or hospital via backend
    const token = getToken();
    if (!token) return;
    try {
      const headers: Record<string, string> = {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      };
      if (doctorAccessSession?.sessionToken) {
        headers['X-Doctor-Access-Session'] = doctorAccessSession.sessionToken;
      }
      const res = await fetch(`/api/cases/${caseId}/verify`, {
        method: 'POST',
        headers,
      });
      if (res.ok) {
        setCases((prev) =>
          prev.map((c) =>
            c.id === caseId || c.caseCode === caseId
              ? { ...c, verificationStatus: 'VERIFIED', updatedAt: new Date().toISOString() }
              : c
          )
        );
      }
    } catch {
      // Fallback optimistic update
      setCases((prev) =>
        prev.map((c) =>
          c.id === caseId || c.caseCode === caseId
            ? { ...c, verificationStatus: 'VERIFIED', updatedAt: new Date().toISOString() }
            : c
        )
      );
    }
  };

  const handleTakeResponsibility = async (caseId: string) => {
    const token = getToken();
    if (!token) return;
    try {
      const headers: Record<string, string> = {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      };
      if (doctorAccessSession?.sessionToken) {
        headers['X-Doctor-Access-Session'] = doctorAccessSession.sessionToken;
      }
      const res = await fetch(`/api/cases/${caseId}/take-responsibility`, {
        method: 'POST',
        headers,
      });
      if (!res.ok) return;
      const data = await res.json();
      const updated = data.case;
      setCases((prev) =>
        prev.map((c) =>
          c.id === caseId || c.caseCode === caseId
            ? {
                ...c,
                responsibleDoctorId: updated?.responsibleDoctorId ?? currentUser?.id,
                responsibleDoctorName: updated?.responsibleDoctorName ?? currentUser?.name,
                responsibleDoctorEmail: updated?.responsibleDoctorEmail ?? currentUser?.email,
                hospitalName: updated?.hospitalName ?? c.hospitalName,
                hospitalEmail: updated?.hospitalEmail ?? c.hospitalEmail,
              }
            : c
        )
      );
    } catch { }
  };

  // Add entry to permanent Medi History — backend call
  const handleSendMessage = async (
    content: string,
    entryType: Message['entryType'],
    attachment?: any
  ) => {
    if (!currentUser || !activeCase) return;
    const token = getToken();
    if (!token) return;
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      };
      if (doctorAccessSession?.sessionToken) {
        headers['X-Doctor-Access-Session'] = doctorAccessSession.sessionToken;
      }
      const res = await fetch(`/api/cases/${activeCase.id}/history`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          content,
          entryType,
          isAiGenerated: false,
          ...(attachment ? { attachment } : {}),
        }),
      });
      if (!res.ok) return;
      const data = await res.json();
      const now = new Date().toISOString();
      const newMsg: Message = {
        id: data.entry?.id || `msg-${Date.now()}`,
        caseId: activeCase.id,
        caseCode: activeCase.caseCode,
        authorId: currentUser.id,
        authorRole: currentUser.role,
        authorName: currentUser.name,
        content,
        entryType,
        createdAt: data.entry?.createdAt || now,
        updatedAt: data.entry?.updatedAt || now,
        attachments: data.entry?.attachments?.length
          ? data.entry.attachments
          : (attachment ? [attachment] : undefined),
      };
      setHistoryRecords((prev) => ({
        ...prev,
        [activeCase.caseCode]: [...(prev[activeCase.caseCode] || []), newMsg],
      }));
      setCases((prev) =>
        prev.map((c) => (c.id === activeCase.id ? { ...c, updatedAt: now } : c))
      );
    } catch { }
  };

  // Edit entry preserving audit trail — backend call
  const handleEditMessage = async (
    messageId: string,
    newContent: string,
    reason: string,
    aiMessageId?: string
  ): Promise<boolean> => {
    if (!currentUser || !activeCase) return false;
    const token = getToken();
    if (!token) return false;
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      };
      if (doctorAccessSession?.sessionToken) {
        headers['X-Doctor-Access-Session'] = doctorAccessSession.sessionToken;
      }
      const res = await fetch(`/api/cases/${activeCase.id}/history/${messageId}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          content: newContent,
          reason,
          ...(aiMessageId ? { aiMessageId } : {}),
        }),
      });
      if (res.status === 409) return true;
      if (!res.ok) return false;
      const now = new Date().toISOString();
      setHistoryRecords((prev) => {
        const caseMsgs = prev[activeCase.caseCode] || [];
        const updated = caseMsgs.map((msg) => {
          if (msg.id === messageId) {
            const editAudit = {
              id: `audit-${Date.now()}`,
              editedByName: currentUser.name,
              previousContent: msg.content,
              reason,
              editedAt: now,
            };
            return {
              ...msg,
              content: newContent,
              updatedAt: now,
              isEdited: true,
              editAudits: [...(msg.editAudits || []), editAudit],
            };
          }
          return msg;
        });
        return { ...prev, [activeCase.caseCode]: updated };
      });
      setCases((prev) =>
        prev.map((c) => (c.id === activeCase.id ? { ...c, updatedAt: now } : c))
      );
      return true;
    } catch {
      return false;
    }
  };

  // 1. If user is authenticated as Admin (or route is /admin and admin user authenticated)
  if (currentUser?.role === 'admin') {
    return <AdminDashboard currentUser={currentUser} onSignOut={handleSignOut} />;
  }

  // 2. If Auth modal/screen is open (Patient, Doctor, Hospital, or Admin login)
  if (isAuthOpen) {
    return (
      <AuthPages
        role={authRole}
        mode={authMode}
        onSuccess={handleAuthSuccess}
        onBack={() => {
          setIsAuthOpen(false);
          if (isAdminRoute) {
            window.history.pushState({}, '', '/');
            setIsAdminRoute(false);
          }
        }}
        onSwitchMode={(mode) => setAuthMode(mode)}
      />
    );
  }

  // 3. If User is Authenticated as Patient, Doctor, or Hospital: show Main Workspace
  if (currentUser) {
    return (
      <MainWorkspace
        currentUser={currentUser}
        cases={visibleCases}
        activeCase={activeCase}
        messages={activeMessages}
        doctorAccessSession={doctorAccessSession}
        onSelectCase={(code) => setActiveCaseCode(code)}
        onCreateCase={handleCreateCase}
        onHideCase={handleHideCase}
        onUnhideCase={handleUnhideCase}
        onCloseCase={handleCloseCase}
        onReopenCase={handleReopenCase}
        onVerifyCase={handleVerifyCase}
        onTakeResponsibility={handleTakeResponsibility}
        onSendMessage={handleSendMessage}
        onEditMessage={handleEditMessage}
        onAppendAiCommittedEntry={(entry) => {
          if (!activeCase) return;
          const code = entry.caseCode || activeCase.caseCode;
          const now = new Date().toISOString();
          setHistoryRecords((prev) => ({
            ...prev,
            [code]: [...(prev[code] || []), entry],
          }));
          setCases((prev) =>
            prev.map((c) => (c.id === activeCase.id ? { ...c, updatedAt: now } : c))
          );
        }}
        onCaseActivity={(caseId) => {
          const now = new Date().toISOString();
          setCases((prev) =>
            prev.map((c) => (c.id === caseId ? { ...c, updatedAt: now } : c))
          );
        }}
        onDoctorAccessGranted={handleDoctorAccessGranted}
        onDoctorEndSession={handleDoctorEndSession}
        onSignOut={handleSignOut}
        onUpdateCurrentUser={(updatedFields) => {
          setCurrentUser((prev) => (prev ? { ...prev, ...updatedFields } : null));
        }}
      />
    );
  }

  // 4. Default view: Onboarding Landing Page
  return (
    <LandingPage
      onSelectRole={handleSelectRoleFromLanding}
      onNavigateAdmin={handleNavigateAdmin}
    />
  );
};
export default App;
