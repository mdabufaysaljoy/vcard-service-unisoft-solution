import { headers } from 'next/headers';
import { parseWebEnvironment, trackingSchema } from '@vcard/contracts';
import { publicCookie } from '../../../../lib/public-card';
import { requirePrimaryHost } from '../../../../lib/server-api';
export const dynamic = 'force-dynamic';
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ publicId: string }> },
) {
  await requirePrimaryHost();
  const { publicId } = await params;
  if (!/^[A-Za-z0-9_-]{22}$/.test(publicId))
    return new Response(null, { status: 404 });
  const env = parseWebEnvironment(process.env),
    response = await fetch(
      `${env.INTERNAL_API_URL}/api/v1/public/cards/${publicId}/tracking`,
      { cache: 'no-store', headers: { Cookie: await publicCookie() } },
    );
  if (!response.ok) return new Response(null, { status: response.status });
  const data = await response.json();
  if (data.consent !== 'allowed') return new Response(null, { status: 403 });
  const config = trackingSchema.parse(data.config),
    nonce = (await headers()).get('x-nonce') ?? '';
  const url = `${new URL(env.PUBLIC_BASE_URL).origin}/q/${publicId}`;
  // No contact fields, alias, query, cookies, or parent DOM are passed to providers.
  // The opaque-origin sandbox deliberately sacrifices cookie-based attribution.
  const script = `const cfg=${JSON.stringify(config)},page=${JSON.stringify(url)};window.dataLayer=[];function gtag(){dataLayer.push(arguments)}
 function load(src){const s=document.createElement('script');s.async=true;s.src=src;document.head.append(s)}
 if(cfg.ga4.enabled){gtag('js',new Date());gtag('consent','default',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});gtag('config',cfg.ga4.id,{send_page_view:false,page_location:page,page_title:'Business card',page_referrer:'',allow_google_signals:false,allow_ad_personalization_signals:false,client_storage:'none'});gtag('event','page_view',{page_location:page,page_title:'Business card',page_referrer:''});load('https://www.googletagmanager.com/gtag/js?id='+cfg.ga4.id)}
 if(cfg.meta.enabled){const f=window.fbq=function(){f.callMethod?f.callMethod.apply(f,arguments):f.queue.push(arguments)};f.queue=[];f.loaded=true;f.version='2.0';window._fbq=f;f('set','autoConfig',false,cfg.meta.id);f('consent','grant');f('init',cfg.meta.id);f('track','PageView');load('https://connect.facebook.net/en_US/fbevents.js')}
 if(cfg.gtm.enabled){dataLayer.push({'gtm.start':Date.now(),event:'gtm.js',page_location:page,page_title:'Business card'});load('https://www.googletagmanager.com/gtm.js?id='+cfg.gtm.id)}
 addEventListener('message',e=>{if(e.source!==parent||!cfg.trackClicks||e.data?.type!=='contact_action'||!['phone','email','link','download'].includes(e.data.kind))return;const kind=e.data.kind;if(cfg.ga4.enabled)gtag('event','contact_action',{action_type:kind,page_location:page,page_title:'Business card',page_referrer:''});if(cfg.meta.enabled)fbq('trackCustom','ContactAction',{action_type:kind});if(cfg.gtm.enabled)dataLayer.push({event:'contact_action',action_type:kind})});`;
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Business card</title></head><body><script nonce="${nonce}">${script}</script></body></html>`,
    {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Frame-Options': 'SAMEORIGIN',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    },
  );
}
