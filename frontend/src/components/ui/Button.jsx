export function Button({ children, variant = 'primary', className = '', ...props }) {
  const styles = variant === 'secondary'
    ? 'border border-line bg-white text-ink hover:bg-canvas'
    : variant === 'quiet'
      ? 'text-muted hover:bg-canvas hover:text-ink'
      : 'bg-brand-600 text-white shadow-sm hover:bg-brand-700';
  return <button className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`} {...props}>{children}</button>;
}
