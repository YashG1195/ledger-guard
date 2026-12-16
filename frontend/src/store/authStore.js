import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { authApi } from '../services/api.js';
import { disconnectSocket } from '../services/socket.js';
import { registerStoreResetter, resetAllStores } from './index.js';
import { clearSigningKeyMemory, setActiveSigningIdentity } from '../utils/crypto.js';

const initialState = {
  token: null,
  user: null,
  tenant: null,
  isAuthenticated: false,
  expiresAt: null,
  loading: false,
  error: null,
};

export const useAuthStore = create(
  persist(
    (set) => ({
      ...initialState,
      login: async (credentials) => {
        set({ loading: true, error: null });
        try {
          const session = await authApi.login(credentials);
          set({ loading: false });
          useAuthStore.getState().setSession(session);
          return true;
        } catch (error) {
          set({
            loading: false,
            error: error.response?.data?.error?.message || error.message || 'Sign in failed',
          });
          return false;
        }
      },
      logout: () => {
        disconnectSocket();
        clearSigningKeyMemory();
        resetAllStores();
        useAuthStore.persist.clearStorage();
      },
      setSession: ({ token, expiresIn, user = null, tenant = null } = {}) => {
        const resolvedTenant = tenant || (user?.orgId ? { orgId: user.orgId } : null);
        const current = useAuthStore.getState();
        if (current.token && current.token !== token) {
          clearSigningKeyMemory();
          resetAllStores();
        }
        set({
          token: token || null,
          user,
          tenant: resolvedTenant,
          isAuthenticated: Boolean(token),
          expiresAt: Number.isFinite(Number(expiresIn))
            ? Date.now() + Number(expiresIn) * 1000
            : null,
          loading: false,
          error: null,
        });
        if (resolvedTenant?.orgId && user?.userId) {
          setActiveSigningIdentity(resolvedTenant.orgId, user.userId);
        } else {
          clearSigningKeyMemory();
        }
      },
      reset: () => set(initialState),
    }),
    {
      name: 'ledgerguard-auth',
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => ({ token: state.token }),
      merge: (persistedState, currentState) => ({
        ...currentState,
        ...persistedState,
        isAuthenticated: Boolean(persistedState?.token),
        expiresAt: null,
      }),
    },
  ),
);

registerStoreResetter('auth', () => useAuthStore.getState().reset());
