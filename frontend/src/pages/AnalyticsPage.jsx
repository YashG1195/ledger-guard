import { useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAnalyticsStore } from '../store/analyticsStore.js';
import { Panel } from '../components/ui/Panel.jsx';
import { Button } from '../components/ui/Button.jsx';
import { StateMessage } from '../components/ui/StateMessage.jsx';
import { UsageChart } from '../components/charts/UsageChart.jsx';
import { ResourceCharts } from '../components/charts/ResourceCharts.jsx';

const ranges = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
];

function LimitsPanel({ limits }) {
  if (!limits) return <StateMessage title="Loading spending limits" message="Checking your organization’s current usage…" />;
  if (limits.limit == null) {
    return <div className="rounded-xl border border-line bg-canvas p-4"><p className="font-semibold">No limit configured</p><p className="mt-1 text-sm text-muted">Usage is tracked without a configured spending limit.</p></div>;
  }

  const percent = Number(limits.percentUsed) || 0;
  const alertTone = percent >= 100
    ? 'border-status-failed/20 bg-status-failed/5 text-status-failed'
    : percent >= 80
      ? 'border-status-pending/20 bg-status-pending/10 text-status-pending'
      : 'border-line bg-canvas text-ink';
  const progressTone = percent >= 100 ? 'bg-status-failed' : percent >= 80 ? 'bg-status-pending' : 'bg-brand-500';
  const money = (value) => `$${Number(value || 0).toFixed(2)}`;

  return (
    <div className={`rounded-xl border p-4 ${alertTone}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-sm font-semibold">Spending limit</p><p className="mt-1 text-2xl font-bold">{money(limits.spent)} <span className="text-sm font-medium opacity-70">of {money(limits.limit)}</span></p></div>
        <span className="rounded-full bg-white/70 px-3 py-1 text-sm font-bold">{percent}% used</span>
      </div>
      <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-white/70" role="progressbar" aria-label="Spending limit used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(Math.max(percent, 0), 100)}>
        <div className={`h-full rounded-full ${progressTone}`} style={{ width: `${Math.min(Math.max(percent, 0), 100)}%` }} />
      </div>
      <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs"><span>{percent >= 100 ? 'Limit reached' : percent >= 80 ? 'Approaching spending limit' : `${money(limits.remaining)} remaining`}</span><span>{money(limits.remaining)} remaining</span></div>
    </div>
  );
}

export function AnalyticsPage() {
  const { usage, byResource, limits, range, loading, error, fetchAnalytics } = useAnalyticsStore(useShallow((state) => ({
    usage: state.usage,
    byResource: state.byResource,
    limits: state.limits,
    range: state.range,
    loading: state.loading,
    error: state.error,
    fetchAnalytics: state.fetchAnalytics,
  })));

  useEffect(() => { fetchAnalytics('30d', 'day'); }, [fetchAnalytics]);

  const selectRange = (event) => fetchAnalytics(event.target.value, 'day');
  const retry = () => fetchAnalytics(range, 'day');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-2xl font-bold tracking-tight">Usage analytics</h2><p className="mt-1 text-sm text-muted">Explore usage, resource spend, and your organization’s limit.</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="analytics-range" className="text-sm font-medium text-muted">Range</label>
          <select id="analytics-range" value={range} onChange={selectRange} className="min-h-10 rounded-xl border border-line bg-white px-3 text-sm font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
            {ranges.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <Button variant="secondary" onClick={retry} disabled={loading}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh</Button>
        </div>
      </div>

      {error && <Panel className="border-status-failed/20 bg-status-failed/5"><StateMessage title="Analytics could not load" message={error} action={<Button variant="secondary" onClick={retry}>Try again</Button>} /></Panel>}

      <Panel>
        <div className="mb-5"><h3 className="font-bold">Usage over time</h3><p className="mt-1 text-xs text-muted">Daily usage in dollars for the last {range.slice(0, -1)} days</p></div>
        <div className="h-80">
          {loading && !usage ? <StateMessage title="Loading analytics" message="Gathering your latest usage…" /> : usage?.labels?.length ? <UsageChart usage={usage} /> : !loading && !error && <StateMessage title="No usage data yet" message="Recorded usage events will appear here." />}
        </div>
      </Panel>

      <Panel>
        <div className="mb-5"><h3 className="font-bold">Spend by resource</h3><p className="mt-1 text-xs text-muted">Amount and percentage of usage by resource</p></div>
        {loading && !byResource ? <StateMessage title="Loading resources" message="Loading resource totals…" /> : byResource?.labels?.length ? <ResourceCharts data={byResource} /> : !loading && !error && <StateMessage title="No resource data yet" message="Resource spend will appear once usage is recorded." />}
      </Panel>

      <Panel>
        <div className="mb-4"><h3 className="font-bold">Usage limit</h3><p className="mt-1 text-xs text-muted">Current spend and remaining allowance</p></div>
        {loading && !limits ? <StateMessage title="Loading spending limits" message="Checking your organization’s current usage…" /> : <LimitsPanel limits={limits} />}
      </Panel>
    </div>
  );
}
