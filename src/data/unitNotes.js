// Each entry answers "Why build it?", "Where does it work?" and "What changes at level three?".
// Placement conditions and exact numbers come from the simulation data.
export const NOTES = {
    G: [
        'Expands your borders, supplies units and earns gold from nearby tiles.',
        'Reach fresh land. Keep your last Government out of enemy range.',
        'Nearby tiles earn 20% more gold. Nearby units heal twice as fast.',
    ],
    MF: [
        'Makes the missiles your launchers and aircraft share.',
        'Build a pair in supply behind your front line.',
        'Boosts adjacent lower tiers by 30%. Gains 15% output per adjacent factory, up to 60%.',
    ],
    TH: [
        'Earns gold from extra Governments. At level 3, Ports also pay.',
        'Tuck it inland. Distance to trade partners does not matter.',
        'Adds 5% to Government income. Several hubs can reach 20%.',
    ],
    PT: [
        'Claims water, supplies ships and earns gold from nearby sea tiles.',
        'Choose a bay with room for a fleet.',
        'Nearby ships deal 10% more damage and cycle 8% faster. Each other Port adds 5% sea income, up to 20%.',
    ],
    AAS: [
        'Spends one charge to stop one incoming shot.',
        'Cover your Government and factories together. Swarms can empty it.',
        'Can stop ICBMs. Stores 11 charges and reloads four at a time.',
    ],
    EW: [
        'Reduces damage from rockets, aircraft, drones and naval missiles that get through.',
        'Cover valuable buildings behind your anti-air line.',
        'Cuts eligible hits by 30% and gains 15 points per hit toward a full block.',
    ],
    BUNK: [
        'Draws automatic fire away from softer units.',
        'Put it one hex closer to the enemy than your launchers. Manual aim can bypass it.',
        'Takes 25% less damage, including splash.',
    ],
    RC: [
        'Reveals targets beyond your weapons’ own sight.',
        'Keep it just behind a screen of cheap units.',
        'Reveals concealed buildings and ships within four hexes.',
    ],
    RL: [
        'Fires long-range rockets using shared missiles.',
        'Put a scout ahead and a factory behind. Avoid shooting into full air defenses.',
        'Gains 30 points per launch. At 100, hits adjacent enemies for half damage.',
    ],
    AB: [
        'Trades several missiles for one heavy hit.',
        'Place deep in supply. Let a swarm drain air defenses first.',
        'Gains 30 points per launch. At 100, a stealth strike bypasses defense for two missiles.',
    ],
    ICBM: [
        'Fires at any visible enemy in range. Adjacent enemies take the same damage.',
        'Protect the silo during its long start. Aim at a cluster after draining advanced defenses.',
        'A second ring takes 25% damage. Only level 3 Anti-Air, Aegis and THAAD can stop it.',
    ],
    B: [
        'Extends supply and borders. Its short-range shots bypass interception.',
        'Build near the frontier to support the next line.',
        'Units in its influence deal 10% more damage and take 10% less.',
    ],
    M: [
        'Cheap ground fire that bypasses air defense. Start with a limit of five.',
        'Claim visible neutral land or plug a gap. Each extra Government adds two slots.',
        'Becomes a supply HQ. Claims one ring, earns gold, hits 10% harder and operates while contested.',
    ],
    D: [
        'Launches free drones to drain interceptors.',
        'Keep a few close to the front. They have short reach.',
        'Slows nearby enemy launchers, aircraft bases, drones, ground units, Anti-Air, Aegis, destroyers and cruise subs by 25% per cycle.',
    ],
    DDG: [
        'Hunts ships with 25% extra damage.',
        'Screen a carrier in contested waters.',
        'Deals another 20% against ships with another friendly vessel within five hexes.',
    ],
    AF: [
        'Uses charges to intercept shots at sea.',
        'Cover incoming routes to your Port or carrier.',
        'Stops ICBMs. Adds two range against shots from ships. Intercepted shooters take 10% more naval and cruise damage for four seconds.',
    ],
    SSG: [
        'Hits one target hard from the water.',
        'Protect it with an escort. It reloads slowly.',
        'Every fourth shot bypasses defense. An adjacent ship adds 25% damage against ships.',
    ],
    CV: [
        'Sends several aircraft at once to drain air defenses.',
        'Keep it in sheltered water behind a destroyer.',
        'Adds a fifth aircraft that bypasses air defense.',
    ],

    USA_ECO: [
        'Earns interest on unspent gold and a share of nearby kills.',
        'Keep some cash in reserve. Overlapping exchanges pay once.',
    ],
    USA_DEF: [
        'Extends the reach and storage of your Anti-Air Systems. It cannot shoot.',
        'Cover several Anti-Air sites. Aegis ships use their own systems.',
        'Linked Anti-Air ignores drone jamming.',
    ],
    USA_OFF: [
        'Boosts the nearest unlinked Rocket Launcher. Each cell links to one.',
        'Place near a regular launcher. HIMARS operates independently.',
        'The first linked volley after this upgrade deals 50% extra damage.',
    ],
    USA_GND: [
        'Marks a target so nearby Barracks hit it harder and reload sooner.',
        'Give the team and your Barracks overlapping fields of fire.',
    ],
    USA_NAV: ['Fires a single shot that bypasses air defense.', 'Cover a narrow sea lane from behind a screen.'],

    RUS_ECO: [
        'Speeds up adjacent missile production.',
        'Leave spaces around it for factories. Depot bonuses do not stack.',
    ],
    RUS_DEF: [
        'Covers a wide area but reloads one charge slowly.',
        'Place behind shorter-range Anti-Air to catch stray shots.',
    ],
    RUS_OFF: [
        'Adds damage based on the target’s remaining HP. Also hits neighbors.',
        'Aim at a healthy building in a tight cluster.',
        'Splash reaches two rings. Damage including the health bonus caps at 600 before other modifiers.',
    ],
    RUS_GND: [
        'Fires long-range area shots without spending missiles.',
        'Cover an approach when your missile supply is low.',
    ],
    RUS_NAV: [
        'Delivers slow, heavy shots over water.',
        'Keep it behind a picket while it reloads.',
        'Its shots bypass interception.',
    ],

    CHN_ECO: [
        'Discounts nearby factory construction and refunds 15% of the reduced price.',
        'Build it before your factory district.',
    ],
    CHN_DEF: [
        'Speeds up adjacent launchers, air bases, signature units, carriers, cruise subs and Barracks.',
        'Surround it with weapons. It does not intercept.',
    ],
    CHN_OFF: [
        'Bypasses interception after a long initial wait.',
        'Hide it behind the front and protect it during startup.',
    ],
    CHN_GND: ['Splits a free burst among visible targets before doubling up.', 'Cover a wide front to spread damage.'],
    CHN_NAV: ['Sends a large volley for one missile.', 'Lead with this ship to exhaust enemy defenses.'],

    JPN_ECO: [
        'Repairs nearby buildings even under fire.',
        'Put it between valuable buildings with space to limit splash.',
        'Nearby units within two hexes also take 10% less damage.',
    ],
    JPN_DEF: ['Quickly refills a small magazine.', 'Guard a compact cluster against repeated light attacks.'],
    JPN_OFF: [
        'Fires two missiles together at the cost of one.',
        'Overlap its range with a frontier Barracks.',
        'Adds a third shot against enemies inside your influence.',
    ],
    JPN_GND: [
        'With two friendly land neighbors, gains 50% HP and one range on build or upgrade.',
        'Keep those neighbors for 20% extra damage.',
    ],
    JPN_NAV: [
        'Hides from distant observers.',
        'Avoid enemy structures within two hexes.',
        'Its firing interval drops by 25% when no enemy structure is within two hexes.',
    ],

    TUR_ECO: ['A low-cost source of steady gold.', 'Pair it with drones and reserve space for a hangar.'],
    TUR_DEF: [
        'Builds progress once per passing shot. At 100 it cancels that shot.',
        'Cover a busy flight path. Only the first station counts.',
        'Gains 40 points per shot. ICBMs and stealth shots pass through.',
    ],
    TUR_OFF: ['Sends a swarm to drain charges.', 'Overlap with an Air Base so heavier attacks can follow.'],
    TUR_GND: ['Spots enemies and damages nearby targets without using stock.', 'Set it ahead of longer-range weapons.'],
    TUR_NAV: [
        'Sends waves of aircraft from the water.',
        'Cover a coastline from beyond short-range defenses.',
        'One aircraft per volley bypasses air defense.',
    ],

    IRN_ECO: [
        'Returns part of the price immediately. Upgrades pay the difference.',
        'Use the refund to fund another build.',
        'While below half HP, makes one missile every 20 seconds.',
    ],
    IRN_DEF: [
        'Starts fully loaded. Spent charges never refill.',
        'Cover an exposed site immediately. Upgrades add only the extra capacity.',
    ],
    IRN_OFF: [
        'Fires a limited number of free volleys, then falls silent.',
        'Save it for a front where you already see targets.',
    ],
    IRN_GND: ['Cheap ground volleys bypass air defense.', 'Use beside Militia when missiles are scarce.'],
    IRN_NAV: [
        'Small, quick bursts work best close to shore.',
        'Protect a bay where longer-range ships cannot keep their distance.',
    ],

    FIN_ECO: ['Gold income rises with match time.', 'Best for longer games. Put it away from your main cluster.'],
    FIN_DEF: [
        'Gains HP, range and recharge speed as the match goes on.',
        'Cover a route you expect to defend for several minutes.',
    ],
    FIN_OFF: ['Damage grows with your total building count.', 'Add it once you have a large base.'],
    FIN_GND: ['Deals 25% extra damage after six seconds without firing.', 'Watch a quiet flank for new arrivals.'],
    FIN_NAV: ['Very short-range splash bypasses air defense.', 'Guard a narrow crossing or a Port entrance.'],

    IDN_ECO: [
        'Earns gold for nearby water, up to a cap.',
        'Choose land surrounded by sea. Water ownership does not matter.',
    ],
    IDN_DEF: [
        'Repairs itself while taking fire.',
        'Use it to draw fire on a small island.',
        'Repairs adjacent friendly units by 3 HP per second.',
    ],
    IDN_OFF: [
        'Continues through enemies lined up beyond the first target.',
        'Aim along a straight row. Each additional hit loses 25% damage.',
        'Can hit three more enemies beyond the first.',
    ],
    IDN_GND: ['Rapid volleys defend islands without costing missiles.', 'Cover your first Port from land.'],
    IDN_NAV: [
        'Gains one range when built or upgraded within two hexes of friendly land.',
        'Use islands to extend your reach.',
    ],

    SUI_ECO: [
        'Banks 60% of income until full. Selling releases savings. Destruction loses them.',
        'Keep it behind cover, away from the border.',
    ],
    SUI_DEF: [
        'Reduces nearby damage. Only the strongest shelter applies.',
        'Cover a tight district. Leave gaps to limit splash.',
    ],
    SUI_OFF: [
        'Takes 40% less splash damage from nearby impacts.',
        'Use beside a decoy when enemies rely on area attacks.',
    ],
    SUI_GND: ['Defends a narrow approach without drawing on missile stocks.', 'Form a second line behind a bunker.'],
    SUI_NAV: [
        'Low-cost patrol boat for inland waters.',
        'Protect bays and lakes near friendly land.',
        'Recovers an extra 0.8 HP per second while healing.',
    ],

    KSA_ECO: ['Generates steady gold without relying on expansion.', 'Keep it safely inland near your economy.'],
    KSA_DEF: [
        'Intercepts rockets only. Aircraft, drones and naval shots pass through.',
        'Layer it with regular Anti-Air.',
        'Can also stop ICBMs.',
    ],
    KSA_OFF: [
        'Deals extra damage to Governments, Barracks, Bunkers and Ports.',
        'Pick a fortified target after its defenses run low.',
    ],
    KSA_GND: [
        'Spends gold per volley. A larger treasury adds damage.',
        'Keep enough gold for the next shot or the Guard stops.',
    ],
    KSA_NAV: [
        'Earns a share of the build price on a kill.',
        'Finish damaged targets near expensive coastal districts.',
    ],

    POL_ECO: [
        'Pays a cash bonus for nearby kills. Overlapping yards pay once.',
        'Keep the front within its earning radius.',
    ],
    POL_DEF: [
        'Fast local defense against repeated volleys.',
        'Guard a forward line where losing a picket buys time.',
        'When destroyed, stops up to three nearby interceptable shots. Excludes ICBMs.',
    ],
    POL_OFF: ['Fires a wide burst with splash damage.', 'Aim at packed factories or a crowded front.'],
    POL_GND: [
        'Free area attacks after a short startup.',
        'Cover a cluster from just behind the line.',
        'Splash reaches two rings.',
    ],
    POL_NAV: [
        'Fires from water or the coast.',
        'Use coastal land when you have no safe water.',
        'Every second shot bypasses interception.',
    ],

    VNM_ECO: [
        'Repairs adjacent units and earns gold.',
        'Put a tunnel between the buildings you want to keep.',
        'Hidden from ordinary observers beyond four hexes.',
    ],
    VNM_DEF: ['A concealed interceptor with a small magazine.', 'Guard a flight path away from enemy scouts.'],
    VNM_OFF: [
        'A concealed launcher for exposed frontiers.',
        'Build outside enemy detection and choose the first target carefully.',
        'Double damage on its first shot if it has never fired.',
    ],
    VNM_GND: ['Concealed ground fire costs no missiles.', 'Watch a quiet flank beyond enemy detection.'],
    VNM_NAV: [
        'A hidden submarine that hits hard after a nearby loss.',
        'Guard vulnerable ships or a small island.',
        'Deals 70% more damage for eight seconds after losing a unit within four hexes.',
    ],

    GBR_ECO: [
        'Strengthens your nearest factory and raises its output.',
        'Place closest to the factory you want to support. Only the best link applies.',
    ],
    GBR_DEF: ['Independent air cover for a distant position.', 'Cover a flank away from the main base.'],
    GBR_OFF: ['A large wave of small hits drains air defense.', 'Set up behind a scout with a heavier weapon nearby.'],
    GBR_GND: ['Delivers extra damage on its first attack.', 'Place only when the intended target is visible.'],
    GBR_NAV: ['Bypasses interception and deals double damage to Cruise Subs.', 'Watch deep water for submarines.'],

    ITA_ECO: [
        'Earns gold and intercepts incoming shots.',
        'Put it where two flight paths meet.',
        'Pays $5 for each shot it intercepts.',
    ],
    ITA_DEF: [
        'Builds progress on interception. At 100 it sends damage back to the shooter.',
        'Cover a busy route where attackers stay in place.',
        'Every second interception returns 75% of the shot’s damage.',
    ],
    ITA_OFF: ['Fires single shots in quick succession.', 'Build by the water and keep factories running.'],
    ITA_GND: [
        'Gains 12% damage per adjacent ground unit and 8% HP each on build or upgrade.',
        'Arrange up to five Barracks, Militia, drones or national ground units around it.',
        'Adjacent units take 10% less time per cycle.',
    ],
    ITA_NAV: ['A fast escort for a mixed fleet.', 'Pair it with sea defense to protect your carriers.'],
};
