import { useId } from 'react';

export function Input({
  label,
  id,
  error,
  hint,
  'aria-describedby': externalDescribedBy,
  className = '',
  labelClassName = '',
  ...props
}) {
  const generatedId = useId();
  const inputId = id || `input-${generatedId}`;
  const messageId = `${inputId}-description`;
  const description = error || hint;
  const describedBy = [externalDescribedBy, description && messageId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="min-w-0 space-y-1.5">
      {label && (
        <label htmlFor={inputId} className={`block text-sm font-medium text-ink ${labelClassName}`}>
          {label}
          {props.required && <span aria-hidden="true" className="ml-1 text-status-failed">*</span>}
        </label>
      )}
      <input
        id={inputId}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        className={`min-h-11 w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-ink outline-none transition placeholder:text-muted/70 focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500/25 disabled:cursor-not-allowed disabled:bg-canvas disabled:text-muted ${error ? 'border-status-failed' : 'border-line'} ${className}`}
        {...props}
      />
      {description && (
        <p id={messageId} className={`text-xs ${error ? 'text-status-failed' : 'text-muted'}`}>
          {description}
        </p>
      )}
    </div>
  );
}
