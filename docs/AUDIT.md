# GoalRush26 engineering audit

Date: 2026-12-18. Scope: the shipped React + Canvas 2D game (`src/App.tsx`, `src/components/`,
`src/game/*.ts`, `server/`, `supabase/`, `test/`). The retained WebGL code (`src/main.js`,
`src/render/*.js`, `src/core/*.js`, `src/ui/*.js`, `src/game/*.js`) is not loaded by the React app
and was left in place.

## Baseline

`npm run lint`, `npm run typecheck`, `npm test` (61 tests), `npm run test:database` and
`npm run build` all passed before changes. Most rule, AI, keeper, physics and simulation tests
exercise the legacy `match.js` / `ball.js` / `ai.js` engine, not the shipped `engine.ts`.

## Priority 0 — correctness and fairness

1. **Shipped engine has no direct regression tests.** `engine.ts`, `penalty.ts` and `netplay.ts`
   are the code players run, but only `live-game.test.mjs` loads the engine (six tests).
2. **Crossbar is missing from physics and posts ignore height.** `collideBallPosts` treats posts as
   infinite 2D circles, so a ball above the bar still hits a post and a ball hitting the bar passes
   straight through. Woodwork events can also repeat in one tick.
3. **Offside law errors.** A pass from a throw-in, corner or goal kick registers offside. Only the
   intended receiver is tracked, so another attacker in an offside position is not flagged. With
   fewer than two defenders the line falls back to halfway.
4. **Broadcast camera is broken for Local VS and online.** `updateCamera` gates ball-following on
   `!g.twoPlayer`, so two-player and net matches stay locked at centre with zoom 1.0. Camera mode is
   not synchronised to the guest.
5. **Online guest input is trusted without validation.** `applyHeldInput` accepts any values, so a
   malformed `in` message can put `NaN` or out-of-range numbers into host physics. There is no
   sequence/deduplication or message-rate guard, and invalid snapshots are not rejected.
6. **Online replay is frozen.** The guest receives only a frame index, clamps it to 0..0.9 and
   builds a two-frame replay from one frozen frame.
7. **Pass receiver control switches away mid-pass.** The auto-switch helper can move the cursor off
   the intended receiver while the ball is travelling.

## Priority 1 — gameplay, physics and AI

8. **Player collisions have no momentum.** Overlap is separated, but velocities are untouched and a
   shoulder-to-shoulder contact never dislodges the ball.
9. **Passing has no accuracy model.** Every pass is aimed exactly at the target regardless of
   passing skill, stamina, pressure or distance; short passes use the same high speed floor as long
   passes. Standing tackles never concede a foul.
10. **Shots use a fixed low launch angle.** The trajectory is not aimed to arrive at a sensible
    height, so long shots often bounce before the line and the "over the bar" risk is disconnected
    from the goal geometry.
11. **AI teammates do not press.** `updateAIPlayer` excludes the human team from the chaser and
    second-defender roles, so the user's AI teammates never win the ball back. Off-ball movement is
    a rigid formation shift with no penalty-box runs, marking or passing-lane cover. These routines
    also allocate and sort arrays every tick.
12. **Stamina, first touch and turning are shallow.** Pass/shot accuracy ignores fatigue, and
    collisions, acceleration and deceleration do not differ between standing and sprinting.

## Priority 2 — presentation, performance, modes

13. **Replay label is wrong when paused.** The canvas always prints `SLOW-MO 0.4×`.
14. **Per-frame allocations in the draw path.** Depth sorting allocates arrays and closures each
    frame. The baked pitch and stadium already keep the main render cost low; economy mode reduces
    DPR, crowd motion, floodlight glow and rain count.
15. **Cup, penalties, accounts, settings and quick match are implemented.** No duplicate or broken
    route was found in these screens. Cup progression and penalty tie-breaks were checked by reading
    the code; penalty shootout needs direct tests.
16. **Unfinished / not exposed:** Career Mode, Practice Mode, host matchmaking, password recovery
    and cross-device bracket sync. The UI correctly does not present these as available.

## Plan for this pass (completed)

- Pure offside helpers live in `src/game/laws.ts` (not `rules.ts`, because the retained legacy
  `src/game/rules.js` would win extensionless resolution).
- Woodwork collisions (3D posts + crossbar) and fast-ball substepping were added; goal detection now
  uses the same mouth rule. Shots solve their launch angle from a target height; passes use a
  skill/stamina/pressure error model and pass-receiver lock.
- Player collisions exchange momentum, a clean shoulder charge can dislodge the ball, mistimed
  standing tackles can concede free kicks or penalties, and turning at speed costs momentum.
- AI teammates now press, the intended receiver runs onto passes, forwards split centre-backs,
  midfielders arrive late in the box, defenders mark goal-side and midfielders screen passing lanes.
  Chase selection and pass targeting no longer allocate and sort arrays every tick.
- Camera follows the ball in Local VS and online; camera mode is synced to the guest; the replay
  label shows the real speed and `PAUSED` when paused.
- Netplay validates held input, edge keys, configs and every snapshot field, enforces sequence
  numbers, rate-limits messages, drops oversized payloads and rebuilds guest replays from
  recorded snapshot history instead of a frozen frame. Host remains authoritative.
- Follow-up review fixes: a foul restart now ends the live tick before any AI player can act;
  shots register offside snapshots so rebounds to an offside attacker are flagged; Law 11 no
  longer exempts goalkeepers; blocks and parried saves release the pass-receiver lock.
- The per-frame player depth sort reuses scratch objects instead of allocating closures each frame.

## Verification after changes

- `npm run lint`: pass. `npm run typecheck`: pass.
- `npm test`: 79 pass, 0 fail (61 existing + 18 new direct tests: 17 in `test/engine.test.mjs`
  and one `NetSession` flood/oversized-payload guard test in `test/live-game.test.mjs`).
- `npm run test:database`: 1 pass. `npm run build`: pass (production bundle built).
- Headless benchmark (2-minute bot match per difficulty, same script as baseline):
  per step `0.0293–0.0539 ms` (baseline `0.026–0.051 ms`); `snapBuf` caps at 260 as before.
  The bot-vs-AI scorelines moved from one-sided (`0–8`, `0–6`, etc.) to closer games
  (`1–4`, `2–5`, `3–5`, `1–2`) after teammates press and AI attacks better.
- Attract-mode AI probe (four 1.5-minute matches, one per difficulty): every match reached
  full-time with finite state, scores `0–1`, `3–2`, `0–2`, `1–0`, pass completion improved from
  roughly 17% before receiver/passer chaser fixes to 37–55% in the same probe.
- Bundle size: `SoccerGame` chunk 265.00 kB (80.47 kB gzip), up from 252.49 kB (76.05 kB gzip).
  Main entry unchanged in size at 215.40 kB (68.28 kB gzip).

## Remaining gaps

- No browser binary exists in this environment, so visual rendering, console output, responsive
  layouts, touch controls, Economy graphics, audio output, penalty rendering and real two-browser
  WebRTC sessions were **not** run. Guest replay quality is limited to ~20 Hz snapshot history.
- Shipped visual polish (crowd/stadium upgrades, new animations, net deformation) was not rebuilt;
  the existing Canvas renderer and baked assets were kept to protect low-powered performance.
- Shipped netplay is validated and sequence-checked but still has no reconnect or host migration;
  a disconnect returns both players to the menu with a notice.
- Career Mode, Practice Mode, host matchmaking, password recovery and cross-device bracket sync
  remain unimplemented and are still not shown as available.
- AI pass completion is improved but still below real-football levels; further gains need smarter
  off-ball spacing and first-touch control, which is a follow-up.
