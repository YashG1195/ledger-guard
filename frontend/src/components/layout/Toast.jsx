import { useToastStore } from '../../store/toastStore.js';

export function Toast() {
  const toast = useToastStore((state) => state.toast);
  const dismiss = useToastStore((state) => state.dismiss);
  if (!toast) return null;
  const color = toast.tone === 'error' ? 'border-status-failed/20 bg-status-failed/10 text-status-failed' : 'border-status-success/20 bg-status-success/10 text-status-success';
  return <div role="status" className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${color}`}><button onClick={dismiss} className="text-left">{toast.message}</button></div>;
}
