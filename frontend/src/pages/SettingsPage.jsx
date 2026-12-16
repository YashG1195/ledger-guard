import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, ShieldAlert } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import { cryptoApi } from '../services/api.js';
import { getOrCreateSigningKeyPair, getSigningKeyStatus, markSigningKeyRegistered } from '../utils/crypto.js';
import { useToastStore } from '../store/toastStore.js';
import { Panel } from '../components/ui/Panel.jsx';
import { Button } from '../components/ui/Button.jsx';
import { StateMessage } from '../components/ui/StateMessage.jsx';

export function SettingsPage() {
  const { orgId, userId } = useAuth();
  const [searchParams] = useSearchParams();
  const addToast = useToastStore((state) => state.addToast);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [setupLoading, setSetupLoading] = useState(false);
  const [error, setError] = useState('');
  const setupRequested = searchParams.get('setupSigningKey') === '1';

  const refreshStatus = useCallback(async () => {
    if (!orgId || !userId) {
      setStatus({ hasKey: false, registered: false, registeredAt: null });
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      setStatus(await getSigningKeyStatus(orgId, userId));
    } catch (cause) {
      setError(cause.message || 'Signing key status could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [orgId, userId]);

  useEffect(() => { refreshStatus(); }, [refreshStatus]);

  const setupSigningKey = async () => {
    setSetupLoading(true);
    setError('');
    try {
      const record = await getOrCreateSigningKeyPair(orgId, userId);
      await cryptoApi.registerPublicKey(record.publicKeyPem);
      await markSigningKeyRegistered(orgId, userId);
      await refreshStatus();
      addToast('Signing key registered for this organization and user.', 'success');
    } catch (cause) {
      const message = cause.response?.data?.error?.message || cause.message || 'Signing key registration failed.';
      await refreshStatus();
      setError(message);
    } finally {
      setSetupLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div><h2 className="text-2xl font-bold tracking-tight">Settings</h2><p className="mt-1 text-sm text-muted">Manage the browser signing key used for ledger charges.</p></div>

      {setupRequested && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-status-pending/25 bg-status-pending/10 p-4 text-status-pending">
          <ShieldAlert size={19} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div><p className="font-semibold">Set up signing key</p><p className="mt-1 text-sm">The server did not accept this browser’s charge signature. Register this organization’s key before trying again.</p></div>
        </div>
      )}

      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600"><KeyRound size={19} aria-hidden="true" /></div>
            <div className="min-w-0"><h3 className="font-bold">Request signing</h3><p className="mt-1 text-sm text-muted">The private key stays in IndexedDB in this browser and is isolated by organization and user.</p></div>
          </div>
          {loading ? <span className="text-sm text-muted" role="status">Checking registration…</span> : status?.registered
            ? <span className="inline-flex items-center gap-2 rounded-full bg-status-success/10 px-3 py-1.5 text-sm font-semibold text-status-success"><CheckCircle2 size={16} aria-hidden="true" /> Registered</span>
            : <span className="inline-flex items-center gap-2 rounded-full bg-status-pending/10 px-3 py-1.5 text-sm font-semibold text-status-pending"><ShieldAlert size={16} aria-hidden="true" /> Not registered</span>}
        </div>

        {error && <p role="alert" className="mt-4 rounded-lg border border-status-failed/20 bg-status-failed/5 p-3 text-sm text-status-failed">{error}</p>}
        {!orgId || !userId ? <StateMessage title="Session identity unavailable" message="Sign in again to manage this organization’s signing key." /> : (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="text-xs text-muted">{status?.registeredAt ? `Registered ${new Date(status.registeredAt).toLocaleString()}` : status?.hasKey ? 'A browser key is saved but has not been registered.' : 'No browser key is saved for this organization and user.'}</p>
            <Button onClick={setupSigningKey} disabled={loading || setupLoading} loading={setupLoading}>
              {status?.registered ? 'Register key again' : 'Set up signing key'}
            </Button>
          </div>
        )}
      </Panel>
    </div>
  );
}
