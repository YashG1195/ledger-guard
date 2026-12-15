import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { jwtDecode } from 'jwt-decode';
import { useAuthStore } from '../store/authStore.js';

export function useAuth() {
  const session = useAuthStore(useShallow((state) => ({
    token: state.token,
    user: state.user,
    tenant: state.tenant,
    isAuthenticated: state.isAuthenticated,
    expiresAt: state.expiresAt,
    loading: state.loading,
    error: state.error,
    login: state.login,
    logout: state.logout,
    setSession: state.setSession,
  })));

  const claimsForDisplay = useMemo(() => {
    if (!session.token) return null;
    try {
      return jwtDecode(session.token);
    } catch {
      return null;
    }
  }, [session.token]);

  return {
    ...session,
    tenantName: session.tenant?.name || session.tenant?.orgId || session.user?.orgId || claimsForDisplay?.orgId || 'Organization',
    displayExpiresAt: session.expiresAt || (Number.isFinite(claimsForDisplay?.exp) ? claimsForDisplay.exp * 1000 : null),
  };
}
