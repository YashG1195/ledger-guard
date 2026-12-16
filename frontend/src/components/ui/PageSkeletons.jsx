import { Skeleton } from './Skeleton.jsx';

export function ChartSkeleton({ label = 'Loading chart' }) {
  return (
    <div role="status" aria-label={label} className="h-full min-h-56 rounded-xl border border-line bg-white p-4">
      <span className="sr-only">{label}</span>
      <div className="flex h-full min-h-48 items-end gap-3 border-b border-l border-line px-3 pb-3">
        {['h-2/5', 'h-2/3', 'h-1/2', 'h-3/4', 'h-3/5', 'h-5/6', 'h-3/5', 'h-2/3'].map((height, index) => <Skeleton key={index} className={`flex-1 rounded-t-md ${height}`} />)}
      </div>
    </div>
  );
}

export function ResourceListSkeleton({ label = 'Loading resources' }) {
  return (
    <div role="status" aria-label={label} className="space-y-5">
      <span className="sr-only">{label}</span>
      {[0, 1, 2, 3].map((item) => (
        <div key={item} className="space-y-2">
          <div className="flex justify-between gap-4"><Skeleton className="h-4 w-32" /><Skeleton className="h-4 w-16" /></div>
          <Skeleton className="h-2.5 w-full" />
        </div>
      ))}
    </div>
  );
}

export function MetricSkeleton({ label = 'Loading metric' }) {
  return (
    <div role="status" aria-label={label} className="rounded-2xl border border-line bg-white p-5 shadow-[0_8px_30px_rgba(28,43,77,0.035)]">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-4 h-9 w-36" />
      <Skeleton className="mt-2 h-3 w-32" />
    </div>
  );
}

export function LimitSkeleton() {
  return (
    <div role="status" aria-label="Loading spending limit" className="space-y-4">
      <span className="sr-only">Loading spending limit</span>
      <Skeleton className="h-16 w-full" />
      <div className="flex items-center justify-between rounded-xl border border-line p-4">
        <div className="flex-1"><Skeleton className="h-4 w-28" /><Skeleton className="mt-3 h-7 w-40" /><Skeleton className="mt-4 h-2.5 w-full rounded-full" /></div>
        <Skeleton circle className="ml-5 size-32 shrink-0" />
      </div>
    </div>
  );
}

export function LedgerTableSkeleton({ rows = 5 }) {
  return (
    <div role="status" aria-label="Loading transactions" className="space-y-4 p-5">
      <span className="sr-only">Loading transactions</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="grid grid-cols-2 gap-3 border-b border-line pb-4 sm:grid-cols-5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="hidden h-4 w-20 sm:block" />
          <Skeleton className="h-6 w-20 rounded-full" />
          <Skeleton className="hidden h-4 w-28 sm:block" />
        </div>
      ))}
    </div>
  );
}
