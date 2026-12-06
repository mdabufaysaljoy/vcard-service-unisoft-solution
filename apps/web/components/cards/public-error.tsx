'use client';
export default function PublicCardError({ reset }: { reset: () => void }) {
  return (
    <main className="public-card-page">
      <section className="panel">
        <h1>Card temporarily unavailable</h1>
        <p className="page-intro">Please try again in a moment.</p>
        <button className="button button-primary" onClick={reset}>
          Try again
        </button>
      </section>
    </main>
  );
}
