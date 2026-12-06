'use client';
export default function DashboardError({ reset }: { reset: () => void }) {
  return (
    <main className="page-content" id="main-content">
      <h1>Workspace temporarily unavailable</h1>
      <p className="page-intro">
        We could not load your private workspace. Check the service and try
        again.
      </p>
      <button className="button button-primary" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
