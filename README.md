# RocketIO

**A real-time, hex-grid strategy game of missiles, economy, and interception — built from scratch in vanilla JavaScript and Canvas.**

Command one of **14 world powers**, each with its own doctrine, leader perks, and a roster of unique units. Expand your borders, balance a missile economy against your defenses, and out-maneuver up to six rival AIs across procedurally generated and hand-authored real-world maps.

> The board uses Canvas, the score uses Web Audio and the production build includes its fonts. Private matches use a separate Node server.

---

## Try it

Use a desktop browser at 1280 × 720 or larger. Choose **Play the guided demo** to learn the controls, **Sentinel Campaign** to continue the ten-chapter story, or **Custom Skirmish** to choose your nation and leader. Follow Ferry 6 and the missing register through two possible endings. See the [chapter guide](docs/CAMPAIGN_ROADMAP.md). Clearing a chapter unlocks the next one. Use **Export progress** to transfer completed chapters between browsers.

Open **Field guide** to compare all 24 choices for your nation. Use **Guide** during play to inspect a selected unit, compare leader bonuses and review [automatic fire and balance](docs/FIRE_CONTROL.md). The portraits are original illustrations. [Flag icons](https://github.com/lipis/flag-icons) by Panayiotis Lipiridis are included under the [MIT license](src/ui/flags/LICENSE.txt).

The [GitHub Pages site](https://merogith.github.io/rocketio/) may serve an earlier build. Use the artifacts on the latest successful CI run for the tested revision.

## Channel update

**Ferry Run** is a short two-player match. Open Custom Skirmish, pick a rival nation and enable **Plan first**. Use **Secure harbor** to find a Port site. Put one pier in range, protect your Port and decide when to contest the second. Both sides fire and intercept automatically.

See [the play guide and balance results](docs/CHANNEL.md) for shared opening codes, repeating a match, optional local diagnostics and the test limits.

## Busy battles

Open **Settings → Battle effects** before or during a skirmish. **Auto** trims sparks, trails and idle motion when the map gets busy. **Minimal** keeps the map still and leaves health, charge, build progress and threat markers visible. For a quiet board, pair it with **Missiles on screen → None**. **Full** keeps your chosen effects. Your browser saves those choices. A device preference for reduced motion takes priority.

The missile limit controls what you see. Every missile still flies, gets checked for interception and resolves automatically. A multiplier on a volley counts visible shots from the same player of the same type heading for one hex.

To compare display modes, set `CHROMIUM_PATH` to a Chromium executable and run `node tools/profile-battle.js`. It runs a seeded, crowded board in each mode, reports mean and 95th-percentile frame and CPU timings in milliseconds, and compares combat totals. This focused test advances one combat step per frame. It excludes AI turns, economy ticks and the main HUD, so use it to compare builds on the same machine.

## Private online playtest

Extract **RocketIO-rooms** and run `node server/index.js` with Node 20 or later. Open http://127.0.0.1:4179/ and choose **Private 1v1**. One player shares the invite and both players ready up. Choose Regime Change, Blitz 15 or Ferry Run. Games run at fixed speed with a 30-second reconnect allowance per seat. Rematches reverse sides and show the two-game score. See [running a trusted LAN or HTTPS host](docs/ROOMS.md). Static hosts support solo play. All nations are available for comparative testing.

For the engineering behind the game, see the [balance methodology](docs/BALANCE.md), [paired results](docs/PLAYTEST_RESULTS.md) and [headless simulation test](tests/smoke.test.js). They show how I compared unit efficiency within each role, corrected an outlier, and added a regression check for future changes.

## Offline playtest

For a single-file solo build, run `npm ci`, `npm run build` and `node tools/package-standalone.js`. Open `RocketIO.html` in a desktop browser. It includes the illustrations, fonts and game code. Export campaign progress before moving the file or changing browsers. Private 1v1 requires the room server.

Build with `npm ci` and `npm run build`. Serve `dist/` on localhost or HTTPS, including `sw.js` at the game root. Use `npm run preview` to test locally. Wait for **Available offline** before disconnecting. Reopen the same URL in the same browser profile. The production build includes the fonts, art, code and training content. Updates wait until all game tabs close. Clearing the browser’s site data removes the offline copy and saves.

For a first launch without internet access, build on a connected machine and run `python3 tools/package-offline.py`. Copy `RocketIO-offline.zip`, extract it and run `python3 play.py` or `py -3 play.py` on Windows. The launcher needs Python 3.9 or later and binds only to this computer. See [the playtest checklist](docs/PLAYTEST.md) for recording and reproducing a skirmish.

## Highlights

- **14 playable factions**, each with 5 faction-unique units (70 total) layered on a shared 19-structure tech tree — economy, defense, offense, ground, and navy.
- **Doctrine-driven AI** with distinct personalities (Aggressor, Turtle, Bomber, Economist, Raider, Swarm, and more) that reads your composition and shifts phases from expansion to domination.
- **Six victory modes** include Conquest, Domination, Regime Change, Blitz, Last Stand and Ferry Run.
- **Real missile economy** — factories produce missiles, launchers consume them, and anti-air batteries intercept incoming volleys. Supply, not just gold, gates your offense.
- **Procedural everything** — hex terrain (gradient-noise continents, archipelagos, inland seas) plus hand-authored coastlines (Mediterranean, British Isles, Japan, Caribbean); ZzFX sound effects and an adaptive WebAudio score that tightens with on-screen threat.
- **Fog of war** with a remembered last-known-enemy layer, draggable/collapsible HUD panels, ten playable chapters, a full tutorial and optional local speech for dispatches.

## Run it locally

```bash
npm install
npm run dev      # start the Vite dev server, then open the printed URL
```

### Scripts

| Script                 | Purpose                                                              |
| ---------------------- | -------------------------------------------------------------------- |
| `npm run build`        | Production build to `dist/`                                          |
| `npm run preview`      | Serve the production build                                           |
| `npm test`             | Run the Vitest suite (hex math, economy, balance, headless game sim) |
| `npm run rooms`        | Serve the built game and private room server                         |
| `npm run test:rooms`   | Exercise both browser seats                                          |
| `npm run test:offline` | Exercise disconnected restart, campaign and replay                   |
| `npm run test:update`  | Verify recovery from a damaged update                                |
| `npm run lint`         | ESLint                                                               |
| `npm run format`       | Prettier                                                             |

> The automated browser tests require a production build and Chromium. Set `CHROMIUM_PATH` when needed.

## Controls

| Action                         | Key                             |
| ------------------------------ | ------------------------------- |
| Pan camera                     | `W` `A` `S` `D`                 |
| Build (Economy → Navy)         | `1`–`0`, `I` (ICBM), `F2`–`F10` |
| Upgrade selected / upgrade all | `Space` / `U`                   |
| Select all of a type           | `Q`                             |
| Demolish                       | `X`                             |
| Center on capital / last hit   | `H` / `J`                       |
| Game speed                     | `+` / `-`                       |
| Pause · Settings · Combat log  | `P` · `,` · `L`                 |

All keys are rebindable in **Settings**.

## Tech stack

- **Vanilla JavaScript (ES modules)** — no game engine or UI framework.
- **HTML5 Canvas** for all rendering; **WebAudio** (ZzFX + a procedural score) for sound.
- **Vite** for dev server and bundling.
- **ESLint + Prettier + Vitest** with **GitHub Actions** CI.

## Project layout

```
src/
  main.js          # entry: bootstrapping, UI wiring, game loop
  core/            # game.js (rules/combat/economy), hexGrid.js, constants.js (tunables)
  ai/              # ai.js (doctrines + decision-making)
  render/          # renderer.js (Canvas), sfx.js (audio)
  ui/              # HUD panels, input, tutorial, faction display
  data/            # factions, faction units, campaign, real-world maps
tests/             # Vitest suites
tools/             # balance-harness.html — headless balance simulator (dev only)
docs/              # ARCHITECTURE.md, BALANCE.md, Units.csv
public/assets/     # static assets
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the module map and data flow, and [`docs/BALANCE.md`](docs/BALANCE.md) for the unit-balance methodology.

## License

[MIT](LICENSE)
