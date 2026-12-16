import { Buffer } from 'node:buffer';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const PROFILE = 'id,username,avatar,favorite_club,total_matches,wins,losses,goals,trophies,career_progress,achievements';
const COOKIE = 'gr26_session';
const SESSION_SECONDS = 14 * 24 * 60 * 60;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const hash = (value) => createHash('sha256').update(value).digest('hex');
const clubs = new Set(['crimson','azure','blanco','noir','verde','golden','viola','coral']);
const avatars = new Set(['ball','glove','boot','star']);

export function normalizeUsername(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_]{3,20}$/.test(value.trim())) return null;
  return value.trim().toLowerCase();
}

function checked(result) {
  if (result.error) throw new Error('Account backend operation failed');
  return result.data;
}

export function accountBackend(env) {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key, SUPABASE_SECRET_KEY: secret } = env;
  if (!url && !key && !secret) return null;
  if (!url || !key || !secret || !key.startsWith('sb_publishable_') || !secret.startsWith('sb_secret_')) {
    throw new Error('Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY together on the server.');
  }
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('SUPABASE_URL must be an HTTPS API URL.');
  }
  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(8000) }) } };
  const admin = createClient(url, secret, options);
  const profile = async (id) => checked(await admin.from('player_profiles').select(PROFILE).eq('id', id).maybeSingle());
  const byName = async (username) => checked(await admin.from('player_profiles').select('id').eq('username', username).maybeSingle());
  return {
    profile,
    async attempt(bucket, max) { return checked(await admin.rpc('consume_player_auth_attempt', { p_bucket: bucket, p_max: max })); },
    async register(username, password) {
      if (await byName(username)) return null;
      const { data, error } = await admin.auth.admin.createUser({
        email: `${randomUUID()}@players.invalid`, password, email_confirm: true,
        app_metadata: { goal_rush_username: username },
      });
      if (error || !data.user) {
        if (await byName(username)) return null; // lost the unique-constraint race
        throw new Error('Registration failed');
      }
      const created = await profile(data.user.id);
      if (!created) throw new Error('Profile migration is not configured');
      return created;
    },
    async authenticate(username, password) {
      const entry = await byName(username);
      const user = entry ? checked(await admin.auth.admin.getUserById(entry.id)).user : null;
      // Always ask Supabase Auth to verify the password, even for unknown names.
      // The dummy address is reserved and is never provisioned.
      const email = user?.email_confirmed_at && user.email ? user.email : 'unknown-account@players.invalid';
      const result = await createClient(url, key, options).auth.signInWithPassword({ email, password });
      if (result.error && (result.error.status >= 429 || !result.error.status)) throw new Error('Authentication unavailable');
      if (!entry || !user?.email_confirmed_at || result.error || result.data.user?.id !== entry.id) return null;
      return profile(entry.id);
    },
    async startSession(tokenHash, id, expires) {
      checked(await admin.from('player_sessions').insert({ token_hash: tokenHash, player_id: id, expires_at: expires }));
    },
    async loadSession(tokenHash) {
      return checked(await admin.from('player_sessions').select('player_id').eq('token_hash', tokenHash).gt('expires_at', new Date().toISOString()).maybeSingle());
    },
    async endSession(tokenHash) { checked(await admin.from('player_sessions').delete().eq('token_hash', tokenHash)); },
    async updateProfile(id, avatar, club) {
      return checked(await admin.from('player_profiles').update({ avatar, favorite_club: club }).eq('id', id).select(PROFILE).single());
    },
    async record(id, event) {
      checked(await admin.rpc('record_player_progress', { p_player: id, p_event: event.id, p_kind: event.kind, p_scored: event.scored, p_conceded: event.conceded }));
      return profile(id);
    },
  };
}

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw new RequestError(415, 'Expected JSON.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 2048) throw new RequestError(413, 'Request is too large.');
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error();
    return data;
  } catch { throw new RequestError(400, 'Invalid request.'); }
}

export function accountMiddleware(backend, { origin, secure = true, trustedProxy = false } = {}) {
  const cookie = (value, age) => `${COOKIE}=${value}; Path=/api/account; Max-Age=${age}; SameSite=Strict; HttpOnly${secure ? '; Secure' : ''}`;
  return async (req, res, next) => {
    const path = req.url?.split('?')[0];
    if (!path?.startsWith('/api/account/')) return next();
    const reply = (status, data, sessionCookie) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (sessionCookie) res.setHeader('Set-Cookie', sessionCookie);
      res.writeHead(status).end(JSON.stringify(data));
    };
    try {
      const action = path.slice('/api/account/'.length);
      if (action === 'session' && req.method === 'GET' && !backend) return reply(200, { enabled: false, profile: null });
      if (!backend) throw new RequestError(503, 'Accounts are not configured on this server.');
      const token = (req.headers.cookie || '').match(/(?:^|;\s*)gr26_session=([\w-]{43})(?:;|$)/)?.[1];
      const tokenHash = token && hash(token);
      if (action === 'session' && req.method === 'GET') {
        const session = tokenHash ? await backend.loadSession(tokenHash) : null;
        return reply(200, { enabled: true, profile: session ? await backend.profile(session.player_id) : null });
      }
      if (req.method !== 'POST') throw new RequestError(405, 'Method not allowed.');
      const expectedOrigin = origin || `${secure ? 'https' : 'http'}://${req.headers.host}`;
      if (req.headers.origin !== expectedOrigin) throw new RequestError(403, 'Request must come from this game.');
      if (action === 'signup' || action === 'login') {
        const data = await body(req);
        const username = normalizeUsername(data.username);
        const password = data.password;
        if (!username || typeof password !== 'string' || !password.length || Buffer.byteLength(password) > 72 || password.includes('\0')) {
          throw new RequestError(400, 'Use a valid username and password (maximum 72 password bytes).');
        }
        if (action === 'signup' && (Array.from(password).length < 12 || password !== data.confirmation)) {
          throw new RequestError(400, 'Use at least 12 characters and confirm your password.');
        }
        // Only enable forwarding when a private proxy overwrites X-Forwarded-For.
        const address = (trustedProxy && String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim()) || req.socket.remoteAddress || 'unknown';
        if (!await backend.attempt(hash(`${action}:${address}`), action === 'signup' ? 8 : 30)) {
          throw new RequestError(429, 'Too many attempts. Try again later.');
        }
        // Account-level limit: caps distributed password guessing against one
        // name, which a per-source limit alone cannot see. The bucket key is a
        // hash so usernames never reach the rate-limit table in readable form.
        if (action === 'login' && !await backend.attempt(hash(`login-account:${username}`), 10)) {
          throw new RequestError(429, 'Too many attempts. Try again later.');
        }
        const profile = await backend[action === 'signup' ? 'register' : 'authenticate'](username, password);
        if (!profile) throw new RequestError(action === 'signup' ? 409 : 401, action === 'signup' ? 'That username is taken.' : 'Username or password is incorrect.');
        const session = randomBytes(32).toString('base64url');
        if (tokenHash) await backend.endSession(tokenHash);
        await backend.startSession(hash(session), profile.id, new Date(Date.now() + SESSION_SECONDS * 1000).toISOString());
        return reply(action === 'signup' ? 201 : 200, { profile }, cookie(session, SESSION_SECONDS));
      }
      if (action === 'logout') {
        const data = await body(req);
        const session = tokenHash ? await backend.loadSession(tokenHash) : null;
        if (session && data.playerId !== session.player_id) throw new RequestError(403, 'This account has changed. Reload the game.');
        if (tokenHash) await backend.endSession(tokenHash);
        return reply(200, { profile: null }, cookie('', 0));
      }
      if (action !== 'profile' && action !== 'progress') throw new RequestError(404, 'Account action not found.');
      const session = tokenHash ? await backend.loadSession(tokenHash) : null;
      if (!session) throw new RequestError(401, 'Sign in again to continue.');
      const data = await body(req);
      if (data.playerId !== session.player_id) throw new RequestError(403, 'This account has changed. Sign in again.');
      if (action === 'profile') {
        if (!avatars.has(data.avatar) || (data.favoriteClub !== null && !clubs.has(data.favoriteClub))) throw new RequestError(400, 'Choose a supported avatar and club.');
        return reply(200, { profile: await backend.updateProfile(session.player_id, data.avatar, data.favoriteClub) });
      }
      if (typeof data.id !== 'string' || !uuid.test(data.id) || !['match','trophy'].includes(data.kind) || ![data.scored, data.conceded].every((score) => Number.isInteger(score) && score >= 0 && score <= 99)) {
        throw new RequestError(400, 'Invalid match result.');
      }
      return reply(200, { profile: await backend.record(session.player_id, data) });
    } catch (error) {
      // Supabase errors, request bodies, and private identities are never returned or logged.
      if (!res.headersSent) reply(error instanceof RequestError ? error.status : 503, { error: error instanceof RequestError ? error.message : 'Account service unavailable. Please try again.' });
    }
  };
}
