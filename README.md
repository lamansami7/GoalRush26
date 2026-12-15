# Goal Rush 26

A 3D seven-a-side football game that runs in the browser. Neon night arena, real
ball physics, an articulated squad you can actually see running, and a full
league season to play through.

```bash
npm install
npm run dev      # http://localhost:5173
```

Requires **Node 20.19+ or 22.12+** (Vite 8). No GPU prerequisites — it uses
WebGL 2 and falls back to SwiftShader if hardware acceleration is unavailable.

---

## Features

- **Three game modes** — Quick Match (friendly), a persistent 10-match **League
  season** with a live table, and **Practice** on an open pitch.
- **Full match rules** — fouls, advantage, free kicks, penalties, yellow/red
  cards, offside, substitutions, stoppage time, half-time team talks.
- **Real simulation** — Magnus-effect ball physics, swept goal-line detection,
  post and crossbar rebounds, net capture, keeper shot-stopping with committed
  dive duels, first-touch deflections off players who cannot cushion a
  driven ball, stamina and fatigue.
- **Smart AI** — strikers make runs in behind and stay onside, midfielders offer
  passing angles, defenders mark and press, teams protect a lead late and chase
  the game when behind. Four difficulty tiers.
- **Four camera rigs** — broadcast, tactical, dynamic and over-the-shoulder,
  each solving its lens from the ball distance so players stay readable.
- **Presentation** — ~22,000 instanced spectators with a live excitement
  model, night rain, floodlight shafts, a centre-hung scoreboard, a referee who
  runs the diagonal and shows cards, goal celebrations, player nameplates.
- **Synthesised audio** — crowd bed, kicks by power, woodwork, whistles, goal
  roar, cards. No samples, no downloads, nothing to license.
- **Performance ladder** — Auto quality probes the GPU at startup and steps
  bloom, crowd and resolution down live on weak hardware. Playable on
  Chromebooks and low-end Android.
- **Local-first storage** — settings, results and league progress persist in
  `localStorage`. An optional Supabase leaderboard activates only when
  credentials are configured (`supabase/schema.sql`); the core game never needs
  a network or an API key.

---

## Technologies

- **Vanilla JavaScript (ES modules)** — no framework; the game is a fixed-step
  simulation with a thin rendering shell.
- **Three.js** — WebGL 2 rendering: instanced crowds, PBR materials (Lambert on
  low tier), shadow maps, post-processing bloom.
- **Vite** — dev server and production bundling.
- **Web Audio API** — fully synthesised sound.
- **Node test runner** (`node:assert`) — 125 headless regression tests, plus an
  optional headless-Chromium browser smoke test.

---

## Installation & commands

```bash
npm install          # dependencies
npm run dev          # dev server (binds 0.0.0.0:5173)
npm run build        # production build to dist/
npm run preview      # serve the production build (0.0.0.0:4173)
npm test             # full headless regression suite (125 tests)
npm run lint         # ESLint over src/, test/ and config
npm run test:browser # headless Chromium smoke test (needs a working Chrome)
npm run test:visual  # screenshot helper for visual inspection
npm run test:perf    # frame-time harness
```

---

## Controls

Movement is **camera-relative**: `W` is always "up the screen", whatever the
camera is doing. A gentle stick/key push walks; a full push runs.

| Action | Keyboard | Mouse | Gamepad | Touch |
| --- | --- | --- | --- | --- |
| Move | `W A S D` / arrows | — | Left stick | Joystick |
| Sprint | `Shift` | — | `RT` | Sprint button |
| Pass | `Space` | Right click | `A` / cross | Pass button |
| Through ball | `V` | — | `Y` / triangle | — |
| Shoot | `J` or `X` (hold to charge) | Left click (hold) | `X` / square | Shoot button |
| Finesse shot | `B` | — | — | — |
| Tackle | `K` or `Z` | — | `B` / circle | — |
| Substitute | `T` | — | — | — |
| Switch player | `Q` or `Tab` | — | `LB` | Switch button |
| Camera | `C` | — | — | Toolbar |
| Pause | `Esc` / `P` | — | `Start` | Toolbar |
| Mute | `M` | — | — | Toolbar |
| Fullscreen | `F` | — | — | Toolbar |
| Help | `H` | — | — | Toolbar |

**Aiming.** Passes and shots follow the stick. Point the stick at a teammate to
pass to him; with no input, passes go forward. Push laterally while shooting to
pick a corner — the game reads the side you are leaning toward and puts the ball
the other side of the keeper.

**Power.** Hold `J` / the shoot button to charge. The power bar fills; release
to strike. A tap is a placed side-foot, a full charge is a drive. A shot hit
while sprinting or at full power is less accurate — a planted, aimed effort
beats a hopeful swipe.

**Through balls and finesse.** `V` rolls a pass into the grass ahead of the
striker instead of at his feet, so he can run onto it (never to a player
already offside). `B` curls a slower shot around the keeper and into the far
corner — use it when the near post is closed.

---

## Game modes

- **Quick Match** — one-off match against a random club. Choose your club,
  difficulty and match length (Blitz 2' · Quick 4' · Standard 6' · Epic 10').
- **League** — a ten-match season against a five-club table. Your results
  update the standings and the other fixtures are simulated as the season
  unfolds. Points carry across sessions. Finish top to lift the title.
- **Practice** — open pitch with no clock and no pressure, for learning the
  controls.

## Difficulty

| Tier | Reaction | Accuracy | Aggression | Keeper |
| --- | --- | --- | --- | --- |
| Rookie | slow | loose | passive | weak |
| Pro | moderate | good | balanced | solid |
| World Class | fast | clinical | sharp | strong |
| Legendary | instant | elite | relentless | elite |

The AI makes mistakes at every tier (accuracy is a probability, not a
guarantee) and receives no hidden stat boosts at Legendary.

## The rules

This is a full football match, not a kickabout. The pitch is enclosed by
advertising boards, so the ball never goes out for a throw-in or a corner — it
comes back off the hoarding and stays in play. Every other law is called:

- **Fouls** — mistimed tackles and shoulder charges are judged on recklessness,
  aggression and fatigue. The referee can play an advantage if the victim keeps
  the ball.
- **Free kicks** — the ball is placed, the wall retreats and the defence has to
  hold its line. Every restart is direct.
- **Penalties** — a foul inside the box gives a one-on-one from the spot, with
  every other player frozen outside the area until the ball is struck.
- **Cards** — yellows and reds, straight reds for denying a clear goalscoring
  opportunity, and a second yellow sends a player off. Sent-off players leave
  the pitch and their team plays a man short.
- **Offside** — policed in the attacking third only, with a boot's width of
  tolerance. A goal scored by a player who was offside when the ball was played
  is disallowed.
- **Substitutions** — three per match. The manager uses the bench at half-time
  and whenever a starter's stamina drops; `T` asks him to bring a tired starter
  off now.
- **Stoppage time** — each half runs to 45 minutes plus the time added for
  goals, cards and injuries. The scoreboard shows the real clock.

---

## Camera modes

Four rigs, cycled with `C`:

- **Broadcast** (default) — the TV angle from the apron behind the touchline.
- **Tactical** — higher and further back, most of the pitch in frame.
- **Dynamic** — lower and closer, follows the ball into the box.
- **Behind Player** — over-the-shoulder, trailing your controlled player.

The lens is solved every frame from the distance to the ball, so players stay a
readable size instead of shrinking to specks. Each rig is aspect-aware:
portrait screens widen the lens and sit over the pitch — the game is playable
in portrait, though landscape is recommended.

---

## Architecture

```
src/
  game/        pure simulation, no Three.js — runs headless in tests
    constants.js   pitch, ball, player, difficulty tuning
    math.js        clamp/lerp/rng helpers
    ball.js        physics: gravity, drag, Magnus, bounces, frame hits
    player.js      movement, stamina, facing, cooldowns
    teams.js       12 fictional clubs, formations, squad generation
    ai.js          pass selection, shooting, off-ball movement, game-state tactics
    keeper.js      save resolution (one duel per shot id)
    rules.js       offside, fouls, cards, last man, substitution picks
    match.js       state machine, possession, kick resolution, events
  render/
    world.js       renderer, scene, resize, quality ladder, event → effects
    stadium.js     pitch, stands, roof, goals, lighting rig, flags, dugouts
    players.js     articulated player and ball models
    gait.js        pure two-bone IK, stride/cadence, kick trajectory
    referee.js     the official: positioning and cards
    camera.js      four camera rigs, shake, intro, goal orbit, screen→pitch mapping
    materials.js   procedural grass, crowd, net and glow textures
    effects.js     particles, rings, beams, confetti
    atmosphere.js  light shafts, motes, rain, scoreboard
    postfx.js      bloom composer
  core/
    input.js       keyboard, mouse, gamepad, touch → normalised intent (pointer capture)
    audio.js       WebAudio synthesis
    season.js      league fixtures, standings, persistence
    storage.js     localStorage + optional Supabase leaderboard
  ui/              HUD, menus, nameplates (DOM)
test/              headless regression suites (see below)
supabase/          optional cloud leaderboard schema
```

The simulation is deterministic given a seed: the same seed replays the same
match on any machine, which is what makes headless testing of physics, rules
and AI meaningful.

---

## Testing

`npm test` runs 125 headless tests across 15 suites:

| Suite | Covers |
| --- | --- |
| `sim` | full matches: NaN protection, arena bounds, event sanity |
| `gait` | IK solver: stance/swing foot placement, stride limits |
| `rules` | offside line, foul/card judgement, last man |
| `setpiece` | free kicks, penalties (AI and user), half/full-time clock |
| `ai` | pass/shot selection, off-ball targets, determinism |
| `ball` | goal detection, posts, boards, NaN recovery |
| `camera` | rig cycling, ball stays framed in all modes/aspects |
| `keeper` | dive duels, save vs parry, determinism |
| `player` | movement, stamina, fatigue, substitutions |
| `season` | fixtures, table maths, season completion |
| `storage` | settings/history round-trips, corrupt-storage tolerance |
| `determinism` | same seed → identical match |
| `input` | charge/release, pointer cancel, blur clearing, action queue |
| `matchflow` | collisions, goals, scoring, endings, passing/shooting, difficulty ladder |
| `merge` | static mesh baking/merging for the stadium |

`npm run test:browser` boots the real game in headless Chromium, walks
menu → kickoff → play → camera cycle → full time → menu and fails on any
unexpected console error. It needs a Chrome/Chromium that can run on the host
(see *Known limitations*).

---

## Known limitations

- **Local two-player, tournament brackets and penalty shootouts do not exist**
  in this build. The modes are League, Quick Match and Practice; in-match
  penalties are one-on-one spot kicks, not a shootout. These would be new
  features, not restorations.
- **The league table is 6 clubs / 10 matchdays.** Other clubs' results are
  simulated with a simple strength model, not full matches.
- **Throw-ins and corners do not exist** — the arena boards keep the ball in
  play by design.
- **No TypeScript.** The codebase is plain ES modules with JSDoc on the
  simulation core; ESLint provides the static gate. A TS migration would be a
  large, risky rewrite with little player-facing benefit.
- **The browser smoke test cannot run in every environment** — it needs system
  Chromium libraries (e.g. `libnspr4`) that some sandboxes lack. The headless
  `npm test` suite covers the simulation; rendering is verified by the
  screenshot and perf harnesses on machines with a working Chrome.
- **The optional cloud leaderboard** requires a Supabase project (see
  `supabase/schema.sql`). It is off by default and the game is fully playable
  without it.

---

## Credits

Original design and code. All clubs, players, crests and stadia are fictional;
all audio is synthesised at runtime. No licensed assets, logos or data.
