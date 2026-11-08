import { DIALOGUES } from './dialogues.ts';
import { QUESTS, QUEST_BY_ID } from './quests.ts';
import { registerScenes } from './scenes.ts';
import { registerTexts } from './texts.ts';
import type { DialogueDef, QuestDef } from './types.ts';

/**
 * Tiny test quests, one per MISSIONS.md feature. Loaded only in development (server when not in
 * production, client under import.meta.env.DEV). Each starts from a `devq_*` flag, e.g. `/flag devq_branch`.
 */
const dialogues: DialogueDef[] = [
  {
    id: 'devq_pick',
    lines: [
      {
        s: 'narrator', t: '[dev] Which way should the story branch?',
        choices: [
          { t: 'Left (sets devq_way=left)', set: { devq_way: 'left' } },
          { t: 'Right (sets devq_way=right)', set: { devq_way: 'right' } },
        ],
      },
    ],
  },
  {
    id: 'devq_decide',
    lines: [
      {
        s: 'narrator', t: '[dev] The big decision. Both of you must choose the same.',
        choices: [
          { t: 'Go to the police', set: { devq_call: 'police' } },
          { t: 'Keep the bag', set: { devq_call: 'keep' } },
        ],
      },
    ],
  },
  { id: 'devq_argue', lines: [{ s: 'narrator', t: '[dev] You don\'t agree. Talk it through, then decide again.', end: true }] },
];

const quests: QuestDef[] = [
  {
    id: 'devq_branch', title: '[dev] Branching', chapter: 'Dev', act: 0, who: 'each', solo: true, summary: 'Pick a way.',
    requires: { flag: 'devq_branch' },
    steps: [{ k: 'choose', npc: 'chotu', dialogue: 'devq_pick', text: 'Ask Chotu which way (dev)' }],
    branches: [{ when: { flagIs: ['devq_way', 'left'] }, next: 'devq_left' }, { when: {}, next: 'devq_right' }],
  },
  { id: 'devq_left', title: '[dev] Left branch', chapter: 'Dev', act: 0, who: 'each', solo: true, summary: 'Left.', requires: { quests: ['devq_branch'] }, steps: [{ k: 'wait', text: 'Left branch (auto-completes)' }] },
  { id: 'devq_right', title: '[dev] Right branch', chapter: 'Dev', act: 0, who: 'each', solo: true, summary: 'Right.', requires: { quests: ['devq_branch'] }, steps: [{ k: 'wait', text: 'Right branch (auto-completes)' }] },
  { id: 'devq_rejoin', title: '[dev] Rejoin', chapter: 'Dev', act: 0, who: 'each', solo: true, summary: 'Either branch leads here.', requires: { any: ['devq_left', 'devq_right'], notFlag: 'devq_no_rejoin' }, steps: [{ k: 'wait', text: 'Rejoined (auto-completes)' }] },
  {
    id: 'devq_agree', title: '[dev] Agree', chapter: 'Dev', act: 0, who: 'both', summary: 'Decide together.',
    requires: { flag: 'devq_agree' },
    steps: [{ k: 'agree', key: 'devq_call', dialogue: 'devq_decide', argue: 'devq_argue', text: 'Decide together with {partner} (dev)' }],
  },
  {
    id: 'devq_roles', title: '[dev] Roles', chapter: 'Dev', act: 0, who: 'both', summary: 'Split up.',
    requires: { flag: 'devq_roles' }, steps: [],
    roles: {
      sarang: [{ k: 'goto', place: 'dadar_station', text: 'Sarang: go to Dadar station (dev)' }],
      anna: [{ k: 'goto', place: 'chawl_gate', text: 'Anna: go to Shanti Niwas (dev)' }],
    },
  },
  {
    id: 'devq_scene', title: '[dev] Scene', chapter: 'Dev', act: 0, who: 'both', summary: 'Watch together.',
    requires: { flag: 'devq_scene' }, steps: [{ k: 'scene', id: 'devq_scene', text: 'Watch the scene at Shanti Niwas together (dev)' }],
  },
  {
    id: 'devq_misc', title: '[dev] Step kinds', chapter: 'Dev', act: 0, who: 'each', solo: true, summary: 'Every new step kind.',
    requires: { flag: 'devq_misc' },
    steps: [
      { k: 'stage', stage: 'friends', text: 'Become friends (dev)' },
      { k: 'rep', faction: 'crime_branch', min: 0, text: 'Crime Branch standing ≥ 0 (dev)' },
      { k: 'deliver', item: 'cutting_chai', place: 'chawl_gate', text: 'Bring a cutting chai to Shanti Niwas (dev)' },
      { k: 'timed', seconds: 120, inner: { k: 'goto', place: 'dadar_station', text: '' }, text: 'Reach Dadar station within 2 minutes (dev)' },
      { k: 'chase', target: 'm_casual3', place: 'dadar_station', seconds: 45, text: 'Catch the pickpocket! (dev)' },
      { k: 'follow', npc: 'm_casual2', from: 'dadar_station', place: 'chawl_gate', text: 'Follow the stranger, stay close (dev)' },
      { k: 'text', script: 'devq_threat', text: 'Answer the message (dev)' },
    ],
  },
];

export function registerDevQuests() {
  if (QUEST_BY_ID.devq_branch) return;
  for (const d of dialogues) DIALOGUES[d.id] = d;
  for (const q of quests) {
    QUESTS.push(q);
    QUEST_BY_ID[q.id] = q;
  }
  registerScenes([{
    id: 'devq_scene', place: 'chawl_gate', radius: 25,
    shots: [
      { dur: 3, cam: { from: [8, 4, 8], to: [6, 3, 4] }, look: [0, 1.5, 0], actors: [{ id: 'k', avatar: 'm_shirt', at: [0, 0], yaw: 0.8, anim: 'talk' }], line: { name: 'Ramu Kaka', t: '[dev] Shot one: the camera glides in.' } },
      { dur: 3, cam: { from: [-3, 1.8, 3] }, look: [0, 1.6, 0], actors: [{ id: 'k', avatar: 'm_shirt', at: [0, 0], yaw: 2.5, anim: 'wave' }], line: { name: 'Ramu Kaka', t: '[dev] Shot two: a close-up, then it ends for both of you.' } },
    ],
  }]);
  registerTexts([{
    id: 'devq_threat', from: 'unknown', name: 'Unknown number',
    lines: ['You have something that belongs to us.', 'We know where you live.'],
    replies: [{ t: 'Who is this?', set: { devq_replied: 'who' } }, { t: 'Leave us alone.', set: { devq_replied: 'leave' } }],
    timeout: 60, timeoutFlag: 'devq_ignored',
  }]);
}
