import { Fragment, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronDown, KeyRound, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useLedgerStore } from '../store/ledgerStore.js';
import { useToastStore } from '../store/toastStore.js';
import { createCharge } from '../services/chargeService.js';
import { getSigningKeyStatus, markSigningKeyUnregistered } from '../utils/crypto.js';
import { useAuth } from '../hooks/useAuth.js';
import { Panel } from '../components/ui/Panel.jsx';
import { Button } from '../components/ui/Button.jsx';
import { StateMessage } from '../components/ui/StateMessage.jsx';
import { StatusBadge } from '../components/ledger/StatusBadge.jsx';
import { LedgerTableSkeleton } from '../components/ui/PageSkeletons.jsx';

function formatAmount(amount, currency = 'USD') { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format((amount || 0) / 100); }

export function LedgerPage() {
  const { items, total, page, limit, loading, error, transactionLoading, fetchTransactions, startTransaction, transactionSuccess, transactionFailed, transactionRolledBack } = useLedgerStore(useShallow((state) => ({ items: state.items, total: state.total, page: state.page, limit: state.limit, loading: state.loading, error: state.error, transactionLoading: state.transactionLoading, fetchTransactions: state.fetchTransactions, startTransaction: state.startTransaction, transactionSuccess: state.transactionSuccess, transactionFailed: state.transactionFailed, transactionRolledBack: state.transactionRolledBack })));
  const addToast = useToastStore((state) => state.addToast);
  const { orgId, userId } = useAuth();
  const navigate = useNavigate();
  const [showForm, setShowForm] = useState(false);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [signingKeyRegistered, setSigningKeyRegistered] = useState(false);
  const [signingKeyStatusLoading, setSigningKeyStatusLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [expandedTransactionId, setExpandedTransactionId] = useState(null);
  useEffect(() => { fetchTransactions(1); }, [fetchTransactions]);
  useEffect(() => {
    let active = true;
    if (!orgId || !userId) {
      setSigningKeyRegistered(false);
      setSigningKeyStatusLoading(false);
      return () => { active = false; };
    }
    setSigningKeyStatusLoading(true);
    getSigningKeyStatus(orgId, userId)
      .then((status) => { if (active) setSigningKeyRegistered(status.registered); })
      .catch(() => { if (active) setSigningKeyRegistered(false); })
      .finally(() => { if (active) setSigningKeyStatusLoading(false); });
    return () => { active = false; };
  }, [orgId, userId]);
  const visibleItems = statusFilter === 'all'
    ? items
    : items.filter((item) => item.status === statusFilter);
  const submitCharge = async (event) => {
    event.preventDefault();
    startTransaction();
    try {
      const charge = {
        amount: Math.round(Number(amount) * 100),
        currency,
        metadata: { description: description.trim() },
        ...(accountId.trim() ? { accountId: accountId.trim() } : {}),
      };
      const result = await createCharge(charge, { simulateFailure });
      transactionSuccess(result.data, { replayed: result.replayed });
      setAmount('');
      setDescription('');
      setShowForm(false);
      await fetchTransactions(1);
    } catch (cause) {
      const code = cause.response?.data?.error?.code || cause.code;
      if (cause.response?.status === 401 && code === 'UNAUTHORIZED') {
        if (orgId && userId) await markSigningKeyUnregistered(orgId, userId).catch(() => undefined);
        setSigningKeyRegistered(false);
        transactionFailed('The charge signature was rejected. Set up the signing key again.');
        navigate('/settings?setupSigningKey=1');
        return;
      }
      if (cause.definitiveFailure || code === 'INSUFFICIENT_FUNDS' || code === 'ACCOUNT_NOT_FOUND' || code === 'NETWORK_TIMEOUT') {
        await fetchTransactions(1);
      }
      if (code === 'NETWORK_TIMEOUT' || code === 'TRANSACTION_ROLLED_BACK' || code === 'ROLLED_BACK' || cause.response?.data?.data?.status === 'rolled_back') {
        transactionRolledBack();
      } else {
        transactionFailed(cause.response?.data?.error?.message || cause.message);
      }
    }
  };
  const pages = Math.max(1, Math.ceil(total / limit));
  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-bold tracking-tight">Transactions</h2><p className="mt-1 text-sm text-muted">Review and manage activity for your organization.</p></div><div className="flex gap-2"><Button variant="secondary" onClick={() => fetchTransactions(page)} disabled={loading}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh</Button><Button onClick={() => setShowForm(!showForm)}><Plus size={16} /> New charge</Button></div></div>
    {!signingKeyStatusLoading && !signingKeyRegistered && <Panel className="flex flex-wrap items-center justify-between gap-4 border-status-pending/20 bg-status-pending/5"><div className="flex items-start gap-3"><div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-status-pending"><KeyRound size={19} aria-hidden="true" /></div><div><p className="font-semibold">Signing key not registered</p><p className="mt-1 max-w-2xl text-sm text-muted">Register a browser key in Settings before submitting charges.</p></div></div><Link to="/settings" className="inline-flex min-h-10 items-center justify-center rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2">Set up signing key</Link></Panel>}
    {signingKeyRegistered && <div className="flex items-center gap-2 text-xs font-medium text-status-success"><ShieldCheck size={15} aria-hidden="true" /> Signed requests registered for this user</div>}
    {showForm && <Panel><h3 className="font-bold">Create a charge</h3><form onSubmit={submitCharge} className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4 sm:items-end"><label className="text-sm font-medium">Amount (USD)<input required min="0.01" step="0.01" type="number" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="125.00" className="mt-2 w-full rounded-xl border border-line px-3 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25" /></label><label className="text-sm font-medium">Currency<input required minLength="3" maxLength="3" value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} className="mt-2 w-full rounded-xl border border-line px-3 py-2.5 uppercase outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25" /></label><label className="text-sm font-medium">Account ID <span className="font-normal text-muted">(optional)</span><input value={accountId} onChange={(event) => setAccountId(event.target.value)} placeholder="Default account" className="mt-2 w-full rounded-xl border border-line px-3 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25" /></label><Button type="submit" loading={transactionLoading} disabled={!signingKeyRegistered || signingKeyStatusLoading}>{transactionLoading ? 'Submitting…' : 'Submit charge'}</Button><label className="text-sm font-medium sm:col-span-2 xl:col-span-4">Description <span className="font-normal text-muted">(optional)</span><textarea rows="2" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What is this charge for?" className="mt-2 w-full resize-y rounded-xl border border-line px-3 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-brand-500/25" /></label>{import.meta.env.DEV && <label className="flex items-center gap-2 text-sm font-medium text-muted sm:col-span-2 xl:col-span-4"><input type="checkbox" checked={simulateFailure} disabled={transactionLoading} onChange={(event) => setSimulateFailure(event.target.checked)} className="size-4 rounded border-line text-brand-600 focus-visible:ring-2 focus-visible:ring-brand-500" /> Simulate backend timeout</label>}</form>{!signingKeyRegistered && <p className="mt-3 text-xs text-status-pending">Register a signing key in Settings before creating a charge.</p>}</Panel>}
    <Panel className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div><h3 className="font-bold">All transactions</h3><p className="mt-1 text-xs text-muted">{total} records in this organization</p></div>
        <div className="flex items-center gap-3">
          <label htmlFor="transaction-status-filter" className="text-xs font-medium text-muted">Status</label>
          <select
            id="transaction-status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            title="This filter applies only to transactions on the current page. The backend does not filter by status."
            aria-describedby="status-filter-help"
            className="rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <option value="all">All statuses</option>
            <option value="pending">Pending</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
            <option value="rolled_back">Rolled back</option>
          </select>
          <span id="status-filter-help" className="sr-only">Filters the currently loaded page only. The backend ignores status filters.</span>
          <span className="rounded-lg bg-canvas px-3 py-1.5 text-xs font-medium text-muted">Page {page} of {pages}</span>
        </div>
      </div>

      {error ? <StateMessage title="Transactions could not load" message={error} action={<Button variant="secondary" onClick={() => fetchTransactions(page)}>Try again</Button>} />
        : loading && !items.length ? <LedgerTableSkeleton />
          : !items.length ? <StateMessage title="No transactions yet" message="Once activity is recorded, it will appear here." />
            : !visibleItems.length ? <StateMessage title="No matching transactions on this page" message="Try another status or go to a different page." action={<Button variant="secondary" onClick={() => setStatusFilter('all')}>Clear filter</Button>} />
              : <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead className="bg-canvas/70 text-xs uppercase tracking-wider text-muted"><tr><th scope="col" className="px-5 py-3 font-semibold">Transaction ID</th><th scope="col" className="px-5 py-3 font-semibold">Description</th><th scope="col" className="px-5 py-3 text-right font-semibold">Amount</th><th scope="col" className="px-5 py-3 font-semibold">Status</th><th scope="col" className="px-5 py-3 font-semibold">Created</th></tr></thead><tbody className="divide-y divide-line">
                {visibleItems.map((item, index) => {
                  const id = String(item._id || item.transactionId || index);
                  const shortId = id.length > 12 ? `${id.slice(0, 8)}…` : id;
                  const isExpanded = expandedTransactionId === id;
                  const failureReason = item.metadata?.failureReason;
                  return <Fragment key={id}>
                    <tr key={id} className="hover:bg-canvas/40">
                      <td className="px-5 py-4 font-mono text-xs text-muted" title={id}>{shortId}</td>
                      <td className="px-5 py-4"><p className="max-w-64 truncate font-medium text-ink">{item.metadata?.description || '—'}</p>{item.status === 'failed' && <button type="button" aria-expanded={isExpanded} aria-controls={`failure-reason-${index}`} onClick={() => setExpandedTransactionId(isExpanded ? null : id)} className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-status-failed hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">{isExpanded ? 'Hide failure details' : 'View failure details'}<ChevronDown size={13} className={isExpanded ? 'rotate-180' : ''} /></button>}</td>
                      <td className="px-5 py-4 text-right font-semibold">{formatAmount(item.amount, item.currency)}</td>
                      <td className="px-5 py-4"><StatusBadge status={item.status} /></td>
                      <td className="px-5 py-4 text-muted">{item.createdAt ? new Date(item.createdAt).toLocaleString() : '—'}</td>
                    </tr>
                    {item.status === 'failed' && isExpanded && <tr key={`${id}-failure`} id={`failure-reason-${index}`}><td colSpan={5} className="bg-status-failed/5 px-5 py-4"><p className="text-xs font-semibold uppercase tracking-wide text-status-failed">Failure details</p><p className="mt-1 break-words text-sm font-medium text-ink">{item.metadata?.errorCode === 'NETWORK_TIMEOUT' ? 'Transaction aborted - no charge was applied' : failureReason || 'No failure reason was recorded.'}</p>{item.metadata?.errorCode && <p className="mt-1 font-mono text-xs text-muted">Failure code: {item.metadata.errorCode}</p>}</td></tr>}
                  </Fragment>;
                })}
              </tbody></table></div>}

      {!!items.length && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4"><span className="text-xs text-muted">Showing {visibleItems.length} of {items.length} transactions on this page · {total} total</span><div className="flex gap-2"><Button variant="secondary" disabled={page <= 1 || loading} onClick={() => fetchTransactions(page - 1)}>Previous</Button><Button variant="secondary" disabled={page >= pages || loading} onClick={() => fetchTransactions(page + 1)}>Next</Button></div></div>}
    </Panel>
  </div>;
}
