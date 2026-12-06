import { requireOwner } from '../../../lib/server-api';
import { MutationForm } from '../../../components/mutation-form';
export default async function Settings() {
  const owner = await requireOwner('/dashboard/settings');
  return (
    <main id="main-content" className="page-content">
      <p className="eyebrow">Make it yours</p>
      <h1>Account & workspace</h1>
      <p className="page-intro">
        Keep your owner details and workspace preferences up to date.
      </p>
      <section className="panel settings-panel">
        <div>
          <h2>Account details</h2>
          <p className="muted">
            Your account email is private. Confirm your current password to
            update these details.
          </p>
        </div>
        <MutationForm
          label="Account details"
          path="/account"
          method="PATCH"
          submitLabel="Save account details"
          successMessage="Account details saved."
          fields={[
            {
              name: 'displayName',
              label: 'Display name',
              value: owner.account.displayName,
              autoComplete: 'name',
            },
            {
              name: 'email',
              label: 'Email address',
              value: owner.account.email,
              type: 'email',
              autoComplete: 'username',
              maxLength: 254,
            },
            {
              name: 'currentPassword',
              label: 'Current password',
              type: 'password',
              autoComplete: 'current-password',
            },
          ]}
        />
      </section>
      <section className="panel settings-panel">
        <div>
          <h2>Workspace preferences</h2>
          <p className="muted">
            Choose your workspace name, application branding and defaults. Dates
            are stored in UTC.
          </p>
        </div>
        <MutationForm
          label="Workspace preferences"
          path="/workspace"
          method="PATCH"
          submitLabel="Save workspace preferences"
          successMessage="Workspace preferences saved."
          fields={[
            {
              name: 'name',
              label: 'Workspace name',
              value: owner.workspace.name,
            },
            {
              name: 'appName',
              label: 'Application name',
              value: owner.workspace.appName,
              maxLength: 80,
            },
            {
              name: 'locale',
              label: 'Default locale',
              value: owner.workspace.locale,
              maxLength: 35,
              help: 'A language tag such as en or bn.',
            },
            {
              name: 'timezone',
              label: 'Timezone',
              value: owner.workspace.timezone,
              maxLength: 80,
              help: 'An IANA timezone, for example Asia/Dhaka.',
            },
          ]}
        />
      </section>
      <section className="panel settings-panel">
        <div>
          <h2>Change password</h2>
          <p className="muted">
            Use 12–128 characters. Changing your password signs out other
            sessions and renews this session.
          </p>
        </div>
        <MutationForm
          label="Change password"
          path="/account/password"
          submitLabel="Change password"
          successMessage="Password changed. Other sessions have been signed out."
          fields={[
            {
              name: 'currentPassword',
              label: 'Current password',
              type: 'password',
              autoComplete: 'current-password',
            },
            {
              name: 'newPassword',
              label: 'New password',
              type: 'password',
              autoComplete: 'new-password',
              minLength: 12,
            },
            {
              name: 'confirmPassword',
              label: 'Confirm new password',
              type: 'password',
              autoComplete: 'new-password',
              minLength: 12,
            },
          ]}
        />
      </section>
      <section className="panel">
        <h2>Instance address</h2>
        <p className="address-value">{owner.baseUrl}</p>
        <p className="muted">
          The primary address is managed through PUBLIC_BASE_URL on your server.
          Changing it requires a deliberate configuration update.
        </p>
      </section>
    </main>
  );
}
