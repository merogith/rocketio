# RocketIO field notes

Open **Field guide** on the home screen, **All 6 units** in setup or **Guide** in the build menu. Solo games pause while you read. Private matches keep running.

## Choosing an automatic fire rule

| Option                                | What the player can predict                                                           | Main tradeoff                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Nearest enemy                         | The shortest shot always wins                                                         | Fifty launchers can waste their ammunition on one scout.                   |
| Fixed limit per hex                   | Each target gets the same number of shots                                             | A scout and a fortified capital need very different amounts of damage.     |
| Weighted threat score                 | Guns can react to enemy damage, value and defense                                     | Small changes can flip the preferred target without an obvious reason.     |
| **Distance with damage reservations** | The nearest enemy gets enough shots to cover its HP. Later launchers move on or wait. | Defense and repairs can save the target. A follow-up volley may be needed. |

The game uses the last option. At equal distance, more remaining HP wins. If that ties, the lower percentage of full health wins. A 60/200 building comes before a 60/100 building. Exact ties use the lower q coordinate and then lower r. This keeps the preview, live game and replay consistent.

A **gold line** shows the current automatic target. Placement previews use current visibility. A unit that reveals new enemies after construction may find a closer target.

- A launcher counts direct damage already in flight from its side and allies. It does not guess about hidden defenses, repairs or splash.
- With two 52-damage shots on the way to a 90 HP target, a third launcher saves its missile or shoots elsewhere. If either shot gets intercepted, the target opens again.
- At eight inbound shots, automatic weapons stop starting new volleys on that hex. A burst already starting stays intact. A 12-shot wing can still overwhelm a magazine. The PCL-181 spreads its burst across open targets before repeating.
- Human focus orders can deliberately exceed both limits. Drag from an attacker to a visible enemy in solo play. In a room select the attacker and right-click the enemy. Use **Clear Target** or **Auto** to release the order. The order sleeps when sight is lost. Bot orders can prefer a target but must respect the limits.

## Reading defense

The first shot due to land is checked first. More damage breaks ties, followed by coordinates. At the first point along its path with coverage, the nearest eligible defender spends one charge. Other defenders keep their charges. A shot can be stopped only once. The tradeoff is that a small drone arriving first can soak up a charge before a heavy strike.

- Ordinary anti-air stops interceptable shots. Stealth, Barracks and Militia bypass it. National ground units vary. Check the unit card.
- Only a level 3 Anti-Air System, Aegis or THAAD can intercept an ICBM. THAAD otherwise handles rockets only.
- Electronic defenses use progress. KORAL checks a shot once as it enters coverage. A level 3 station earns 40 points per shot and cancels shots 3 and 5 in a fresh sequence. Excess points carry over. A Jammer works at impact.
- Regular Rocket Launchers gain 30 points per shot at level 3. Shots 4, 7 and 10 splash. The same progress rule governs stealth sorties, cruise sub stealth, Polish coastal penetration and Italian return fire.

## Choosing a nation

Each skirmish roster has **18 shared choices, one signature and five national units**. The signature has a positioning bonus from level 1. Its final ability unlocks at level 3. The other five fill economy, defense, strike, ground and fleet roles. Some are support units. All numbers are game rules. The international roster spans different periods.

| Nation         | A first combination to try                                                                | What can go wrong                                                         |
| -------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| United States  | Keep HIMARS within two hexes of Recon. Pair a regular Rocket Launcher with a Signal Cell. | The Cell links to one regular launcher. It cannot boost HIMARS.           |
| Russia         | Put factories around a depot. Use the S-400 to cover a wide approach.                     | Its slow reload leaves gaps against swarms.                               |
| China          | Build the Combine before factories. Put weapons beside the Magazine Park.                 | The Park speeds up weapons and cannot intercept.                          |
| Japan          | Place a garrison between friendly land tiles and support it with repairs.                 | Overlapping repair hubs only apply the best heal.                         |
| Türkiye        | Use drones and a Drone Yard. Place KORAL on a busy approach.                              | A shot only checks the first KORAL station it encounters.                 |
| Iran           | Use preloaded batteries to hold ground immediately.                                       | Their magazines run out. Upgrading adds only the extra capacity.          |
| Finland        | Keep a reserve depot isolated and let air coverage grow.                                  | Short matches reduce the value of long-term growth.                       |
| Indonesia      | Choose an island with plenty of water in reach. Use land to extend boat range.            | An inland front weakens both advantages.                                  |
| Switzerland    | Cover a Vault with a shelter. Defend inside your influence.                               | Losing the Vault loses stored gold. Distant targets weaken the signature. |
| Saudi Arabia   | Pair PAC-3 with Anti-Air. Keep cash to pay the Royal Guard.                               | THAAD alone leaves gaps against aircraft.                                 |
| Poland         | Start on an undamaged target. Use a yard to collect nearby kill rewards.                  | Two yards cannot collect twice for the same kill.                         |
| Vietnam        | Conceal the land force behind a coastal battery.                                          | Advanced Recon exposes hidden units within four hexes.                    |
| United Kingdom | Link the Treasury to a factory. Use aircraft to empty enemy air defenses.                 | A cheap factory built closer can take the link.                           |
| Italy          | Group infantry and pair a frigate with Aegis. Aster protects a compact district.          | Tight formations invite splash damage.                                    |

## Balance checks and limits

A controlled 50-launcher test against two exposed 10 HP targets produced two shots. The other 48 launchers kept their ammunition. A second test against a healthy capital stopped at eight simultaneous single-shot launches. These fixtures measure same-side automatic fire.

During tuning, 28 mirrored 90-second openings on Pangaea and Inland Sea all reached the time limit. After the final economy and defense adjustments, 14 additional Blitz matches on Inland Sea finished in 50–115 seconds, with a median of 73 seconds. Bots used the same doctrine, the second opening and a 15-destruction goal. Every pair switched seats. Each bot reached two national builds. [Match records](./blitz-results.csv) use winner 1 for the first seat and 2 for the second.

Run `node tools/check-blitz.js` from the project folder to repeat the 14 matches and print a fresh CSV. The two bots in each pairing use the same leader slot. A winner of 0 means the 150-second limit expired.

Four pairs split their wins. Saudi Arabia, Türkiye and Italy each won both games against their assigned opponent. One opponent and one map per nation cannot establish overall win rates. These three matchups deserve another look on different maps and leader selections. The automated checks also cover the base damage-per-cost ceiling, limited ammunition, ability timing, placement, defense and replay consistency.

Replays and campaign checkpoints recreate actions under the installed rules. Older recordings may play differently. Keep both room players and the server on the same build.
