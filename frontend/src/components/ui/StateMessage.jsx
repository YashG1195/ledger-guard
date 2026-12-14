export function StateMessage({ title, message, action }) {
  return <div className="flex min-h-40 flex-col items-center justify-center gap-2 text-center"><p className="font-semibold text-ink">{title}</p>{message && <p className="max-w-md text-sm text-muted">{message}</p>}{action}</div>;
}
