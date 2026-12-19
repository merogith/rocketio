# RocketIO • Channel update

## A first match

Choose **Custom Skirmish → Ferry Run**, select a rival nation or leave it random and tick **Plan first**. Both players are frozen. Pick **Secure harbor** and click the marked coastal hex. The preview names the pier you can reach. Spend up to three purchases from the normal budget. **Undo** restores the previous position, including the original enemy and leader. **Start** sets both clocks running.

A Port supplies a pier when its reach covers it and your influence wins the hex. A tied claim gives neither player time. Keep your Port intact, upgrade it for a longer reach or fight for the opposite lane. A Port does not claim inland tiles. The small ferry marks progress toward the next crossing. Weapons ignore it.

- Each uncontested supplied pier earns one second of control every second. Two piers can earn 120 seconds in a minute.
- At 60, 120 and 180 seconds the longer hold earns one crossing and both clocks reset. Tied rounds give no points.
- Win twice or lead after the third crossing. If level after three, only the Channel lamp counts. Hold it for ten continuous seconds in the next 45 seconds. Breaking control restarts that hold. If time runs out the game is drawn.
- Losing the last Government ends a Ferry Run immediately. In Conquest you can rebuild if you still have territory. An alliance of all remaining players can win together in modes that permit diplomacy.

Open **Private 1v1** on the room server for a human opponent. Review the preset before both players ready up. There is a synchronized countdown in rooms. The editable opening is for solo games. A rematch swaps seats and keeps the score for two games. See [room setup](ROOMS.md).

## Read the board

All firing and interception run automatically. The dotted line previews a weapon's aim. A visible, legal target with the shortest hex distance wins, then the most remaining HP, then the lowest remaining fraction. Lower q and then lower r settle exact ties. Automatic fire counts allied damage already in flight. Once it covers HP or eight shots are committed, the next weapon tries another target. A burst can finish above eight. A held weapon keeps its ammunition. A deliberate drag from a shooter to an enemy overrides this limit. Clear its target to restore normal aim. In a private room, selecting a shooter and right-clicking also works.

The first incoming projectile checked is the one due to arrive soonest. Heavier damage breaks a tie. The nearest eligible defense spends one charge. The bright split spark traces a block. Orange pips warn that the magazine is empty. A diamond around a projectile marks a bypass. A green diamond on a site marks its active formation. Inspect your launcher to see the current reason for waiting and the 30-second ammunition estimate. Scouts show how much new sight they could add. A forecast assumes sustained fire and cannot anticipate losses, newly revealed opponents or future upgrades.

Cold Spool now offers a second launcher or one upgrade. The first hit pauses for the choice if you have not made it yet. The clock moves to 3× after the choice. Last Stand announces the final 15-second push of each minute and eases the enemy order rate for the first 15 seconds of the next. The pressure cycle changes bot decisions only.

**Fair starts** tries up to six generated candidates, checks access to the coast and spacing, then tests local shifts to reduce the opening income gap. Turn it off to preserve uneven starts. An explicit integer seed uses the unadjusted layout. To reproduce an adjusted board use **Retry map** or **Copy opening**. Paste the code into the seed field in setup. It transfers the board, side, faction, leader, difficulty, victory rule and first three successful purchases. Sites are checked against the new opening budget and visibility. It does not import midgame orders or override diplomacy settings.

**Watch highlight** reconstructs the match, starting up to ten seconds before a recorded event. Return to results to try the other side. Medals reward winning after holding both piers together, a clean breach or twelve interceptions. They never affect stats or budgets. Under Settings, enable high contrast, larger labels or optional local match data. The game sends no diagnostic upload. Use **Match data** on the results screen to download a bounded JSON trace. Recording starts with the next solo match. Names and invitation codes are omitted. The replay format records the rules revision. Use the same game revision to reproduce a recording.

## Balance checks

The reference build was e380743. The comparison used seven faction pairs in both seat orders on two fixed layouts, all on Normal with Aggressor doctrine, identical leader slots per pair, second opening and diplomacy off. These 28 Conquest games ran for up to 150 simulation seconds each. Scores below are checkpoints, not Conquest wins.

| Measure                                                     | Reference | Channel |
| ----------------------------------------------------------- | --------: | ------: |
| Drone Operator and Anti-Air share of purchases              |     86.8% |   37.1% |
| Standard Rocket Launchers purchased                         |        78 |     438 |
| Seats buying a signature                                    |      0/56 |   56/56 |
| Seats firing or intercepting with a signature               |      0/56 |   55/56 |
| Seats upgrading a signature or national unit to level three |      0/56 |   51/56 |
| Within three destructions at the first whole second at 15   |      4/28 |    4/28 |

All 56 seats bought national equipment. The bots made 2,941 purchases excluding free starters and upgrades. A signature formation was observed at a one-second sample in 48 seats. A formation can be active without a useful target. In particular, Indonesia did not activate its Port pairing in its four seats on these layouts. The same pairing activated in all four Indonesian Ferry Run seats. Both defensive signatures recorded interceptions. All 28 games reached the 15-destruction checkpoint, with a median of 68 seconds. None reached a Conquest victory by 150 seconds.

In six four-bot games with varied doctrines all 24 seats bought signatures. On Archipelago seed 17 the original four-way standstill changed to 6, 0, 6, 0 destructions at 120 seconds. On seed 42 the scores were 38, 0, 2, 0. Remote islands still leave some players out of contact. The AI now explores with Recon, claims visible landing sites and considers Port, fleet and protection purchases. It cannot guarantee that every island connects to a fight.

### Short matches

The initial Inland Sea Blitz 15 trial gave seat two 12 of 14 wins. On Pangaea the same pairings gave seat two eight of 14. The room preset uses Pangaea. Median finish time was 74 seconds. Seven matches had a lead change at a whole-second sample and three finished within three points. A small repeated sample cannot establish competitive balance.

The first Ferry Run bot trial produced three matches with zero control time. Giving the bots separate routes fixed those scoreless games, but 14 of 35 crossings still tied. I tried focusing visible Ports, then a wider channel layout with the piers farther apart. The first experiment favored seat two in ten of 14 games. The wider spacing produced 18 tied crossings out of 38. Neither is in the delivered game.

The chosen bot can save for up to nine seconds for a second Port when it trails, with an exception for a threatened home Government. It receives no free resources, extra damage or extra sight. The same 14 fixtures then produced seven ties in 37 crossings and a 6–7 seat split with one draw. A second 14-match sample changed the matchups, leader slots, opening and doctrines. It produced 15 tied crossings out of 38 and four draws. All 28 matches recorded control time for both sides.

Across those 28 games, 17 saw a change of leader in the running pier-time comparison, sampled each second across round boundaries. Two players won after losing the first crossing. Nine games entered overtime and five ended in draws. Median duration was three minutes. The first crossing still mattered heavily. Retest the draw rate and comeback opportunities with players before adjusting the timer or adding another rule.

### Map and combat checks

Each start comparison used four identical US seats, no additional purchases and the same 100 starting seed values, both with and without the fairness pass. The gap is the highest initial gold rate divided by the lowest, minus one. The final candidate can use a different seed. Every seat had at least one immediately legal Port site in these samples. That alone does not demonstrate a useful route.

| Map           | Original median | Fair median | Fair maximum | Setups above 20%, before → after |
| ------------- | --------------: | ----------: | -----------: | -------------------------------: |
| Archipelago   |           10.3% |        6.3% |        14.5% |                            5 → 0 |
| British Isles |           19.5% |        3.7% |         8.6% |                           45 → 0 |

The 50-launcher stress scene used two targets, 100 missiles and no AI. At 90 HP, all tested caps reserved two shots per target. Forty-six launchers held their missiles. After removing one projectile to simulate a block, exactly one replacement launched. At 2,457 HP each, caps of four, eight and twelve allowed eight, sixteen and twenty-four initial shots in total. The default stays at eight. This scene validates damage reservations and ammo use. It cannot determine an optimal cap against every defense.

A separate 30-second firing-lane test used a $1,350 spending limit, full supply, one starter factory, a Bunker at 1,200 HP and a full level-one Anti-Air battery. The six launchers cost $1,350, the four drones and three launchers cost $1,295, and three Barracks cost $1,275. At four hexes and two starting missiles, the launchers dealt zero damage, the mixed force dealt 329 and Barracks dealt 540. At six hexes and 30 starting missiles, the same choices dealt 624, 156 and zero. These controlled lanes demonstrate why range and ammunition change a purchase.

### Reproduce

From the checkout use Node 20 or later, install dependencies and build. The simulation commands print one JSON record per line.

- `npm test` exercises combat, factions, the tutorial, placement, objectives, rooms and deterministic replay.
- `node tools/channel-balance.js duels` runs the 28 matched Conquest fixtures. Use `mixed`, `blitz`, `ferry_run` or `ferry-varied` for the other groups.
- `node tools/channel-maps.js` runs the 400 opening snapshots. `node tools/salvo-check.js` runs the six reservation scenes. `node tools/breach-check.js` tests twelve firing lanes.
- `node tools/package-standalone.js` followed by `node tools/test-channel.js` checks the offline file. Set `CHROMIUM_PATH` to an installed Chromium executable.
- `npm run test:offline` and `npm run test:update` check offline use and handling a corrupt update.
- `python tools/package-rooms.py` creates the room archive. Extract it and run `node tools/test-rooms.js <extracted-directory> ferry_run` from the checkout. Repeat with `short_blitz` and `inland_sea`.

### What still needs people

These results come from deterministic simulations and scripted Chromium sessions on one machine. Two local browser profiles exercised room play, reload, surrender, scorekeeping and rematches. The checks cover both first-mission choices and all 102 unit entries. They cannot establish enjoyment, beginner comprehension, art preferences, long-term faction balance, the sound mix on physical speakers or remote network quality.

For a first human test, watch five new players attempt Cold Spool, one solo opening and one Ferry Run without coaching. Record the first useful placement, idle time, mistaken purchases, explanation of an unfired weapon, interpretation of the horn and whether they want a rematch. Ask what changed their plan. Swap the seats and alternate which version returning players see first. Watch how often a player can recover after a lost crossing. Keep nation, leader and opponent matched before changing unit costs.
