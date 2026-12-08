import { DIALOGUES } from './dialogues.ts';
import { NPCS, NPC_BY_ID } from './npcs.ts';
import { QUESTS, QUEST_BY_ID } from './quests.ts';
import { registerScenes, type SceneDef } from './scenes.ts';
import { registerTexts, type TextScript } from './texts.ts';
import type { DialogueDef, NpcDef, QuestDef } from './types.ts';

/**
 * Act 2, the turn into the thriller (STORY.md ch. 18–22): Marine Drive, the Byculla incident, the
 * black bag, and the first decision the two of you must agree on. Built on the MISSIONS.md engine
 * (scenes, roles, agree, branches, texts). Registered on import, like the rest of the story.
 */

const dialogues: DialogueDef[] = [
  {
    id: 'marine_talk',
    lines: [
      { s: 'narrator', t: 'The Queen’s Necklace, lit up all the way to Malabar Hill. The sea slaps the tetrapods. Somebody’s radio plays an old Kishore song.' },
      { s: 'partner', t: 'When I was small, I thought Mumbai was just this. Marine Drive in the films. Nobody told me about the rent.', only: 'sarang' },
      { s: 'partner', t: 'Aaji says Mumbai eats people. She never said it also gives you nights like this.', only: 'anna' },
      { s: 'me', t: 'A few months ago I didn’t know you. Now you’re the first person I want to tell things to.' },
      {
        s: 'narrator', t: 'Neither of you says anything for a while.',
        choices: [
          { t: '"Whatever happens in this city, I want you in it."', set: { marine_promise: 'stay' } },
          { t: '"Let’s come back here when we’ve made it. Same spot."', set: { marine_promise: 'return' } },
          { t: 'Just smile and bump shoulders.', set: { marine_promise: 'quiet' } },
        ],
      },
      { s: 'narrator', t: 'A vendor walks past selling roasted corn. You buy one and split it.', end: true },
    ],
  },
  {
    id: 'meera_dropoff',
    lines: [
      { s: 'partner', t: 'Meera’s place is on the fourth floor. I’ll stay the night, we have the pitch deck to finish.', only: 'sarang' },
      { s: 'partner', t: 'Thanks for walking me here. The lanes in Agripada are dark at this hour.', only: 'anna' },
      { s: 'me', t: 'Text me when you’re inside.', only: 'anna' },
      { s: 'me', t: 'Text me when you reach home. Take the main road, not the mill lane.', only: 'sarang' },
      { s: 'partner', t: 'Yes, Mummy.', only: 'sarang' },
      { s: 'partner', t: 'Yes, Mummy.', only: 'anna' },
      { s: 'narrator', t: 'It’s 11:30. The road home is quiet. The mill lane through Byculla would save ten minutes.', end: true },
    ],
  },
  {
    id: 'bag_decide',
    lines: [
      { s: 'narrator', t: 'Twenty-five lakh rupees in bundles. A phone that won’t unlock. Photographs. A list of police officers. And a file: PROJECT RAAT.' },
      { s: 'partner', t: 'Whatever we do, we do it together. Agreed?' },
      {
        s: 'narrator', t: 'What do you want to do with the bag?',
        choices: [
          { t: 'Take it to Inspector Kadam. All of it.', set: { bag_choice: 'police' } },
          { t: 'Hide it. Find out what Project Raat is first.', set: { bag_choice: 'keep' } },
          { t: 'Give it back to whoever is looking for it. Stay alive.', set: { bag_choice: 'return' } },
        ],
      },
    ],
  },
  {
    id: 'bag_argue',
    lines: [
      { s: 'narrator', t: 'You both start talking at once. It’s the first real fight you’ve had.' },
      { s: 'partner', t: 'He said don’t trust the police! He said they’ve been paid!', only: 'sarang' },
      { s: 'partner', t: 'Thomas Uncle is in those photos. I’m not handing them to anyone until I know why.', only: 'anna' },
      { s: 'me', t: 'Okay. Okay. Breathe. Let’s think again, properly.', end: true },
    ],
  },
  {
    id: 'kadam_bag',
    lines: [
      { s: 'kadam', t: 'Twenty-five lakh. In a bag. Thrown into your scooter by a stranger. And you came straight here.', anim: 'listen' },
      { s: 'kadam', t: 'Either you two are the most honest people in Dadar, or the most stupid.', anim: 'talk' },
      { s: 'narrator', t: 'He flips through the list of names. His jaw tightens at one of them. He closes the file.' },
      { s: 'kadam', t: 'This goes in my locker, not the malkhana. Nobody hears about it. Not even my own men. Understood?', anim: 'talk_angry' },
      { s: 'me', t: 'Why not your own men?' },
      { s: 'kadam', t: 'Go home. Lock your doors.', end: true },
    ],
  },
  {
    id: 'dock_return',
    lines: [
      { s: 'dock_men', t: 'You again. The chawl people.', anim: 'look_around' },
      { s: 'dock_men', t: '...It’s all here? Money, phone, papers?', anim: 'talk' },
      { s: 'me', t: 'We didn’t open the phone. We don’t want anything. We just want to be left alone.' },
      { s: 'dock_men', t: 'Smart. But Salim bhai will want to know why two nobodies had his bag for a night. Expect a visit.', anim: 'talk_angry', end: true },
    ],
  },
];

const scenes: SceneDef[] = [
  {
    // The sea is west of Marine Drive (-x): every shot looks out over it.
    id: 'sc_marine', place: 'marine_drive', radius: 40, turn: 0,
    shots: [
      { dur: 5, cam: { from: [40, 16, 24], to: [22, 9, 10] }, look: [-70, 0, -20], line: { name: '', t: 'Marine Drive, 9 PM. The whole city seems to come here to breathe.' } },
      { dur: 5, cam: { from: [4.5, 1.7, -2.6], to: [3.2, 1.8, -1.8] }, look: [-40, 1, 3], actors: [
        { id: 'corn', avatar: 'm_kurta', at: [1.5, -3.5], yaw: 4.2, anim: 'work' },
        { id: 'couple', avatar: 'f_dress', at: [-2.5, 1.5], yaw: 4.6, anim: 'talk' },
      ], line: { name: '', t: 'Couples on the sea wall. A corn seller fanning his coals. The tide coming in.' } },
    ],
  },
  {
    id: 'sc_byculla', place: 'byculla_lane', radius: 30,
    shots: [
      { dur: 4, cam: { from: [10, 3, 12], to: [6, 2.4, 6] }, look: [0, 1.2, -8], actors: [
        { id: 'man', avatar: 'm_casual2', at: [0, -22], yaw: 0, anim: 'run' },
      ], line: { name: '', t: '11:47 PM. A man stumbles out of the dark, holding his side.' } },
      { dur: 4, cam: { from: [3, 1.5, 4] }, look: [0, 1.0, 0], actors: [
        { id: 'man', avatar: 'm_casual2', at: [0, -2], yaw: 0, anim: 'crouch' },
      ], line: { name: 'Injured man', t: 'Take it. Take it! Don’t trust the police. They’ve already been paid.' } },
      { dur: 4, cam: { from: [-6, 4, 10], to: [-2, 3, 14] }, look: [0, 1, -30], line: { name: '', t: 'Headlights at the end of the lane. Two cars. Doors opening. A black bag at your feet.' } },
    ],
  },
  {
    id: 'sc_bag', place: 'terrace', radius: 14,
    shots: [
      { dur: 5, cam: { from: [4, 3, 4], to: [2, 2.2, 2] }, look: [0, 0.6, 0], line: { name: '', t: 'Bundles of five-hundred-rupee notes. Twenty-five lakh, give or take.' } },
      { dur: 5, cam: { from: [1.5, 1.8, 1.5] }, look: [0, 0.4, 0], line: { name: '', t: 'A phone that won’t unlock. A list of police officers, some names circled in red. A file marked PROJECT RAAT.' } },
      { dur: 6, cam: { from: [-2, 1.7, 2], to: [-1.2, 1.6, 1.2] }, look: [0, 0.9, 0], line: { name: 'Anna', t: 'Wait. This photograph. That’s... that’s Thomas Uncle. He disappeared five years ago.' } },
    ],
  },
];

const texts: TextScript[] = [
  {
    id: 'tx_meera_worry', from: 'meera', name: 'Meera',
    lines: ['Your neighbour just called me looking for you. He sounded scared?', 'Is everything okay? Should I come?'],
    replies: [{ t: 'Something happened. I’m going home.', set: { anna_went_home: true } }, { t: 'I’m fine. Stay there.', set: { anna_went_home: true } }],
    timeout: 20, timeoutFlag: 'anna_went_home',
  },
  {
    id: 'tx_unknown_keep', from: 'unknown', name: 'Unknown number',
    lines: ['You have something that belongs to us.', 'We know where you live. Room 14, Shanti Niwas.'],
    replies: [{ t: 'Who is this?', set: { unknown_reply: 'who' } }, { t: 'We don’t know what you’re talking about.', set: { unknown_reply: 'deny' } }],
    timeout: 120, timeoutFlag: 'unknown_ignored',
  },
  {
    id: 'tx_unknown_police', from: 'unknown', name: 'Unknown number',
    lines: ['Kadam can’t protect you.', 'Half his station eats from our plate.'],
    replies: [{ t: 'Who is this?', set: { unknown_reply: 'who' } }, { t: 'We’re not scared of you.', set: { unknown_reply: 'brave' } }],
    timeout: 120, timeoutFlag: 'unknown_ignored',
  },
  {
    id: 'tx_unknown_return', from: 'unknown', name: 'Unknown number',
    lines: ['Salim bhai says thank you.', 'He also says: the phone was locked when it left. It was unlocked when it came back.'],
    replies: [{ t: 'We never touched the phone!', set: { unknown_reply: 'deny' } }, { t: 'Leave us alone.', set: { unknown_reply: 'leave' } }],
    timeout: 120, timeoutFlag: 'unknown_ignored',
  },
];

const quests: QuestDef[] = [
  {
    id: 'a2_between_us', act: 2, chapter: 'Act 2 · Hustle', title: 'Something Between Us', who: 'both',
    summary: 'Marine Drive at night. Just the two of you and the sea.',
    requires: { quests: ['a1_package'], day: 12, hour: [19, 24] },
    steps: [
      { k: 'together', place: 'marine_drive', radius: 30, text: 'Go to Marine Drive with {partner} in the evening' },
      { k: 'scene', id: 'sc_marine', text: 'Take in the view' },
      { k: 'talk', npc: 'partner', dialogue: 'marine_talk', text: 'Walk with {partner} along the sea wall' },
    ],
    reward: { mood: 20, stage: 'close' },
    outro: 'Something between you now. One of you could ask the other out (walk up together and press E).',
  },
  {
    id: 'a2_dropoff', act: 2, chapter: 'Act 2 · Hustle', title: 'Drop Her Home', who: 'both',
    summary: 'Anna is staying at Meera’s tonight to finish a pitch. It’s late; walk her there.',
    requires: { quests: ['a2_between_us'], day: 18, hour: [21, 24] },
    steps: [
      { k: 'together', place: 'meera_flat', radius: 15, text: 'Get to Meera’s building in Agripada together' },
      { k: 'talk', npc: 'partner', dialogue: 'meera_dropoff', text: 'Say goodnight to {partner}' },
    ],
  },
  {
    id: 'a2_byculla', act: 2, chapter: 'Act 2 · The Turn', title: '11:47 PM', who: 'both',
    summary: 'The shortcut home goes through the old mill lane in Byculla.',
    requires: { quests: ['a2_dropoff'] },
    steps: [],
    roles: {
      sarang: [
        { k: 'goto', place: 'byculla_lane', radius: 18, text: 'Take the shortcut through the old mill lane in Byculla' },
        { k: 'scene', id: 'sc_byculla', text: 'Something is happening in the lane' },
        { k: 'timed', seconds: 240, inner: { k: 'goto', place: 'chawl_gate', radius: 10, text: '' }, text: 'Get away with the bag! Reach Shanti Niwas in 4 minutes' },
      ],
      anna: [
        { k: 'text', script: 'tx_meera_worry', text: 'A message from Meera' },
        { k: 'goto', place: 'chawl_gate', radius: 10, text: 'Something is wrong. Get back to Shanti Niwas' },
      ],
    },
    reward: { flags: { has_black_bag: true }, mood: -10 },
    outro: 'You both made it home. The bag is under Sarang’s bed. Nobody sleeps.',
  },
  {
    id: 'a2_bag', act: 2, chapter: 'Act 2 · The Turn', title: 'What’s in the Bag', who: 'both',
    summary: 'Open it somewhere nobody can see. Then decide, together.',
    requires: { quests: ['a2_byculla'] },
    steps: [
      { k: 'together', place: 'terrace', radius: 10, text: 'Meet {partner} on the chawl terrace, away from everyone' },
      { k: 'scene', id: 'sc_bag', text: 'Open the bag' },
      { k: 'agree', key: 'bag_choice', dialogue: 'bag_decide', argue: 'bag_argue', text: 'Decide together with {partner} what to do' },
    ],
    branches: [
      { when: { flagIs: ['bag_choice', 'police'] }, next: 'a2_bag_police' },
      { when: { flagIs: ['bag_choice', 'keep'] }, next: 'a2_bag_keep' },
      { when: {}, next: 'a2_bag_return' },
    ],
    outro: 'Project Raat. Thomas Uncle. Nothing is ordinary any more.',
  },
  {
    id: 'a2_bag_police', act: 2, chapter: 'Act 2 · The Turn', title: 'Inspector Kadam', who: 'both',
    summary: 'You chose the police. Kadam is at Dadar Police Station.',
    requires: { quests: ['a2_bag'] },
    steps: [
      { k: 'talk', npc: 'kadam', dialogue: 'kadam_bag', text: 'Hand the bag to Inspector Kadam at Dadar Police Station' },
      { k: 'text', script: 'tx_unknown_police', text: 'A message from an unknown number' },
    ],
    reward: { flags: { bag_with_police: true, act2_bag_done: true } },
  },
  {
    id: 'a2_bag_keep', act: 2, chapter: 'Act 2 · The Turn', title: 'Under the Bed', who: 'both',
    summary: 'You kept it. Now find out what Project Raat is, before someone finds you.',
    requires: { quests: ['a2_bag'] },
    steps: [{ k: 'text', script: 'tx_unknown_keep', text: 'A message from an unknown number' }],
    reward: { flags: { bag_kept: true, act2_bag_done: true } },
  },
  {
    id: 'a2_bag_return', act: 2, chapter: 'Act 2 · The Turn', title: 'Back to the Docks', who: 'both',
    summary: 'You chose to give it back. The Dockyard Boys meet at the Mazagaon dock gate at night.',
    requires: { quests: ['a2_bag'] },
    steps: [
      { k: 'together', place: 'docks_pickup', radius: 15, text: 'Take the bag to the Mazagaon dock gate together (night)' },
      { k: 'talk', npc: 'dock_men', dialogue: 'dock_return', text: 'Hand it over' },
      { k: 'text', script: 'tx_unknown_return', text: 'A message from an unknown number' },
    ],
    reward: { flags: { bag_returned: true, act2_bag_done: true } },
  },
];

/** The Dockyard Boys also wait at the dock gate for the return branch. */
const npcPlacements: { id: string; where: NpcDef['where'][number] }[] = [
  { id: 'dock_men', where: { place: 'docks_pickup', quest: 'a2_bag_return', hours: [20, 24], action: 'look_around' } },
  { id: 'kadam', where: { place: 'police_station', quest: 'a2_bag_police', action: 'listen' } },
];

function register() {
  if (QUEST_BY_ID.a2_between_us) return;
  for (const d of dialogues) DIALOGUES[d.id] = d;
  for (const q of quests) {
    QUESTS.push(q);
    QUEST_BY_ID[q.id] = q;
  }
  registerScenes(scenes);
  registerTexts(texts);
  for (const p of npcPlacements) {
    const npc = NPC_BY_ID[p.id] ?? NPCS.find((n) => n.id === p.id);
    if (npc && !npc.where.some((w) => w.quest === p.where.quest)) npc.where.unshift(p.where);
  }
}

register();
