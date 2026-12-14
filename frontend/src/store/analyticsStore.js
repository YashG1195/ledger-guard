import { create } from 'zustand';
import { analyticsApi } from '../services/api.js';
import { registerStoreResetter } from './index.js';

const initialState = { usage: null, summary: null, byResource: null, loading: false, error: null };

export const useAnalyticsStore = create((set) => ({
  ...initialState,
  fetchAll: async () => {
    set({ loading: true, error: null });
    try {
      const [usage, summary, byResource] = await Promise.all([analyticsApi.usage(), analyticsApi.summary(), analyticsApi.byResource()]);
      set({ usage, summary, byResource, loading: false });
    } catch (error) { set({ error: error.response?.data?.error?.message || error.message, loading: false }); }
  },
  reset: () => set(initialState),
}));

registerStoreResetter('analytics', () => useAnalyticsStore.getState().reset());
