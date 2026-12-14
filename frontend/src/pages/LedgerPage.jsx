import { useEffect, useState } from 'react';
import { KeyRound, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useLedgerStore } from '../store/ledgerStore.js';
import { useToastStore } from '../store/toastStore.js';
import { ledgerApi, cryptoApi } from '../services/api.js';
import { createSigningKeyPair } from '../utils/keyPair.js';
import { Panel } from '../components/ui/Panel.jsx';
import { Button } from '../components/ui/Button.jsx';
import { StateMessage } from '../components/ui/StateMessage.jsx';
import { StatusBadge } from '../components/ledger/StatusBadge.jsx';

function formatAmount(amount, currency = 'USD') { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format((amount || 0) / 100); }

export function LedgerPage() {
  const { items, total, page, limit, loading, error, fetchTransactions } = useLedgerStore(useShallow((state) => ({ items: state.items, total: state.total, page: state.page, limit: state.limit, loading: state.loading, error: state.error, fetchTransactions: state.fetchTransactions })));
  const showToast = useToastStore((state) => state.show);
  const [setupLoading, setSetupLoading] = useState(false);
  const [chargeLoading, setChargeLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [privateKeyReady, setPrivateKeyReady] = useState(Boolean(sessionStorage.getItem('ledgerguard-private-key')));
  useEffect(() => { fetchTransactions(1); }, [fetchTransactions]);
  const setupSigningKey = async () => {
    setSetupLoading(true);
    try {
      const pair = await createSigningKeyPair();
      await cryptoApi.registerPublicKey(pair.publicPem);
      sessionStorage.setItem('ledgerguard-private-key', pair.privatePem);
      setPrivateKeyReady(true);
      showToast('Signing key registered. The private key stays in this tab.');
    } catch (cause) { showToast(cause.response?.data?.error?.message || cause.message, 'error'); }
    finally { setSetupLoading(false); }
  };
  const submitCharge = async (event) => {
    event.preventDefault();
    setChargeLoading(true);
    try {
      const charge = { amount: Math.round(Number(amount) * 100), currency, ...(accountId.trim() ? { accountId: accountId.trim() } : {}) };
      await ledgerApi.charge(charge, sessionStorage.getItem('ledgerguard-private-key'));
      showToast('Charge completed.');
      setAmount('');
      setShowForm(false);
      await fetchTransactions(1);
    } catch (cause) { showToast(cause.response?.data?.error?.message || cause.message, 'error'); }
    finally { setChargeLoading(false); }
  };
  const pages = Math.max(1, Math.ceil(total / limit));
  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-bold tracking-tight">Transactions</h2><p className="mt-1 text-sm text-muted">Review and manage activity for your organization.</p></div><div className="flex gap-2"><Button variant="secondary" onClick={() => fetchTransactions(page)} disabled={loading}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh</Button><Button onClick={() => setShowForm(!showForm)}><Plus size={16} /> New charge</Button></div></div>
    {!privateKeyReady && <Panel className="flex flex-wrap items-center justify-between gap-4 border-brand-100 bg-brand-50/60"><div className="flex items-start gap-3"><div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-brand-600"><KeyRound size={19} /></div><div><p className="font-semibold">Set up request signing</p><p className="mt-1 max-w-2xl text-sm text-muted">Ledger changes require an RSA signature. Generate a tenant key pair; the public key is registered with LedgerGuard and the private key stays in this browser tab.</p></div></div><Button onClick={setupSigningKey} disabled={setupLoading}>{setupLoading ? 'Preparing…' : 'Generate signing key'}</Button></Panel>}
    {privateKeyReady && <div className="flex items-center gap-2 text-xs font-medium text-status-success"><ShieldCheck size={15} /> Signed requests ready for this tab</div>}
    {showForm && <Panel><h3 className="font-bold">Create a charge</h3><form onSubmit={submitCharge} className="mt-4 grid gap-4 sm:grid-cols-4 sm:items-end"><label className="text-sm font-medium">Amount<input required min="0.01" step="0.01" type="number" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="125.00" className="mt-2 w-full rounded-xl border border-line px-3 py-2.5 outline-none focus:border-brand-500" /></label><label className="text-sm font-medium">Currency<input required minLength="3" maxLength="3" value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} className="mt-2 w-full rounded-xl border border-line px-3 py-2.5 uppercase outline-none focus:border-brand-500" /></label><label className="text-sm font-medium">Account ID <span className="font-normal text-muted">(optional)</span><input value={accountId} onChange={(event) => setAccountId(event.target.value)} placeholder="Default account" className="mt-2 w-full rounded-xl border border-line px-3 py-2.5 outline-none focus:border-brand-500" /></label><Button type="submit" disabled={chargeLoading || !privateKeyReady}>{chargeLoading ? 'Submitting…' : 'Submit charge'}</Button></form>{!privateKeyReady && <p className="mt-3 text-xs text-status-pending">Generate a signing key before creating a charge.</p>}</Panel>}
    <Panel className="overflow-hidden p-0"><div className="flex items-center justify-between border-b border-line px-5 py-4"><div><h3 className="font-bold">All transactions</h3><p className="mt-1 text-xs text-muted">{total} records in this organization</p></div><span className="rounded-lg bg-canvas px-3 py-1.5 text-xs font-medium text-muted">Page {page} of {pages}</span></div>
      {error ? <StateMessage title="Transactions could not load" message={error} action={<Button variant="secondary" onClick={() => fetchTransactions(page)}>Try again</Button>} /> : loading && !items.length ? <StateMessage title="Loading transactions" message="Fetching your ledger activity…" /> : !items.length ? <StateMessage title="No transactions yet" message="Once activity is recorded, it will appear here." /> : <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="bg-canvas/70 text-xs uppercase tracking-wider text-muted"><tr><th className="px-5 py-3 font-semibold">Transaction</th><th className="px-5 py-3 font-semibold">Account</th><th className="px-5 py-3 font-semibold">Date</th><th className="px-5 py-3 font-semibold">Status</th><th className="px-5 py-3 text-right font-semibold">Amount</th></tr></thead><tbody className="divide-y divide-line">{items.map((item, index) => <tr key={item._id || item.transactionId || index} className="hover:bg-canvas/40"><td className="px-5 py-4"><p className="font-semibold">{item.type || 'Charge'}</p><p className="mt-1 max-w-48 truncate font-mono text-xs text-muted">{item._id || item.transactionId}</p></td><td className="px-5 py-4 text-muted">{item.accountId || '—'}</td><td className="px-5 py-4 text-muted">{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '—'}</td><td className="px-5 py-4"><StatusBadge status={item.status} /></td><td className="px-5 py-4 text-right font-semibold">{formatAmount(item.amount, item.currency)}</td></tr>)}</tbody></table></div>}
      {!!items.length && <div className="flex items-center justify-between border-t border-line px-5 py-4"><span className="text-xs text-muted">Showing {(page - 1) * limit + 1}–{Math.min(page * limit, total)} of {total}</span><div className="flex gap-2"><Button variant="secondary" disabled={page <= 1 || loading} onClick={() => fetchTransactions(page - 1)}>Previous</Button><Button variant="secondary" disabled={page >= pages || loading} onClick={() => fetchTransactions(page + 1)}>Next</Button></div></div>}
    </Panel>
  </div>;
}
