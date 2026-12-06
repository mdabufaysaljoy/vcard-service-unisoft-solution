import { opaqueCookie } from '../auth/cookies.js';
import { accessToken } from '../access/router.js';
import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { Router } from 'express';
import {
  analyticsQuerySchema,
  landingInputSchema,
  clickInputSchema,
  resetAnalyticsSchema,
  type Environment,
} from '@vcard/contracts';
import { authenticatedScope } from '../auth/router.js';
import { Limiter } from '../auth/limiter.js';
import { ApiFault } from '../errors.js';
import type { AnalyticsService } from './service.js';
import { csvCell } from './time.js';
export const visitorCookie = 'vcard_visitor';
export function anonymousToken(req: Request): string | null {
  return opaqueCookie(req.get('Cookie'), visitorCookie);
}
/** Conservative exclusions; no raw headers or addresses enter persistent analytics. */
export function excludedAnalytics(req: Request, excludeSignedIn = true) {
  return (
    req.method === 'HEAD' ||
    (excludeSignedIn &&
      /(?:^|;\s*)(?:__Host-)?vcard_session=/.test(req.get('Cookie') ?? '')) ||
    /bot|crawler|spider|headless|preview|facebookexternalhit|slackbot/i.test(
      req.get('User-Agent') ?? '',
    ) ||
    /prefetch|prerender/i.test(
      `${req.get('Purpose') ?? ''} ${req.get('Sec-Purpose') ?? ''} ${req.get('X-Moz') ?? ''}`,
    )
  );
}
export function createAnalyticsRouters(
  service: AnalyticsService,
  env: Environment,
) {
  const privateRouter = Router(),
    publicRouter = Router(),
    limiter = new Limiter(() => Date.now());
  function allowedOrigin(origin: string | undefined): boolean {
    if (!origin) return false;
    const primary = new URL(env.PUBLIC_BASE_URL);
    if (origin === primary.origin) return true;
    if (env.NODE_ENV !== 'production') {
      try {
        const parsed = new URL(origin);
        const loopback = new Set(['localhost', '127.0.0.1']);
        if (
          parsed.protocol === primary.protocol &&
          parsed.port === primary.port &&
          loopback.has(parsed.hostname) &&
          loopback.has(primary.hostname)
        )
          return true;
      } catch {
        return false;
      }
    }
    return false;
  }
  publicRouter.use((req, _res, next) => {
    if (req.method !== 'POST') return next();
    if (
      !allowedOrigin(req.get('Origin')) ||
      !req.is('application/json') ||
      (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site') !== 'same-origin')
    )
      throw new ApiFault(
        403,
        'ANALYTICS_ORIGIN',
        'Use the same-origin card page.',
      );
    limiter.take(`analytics:${req.ip}`, 120, 60000);
    next();
  });
  publicRouter.post('/cards/:publicId/visit', async (req, res) => {
    const body = landingInputSchema.parse(req.body);
    if (excludedAnalytics(req, false)) {
      res.json({ excluded: true });
      return;
    }
    let token = anonymousToken(req);
    if (!token) {
      token = randomBytes(32).toString('base64url');
      res.cookie(visitorCookie, token, {
        httpOnly: true,
        secure: env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 86400000,
      });
    }
    res.json(
      await service.landing(
        String(req.params.publicId),
        body.eventId,
        body.path,
        token,
        req.get('User-Agent') ?? '',
        accessToken(req),
      ),
    );
  });
  publicRouter.post('/cards/:publicId/events', async (req, res) => {
    const body = clickInputSchema.parse(req.body);
    if (excludedAnalytics(req, false)) {
      res.json({ excluded: true });
      return;
    }
    const token = anonymousToken(req);
    if (!token)
      throw new ApiFault(
        409,
        'VISIT_EXPIRED',
        'Open the card before recording an action.',
      );
    res.json({
      counted: await service.click(
        String(req.params.publicId),
        body.eventId,
        body.visitId,
        body.action,
        token,
        req.get('User-Agent') ?? '',
        accessToken(req),
      ),
    });
  });
  privateRouter.get('/analytics/overview', async (req, res) =>
    res.json(
      await service.report(
        authenticatedScope(res),
        analyticsQuerySchema.parse(req.query),
      ),
    ),
  );
  privateRouter.get('/analytics/cards/:id', async (req, res) =>
    res.json(
      await service.report(
        authenticatedScope(res),
        analyticsQuerySchema.parse({ ...req.query, cardId: req.params.id }),
      ),
    ),
  );
  privateRouter.get('/analytics/events', async (req, res) =>
    res.json(
      await service.events(
        authenticatedScope(res),
        analyticsQuerySchema.parse(req.query),
      ),
    ),
  );
  privateRouter.get('/analytics/export', async (req, res) => {
    const query = analyticsQuerySchema.parse(req.query),
      scope = authenticatedScope(res);
    const report = await service.report(scope, query);
    const label = query.cardId
      ? await service.label(scope, query.cardId)
      : 'All cards';
    // Only aggregate data, fixed dimensions and owned resource IDs; never visitor identifiers.
    const rows: (string | number)[][] = [
      ['Section', 'Label', 'Card', 'Timezone', 'From', 'To', 'Count'],
    ];
    for (const [metric, value] of Object.entries(report.totals))
      rows.push([
        'total',
        metric,
        label,
        report.range.timezone,
        report.range.from,
        report.range.to,
        value,
      ]);
    for (const point of report.series)
      for (const [metric, value] of Object.entries(point))
        if (metric !== 'date')
          rows.push([
            'trend',
            metric,
            label,
            report.range.timezone,
            point.date,
            point.date,
            value,
          ]);
    for (const group of [
      'sources',
      'devices',
      'browsers',
      'systems',
      'actions',
    ] as const)
      for (const item of report[group])
        rows.push([
          group,
          item.label,
          label,
          report.range.timezone,
          report.range.from,
          report.range.to,
          item.count,
        ]);
    res
      .set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="card-analytics.csv"',
      })
      .send(
        '\ufeff' +
          rows.map((r) => r.map(csvCell).join(',')).join('\r\n') +
          '\r\n',
      );
  });
  privateRouter.post('/analytics/reset', async (req, res) => {
    const body = resetAnalyticsSchema.parse(req.body);
    await service.reset(authenticatedScope(res), body.cardId);
    res.json({ reset: true });
  });
  async function recordDownload(
    req: Request,
    _res: Response,
    publicId: string,
  ) {
    if (excludedAnalytics(req, false)) return;
    try {
      await service.download(
        publicId,
        anonymousToken(req),
        req.get('User-Agent') ?? '',
        accessToken(req),
      );
    } catch {
      /* Measurement failure never blocks a valid contact file. */
    }
  }
  return { privateRouter, publicRouter, recordDownload };
}
