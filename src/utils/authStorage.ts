const USER_TOKEN_KEY = 'carepluse_token';
const ADMIN_TOKEN_KEY = 'carepluse_admin_token';

/**
 * Persist JWT safely across browser tabs:
 * - Always stores the active tab's JWT in sessionStorage (isolated per tab).
 * - Stores Admin JWT under a dedicated key (`carepluse_admin_token`) so logging in
 *   as a Patient/Doctor/Hospital in another tab NEVER overwrites the Admin session.
 */
export function setAuthToken(token: string, role?: string): void {
  if (!token) return;
  if (role === 'admin') {
    sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    localStorage.setItem(ADMIN_TOKEN_KEY, token);
    sessionStorage.setItem(USER_TOKEN_KEY, token);
    return;
  }
  sessionStorage.setItem(USER_TOKEN_KEY, token);
  localStorage.setItem(USER_TOKEN_KEY, token);
}

/**
 * Retrieve the active tab's JWT (preferring per-tab sessionStorage).
 * For admin operations, reads the dedicated admin token first.
 */
export function getAuthToken(role?: string): string {
  if (role === 'admin') {
    return (
      sessionStorage.getItem(ADMIN_TOKEN_KEY) ||
      localStorage.getItem(ADMIN_TOKEN_KEY) ||
      sessionStorage.getItem(USER_TOKEN_KEY) ||
      localStorage.getItem(USER_TOKEN_KEY) ||
      ''
    );
  }
  return (
    sessionStorage.getItem(USER_TOKEN_KEY) ||
    localStorage.getItem(USER_TOKEN_KEY) ||
    ''
  );
}

/**
 * Clear JWT on sign out without terminating sessions in unrelated tabs/roles.
 */
export function clearAuthToken(role?: string): void {
  if (role === 'admin') {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    sessionStorage.removeItem(USER_TOKEN_KEY);
    return;
  }
  sessionStorage.removeItem(USER_TOKEN_KEY);
  localStorage.removeItem(USER_TOKEN_KEY);
}
