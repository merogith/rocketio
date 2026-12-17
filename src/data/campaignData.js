// ============================================================================
//  SENTINEL — ten operations with fictional story and factions.
// ============================================================================

import { STORY_CHAPTERS } from './storyChapters.js';
export const FRIEND_SHORT = 'Sentinel Command';
export const ENEMY_FACTION = 'Iron Compact';

export const CAMPAIGN_MISSIONS = [
    {
        id: 1,
        codename: 'COLD SPOOL',
        act: 1,
        tutorialNags: true,
        implemented: true,
        freezeEnemyAi: true,
        mapSize: 'small',
        mapStyle: 'pangaea',
        playerCount: 2,
        victoryMode: 'regime_change',
        victoryParam: null,
        difficulty: 'easy',
        briefingTitle: 'Op. COLD SPOOL — Live-fire tutorial',
        briefingLines: [
            `Mara, Sentinel dispatcher — “Ferry 6 missed its check-in. The Iron Compact has taken over the district exchange. Eclipse, get our channel back.”`,
            'Watch your **op panel** (top-left). It will tell you exactly which button to press and which **pulsing cyan hex** to click. Wrong tile = no build, just try again.',
            'You will place **two Rocket Launchers** on the forward edge of our territory. They will fire on their own. The Iron Compact node will not last long.',
        ],
        objectivePrimary:
            'Your **Rocket Launchers** are in range — hold position. They will cycle until the enemy **Government** is rubble.',
        objectiveHint:
            'No more inputs needed. If a launcher dies, press **[{key:build_RL}]** and rebuild on any owned tile in range.',
        debrief: `Mara — “We have a voice on the line. He says he’s at the district post office. Our map puts him in the middle of the lake. Keep the exchange open while I trace him.”`,
        defeat: `${FRIEND_SHORT}: "We lost the district command. Re-run the op when you are ready, Eclipse."`,
    },
    {
        id: 2,
        codename: 'BUNKERLINE',
        act: 1,
        tutorialNags: true,
        implemented: true,
        freezeEnemyAi: true,
        mapSize: 'small',
        mapStyle: 'pangaea',
        playerCount: 2,
        victoryMode: 'regime_change',
        victoryParam: null,
        difficulty: 'easy',
        briefingTitle: 'Op. BUNKERLINE — Hold the line, then crack the node',
        briefingLines: [
            `${FRIEND_SHORT}: "Eclipse — the **Iron Compact** parked two **Rocket Launchers** on our doorstep. Missiles are already in the air."`,
            'First job: **survive the salvo**. Place an **Anti-Air System (AAS, key {key:build_AAS})** on the pulsing hex next to your Government — it intercepts incoming rockets.',
            'Then push the perimeter: drop a **Barracks (B, key {key:build_B})** on the forward pulsing hex. Barracks are tanky and project influence forward — your launch pad for the counter-punch.',
            'After that, build **Rocket Launchers (key {key:build_RL})** on any forward tile in range of their **Government** and crack the node.',
        ],
        objectivePrimary:
            'COUNTER-ATTACK — build **Rocket Launchers (key {key:build_RL})** on forward tiles and destroy the enemy **Government**.',
        objectiveHint:
            'Tip: 2–3 RLs in range = ~6 volleys to kill an L1 Gov. Keep your Missile Factory alive so they stay fed.',
        debrief: `Ivo — “This is Ferry 6. I can see the post office steps from my deck. I have forty passengers and two landing lamps. Is anyone there?”`,
        defeat: `${FRIEND_SHORT}: "The bunker line caved. Re-deploy when you've got your AAS pattern right."`,
    },
    {
        id: 3,
        codename: 'NO-SKY',
        act: 1,
        implemented: true,
        freezeEnemyAi: true,
        mapSize: 'small',
        mapStyle: 'inland_sea',
        seed: 3,
        playerCount: 2,
        victoryMode: 'harbor',
        difficulty: 'easy',
        briefingTitle: 'Op. NO-SKY — The night ferry',
        briefingLines: [
            'Ivo — “No air link tonight. Find the two piers by their lamps. I can make either one if you keep a light steady.”',
            'Build a **Port [{key:build_PT}]** on your cyan coastline. Hold **A or B** with uncontested Port coverage for **30 continuous seconds** before the ferry departs in six minutes. Keep your original Government.',
            '**A · East bank** — extend your coast with a Barracks, then reach across from a new Port. **B · South bank** — combine two upgraded Ports to outweigh the Compact. Each lamp has its own timer.',
            'Mara — “Ports reach four, six, then eight hexes as you upgrade. They claim water only. I’ll mark the coast. You choose the route.”',
        ],
        objectivePrimary: 'Hold either lamp for **30 seconds** with a Port. Keep your home Government.',
        objectiveHint:
            'Hold one lamp. **A** · Extend east with a Barracks. **B** · Overlap two Ports from the south. Port [{key:build_PT}] · Upgrade [{key:upgrade}].',
        debrief:
            'Ivo — “All forty passengers are ashore.” Mara — “Then tell me why the district register says zero residents. Someone erased them before the ferry left.”',
        defeat: 'Mara — “We lost the crossing. Keep the original Government and hold one lamp without interruption. Upgraded Ports reach farther and project more influence.”',
    },
    ...STORY_CHAPTERS,
];

export function getMissionById(id) {
    return CAMPAIGN_MISSIONS.find((m) => m.id === id);
}

export function isMissionImplemented(id) {
    const m = getMissionById(id);
    return !!(m && m.implemented);
}

/** A completed training arc has a real ending; losing always allows a retry. */
export function getTrainingOutcome(missionId, won) {
    const mission = getMissionById(missionId);
    if (!won)
        return {
            title: 'TRY AGAIN',
            message: mission?.defeat || 'Regroup and try again.',
            action: 'RETRY OPERATION',
            nextMissionId: missionId,
        };
    const nextMission = CAMPAIGN_MISSIONS.find((m) => m.id > missionId && m.implemented);
    return {
        title: nextMission ? 'OPERATION COMPLETE' : 'CAMPAIGN COMPLETE',
        message: mission?.debrief || 'Operation complete.',
        action: nextMission ? `CONTINUE — ${nextMission.codename}` : 'CHOOSE A SKIRMISH',
        nextMissionId: nextMission?.id ?? null,
    };
}
