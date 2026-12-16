// Fixed maps keep puzzle landmarks independent of a player's skirmish preset.
function chapter(id, codename, title, voice, task, hint, debrief, defeat, overrides = {}) {
    return {
        id,
        codename,
        act: id < 6 ? 1 : id < 8 ? 2 : 3,
        implemented: true,
        freezeEnemyAi: true,
        mapStyle: 'pangaea',
        seed: 1,
        mapSize: 'small',
        playerCount: 2,
        victoryMode: 'story',
        difficulty: 'normal',
        briefingTitle: codename + ' — ' + title,
        briefingLines: [voice, task, hint, 'Keep your starting Government standing. The clock stops while paused.'],
        objectivePrimary: task,
        objectiveHint: hint,
        debrief,
        defeat,
        ...overrides,
    };
}
export const ENDINGS = {
    mandate: 'Mara — “One signature. Every name in the register. Tomorrow they vote on who keeps the pen.”',
    accord: 'Ivo — “Two signatures. For the first time, the count comes back odd. A child was born on Ferry 6.”',
};

export const STORY_CHAPTERS = [
    chapter(
        4,
        'OVERMATCH',
        'The duplicate invoice',
        'Mara — “The depot says we have enough stock. I have the same order on two different desks. Watch the numbers with me.”',
        'Three collections at 45, 90 and 135 seconds need **8, 20 and 30 stock**. The first is a rehearsal. Meet the other two or the district closes.',
        'Add Missile Factories for output. Each Barracks on A, B or C cuts every order by 6. Finish with 10 extra for the Surplus medal.',
        'Mara — “Two shipments, one entry. The duplicate invoice has Sentinel’s seal. Ask Anik who signed it.”',
        'Mara — “The second ledger is still open. Cover the marked sites or raise production before the next collection.”'
    ),
    chapter(
        5,
        'DAGGER',
        'Yesterday’s station',
        'Anik — “Your screen shows yesterday’s station. My correction has been waiting there since dawn.”',
        'Refresh two of the three old sightings. Once Anik identifies the archive, maintain **live vision for 20 seconds** before the eight-minute handover.',
        'Place Recon near the frontier or extend with Barracks. Gray memory cannot verify an address.',
        'Anik — “It isn’t a list of the dead. It’s everyone whose address changed hands. Look at these six families.”',
        'Anik — “A saved image cannot certify a handover. Keep the live archive in view.”'
    ),
    chapter(
        6,
        'BREACH',
        'The second register',
        'Ivo — “Six families. Two islands. One line on the map between them. Please don’t ask them to move again.”',
        'At 45 seconds the temporary eastern post closes. Supply both relay Halls together for **45 seconds after closure**. You have eight minutes. Losing a Hall breaks the link.',
        'Use Barracks or an upgraded coastal Port. Supply reaches land from Ports even where their borders only claim water.',
        'Anik — “Connected. Now I have two entries for every family. Bring both copies to the courthouse.”',
        'Ivo — “Keep both Halls intact and in range. A flag alone does not deliver supplies.”',
        { mapStyle: 'inland_sea', seed: 8 }
    ),
    chapter(
        7,
        'KEYSTONE',
        'The courthouse',
        'Anik — “Two commands claim this courthouse. For once, make them agree it exists.”',
        'The Compact reinforces district A at 45 seconds. The Council shifts to C at 90. Then hold **any two districts** uncontested for a continuous minute before the nine-minute hearing.',
        'Build overlapping influence near the gold rings. Strengthen one side and B, or spread across both outer districts.',
        'Anik — “Three signatures. Same date. Yours is the oldest. Sentinel wrote the rule that deletes disputed addresses.”',
        'Anik — “The hearing closed. A building on a disputed tile does not prove control. Overlap your borders.”',
        { seed: 2, playerCount: 3 }
    ),
    chapter(
        8,
        'EMPTY BELT',
        'The blank fields',
        'Mara — “I wrote the first report. Every disputed address was a blank field. I signed it anyway.”',
        'Connect all three districts at once within ten minutes. The council permits **$3,000 of construction** including upgrades. Gold income cannot raise this limit.',
        'Try Barracks chains or upgrade a frontier hub. Sales return the displayed refund. Undo takes you back before your last accepted order.',
        'Ivo — “There are lights all the way across. The residents are sending back their names. Wait. I hear myself answering.”',
        'Mara — “We missed the count. Budget for three branches. Spend where a single step brings a district into reach.”'
    ),
    chapter(
        9,
        'BAIT',
        'The borrowed voice',
        'Ivo — “Two calls. Same voice. Only one of them knows the tide.”',
        'Survey the bays. A repeating double pulse is a recording. The genuine signal changes bays with the tide at **3:00, 5:30 and 8:00**. From then until the last ferry at **10:00**, a continuous 45-second supply outage sinks the genuine relay.',
        'Scout or cover both bays. Watch the captions after each tide. Restore supply to reset the outage.',
        'Ivo — “The recording came from our own counting station. The Compact is offering to transmit the ledger. We have until dawn.”',
        'Ivo — “The relay went dark. Cover both bays or leave room to extend to the new signal.”',
        { mapStyle: 'inland_sea', seed: 8 }
    ),
    chapter(
        10,
        'LAST REGIME',
        'The last count',
        'Mara — “Command wants a clean map before sunrise. I have a different request. Leave the names on it.”',
        'Supply archive A within **3 minutes**. You then have two minutes to connect the opposite shore B while retaining A. Certify the public record before minute 14.',
        'Confirm Mandate to control 55% of land for 45s, or Accord to supply A, B and C for 60s with both original Governments standing. A checkpoint precedes the choice.',
        ENDINGS.accord,
        'Mara — “The register closed. Reopen the last checkpoint or try the other petition.”'
    ),
];
