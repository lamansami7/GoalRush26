# Goal Rush 26

A browser football game built with React, TypeScript, Vite, and Canvas 2D. The live game is a 7v7 football simulation. Its menu includes Quick Match, same-keyboard Local VS, an eight-club knockout cup, a penalty shootout, and manually paired WebRTC friend matches. Clubhouse profiles and local head-to-head results are stored on this browser, not on a server.

## Run the game

Use Node.js 22.13 or later (Node 24 LTS recommended).

```bash
npm ci --ignore-scripts
npm run dev
```

Open the printed localhost URL. Both Supabase settings may be omitted for offline play. For a production build, run `npm run build` and `npm run preview`; deploy the contents of `dist/` to a static host. Build-time environment changes require a fresh build. To test on a device on your own network, run `npm run dev -- --host 0.0.0.0` and use the development computer’s LAN address.

**Controls:** WASD or arrows move in Quick Match, Shift sprints, Space/J passes, hold and release K/X to shoot, L/C threads a pass, Q switches players, and E tackles. P/Esc pauses; V cycles the camera. Touch controls appear on touch devices. Local VS needs a shared keyboard; open **Controls** in the menu for the two layouts. Open **Settings** for sound, fullscreen (when the browser supports it), and the **Economy** graphics preset. Economy uses a lower canvas pixel budget and fewer crowd, weather, and lighting effects without changing the football simulation.

## Supabase accounts (optional)

Copy `.env.example` to `.env.local` and set both variables:

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | Your project’s API URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | A browser-safe key beginning with `sb_publishable_` |

Never put a service-role key, secret key, or database password in a `VITE_` variable. Enable **Confirm email** for email/password in the Supabase project, configure SMTP for delivery, and set the **Site URL** to the deployed game. Under **Authentication → URL Configuration**, allowlist the app URL and its password recovery callback, including the `?account=recover` query (e.g. `http://localhost:5173/` and `http://localhost:5173/?account=recover` for local testing). Use the exact hostname, port, and base path you open in the browser. Leave the verification and recovery email templates wired to Supabase’s confirmation URLs. Then verify signup, login, logout, and password restoration with a disposable test account and a real inbox.

The account gate requires sign-in when configured. A recovery URL without a valid Supabase recovery session cannot open the password form. Existing local game data stays on the device; guest and account saves are separate. Browser-local scope is not a database security boundary. No database migration is needed for the current Auth-only integration. `supabase/schema.sql` is a **legacy anonymous leaderboard**, not a private account schema; do not deploy it as one.

## Checks

```bash
npm run typecheck         # live TypeScript app and Vite config
npm run lint              # JavaScript and test modules
npm test                  # legacy regression suites plus the live engine
CHROME_BIN=/path/to/chromium npm run test:browser
GOAL_RUSH_AUTH_FIXTURE=1 CHROME_BIN=/path/to/chromium npm run test:browser
```

The browser tests require a local Chrome or Chromium executable and run with its sandbox enabled. The first test starts an offline dev server by default. Set `GOAL_RUSH_URL` to a locally running production preview to exercise the compiled bundle instead. The second test uses a loopback auth fixture with synthetic data; it does not test Supabase hosting, real email delivery, or database permissions. Screenshots are written to `test/shots/`. The scripts `test/legacy-browser.mjs`, `test/visual.mjs`, and `test/perf.mjs` target the retained legacy WebGL entrypoint, not the shipped app.

## Architecture and next milestones

- **Live build:** `index.html` → `src/main.tsx` → `src/App.tsx` → `src/components/SoccerGame.tsx`. The TypeScript engine, renderer, shootout, audio, and peer protocol live under `src/game/`.
- **Retained legacy build:** `src/main.js`, `src/render/`, and their engine modules are not part of the shipped bundle. They include useful season, practice, and 3D presentation code, but those features have not been integrated into the React game.
- **Next — playable modes:** wire a persistent season and training drills into the live engine, persist cup brackets, add lineup management, and extend tests for set pieces, keeper behavior, and match completion through the UI.
- **Online compatibility:** Friend-match invite codes require the same game version on both devices. Three.js is development-only for the retained WebGL camera and mesh test suites; it is not bundled with the shipped game.
- **Next — accounts and online:** design private profile/save/history tables and RLS tests for two distinct accounts; verify email callbacks against a test project. Replace manual signaling with authenticated room and invite flows, provide TURN fallback, validate the ordered transport across real connections and exercise reconnect and results in two browsers across networks.
- **Next — rendering and accessibility:** benchmark on an actual low-end Chromebook before choosing a 3D rollout, improve the lighting/player assets within measured budgets, and add remappable controls, language, and separate audio levels.
