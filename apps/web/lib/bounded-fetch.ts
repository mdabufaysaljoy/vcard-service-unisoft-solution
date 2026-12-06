/** A stalled peer must not leave a save, download or server render pending forever. */
export async function boundedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 20000,
) {
  const deadline = AbortSignal.timeout(timeoutMs);
  try {
    return await fetch(input, {
      ...init,
      signal: init.signal ? AbortSignal.any([init.signal, deadline]) : deadline,
    });
  } catch (error) {
    if (deadline.aborted && !init.signal?.aborted)
      throw new Error(
        'Request timed out. Check the saved state before retrying.',
      );
    throw error;
  }
}
