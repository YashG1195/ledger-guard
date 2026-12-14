export function Spinner({ size = 'md', label = 'Loading' }) {
  const sizes = { sm: 'size-4 border-2', md: 'size-6 border-[3px]', lg: 'size-9 border-4' };
  return (
    <span
      role="status"
      aria-label={label}
      className={`inline-block shrink-0 animate-spin rounded-full border-current border-r-transparent motion-reduce:animate-none ${sizes[size] || sizes.md}`}
    />
  );
}
