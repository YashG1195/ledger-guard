import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { Button } from '../components/ui/Button.jsx';

export function NotFoundPage() {
  return <main className="grid min-h-screen place-items-center bg-canvas p-6"><div className="max-w-md text-center"><div className="mx-auto mb-6 grid size-14 place-items-center rounded-2xl bg-brand-600 text-white"><ShieldCheck size={26} /></div><p className="text-sm font-semibold uppercase tracking-[.18em] text-brand-600">404 · Page not found</p><h1 className="mt-3 text-3xl font-bold tracking-tight">This page isn’t in the ledger.</h1><p className="mt-3 text-muted">The address may be out of date or the page may have moved.</p><Link to="/dashboard" className="mt-7 inline-flex"><Button><ArrowLeft size={16} /> Back to workspace</Button></Link></div></main>;
}
