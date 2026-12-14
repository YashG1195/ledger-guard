const statusStyles = {
  pending: 'bg-status-pending/10 text-status-pending',
  completed: 'bg-status-success/10 text-status-success',
  failed: 'bg-status-failed/10 text-status-failed',
  rolled_back: 'bg-status-rolled-back/10 text-status-rolled-back',
};
export function StatusBadge({ status = 'pending' }) {
  const label = status.replace('_', ' ');
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${statusStyles[status] || 'bg-canvas text-muted'}`}>{label}</span>;
}
