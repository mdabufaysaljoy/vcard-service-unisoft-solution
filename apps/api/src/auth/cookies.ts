/** Reject ambiguous or malformed opaque cookies, including duplicate path cookies. */
export function opaqueCookie(
  header: string | undefined,
  name: string,
): string | null {
  const matches = (header ?? '')
    .split(';')
    .map((v) => v.trim())
    .filter((v) => v.startsWith(`${name}=`));
  if (matches.length !== 1) return null;
  const token = matches[0]!.slice(name.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}
