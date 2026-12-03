/* CarePoint: the home page "/".
   On carepointzw.app, visitors and search engines get the public CarePoint page.
   Staff who are signed in, or who opened their hospital's link before, go straight to the app as before.
   Every other address (the old pages.dev address, links with ?h=) keeps opening the app. */
const PUBLIC_HOSTS = ['carepointzw.app', 'www.carepointzw.app'];
export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  if (url.hostname === 'www.carepointzw.app') return Response.redirect('https://carepointzw.app' + url.pathname + url.search, 301);
  const ck = request.headers.get('cookie') || '';
  const staff = /(?:^|;\s*)(cp_s|cp_h)=[^;]+/.test(ck);
  if (!PUBLIC_HOSTS.includes(url.hostname) || url.search || staff || request.method !== 'GET') return env.ASSETS.fetch(request);
  const page = await env.ASSETS.fetch(new URL('/landing', url));
  return new Response(page.body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', vary: 'Cookie' } });
}
