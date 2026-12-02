/* CarePoint: a hospital's own link, /h/<code>.
   Serves the normal app page, with that hospital's name, phone-app manifest and icon,
   so installing from this link puts the hospital's name and logo on the home screen. */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function brandPage(html, t) {
  const c = encodeURIComponent(t.code), icon = t.has_icon ? '/api/icon?h=' + c : '/icon-192.png';
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(t.name)} · CarePoint</title>`)
    .replace(/<link rel="manifest" href="[^"]*">/, `<link rel="manifest" href="/api/manifest?h=${c}">`)
    .replace(/<link rel="apple-touch-icon" href="[^"]*">/, `<link rel="apple-touch-icon" href="${icon}"><meta name="apple-mobile-web-app-title" content="${esc(t.name.slice(0, 30))}"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">`);
}

export async function onRequest({ request, env, params }) {
  const code = String((params.path || [])[0] || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
  const url = new URL(request.url);
  let t = null;
  try { t = code ? await env.DB.prepare('SELECT code, name, (icon IS NOT NULL) has_icon FROM cp_tenants WHERE code=?').bind(code).first() : null; }
  catch (e) {
    try { t = code ? await env.DB.prepare('SELECT code, name, 0 has_icon FROM cp_tenants WHERE code=?').bind(code).first() : null; }
    catch (e2) { return Response.redirect(new URL('/?h=' + code, url).href, 302); } // hospital list not set up yet: open the normal page
  }
  if (!t) return new Response('No hospital with that link. Please check the link you were sent.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const page = await env.ASSETS.fetch(new URL('/', url));
  const html = brandPage(await page.text(), t);
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'set-cookie': `cp_h=${t.code}; Path=/; Secure; SameSite=Lax; Max-Age=${365 * 86400}` } });
}
