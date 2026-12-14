import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronDown, LockKeyhole, ShieldCheck } from 'lucide-react';
import { Button } from '../components/ui/Button.jsx';
import { Card } from '../components/ui/Card.jsx';
import { Input } from '../components/ui/Input.jsx';
import { useAuthStore } from '../store/authStore.js';
import { authApi } from '../services/api.js';

export function Login() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const login = useAuthStore((state) => state.login);
  const loading = useAuthStore((state) => state.loading);
  const loginError = useAuthStore((state) => state.error);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [demoUsers, setDemoUsers] = useState([]);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState('');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sessionExpired = searchParams.get('expired') === '1';

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    setDemoLoading(true);
    authApi.mockUsers()
      .then(setDemoUsers)
      .catch((error) => setDemoError(error.response?.data?.error?.message || 'Demo accounts could not be loaded.'))
      .finally(() => setDemoLoading(false));
  }, []);

  if (isAuthenticated) return <Navigate to="/dashboard" replace />;

  const handleSubmit = async (event) => {
    event.preventDefault();
    const errors = {};
    const cleanEmail = email.trim();

    if (!cleanEmail) errors.email = 'Enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) errors.email = 'Enter a valid email address.';
    if (!password) errors.password = 'Enter your password.';

    setFieldErrors(errors);
    if (Object.keys(errors).length) return;

    const succeeded = await login({ email: cleanEmail, password });

    if (succeeded) navigate('/dashboard', { replace: true });
  };

  return (
    <main className="min-h-screen bg-canvas lg:grid lg:grid-cols-2">
      <section className="relative flex min-h-56 flex-col justify-between overflow-hidden bg-brand-700 p-6 text-white sm:min-h-64 sm:p-8 lg:min-h-screen lg:p-12 xl:p-16">
        <div aria-hidden="true" className="pointer-events-none absolute -right-36 -top-32 size-[34rem] rounded-full border border-white/10" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 top-0 size-[24rem] rounded-full border border-white/10" />
        <div className="relative flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-white/15"><ShieldCheck size={23} /></div>
          <span className="text-lg font-bold tracking-tight">LedgerGuard</span>
        </div>
        <div className="relative max-w-xl py-6 lg:py-12">
          <p className="hidden text-sm font-semibold uppercase tracking-[.18em] text-blue-200 sm:block">Billing, in balance</p>
          <h1 className="mt-2 text-2xl font-bold leading-tight tracking-tight sm:mt-5 sm:text-3xl lg:text-4xl xl:text-5xl">A clearer view of every financial detail.</h1>
          <p className="mt-3 hidden max-w-lg text-base leading-7 text-blue-100 sm:block sm:mt-6 xl:text-lg">Sign in to review transactions, understand usage, and manage your organization’s billing activity.</p>
          <div className="mt-5 hidden items-center gap-3 text-sm text-blue-100 sm:flex lg:mt-10"><LockKeyhole size={17} /> Organization-scoped access</div>
        </div>
        <p className="relative hidden text-xs text-blue-200 sm:block">Secure billing workspace</p>
      </section>

      <section className="flex min-h-screen items-center justify-center px-4 py-10 sm:px-8 lg:px-10">
        <div className="w-full max-w-md">
          <p className="text-sm font-semibold text-brand-600">WELCOME BACK</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink">Sign in to continue</h2>
          <p className="mt-2 text-sm leading-6 text-muted">Use your work account to access your billing workspace.</p>

          <Card className="mt-7 p-5 sm:p-7">
            {(loginError || sessionExpired) && (
              <div role="alert" aria-live="polite" className="mb-5 rounded-xl border border-status-failed/20 bg-status-failed/5 px-4 py-3 text-sm text-status-failed">
                {loginError || 'Your session expired. Sign in again to continue.'}
              </div>
            )}
            <form onSubmit={handleSubmit} noValidate className="space-y-5">
              <Input
                label="Email address"
                name="email"
                type="email"
                autoComplete="username"
                placeholder="you@company.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                error={fieldErrors.email}
                required
              />
              <Input
                label="Password"
                name="password"
                type="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                error={fieldErrors.password}
                required
              />
              <Button type="submit" loading={loading} className="w-full">
                Sign in <ArrowRight size={16} aria-hidden="true" />
              </Button>
            </form>
          </Card>
          {import.meta.env.DEV && (
            <details className="group mt-5">
              <summary className="flex cursor-pointer list-none items-center justify-between rounded-xl border border-line bg-white px-4 py-3 text-sm font-semibold text-ink outline-none transition hover:bg-canvas focus-visible:ring-2 focus-visible:ring-brand-500">
                <span>Demo accounts</span><ChevronDown size={16} className="text-muted transition group-open:rotate-180" />
              </summary>
              <div className="mt-2 rounded-xl border border-line bg-white p-2 shadow-sm">
                {demoLoading ? <p className="px-3 py-2 text-sm text-muted">Loading demo accounts…</p>
                  : demoError ? <p role="alert" className="px-3 py-2 text-sm text-status-failed">{demoError}</p>
                    : demoUsers.map((demoUser) => (
                      <button
                        key={demoUser.userId}
                        type="button"
                        onClick={(event) => {
                          setEmail(demoUser.email);
                          setPassword(demoUser.samplePassword || '');
                          setFieldErrors({});
                          event.currentTarget.closest('details').open = false;
                        }}
                        className="flex w-full flex-col rounded-lg px-3 py-2 text-left outline-none hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-brand-500"
                      >
                        <span className="text-sm font-medium text-ink">{demoUser.name} · {demoUser.role}</span>
                        <span className="text-xs text-muted">{demoUser.email} · {demoUser.orgId}</span>
                      </button>
                    ))}
              </div>
            </details>
          )}
          <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-muted"><LockKeyhole size={14} /> Private workspace for your organization</p>
        </div>
      </section>
    </main>
  );
}
