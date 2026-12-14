import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { useAuthStore } from '../store/authStore.js';
import { authApi } from '../services/api.js';
import { Panel } from '../components/ui/Panel.jsx';
import { Button } from '../components/ui/Button.jsx';

export function LoginPage() {
  const token = useAuthStore((state) => state.token);
  const login = useAuthStore((state) => state.login);
  const loading = useAuthStore((state) => state.loading);
  const authError = useAuthStore((state) => state.error);
  const [users, setUsers] = useState([]);
  const [email, setEmail] = useState('admin@acme.com');
  const [password, setPassword] = useState('password123');
  const [loadError, setLoadError] = useState('');
  const navigate = useNavigate();
  useEffect(() => { authApi.mockUsers().then(setUsers).catch(() => setLoadError('Demo users could not be loaded. You can still sign in.')); }, []);
  if (token) return <Navigate to="/dashboard" replace />;
  const submit = async (event) => { event.preventDefault(); if (await login({ email, password })) navigate('/dashboard', { replace: true }); };
  return <main className="grid min-h-screen bg-white lg:grid-cols-[1fr_1fr]">
    <section className="relative hidden overflow-hidden bg-brand-700 p-12 text-white lg:flex lg:flex-col lg:justify-between"><div className="absolute -right-32 -top-24 size-[32rem] rounded-full border border-white/10" /><div className="absolute -right-12 -top-4 size-[22rem] rounded-full border border-white/10" /><div className="relative flex items-center gap-3"><div className="grid size-11 place-items-center rounded-xl bg-white/15"><ShieldCheck /></div><span className="text-lg font-bold">LedgerGuard</span></div><div className="relative max-w-xl"><p className="mb-4 text-sm font-semibold uppercase tracking-[.2em] text-blue-200">Clear books. Clear boundaries.</p><h1 className="text-5xl font-bold leading-tight tracking-tight">Billing confidence, built around your organization.</h1><p className="mt-6 max-w-lg text-lg leading-8 text-blue-100">A focused view of ledger activity and usage, with organization-scoped data and signed charge requests.</p></div><p className="relative text-sm text-blue-200">Secure tenant workspace</p></section>
    <section className="flex items-center justify-center p-6"><div className="w-full max-w-md"><div className="mb-9 lg:hidden"><div className="mb-4 grid size-11 place-items-center rounded-xl bg-brand-600 text-white"><ShieldCheck /></div><h1 className="text-3xl font-bold">LedgerGuard</h1><p className="mt-2 text-muted">Your billing workspace, at a glance.</p></div><p className="text-sm font-semibold text-brand-600">WELCOME BACK</p><h2 className="mt-2 text-3xl font-bold tracking-tight">Sign in to your workspace</h2><p className="mt-2 text-sm text-muted">Use your organization account to continue.</p>
      <Panel className="mt-7 p-6"><form className="space-y-5" onSubmit={submit}><label className="block text-sm font-medium">Email<input autoComplete="username" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} className="mt-2 w-full rounded-xl border border-line bg-white px-3.5 py-3 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10" /></label><label className="block text-sm font-medium">Password<input autoComplete="current-password" type="password" required value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 w-full rounded-xl border border-line bg-white px-3.5 py-3 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10" /></label>{(authError || loadError) && <p role="alert" className="rounded-lg bg-status-failed/10 px-3 py-2 text-sm text-status-failed">{authError || loadError}</p>}<Button type="submit" className="w-full" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'}<ArrowRight size={16} /></Button></form></Panel>
      <div className="mt-6"><p className="text-xs font-semibold uppercase tracking-wider text-muted">Development accounts</p><div className="mt-2 flex flex-wrap gap-2">{users.map((user) => <button key={user.userId} onClick={() => { setEmail(user.email); setPassword(user.samplePassword); }} className="rounded-full border border-line px-3 py-1.5 text-xs text-muted hover:border-brand-500 hover:text-brand-700">{user.role} · {user.orgId}</button>)}</div><p className="mt-2 text-xs text-muted">Sample password: password123</p></div>
    </div></section>
  </main>;
}
