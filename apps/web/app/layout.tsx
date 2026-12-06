import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { parseWebEnvironment } from '@vcard/contracts';
import '@vcard/card-renderer/styles.css';
import './globals.css';
const env = parseWebEnvironment(process.env);
export const metadata: Metadata = {
  title: env.APP_NAME,
  description:
    'Create and share professional digital business cards with permanent QR codes.',
  robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    // Browser extensions can decorate this root before React hydrates. The
    // exception is limited to root attributes; descendant mismatches still warn.
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
