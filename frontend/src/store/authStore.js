import { create } from 'zustand';
import { authApi } from '../services/api.js';
import { disconnectSocket } from '../services/socket.js';

export const useAuthStore = create((set) => ({
  token: sessionStorage.getItem('ledgerguard-token'),
  user: JSON.parse(sessionStorage.getItem('ledgerguard-user') || 'null'),
  loading: false, error: null,
  login: async (credentials) => {
    set({ loading: true, error: null });
    try {
      const result = await authApi.login(credentials);
      sessionStorage.setItem('ledgerguard-token', result.token);
      sessionStorage.setItem('ledgerguard-user', JSON.stringify(result.user));
      set({ token: result.token, user: result.user, loading: false });
      return true;
    } catch (error) { set({ error: error.response?.data?.error?.message || error.message, loading: false }); return false; }
  },
  logout: () => {
    disconnectSocket();
    sessionStorage.removeItem('ledgerguard-token');
    sessionStorage.removeItem('ledgerguard-user');
    sessionStorage.removeItem('ledgerguard-private-key');
    set({ token: null, user: null });
  },
}));
