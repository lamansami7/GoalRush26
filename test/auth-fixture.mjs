import { once } from 'node:events';
import { createServer } from 'node:http';

// Loopback-only contract fixture. Tokens and email are synthetic, and no mail
// is sent. This verifies browser state transitions, not the hosted service.
export async function startAuthFixture() {
  const user = {
    id: 'b131d18f-1501-4eac-a315-723194f0bbf0', aud: 'authenticated', role: 'authenticated',
    email: 'player@example.test', email_confirmed_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z', user_metadata: {}, app_metadata: {},
  };
  const session = { access_token: 'fixture-access-token', refresh_token: 'fixture-refresh-token', token_type: 'bearer', expires_in: 3600 };
  const state = { confirmationRedirect: null, resetRedirect: null, password: 'old-pass-123', updates: 0, logouts: 0 };
  const api = createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
    res.setHeader('Content-Type', 'application/json');
    const send = (status, data) => { res.writeHead(status); res.end(data === undefined ? undefined : JSON.stringify(data)); };
    if (req.method === 'OPTIONS') return send(204);
    const url = new URL(req.url, 'http://127.0.0.1');
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    const requiresUser = ['/auth/v1/user', '/auth/v1/logout'].includes(url.pathname);
    if (requiresUser && req.headers.authorization !== `Bearer ${session.access_token}`) return send(401, { msg: 'Fixture session missing' });
    if (url.pathname === '/auth/v1/signup') {
      state.confirmationRedirect = url.searchParams.get('redirect_to');
      const unverified = { ...user };
      delete unverified.email_confirmed_at;
      return send(200, unverified);
    }
    if (url.pathname === '/auth/v1/recover') {
      state.resetRedirect = url.searchParams.get('redirect_to');
      return send(200, {});
    }
    if (url.pathname === '/auth/v1/user') {
      if (req.method === 'PUT') { state.password = body.password; state.updates++; }
      return send(200, user);
    }
    if (url.pathname === '/auth/v1/token') {
      if (body.password !== state.password) return send(400, { msg: 'Invalid login credentials' });
      return send(200, { ...session, user });
    }
    if (url.pathname === '/auth/v1/logout') {
      state.logouts++;
      return send(204);
    }
    return send(404, { msg: 'Unknown test endpoint' });
  });
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  return {
    url: `http://127.0.0.1:${api.address().port}`,
    state,
    recoveryHash: new URLSearchParams({ ...session, type: 'recovery' }).toString(),
    confirmationHash: new URLSearchParams({ ...session, type: 'signup' }).toString(),
    close: () => new Promise((resolve) => api.close(resolve)),
  };
}
