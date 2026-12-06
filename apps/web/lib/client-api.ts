'use client';
import { boundedFetch } from './bounded-fetch';
import {
  apiErrorSchema,
  csrfResponseSchema,
  safeReturnPath,
} from '@vcard/contracts';
export class ClientFault extends Error {
  constructor(
    message: string,
    public readonly fieldErrors: Record<string, string[]> = {},
    public readonly code: string = 'REQUEST_FAILED',
    public readonly status: number = 0,
  ) {
    super(message);
  }
}
async function checked(response: Response): Promise<Response> {
  if (response.ok) return response;
  if (response.status === 401 && window.location.pathname !== '/login') {
    window.location.assign(
      new URL(
        `/login?next=${encodeURIComponent(safeReturnPath(window.location.pathname))}`,
        window.location.origin,
      ).href,
    );
  }
  const result = apiErrorSchema.safeParse(
    await response.json().catch(() => null),
  );
  throw new ClientFault(
    result.success
      ? result.data.error.message
      : 'Service unavailable. Try again.',
    result.success ? (result.data.error.fieldErrors ?? {}) : {},
    result.success ? result.data.error.code : 'REQUEST_FAILED',
    response.status,
  );
}
let pendingChallenge: Promise<{ token: string }> | null = null;
/** Coalesce initial requests as well as reusing the server's session challenge. */
function challenge(): Promise<{ token: string }> {
  if (!pendingChallenge)
    pendingChallenge = (async () => {
      try {
        return csrfResponseSchema.parse(
          await (
            await checked(
              await boundedFetch('/api/v1/auth/csrf', {
                headers: { 'X-Requested-With': 'vcard' },
                cache: 'no-store',
                credentials: 'same-origin',
              }),
            )
          ).json(),
        );
      } finally {
        pendingChallenge = null;
      }
    })();
  return pendingChallenge;
}
export async function mutate(
  path: string,
  method: string,
  body: unknown = {},
  signal?: AbortSignal,
) {
  const csrf = await challenge();
  return checked(
    await boundedFetch(
      `/api/v1${path}`,
      {
        method,
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf.token,
        },
        body: JSON.stringify(body),
        ...(signal ? { signal } : {}),
      },
      /\/(?:qr(?:\/export)?|qr-export)$/.test(path) ? 120000 : 20000,
    ),
  );
}
/** Binary image upload shares session-bound CSRF with JSON mutations. */
export async function uploadImage(
  file: File,
  purpose: string,
  onProgress: (percent: number) => void,
) {
  const csrf = await challenge();
  return new Promise<unknown>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/v1/assets?purpose=${encodeURIComponent(purpose)}`);
    xhr.withCredentials = true;
    xhr.timeout = 60000;
    xhr.ontimeout = () =>
      reject(
        new ClientFault(
          'Image upload timed out. Check the media library before retrying.',
        ),
      );
    xhr.responseType = 'json';
    xhr.setRequestHeader(
      'Content-Type',
      file.type || 'application/octet-stream',
    );
    xhr.setRequestHeader('X-CSRF-Token', csrf.token);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onerror = () =>
      reject(
        new ClientFault('Image upload failed. Retry with your original file.'),
      );
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.response);
        return;
      }
      const error = apiErrorSchema.safeParse(xhr.response);
      reject(
        new ClientFault(
          error.success
            ? error.data.error.message
            : 'Image upload failed. Try again.',
          {},
          error.success ? error.data.error.code : 'UPLOAD_FAILED',
          xhr.status,
        ),
      );
    };
    xhr.send(file);
  });
}
