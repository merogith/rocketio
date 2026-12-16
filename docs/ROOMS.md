# Invite playtest

The extracted **RocketIO-rooms** package contains the game, server and its WebSocket dependency. With Node 20 or later, run `node server/index.js` inside the extracted folder. From a checkout run `npm ci`, `npm run build` and `npm run rooms`. Visit http://127.0.0.1:4179/ in two separate browser profiles. The offline download serves solo play only.

For a trusted LAN set `HOST=0.0.0.0` on the room server and open the host’s LAN address on both devices. For internet tests use one persistent Node process behind HTTPS. Proxy the site and WebSocket upgrade on `/room` to the same process, set `PUBLIC_ORIGIN` to the exact HTTPS origin without a trailing slash, and allow heartbeat traffic. Use `/health` for liveness. Keep access private. The default limit is four active rooms per process. Set `MAX_ROOMS` between 1 and 32 according to measured capacity. A result stays available for up to two minutes. There is no account service, persistent match store or public matchmaking. Restarting the process closes all rooms.

1. Choose a nation and leader on each device. One player creates a room and shares the invitation code privately. The other joins with it.
2. Check both player names and map. Ready on both devices. Check that the countdown leads to opposite seats. Compare visibility and cash after one player builds.
3. Reload one tab. Verify a pause on the other, followed by resumption without losing orders. Each seat has a cumulative 30-second reconnect allowance. Use the same tab for recovery. Never share browser session tokens.
4. Finish the game, compare results, and request a rematch on both sides. Check that the map repeats with seats reversed. Record map, sides, nation, leader, browser, elapsed time and any disagreement. Repeat with latency and a disconnect longer than the allowance.

Run `npm run test:rooms` after building to exercise two isolated Chromium profiles locally. Simulated room tests are part of `npm test`. A successful local test does not establish internet latency, reliability of a remote host or production capacity.

To build a portable host from source, run `python3 tools/package-rooms.py` after the production build. CI runs its browser test against the extracted package. `node tools/room-load.js 4 30` simulates four pairs for 30 seconds in the same process, recording tick percentiles and encoded bytes per seat. It excludes real transport, encryption and browser rendering. Keep any host private and limit invitations according to the host’s measured performance.
