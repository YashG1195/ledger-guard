import { create } from 'zustand';
import { registerStoreResetter } from './index.js';

const toastTimers = new Map();
const exitTimers = new Map();
let nextToastId = 0;

function clearTimers() {
  for (const timer of toastTimers.values()) window.clearTimeout(timer);
  for (const timer of exitTimers.values()) window.clearTimeout(timer);
  toastTimers.clear();
  exitTimers.clear();
}

export const useToastStore = create((set, get) => ({
  toasts: [],
  addToast: (message, type = 'success') => {
    const id = globalThis.crypto?.randomUUID?.() || `toast-${Date.now()}-${nextToastId++}`;
    set((state) => ({ toasts: [...state.toasts, { id, message, type, leaving: false }] }));
    const timer = window.setTimeout(() => get().removeToast(id), 5000);
    toastTimers.set(id, timer);
    return id;
  },
  removeToast: (id) => {
    const toastTimer = toastTimers.get(id);
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimers.delete(id);
    set((state) => ({
      toasts: state.toasts.map((toast) => toast.id === id ? { ...toast, leaving: true } : toast),
    }));
    const previousExitTimer = exitTimers.get(id);
    if (previousExitTimer) window.clearTimeout(previousExitTimer);
    const exitTimer = window.setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
      exitTimers.delete(id);
    }, 220);
    exitTimers.set(id, exitTimer);
  },
  reset: () => {
    clearTimers();
    set({ toasts: [] });
  },
}));

registerStoreResetter('toast', () => useToastStore.getState().reset());
