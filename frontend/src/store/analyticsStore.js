import { create } from 'zustand';
import { analyticsApi, errorMessage } from '../services/api.js';
import { registerStoreResetter } from './index.js';

const initialState = {
  usage: null,
  summary: null,
  byResource: null,
  limits: null,
  range: '30d',
  granularity: 'day',
  loading: false,
  error: null,
};

let refreshTimer;

export const useAnalyticsStore = create((set, get) => ({
  ...initialState,
  fetchAnalytics: async (range = get().range, granularity = get().granularity) => {
    set({ loading: true, error: null, range, granularity });
    try {
      const params = { range, granularity };
      const [usage, byResource, limits] = await Promise.all([
        analyticsApi.usage(params),
        analyticsApi.byResource(),
        analyticsApi.limits(),
      ]);
      set({ usage, byResource, limits, loading: false });
    } catch (error) {
      set({ error: errorMessage(error), loading: false });
    }
  },
  fetchAll: async () => {
    set({ loading: true, error: null });
    try {
      const params = { range: get().range, granularity: get().granularity };
      const [usage, summary, byResource, limits] = await Promise.all([
        analyticsApi.usage(params),
        analyticsApi.summary(),
        analyticsApi.byResource(),
        analyticsApi.limits(),
      ]);
      set({ usage, summary, byResource, limits, loading: false });
    } catch (error) {
      set({ error: errorMessage(error), loading: false });
    }
  },
  scheduleRefresh: () => {
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => get().fetchAnalytics(), 300);
  },
  reset: () => {
    window.clearTimeout(refreshTimer);
    set(initialState);
  },
}));

registerStoreResetter('analytics', () => useAnalyticsStore.getState().reset());
