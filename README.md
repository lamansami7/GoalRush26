# Goal Rush 26

A 7v7 browser football game built with React, TypeScript, Vite, and Canvas 2D. Play Quick Match, shared-keyboard Local VS, an eight-club knockout cup, a penalty shootout, or manually paired WebRTC friend matches. Clubhouse friend profiles and head-to-head history are device-local.

## Run locally

Use Node.js 22.13+ (Node 24 LTS recommended).

```bash
npm ci --ignore-scripts
npm run dev
```

Leave all three Supabase settings blank for offline play. To build and preview locally, use `npm run build` and `npm run preview`. For production use `npm start` after building. The username flow requires the same-origin `/api/account/…` gateway; do not deploy only `dist/` or expose the Vite dev/preview server to the internet.

**Controls:** WASD/arrows move, Shift sprints, Space/J passes, hold and release K/X to shoot, L/C threads a pass, Q switches players, and E tackles. P/Esc pauses; V cycles the camera. Touch controls appear on touch devices. Open **Settings** for Economy graphics, sound and fullscreen. Local VS needs a shared keyboard. Both devices need the same release for a WebRTC friend invite.

## Supabase username accounts

1. Use a disposable Supabase project to rehearse the rollout. Back up the production project and inventory existing users before migration. Apply [`supabase/migrations/202612160001_username_accounts.sql`](supabase/migrations/202612160001_username_accounts.sql) in staging first. Do **not** apply `supabase/schema.sql` for accounts; that is a separate legacy anonymous leaderboard.
2. Keep the Email/Password Auth provider enabled for the server's password exchange, but disable **Allow new users to sign up** publicly. The gateway uses the server-only Admin API to provision accounts. Do not weaken the password policy or disable normal email verification on the legacy project. The gateway immediately confirms its own non-deliverable internal identities only; a linked existing identity must already be verified.
3. Copy `.env.example` to `.env.local`. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`), and `SUPABASE_SECRET_KEY` (`sb_secret_…`) only on the Node server. Never put secrets in a public Vite variable or forward them through a CDN. Set the public `GOAL_RUSH_ORIGIN` (HTTPS, no trailing slash) and terminate TLS at a reverse proxy. Apply request-size and rate limits at that proxy as defense in depth. Keep `GOAL_RUSH_TRUST_PROXY=0` unless the app is reachable only through a trusted proxy that overwrites `X-Forwarded-For` with the actual client address.
4. In staging, verify two real disposable accounts: simultaneous registration with case variants of the same name, incorrect password, sign-out, expiry, reload, profile and progress across independent browsers, and RLS denial using both anonymous and ordinary authenticated API roles. Ensure public signup cannot provision accounts and that responses/cookies contain no internal identities or Supabase tokens. Do not log auth request bodies or cookies.

The gateway uses Supabase Auth for password hashing and password verification. A database uniqueness constraint reserves lowercase ASCII usernames, and a trigger creates the profile in the same transaction as account creation. The browser only sees a profile and a random HttpOnly, SameSite=Strict cookie (Secure in production). The gateway stores only the token's hash; sessions expire after 14 days and logout revokes the current session. Sign-in attempts are limited to 30 per source address and 10 per username every 15 minutes (signups to 8 per source address), so a burst of guesses returns 429 for the rest of the window even when the correct password is used. Neither browser role can read or write the account tables directly. The gateway scopes operations to its server-validated session. Schedule deletion of expired `player_sessions` and `player_auth_limits` rows (`expires_at < now()`) with a privileged maintenance job. To suspend an account, revoke its gateway sessions as well as suspending its Supabase Auth user.

**Progress:** The gateway saves profile avatar and favorite club, completed single-player match totals, trophy wins, and initial achievements. Repeated submissions of the same event are counted once. Pending sync retries are device-local until they reach Supabase. Stats are private personal records supplied by the game client, not proof of a competitive result. The career-progress field is reserved for the live career mode, which does not exist yet. Active brackets and Clubhouse data are not migrated or synced by this change.

### Preserve existing accounts

The migration does not recreate, rename, or delete existing Supabase users. Before switching over, let each existing player prove ownership through the previous verified sign-in flow in a controlled migration window, then choose an available username. Use an administrative, audited process to insert `id` (the **verified existing** `auth.users.id`) and normalized `username` into `public.player_profiles`. Example, with placeholders only:

```sql
insert into public.player_profiles (id, username)
values ('<verified-existing-user-uuid>'::uuid, '<approved-lowercase-username>');
```

Never link accounts based on someone knowing a name or email address. Resolve username conflicts with the authenticated owner instead of overwriting rows. Existing linked players can use their new username and old password. Keep original Auth UUIDs; app data linked to those UUIDs remains linked. Existing browser saves remain local (authenticated saves retain their existing UUID namespace); do not assume an older leaderboard or guest save belongs to an Auth user. Rehearse rollback to the previous deployment and restrict the older signup endpoint during rollout. Username accounts have no user-facing email login on fallback builds, so do not remove the username gateway once new accounts are provisioned without a compatible replacement.

### Password recovery without email

There is no self-service reset or public account lookup. Save the password in a password manager. If a player loses both the password and any pre-enrolled recovery proof, a username or knowledge of club stats is not enough to recover the account safely. Support must not reset on that basis. Existing owners can use a controlled legacy ownership-verification process before cutover; the game does not expose their old identity.

The recommended follow-up is optional **single-use recovery codes** shown once at enrollment, stored only as hashes, consumed atomically and subject to rate limits, with all gateway sessions revoked on use. Codes keep email optional but only work if the player saves one, and a stolen code grants recovery. A separately enrolled passkey can also prove ownership, but makes recovery depend on a device or a trusted sync provider. Neither option is presented as implemented.

## Checks

```bash
npm run lint
npm run typecheck
npm test
npm run test:database
npm run build             # required before the browser account fixture
CHROME_BIN=/path/to/chromium npm run test:browser
GOAL_RUSH_AUTH_FIXTURE=1 CHROME_BIN=/path/to/chromium npm run test:browser
```

The HTTP and browser account tests use an in-memory backend and synthetic credentials, not hosted Supabase. The optional `test:database` command runs the exact migration via development-only PostgreSQL WASM (PGlite) with a stub `auth.users` table; it checks SQL constraints, access grants, RLS enablement and event deduplication. It does not verify the hosted Auth API. Chromium runs with sandboxing enabled; set `GOAL_RUSH_URL` to a local production preview for bundle smoke coverage. Screenshots land in `test/shots/`.

The live engine is under `src/game/`; `src/main.js`, `src/render/`, and the legacy browser/visual/performance scripts target the retained WebGL build, not the shipped React/Canvas app. `test/engine.test.mjs` exercises the shipped engine, offside laws, woodwork physics, camera, penalty shootout and netplay validation directly; most other tests cover the retained legacy modules. Three.js is development-only for its legacy regression tests. Career, practice, host matchmaking, reconnect/host migration, and real-world Chromebook performance measurement are still separate milestones. See [`docs/AUDIT.md`](docs/AUDIT.md) for the audit and remaining gaps.
