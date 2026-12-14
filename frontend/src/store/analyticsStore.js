import { create } from 'zustand';
import { analyticsApi } from '../services/api.js';

export const useAnalyticsStore = create((set) => ({
  usage: null, summary: null, byResource: null, loading: false, error: null,
  fetchAll: async () => {
    set({ loading: true, error: null });
    try {
      const [usage, summary, byResource] = await Promise.all([analyticsApi.usage(), analyticsApi.summary(), analyticsApi.byResource()]);
      set({ usage, summary, byResource, loading: false });
    } catch (error) { set({ error: error.response?.data?.error?.message || error.message, loading: false }); }
  },
  reset: () => set({ usage: null, summary: null, byResource: null, loading: false, error: null }),
}));
