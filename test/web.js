// Starts the app on a free port for REST tests, sets up the login, and calls the API with the session cookie.
// Wrong guesses aren't slowed down here (delayMs 0), so the throttle tests stay fast.
import { createApp } from '../src/app.js';
import { createGuard } from '../src/guard.js';

export const LOGIN = { login: 'andy', password: 'correct horse' };

export async function serve(core, { setUp = true, guard = createGuard({ delayMs: 0 }) } = {}) {
  const server = createApp({ core, guard }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const jar = { cookie: '' };
  // A call as the browser would make it. `as` gives another cookie jar (another browser); null sends none.
  async function call(method, url, body, { as = jar } = {}) {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (as?.cookie) headers.cookie = as.cookie;
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set && as) as.cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json, headers: res.headers };
  }
  if (setUp) await call('POST', '/api/auth/setup', LOGIN);
  return { server, base, call, jar, close: () => server.close() };
}
