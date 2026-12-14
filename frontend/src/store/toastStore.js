import { create } from 'zustand';

export const useToastStore = create((set) => ({
  toast: null,
  show: (message, tone = 'success') => {
    set({ toast: { message, tone } });
    window.setTimeout(() => set({ toast: null }), 3500);
  },
  dismiss: () => set({ toast: null }),
}));
