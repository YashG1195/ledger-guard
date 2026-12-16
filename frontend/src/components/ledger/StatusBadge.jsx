import { Badge } from '../ui/Badge.jsx';

export function StatusBadge({ status = 'pending' }) {
  return <Badge status={status}>{status.replaceAll('_', ' ').toUpperCase()}</Badge>;
}
