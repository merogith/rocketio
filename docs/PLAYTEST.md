# Playtest checklist

Run `npm ci`, `npm run format:check`, `npm run lint`, `npm test` and `npm run build`. Use `npm run preview` to check the production build. Keep the revision with the test notes.

## Training and skirmish

1. Start a fresh browser profile at 1280 × 720. Start the guided demo. Try both clicking the highlighted tile directly and pressing the displayed key first. Finish Cold Spool, continue to Bunkerline and finish the counterattack. In No-Sky, try one lamp, lose control during the hold and check the reset reason. Recover and finish before the ferry departs. Confirm that the card palette stays usable with the quest and combat log visible.
2. Reload the page. The first three chapters should be available for replay. Complete the [remaining chapters](CAMPAIGN_ROADMAP.md), interrupt the timers and try both ending choices. Transfer progress to a second browser, then import an older save to check that later unlocks remain. Check a loss and retry as well. Check the prompts again after changing a key binding.
3. Start a two-player Regime Change skirmish. Pause, place a building, resume and confirm that the paused time is excluded. Demolish the free Government. The refund is zero. The result should appear after the next rules tick and presentation delay.
4. Choose **Save skirmish replay** on the result screen. The JSON file contains the map seed, setup, accepted orders, step count and outcome. It omits the commander name. Nothing is uploaded. Use recordings from your own tests on the same game revision.

```sh
node tools/replay.js path/to/recording.json 30 1
node tools/replay.js path/to/recording.json 120 3
```

The verifier stops on an invalid order or changed result. The automated replay test also compares board state, resources and statistics. The replay covers solo skirmishes with bots. It excludes campaign scripts, camera movement, sound and menu interactions.

## Rules under test

- A simulation step lasts 1/60 second. Orders made while paused share a step and retain input order. The result freezes the clock, bot decisions and player orders.
- Domination counts uncontested land. Shore income still contributes to the economy. Simultaneous qualifying scores and zero survivors produce a draw. Last Stand puts the bots on one team.
- The factory meter reports average output. Integer batches carry rounding differences forward, including through upgrades. Spending is checked again for each action. A failed action costs nothing.
- Placement checks the selected nation, territory, coastal rules, visibility, limits and upfront cost. The demolition basis is paid spend after rebates and grants. Vault funds are accounted for separately.
- Manual and automatic orders need current vision. Any friendly observer in reveal range can expose a low-profile tile. A manual order can reacquire after temporary sight loss. An empty visible location clears the order.

## Map checks

The reference openings in `tests/starts.test.js` are medium Pangaea seed 1 and small Inland Sea seed 3. For each, compare both seat assignments with normal difficulty, remove faction income modifiers, and require opening income and available nearby land to be within 5%. Compare coast access too. This is a geometry test. Nation matchups, first contact, bot skill and human win rates still need separate tests.

Random layouts, especially seven-seat island maps, can have much larger income gaps. Keep them out of comparative balance trials. Human onboarding, progression and network sessions need distinct playtest records.

## Offline recovery

1. Install the production build on localhost or HTTPS. Wait for **Available offline**. Close the browser, stop the server, disconnect and reopen the same URL with the same profile.
2. Complete the campaign, reload, finish a skirmish and save its replay. No font or art requests should leave the game origin.
3. Block storage writes. Check the warning, rebind a key and finish an operation. The next one must remain unlocked in the same tab.
4. Test an update with a missing or altered asset. The previous installation must still open offline. Test a valid update, keep the current match running and close all game tabs. Check the new build on the next visit.
5. Extract the standalone package on a machine with Python 3.9 or later. Launch without an internet connection and confirm the same screens work without a prior visit.

The CI job runs `npm run test:offline` against the production files under a project subpath. For a local run after building, set `CHROMIUM_PATH` to your Chrome or Chromium executable if it differs from `/usr/bin/chromium`. The test uses a disposable browser profile. It stops the server before restarting the browser, imports progress, opens No-Sky from an older save, starts every later chapter, checks undo and the final petition, then ends a skirmish and checks the downloaded replay. A successful CI run keeps the **RocketIO-offline** artifact for 14 days.

## Candidate checks

- Play without sound. Check that the captions alone explain each tide in Bait. Try the local reading button on a browser with an installed English voice. Begin before it finishes and confirm that reading stops.
- Enable the operating system’s reduced motion preference. Check the rings and timers remain readable with idle effects, shake and particles disabled. Verify the panel edges stay reachable after dragging.
- Test the [private room host](ROOMS.md) on two devices. Repeat each map with sides reversed and compare both results. Record interruptions, latency and any unexpected information in fog. Keep invitation codes and session tokens out of reports.
- Check **Available offline** after any update. `npm run test:update` injects a damaged build, checks the previous version offline, then verifies a valid update after tab closure. If a candidate fails, retain the previous known-good artifact and start it on the same origin. Close all tabs before switching builds. Back up chapter unlocks first.

## Feedback form

For each run, record the build ID from the offline status tooltip, device, viewport, map, mode, side, nation and leader or chapter. Include time to first successful action, the first point of confusion, the action expected, the actual outcome and whether a retry helped. For balance, play the same opponent again with seats reversed and record what you changed. Attach a solo replay if useful. File a GitHub issue with those details and omit personal information.
