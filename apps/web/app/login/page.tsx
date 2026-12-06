import Link from 'next/link';
import { BrandMark } from '../../components/workspace-icon';
import { parseWebEnvironment, safeReturnPath } from '@vcard/contracts';
import { MutationForm } from '../../components/mutation-form';
import { requirePrimaryHost } from '../../lib/server-api';
export const dynamic = 'force-dynamic';
export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  await requirePrimaryHost();
  const env = parseWebEnvironment(process.env);
  const next = safeReturnPath((await searchParams).next);
  return (
    <main className="login-layout">
      <section className="login-story" aria-labelledby="brand-title">
        <div className="brand-mark">
          <BrandMark />
        </div>
        <p className="eyebrow">Your professional presence</p>
        <h1 id="brand-title">{env.APP_NAME}</h1>
        <p>A private workspace for the connections that matter.</p>
        <div className="story-foot">
          <span className="status-dot" />
          Your private workspace
        </div>
      </section>
      <section className="login-content" aria-labelledby="login-heading">
        <div className="login-card">
          <p className="eyebrow">Welcome back</p>
          <h2 id="login-heading">Sign in to your workspace</h2>
          <p className="muted">Use your email and password to continue.</p>
          <MutationForm
            label="Account sign in"
            path="/auth/login"
            login
            next={next}
            submitLabel="Sign in"
            fields={[
              {
                name: 'email',
                label: 'Email address',
                type: 'email',
                autoComplete: 'username',
                maxLength: 254,
              },
              {
                name: 'password',
                label: 'Password',
                type: 'password',
                autoComplete: 'current-password',
              },
            ]}
          />
          <p className="login-help">
            New here? <Link href="/register">Create an account</Link> and start
            building your digital card.
          </p>
          <p className="login-help">
            Forgotten your password? Contact the service operator for secure
            account recovery.
          </p>
          <Link href="/">Back to home</Link>
          <nav aria-label="Service diagnostics" className="diagnostics">
            <a href="/api/v1/health">Check API health</a>
            <a href="/api/v1/ready">Check database readiness</a>
          </nav>
        </div>
      </section>
    </main>
  );
}
