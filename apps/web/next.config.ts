import { resolve } from 'node:path';
import { config } from 'dotenv';
import { parseWebEnvironment } from '@vcard/contracts';
import type { NextConfig } from 'next';
config({ path: resolve(process.cwd(), '../../.env'), quiet: true });
const env = parseWebEnvironment(process.env);
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Disposable browser checks can run alongside the user's local dev server.
  distDir: process.env.VCARD_ISOLATED_WEB === '1' ? '.next-verify' : '.next',
  output: 'standalone',
  outputFileTracingRoot: resolve(process.cwd(), '../..'),
  // Keep the internal rewrite authority stable, including loopback hostnames in local tests.
  skipProxyUrlNormalize: true,
  experimental: { proxyClientMaxBodySize: '16mb' },
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${env.INTERNAL_API_URL}/api/v1/:path*`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
      {
        source: '/q/:publicId/tracking-frame',
        headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
      },
    ];
  },
};
export default nextConfig;
