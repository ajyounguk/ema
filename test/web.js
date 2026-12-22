// Starts the app on a free port for REST tests, sets up the login, and calls the API with the session cookie.
// Wrong guesses aren't slowed down here (delayMs 0), so the throttle tests stay fast.
import http from 'node:http';
import { createApp } from '../src/app.js';
import { createGuard } from '../src/guard.js';

export const LOGIN = { login: 'andy', password: 'correct horse' };

export async function serve(core, { setUp = true, guard = createGuard({ delayMs: 0 }) } = {}) {
  return listen(createApp({ core, guard }), { setUp });
}
// The same for a whole Ema (src/ema.js), which has backups.
export async function listen(handler, { setUp = true } = {}) {
  const server = http.createServer(handler).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const jar = { cookie: '' };
  // A call as the browser would make it. `as` gives another cookie jar (another browser); null sends none.
  async function call(method, url, body, { as = jar } = {}) {
    const headers = {};
    if (body !== undefined) headers['content-type'] = Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json';
    if (as?.cookie) headers.cookie = as.cookie;
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set && as) as.cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const bytes = Buffer.from(await res.arrayBuffer());
    const text = bytes.toString();
    let json;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json, bytes, headers: res.headers };
  }
  if (setUp) await call('POST', '/api/auth/setup', LOGIN);
  return { server, base, call, jar, close: () => server.close() };
}
