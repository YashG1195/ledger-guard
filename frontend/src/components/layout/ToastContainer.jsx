import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, RotateCcw, X } from 'lucide-react';
import { useToastStore } from '../../store/toastStore.js';

const styles = {
  success: { icon: CheckCircle2, classes: 'border-status-success/20 bg-white text-status-success' },
  failure: { icon: AlertCircle, classes: 'border-status-failed/20 bg-white text-status-failed' },
  error: { icon: AlertCircle, classes: 'border-status-failed/20 bg-white text-status-failed' },
  warning: { icon: AlertCircle, classes: 'border-status-pending/20 bg-white text-status-pending' },
  rollback: { icon: RotateCcw, classes: 'border-status-rolled-back/20 bg-white text-status-rolled-back' },
  info: { icon: Info, classes: 'border-brand-100 bg-white text-brand-700' },
};

export function ToastContainer() {
  const toasts = useToastStore((state) => state.toasts);
  const removeToast = useToastStore((state) => state.removeToast);
  const [enteredIds, setEnteredIds] = useState(() => new Set());

  useEffect(() => {
    const activeIds = new Set(toasts.map((toast) => toast.id));
    setEnteredIds((current) => {
      const next = new Set([...current].filter((id) => activeIds.has(id)));
      return next.size === current.size ? current : next;
    });

    const newIds = toasts
      .filter((toast) => !toast.leaving && !enteredIds.has(toast.id))
      .map((toast) => toast.id);
    if (!newIds.length) return undefined;

    const frame = window.requestAnimationFrame(() => {
      setEnteredIds((current) => new Set([...current, ...newIds]));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [toasts, enteredIds]);

  return (
    <div aria-live="polite" aria-relevant="additions removals" className="fixed right-4 top-4 z-[100] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-3 sm:right-6 sm:top-6">
      {toasts.map((toast) => {
        const style = styles[toast.type] || styles.info;
        const Icon = style.icon;
        return (
          <div
            key={toast.id}
            role="status"
            className={`flex items-start gap-3 rounded-xl border px-4 py-3 shadow-lg transition-all duration-200 ease-out ${style.classes} ${toast.leaving || !enteredIds.has(toast.id) ? 'translate-x-3 opacity-0' : 'translate-x-0 opacity-100'}`}
          >
            <Icon size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p className="min-w-0 flex-1 break-words text-sm font-medium text-ink">{toast.message}</p>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => removeToast(toast.id)}
              className="grid size-7 shrink-0 place-items-center rounded-md text-muted hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
