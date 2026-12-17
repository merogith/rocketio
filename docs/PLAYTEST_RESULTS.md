# RocketIO playtest evidence

This is a candidate for private testing. The numbers below are controlled simulations. They do not predict the outcome of games between human players.

## Roster

The [opening sweep](openings.csv) covers all 91 pairs of different nations on two maps, in both seat orders. Each bot had the same Aggressor doctrine. Pangaea used the first national opening and Inland Sea the second. The index of the leader was shared by both players and rotated between pairings. At 60 seconds the original spending policy managed a second national purchase in only 2 of 728 seats. A short saving window, with emergency defense still allowed, raised that to 718 of 728. All seats used a national unit. The ten exceptions to the second purchase were five Saudi, two Polish, one Japanese, one Russian and one Swiss.

A separate [Blitz sweep](blitz.csv) used the same fixtures, a target of 15, and a 240-second cutoff. All 364 matches finished. Median duration was 81 seconds. Each nation played each opponent twice on each map. In the table each map cell gives wins, losses and draws in that order. The final column counts outright wins.

| Nation | Pangaea | Inland Sea | Wins  |
| ------ | ------- | ---------- | ----- |
| CHN    | 10–16–0 | 8–18–0     | 18/52 |
| FIN    | 13–13–0 | 11–15–0    | 24/52 |
| GBR    | 11–15–0 | 20–6–0     | 31/52 |
| IDN    | 15–11–0 | 19–6–1     | 34/52 |
| IRN    | 15–11–0 | 6–20–0     | 21/52 |
| ITA    | 5–20–1  | 13–12–1    | 18/52 |
| JPN    | 18–6–2  | 13–13–0    | 31/52 |
| KSA    | 12–14–0 | 18–8–0     | 30/52 |
| POL    | 10–15–1 | 16–10–0    | 26/52 |
| RUS    | 17–9–0  | 12–14–0    | 29/52 |
| SUI    | 9–17–0  | 11–15–0    | 20/52 |
| TUR    | 16–10–0 | 15–11–0    | 31/52 |
| USA    | 18–8–0  | 10–16–0    | 28/52 |
| VNM    | 11–15–0 | 9–17–0     | 20/52 |

The first seat won 96 of 182 Pangaea games and 105 of 182 Inland Sea games. There were two and one draws respectively. Run a return match for every comparison. The first priorities for human testing are Italy on land, Iran on Inland Sea, and whether Indonesia’s advantage persists when opponents change their opening. China’s land control did not consistently turn into Blitz wins. Map, leader, bot style and opening are correlated in this sample. Review additional doctrines and seat assignments before changing global prices. Neither this test nor the map geometry test certifies competitive fairness.

Reproduce from the repository root with Node 20 or later.

```sh
node tools/paired-balance.js 60 > openings.csv
node tools/paired-balance.js 240 blitz > blitz.csv
```

Columns use zero-based opening and leader indices. A winner of 0 means the observation ended before a result. National counts record successful purchases by the bot’s scripted opening. Rows may be reordered when run in shards.

## Solo and story

- The opening audit sampled 360 starts with two or seven players on nine map styles. No missing Government or factory and no immediate Domination win. Random island layouts still have substantial income gaps.
- Both guided chapters completed on 30 sampled seeds each. From No-Sky onward there are at least two tested command sequences per chapter. The later chapters include idle failures, lost home, discounted refunds, undo, alternate petitions and checkpoint recovery.
- Browser tests cover a clean launcher with external requests blocked, a cold restart with the server shut down, unlock export and import, old progress, later chapters, a final choice, a solo result and replay. A corrupted update retained the working copy. A valid update waited for the tab to close.

## Engine and network

A headless 60-second run with seven seats on 7,057 hexes sampled a 99th percentile simulation time of 8.46 ms and a separate AI time of 8.24 ms. These independent samples exclude rendering and cannot establish a frame rate. Record frame times and memory on the intended machines.

In-process measurements from `node tools/room-load.js 4 30` and the same command with eight rooms simulated construction by both players, with a 30 Hz server. Four rooms had a 14.67 ms 99th percentile tick and a 33.21 ms maximum. Eight had 27.46 ms and a 65.89 ms maximum. Payloads averaged about 3.2 KB per seat per second. The largest was about 8.5 KB. This sample excludes network overhead and heavy late-game states. Start with a small private group.

The automated tests use two isolated browser profiles against one server, plus 20 in-process match and rematch cycles. They cover fog, dropped snapshots, replayed inputs, reconnects, expired grace, side reversal and agreement on results. They do not reproduce two physical devices or public internet conditions.

## Still to observe

Use the [playtest checklist](PLAYTEST.md) to record five new players’ first attempts, completed chapters and retries, audible mix and low-end performance. Repeat private matches between different devices on two networks, including high latency and reconnects. Record the build ID with any problems. Rankings and public matchmaking are outside this build.
