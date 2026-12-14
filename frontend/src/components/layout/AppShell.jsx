import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Activity, ArrowLeftRight, BarChart3, Clock3, LayoutDashboard, LogOut, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../../store/authStore.js';
import { useLedgerStore } from '../../store/ledgerStore.js';
import { useAnalyticsStore } from '../../store/analyticsStore.js';
import { connectSocket } from '../../services/socket.js';
import { Toast } from './Toast.jsx';

const links = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/ledger', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
];

export function AppShell() {
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const expiresAt = useAuthStore((state) => state.expiresAt);
  const logout = useAuthStore((state) => state.logout);
  const navigate = useNavigate();
  const location = useLocation();
  const [remainingMs, setRemainingMs] = useState(null);
  const expirationHandled = useRef(false);

  useEffect(() => {
    if (!expiresAt) {
      setRemainingMs(null);
      return undefined;
    }

    expirationHandled.current = false;
    const updateCountdown = () => {
      const remaining = Math.max(0, expiresAt - Date.now());
      setRemainingMs(remaining);
      if (remaining === 0 && !expirationHandled.current) {
        expirationHandled.current = true;
        logout();
        navigate('/login?expired=1', { replace: true });
      }
    };

    updateCountdown();
    const intervalId = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(intervalId);
  }, [expiresAt, logout, navigate]);

  useEffect(() => {
    const socket = connectSocket(token);
    const onTransaction = () => useLedgerStore.getState().fetchTransactions(useLedgerStore.getState().page);
    socket.on('transaction:update', onTransaction);
    socket.on('usage:update', () => useAnalyticsStore.getState().fetchAll());
    return () => socket.off('transaction:update', onTransaction);
  }, [token]);
  const signOut = () => {
    logout();
    navigate('/login', { replace: true });
  };
  const remainingSeconds = Math.ceil((remainingMs || 0) / 1000);
  const countdown = `${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`;
  const sessionWarning = remainingMs !== null && remainingMs <= 120_000;
  return <div className="min-h-screen bg-canvas md:flex">
    <aside className="flex w-full flex-col border-b border-line bg-white md:min-h-screen md:w-64 md:border-r md:border-b-0">
      <div className="flex items-center gap-3 px-6 py-6"><div className="grid size-10 place-items-center rounded-xl bg-brand-600 text-white"><ShieldCheck size={21} /></div><div><p className="font-bold tracking-tight">LedgerGuard</p><p className="text-xs text-muted">Billing workspace</p></div></div>
      <nav className="flex gap-2 px-4 md:flex-col">{links.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${isActive ? 'bg-brand-50 text-brand-700' : 'text-muted hover:bg-canvas'}`}><Icon size={18} />{label}</NavLink>)}</nav>
      <div className="mt-auto hidden border-t border-line p-4 md:block"><div className="mb-3 flex items-center gap-3 rounded-xl bg-canvas p-3"><div className="grid size-9 place-items-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">{user?.name?.charAt(0) || 'U'}</div><div className="min-w-0"><p className="truncate text-sm font-semibold">{user?.name}</p><p className="truncate text-xs text-muted">{user?.orgId}</p></div></div><button onClick={signOut} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted hover:bg-canvas"><LogOut size={16} /> Sign out</button></div>
    </aside>
    <main className="min-w-0 flex-1"><header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-white/80 px-5 py-4 backdrop-blur md:px-9"><div><p className="text-xs font-medium uppercase tracking-[0.16em] text-muted">{location.pathname === '/ledger' ? 'Ledger' : location.pathname === '/analytics' ? 'Insights' : 'Workspace'}</p><h1 className="mt-1 text-xl font-bold">{location.pathname === '/ledger' ? 'Transactions' : location.pathname === '/analytics' ? 'Analytics' : 'Overview'}</h1></div><div className="flex items-center gap-2"><div className={`flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-medium ${sessionWarning ? 'border-status-pending/20 bg-status-pending/10 text-status-pending' : 'border-line text-muted'}`} aria-live={sessionWarning ? 'polite' : 'off'}><Clock3 size={14} /><span>{sessionWarning ? 'Session expires soon' : 'Session'} · {countdown}</span></div><div className="hidden items-center gap-2 rounded-full border border-line px-3 py-2 text-xs font-medium text-muted sm:flex"><Activity size={14} className="text-status-success" /> Tenant isolated</div><button onClick={signOut} className="rounded-lg px-3 py-2 text-sm text-muted hover:bg-canvas md:hidden" aria-label="Sign out"><LogOut size={17} /></button></div></header><div className="mx-auto max-w-7xl p-5 md:p-9"><Outlet /></div></main><Toast />
  </div>;
}
