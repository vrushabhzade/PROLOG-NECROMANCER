/** Placeholder shown while the facts are being read. Announced once to screen readers. */
export function FactsSkeleton() {
  return (
    <section className="panel skeleton" aria-busy="true" aria-labelledby="skeleton-heading">
      <h2 id="skeleton-heading" className="skeleton-title">
        Reading the facts…
      </h2>
      <p role="status" className="sr-only">
        Reading the facts from your text. This can take a few seconds.
      </p>
      <div className="facts-grid" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <div className="field" key={i}>
            <span className="sk sk-label" />
            <span className="sk sk-input" />
          </div>
        ))}
      </div>
    </section>
  );
}
