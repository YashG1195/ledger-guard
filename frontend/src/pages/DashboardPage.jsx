import { useEffect } from 'react';
import { ArrowUpRight, BarChart3, CircleDollarSign, RefreshCw, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { useAnalyticsStore } from '../store/analyticsStore.js';
import { Panel } from '../components/ui/Panel.jsx';
import { StateMessage } from '../components/ui/StateMessage.jsx';
import { UsageChart } from '../components/charts/UsageChart.jsx';
import { Button } from '../components/ui/Button.jsx';
import { ChartSkeleton, MetricSkeleton, ResourceListSkeleton } from '../components/ui/PageSkeletons.jsx';

function Metric({ icon: Icon, label, value, caption }) {
  return <Panel><div className="flex items-start justify-between"><div><p className="text-sm text-muted">{label}</p><p className="mt-3 text-3xl font-bold tracking-tight">{value}</p><p className="mt-1 text-xs text-muted">{caption}</p></div><div className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600"><Icon size={19} aria-hidden="true" /></div></div></Panel>;
}

export function DashboardPage() {
  const { usage, summary, byResource, loading, error, fetchAll } = useAnalyticsStore(useShallow((state) => ({ usage: state.usage, summary: state.summary, byResource: state.byResource, loading: state.loading, error: state.error, fetchAll: state.fetchAll })));
  useEffect(() => { fetchAll(); }, [fetchAll]);
  const total = summary?.total;
  const amount = typeof total === 'number' ? `$${(total / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—';
  return <div className="space-y-7">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-bold tracking-tight">Good to see you</h2><p className="mt-1 text-sm text-muted">Your organization’s billing activity, all in one place.</p></div><Button variant="secondary" onClick={fetchAll} disabled={loading}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" /> Refresh data</Button></div>
    {error && <Panel className="border-status-failed/20 bg-status-failed/5"><StateMessage title="Analytics could not load" message={error} action={<Button variant="secondary" onClick={fetchAll}>Try again</Button>} /></Panel>}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{loading && !summary ? <><MetricSkeleton label="Loading ledger volume" /><MetricSkeleton label="Loading resource count" /><MetricSkeleton label="Loading transaction count" /></> : <><Metric icon={CircleDollarSign} label="Ledger volume" value={amount} caption="Completed transactions" /><Metric icon={BarChart3} label="Usage resources" value={byResource?.labels?.length ?? '—'} caption="Active cost categories" /><Metric icon={Users} label="Transactions" value={summary?.count?.toLocaleString() ?? '—'} caption="Across this organization" /></>}</div>
    <div className="grid gap-5 xl:grid-cols-[1.7fr_1fr]"><Panel><div className="mb-5 flex items-center justify-between"><div><h3 className="font-bold">Usage over time</h3><p className="mt-1 text-xs text-muted">Daily spend for the last 30 days</p></div><span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">30 days</span></div><div className="h-72">{loading && !usage ? <ChartSkeleton label="Loading usage chart" /> : usage?.labels?.length ? <UsageChart usage={usage} /> : !error && <StateMessage title="No usage data yet" message="Usage activity will appear here when it is recorded." />}</div></Panel>
    <Panel><div className="flex items-center justify-between"><div><h3 className="font-bold">Spend by resource</h3><p className="mt-1 text-xs text-muted">Where usage is coming from</p></div><ArrowUpRight size={17} className="text-muted" aria-hidden="true" /></div><div className="mt-5">{loading && !byResource ? <ResourceListSkeleton /> : byResource?.labels?.length ? <div className="space-y-4">{byResource.labels.slice(0, 5).map((label, index) => { const amount = byResource.datasets?.[0]?.data?.[index] || 0; const percent = byResource.percentages?.[index] || 0; return <div key={label}><div className="mb-2 flex justify-between text-sm"><span className="font-medium">{label}</span><span className="text-muted">${amount.toFixed(2)}</span></div><div className="h-2 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(percent, 100)}%` }} /></div></div>; })}</div> : !error && <StateMessage title="No resources yet" message="Resource totals will show up here." />}</div><Link to="/ledger" className="mt-6 inline-flex items-center gap-1 rounded-sm text-sm font-semibold text-brand-600 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2">View transactions <ArrowUpRight size={15} aria-hidden="true" /></Link></Panel></div>
  </div>;
}
