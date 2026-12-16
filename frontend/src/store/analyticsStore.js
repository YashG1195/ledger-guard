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
let activeRequestId = 0;

export const useAnalyticsStore = create((set, get) => ({
  ...initialState,
  fetchAnalytics: async (range = get().range, granularity = get().granularity) => {
    const requestId = ++activeRequestId;
    set({ loading: true, error: null, range, granularity });
    try {
      const params = { range, granularity };
      const [usage, byResource, limits] = await Promise.all([
        analyticsApi.usage(params),
        analyticsApi.byResource(),
        analyticsApi.limits(),
      ]);
      if (requestId === activeRequestId) set({ usage, byResource, limits, loading: false });
    } catch (error) {
      if (requestId === activeRequestId) set({ error: errorMessage(error), loading: false });
    }
  },
  fetchAll: async () => {
    const requestId = ++activeRequestId;
    set({ loading: true, error: null });
    try {
      const params = { range: get().range, granularity: get().granularity };
      const [usage, summary, byResource, limits] = await Promise.all([
        analyticsApi.usage(params),
        analyticsApi.summary(),
        analyticsApi.byResource(),
        analyticsApi.limits(),
      ]);
      if (requestId === activeRequestId) set({ usage, summary, byResource, limits, loading: false });
    } catch (error) {
      if (requestId === activeRequestId) set({ error: errorMessage(error), loading: false });
    }
  },
  scheduleRefresh: () => {
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => get().fetchAnalytics(), 300);
  },
  reset: () => {
    activeRequestId += 1;
    window.clearTimeout(refreshTimer);
    set(initialState);
  },
}));

registerStoreResetter('analytics', () => useAnalyticsStore.getState().reset());
