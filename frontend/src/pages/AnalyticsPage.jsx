import { useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAnalyticsStore } from '../store/analyticsStore.js';
import { Panel } from '../components/ui/Panel.jsx';
import { Button } from '../components/ui/Button.jsx';
import { StateMessage } from '../components/ui/StateMessage.jsx';
import { UsageChart } from '../components/charts/UsageChart.jsx';

export function AnalyticsPage() {
  const { usage, byResource, loading, error, fetchAll } = useAnalyticsStore(useShallow((state) => ({ usage: state.usage, byResource: state.byResource, loading: state.loading, error: state.error, fetchAll: state.fetchAll })));
  useEffect(() => { fetchAll(); }, [fetchAll]);
  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-bold tracking-tight">Usage analytics</h2><p className="mt-1 text-sm text-muted">Explore recent spend and the resources driving it.</p></div><Button variant="secondary" onClick={fetchAll} disabled={loading}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh</Button></div>
    {error && <Panel className="border-status-failed/20 bg-status-failed/5"><StateMessage title="Analytics could not load" message={error} action={<Button variant="secondary" onClick={fetchAll}>Try again</Button>} /></Panel>}
    <Panel><div className="mb-5"><h3 className="font-bold">Daily usage</h3><p className="mt-1 text-xs text-muted">Usage totals for the last 30 days</p></div><div className="h-80">{loading && !usage ? <StateMessage title="Loading analytics" message="Gathering your latest usage…" /> : usage?.labels?.length ? <UsageChart usage={usage} /> : !error && <StateMessage title="No usage data yet" message="Recorded usage events will appear here." />}</div></Panel>
    <Panel><h3 className="font-bold">Spend by resource</h3><p className="mt-1 text-xs text-muted">Breakdown for the last 30 days</p><div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{loading && !byResource ? <StateMessage title="Loading resources" /> : byResource?.labels?.length ? byResource.labels.map((label, index) => <div key={label} className="rounded-xl border border-line p-4"><div className="flex items-center justify-between gap-3"><p className="truncate font-semibold">{label}</p><span className="shrink-0 text-xs font-semibold text-brand-600">{byResource.percentages?.[index] ?? 0}%</span></div><p className="mt-3 text-2xl font-bold">${(byResource.datasets?.[0]?.data?.[index] || 0).toFixed(2)}</p><div className="mt-3 h-2 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(byResource.percentages?.[index] || 0, 100)}%` }} /></div></div>) : !error && <StateMessage title="No resource data yet" message="Resource spend will appear once usage is recorded." />}</div></Panel>
  </div>;
}
