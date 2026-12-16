import { accountBackend } from './accounts.mjs';
import { createGameServer } from './http.mjs';

const backend = accountBackend(process.env);
const origin = process.env.GOAL_RUSH_ORIGIN;
if (backend && (!origin || !origin.startsWith('https://') || new URL(origin).origin !== origin)) {
  throw new Error('GOAL_RUSH_ORIGIN must be the public HTTPS origin (no trailing slash).');
}
const server = createGameServer(backend, { origin, trustedProxy: process.env.GOAL_RUSH_TRUST_PROXY === '1' });
server.listen(Number(process.env.PORT || 4173), process.env.HOST || '127.0.0.1', () => console.log('Goal Rush server is ready.'));
