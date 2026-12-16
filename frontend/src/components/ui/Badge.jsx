const statusClasses = {
  pending: 'bg-status-pending/10 text-status-pending',
  success: 'bg-status-success/10 text-status-success',
  completed: 'bg-status-success/10 text-status-success',
  failed: 'bg-status-failed/10 text-status-failed',
  rolled_back: 'bg-status-rolled-back/10 text-status-rolled-back',
};

export function Badge({ status, children, className = '' }) {
  const normalizedStatus = String(status || '').toLowerCase().replaceAll('-', '_');
  const label = children || String(status || 'Unknown').replaceAll('_', ' ');
  return (
    <span role="status" aria-label={`Status: ${label}`} className={`inline-flex max-w-full items-center rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${statusClasses[normalizedStatus] || 'bg-canvas text-muted'} ${className}`}>
      {label}
    </span>
  );
}
