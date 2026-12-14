export function Skeleton({ className = '', circle = false, ...props }) {
  return (
    <div
      aria-hidden="true"
      className={`motion-safe:animate-pulse bg-line ${circle ? 'rounded-full' : 'rounded-lg'} ${className}`}
      {...props}
    />
  );
}
