/** A quiet placeholder while workspace data loads, announced once as text. */
export function LoadingBlocks({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="grid gap-3">
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} className="skeleton" />
        ))}
      </div>
    </div>
  );
}
