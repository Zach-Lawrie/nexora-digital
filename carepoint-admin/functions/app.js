/* CarePoint: /app always opens the staff app (sign-in page), on any address. */
export async function onRequest({ request, env }) {
  const page = await env.ASSETS.fetch(new URL('/', request.url));
  return new Response(page.body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } });
}
