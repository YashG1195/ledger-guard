export function Card({ as: Element = 'section', children, className = '', ...props }) {
  return (
    <Element
      className={`min-w-0 rounded-2xl border border-line bg-surface p-4 shadow-[0_8px_30px_rgba(28,43,77,0.035)] sm:p-5 ${className}`}
      {...props}
    >
      {children}
    </Element>
  );
}
