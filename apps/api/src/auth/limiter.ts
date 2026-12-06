import { ApiFault } from '../errors.js';
/** Single-process limiter; bounded memory and keys, with no forwarded-IP trust. */
export class Limiter {
  private readonly buckets = new Map<
    string,
    { count: number; until: number }
  >();
  constructor(private readonly now: () => number) {}
  take(key: string, limit: number, windowMs: number) {
    const now = this.now();
    for (const [id, bucket] of this.buckets)
      if (bucket.until <= now) this.buckets.delete(id);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      if (this.buckets.size >= 5000)
        throw new ApiFault(
          429,
          'RATE_LIMITED',
          'Too many requests. Try again later.',
        );
      bucket = { count: 0, until: now + windowMs };
      this.buckets.set(key, bucket);
    }
    if (++bucket.count > limit)
      throw new ApiFault(
        429,
        'RATE_LIMITED',
        'Too many requests. Try again later.',
      );
  }
}
