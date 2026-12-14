export function Panel({ children, className = '' }) {
  return <section className={`rounded-2xl border border-line bg-surface p-5 shadow-[0_8px_30px_rgba(28,43,77,0.035)] ${className}`}>{children}</section>;
}
