import { Temporal } from '@js-temporal/polyfill';
import type { AnalyticsQuery } from '@vcard/contracts';
import { ApiFault } from '../errors.js';
export function analyticsRange(
  query: AnalyticsQuery,
  timezone: string,
  now: Date,
) {
  try {
    const zone = query.timezone ?? timezone;
    const today = Temporal.Instant.from(now.toISOString())
      .toZonedDateTimeISO(zone)
      .toPlainDate();
    const from = query.from
      ? Temporal.PlainDate.from(query.from)
      : today.subtract({ days: 29 });
    const to = query.to ? Temporal.PlainDate.from(query.to) : today;
    const days = from.until(to).days + 1;
    if (days < 1 || days > 366) throw new Error('range');
    const instant = (d: Temporal.PlainDate) =>
      new Date(d.toZonedDateTime(zone).epochMilliseconds);
    const previousFrom = from.subtract({ days });
    return {
      from: from.toString(),
      to: to.toString(),
      timezone: zone,
      bucket: query.bucket,
      start: instant(from),
      end: instant(to.add({ days: 1 })),
      previousStart: instant(previousFrom),
      previousFrom: previousFrom.toString(),
      previousTo: from.subtract({ days: 1 }).toString(),
    };
  } catch {
    throw new ApiFault(
      400,
      'INVALID_RANGE',
      'Choose an ordered date range of at most 366 days and a valid timezone.',
    );
  }
}
export function buckets(
  from: string,
  to: string,
  bucket: AnalyticsQuery['bucket'],
): string[] {
  let date = Temporal.PlainDate.from(from);
  if (bucket === 'week') date = date.subtract({ days: date.dayOfWeek - 1 });
  if (bucket === 'month') date = date.with({ day: 1 });
  const last = Temporal.PlainDate.from(to),
    result: string[] = [];
  while (Temporal.PlainDate.compare(date, last) <= 0) {
    result.push(date.toString());
    date = date.add(
      bucket === 'month' ? { months: 1 } : { days: bucket === 'week' ? 7 : 1 },
    );
  }
  return result;
}
export function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[\s]*[=+@-]/u.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
