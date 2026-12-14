export function EmptyState({ title, description, message, action, icon: Icon, className = '' }) {
  const supportingText = description || message;
  return (
    <div className={`flex min-h-40 flex-col items-center justify-center px-4 py-8 text-center sm:px-6 ${className}`}>
      {Icon && <div className="mb-3 grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-600"><Icon size={20} aria-hidden="true" /></div>}
      <h3 className="font-semibold text-ink">{title}</h3>
      {supportingText && <p className="mt-1 max-w-md text-sm leading-6 text-muted">{supportingText}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
