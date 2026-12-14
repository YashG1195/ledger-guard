import { create } from 'zustand';
import { registerStoreResetter } from './index.js';

let toastTimer;
const initialState = { toast: null };

export const useToastStore = create((set) => ({
  ...initialState,
  show: (message, tone = 'success') => {
    window.clearTimeout(toastTimer);
    set({ toast: { message, tone } });
    toastTimer = window.setTimeout(() => set({ toast: null }), 3500);
  },
  dismiss: () => {
    window.clearTimeout(toastTimer);
    set({ toast: null });
  },
  reset: () => {
    window.clearTimeout(toastTimer);
    set(initialState);
  },
}));

registerStoreResetter('toast', () => useToastStore.getState().reset());
