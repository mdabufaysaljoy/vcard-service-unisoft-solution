import Link from 'next/link';
import { redirect } from 'next/navigation';
import { parseWebEnvironment } from '@vcard/contracts';
import { BrandMark } from '../../components/workspace-icon';
import { MutationForm } from '../../components/mutation-form';
import { readOwner, requirePrimaryHost } from '../../lib/server-api';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Create your account' };
export default async function Register() {
  await requirePrimaryHost();
  if (await readOwner()) redirect('/dashboard');
  const env = parseWebEnvironment(process.env);
  return (
    <main className="login-layout">
      <section className="login-story" aria-labelledby="registration-brand">
        <Link href="/" className="brand-mark" aria-label="Back to home">
          <BrandMark />
        </Link>
        <p className="eyebrow">Your next chapter starts here</p>
        <h1 id="registration-brand">{env.APP_NAME}</h1>
        <p>
          One account. Your own workspace. A better way to share who you are.
        </p>
        <div className="story-foot">
          <span className="status-dot" /> Built for your professional presence
        </div>
      </section>
      <section className="login-content" aria-labelledby="registration-heading">
        <div className="login-card">
          <p className="eyebrow">Let’s get you connected</p>
          <h2 id="registration-heading">Create your account</h2>
          <p className="muted">
            Start building your digital business cards. No credit card required.
          </p>
          <MutationForm
            label="Create account"
            path="/auth/register"
            login
            next="/dashboard"
            submitLabel="Create account"
            fields={[
              { name: 'displayName', label: 'Your name', autoComplete: 'name' },
              {
                name: 'email',
                label: 'Email address',
                type: 'email',
                autoComplete: 'username',
                maxLength: 254,
              },
              {
                name: 'workspaceName',
                label: 'Workspace name',
                help: 'A name for your private collection of cards.',
              },
              {
                name: 'password',
                label: 'Password',
                type: 'password',
                autoComplete: 'new-password',
                minLength: 12,
                help: 'Use 12–128 characters. Never reuse a password from another service.',
              },
              {
                name: 'confirmPassword',
                label: 'Confirm password',
                type: 'password',
                autoComplete: 'new-password',
                minLength: 12,
              },
            ]}
          />
          <p className="login-help">
            Your email is used to sign in; email ownership is not verified. Read
            our <Link href="/privacy">privacy notice</Link> to understand how
            your account and cards are stored.
          </p>
          <p className="login-help">
            Already have an account? <Link href="/login">Sign in</Link>
          </p>
          <Link href="/">Back to home</Link>
        </div>
      </section>
    </main>
  );
}
