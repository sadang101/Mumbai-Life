import { DIALOGUES } from './dialogues.ts';
import { QUESTS, QUEST_BY_ID } from './quests.ts';
import { registerScenes, type SceneDef } from './scenes.ts';
import type { DialogueDef, QuestDef } from './types.ts';

/**
 * "Shaadi" (STORY.md ch. 37, RELATIONSHIP.md "Wedding"): both traditions, over two game days.
 * Planning → haldi on the chawl terrace → sangeet → the Maharashtrian mandap → the Kerala church
 * wedding at Mount Mary → the reception, after which you're married. The Wedding app (paid from the
 * joint account) sets `wedding_booked`; everything after that is scenes you play together.
 */

const dialogues: DialogueDef[] = [
  {
    id: 'wedding_talk',
    lines: [
      { s: 'partner', t: 'Aaji wants the mandap. Papa wants Mount Mary. My cousins want a sangeet with a DJ. Your cousins want a sangeet with a dhol.', only: 'sarang' },
      { s: 'partner', t: 'Papa called. He said, and I quote, "Two weddings? Is the boy made of money?" Then he laughed. He actually laughed.', only: 'anna' },
      { s: 'me', t: 'Two weddings, then. Haldi on the terrace where we first sat together. Pheras at Shivaji Park. Vows at Mount Mary. And one big party.' },
      {
        s: 'partner', t: 'And the first dance at the reception?',
        choices: [
          { t: '"Old Hindi song. Kishore. Non-negotiable."', set: { wedding_song: 'kishore' } },
          { t: '"Something from Kerala, for your amma."', set: { wedding_song: 'malayalam' } },
          { t: '"Whatever makes Chotu dance the hardest."', set: { wedding_song: 'chotu' } },
        ],
      },
      { s: 'narrator', t: 'Now it just has to be booked, and paid for.', end: true },
    ],
  },
];

// Each scene's `turn` is fixed to match its dressed set (client/src/world/WeddingSets.ts).
const scenes: SceneDef[] = [
  {
    id: 'sc_haldi', place: 'terrace', radius: 14, turn: 0,
    shots: [
      { dur: 5, cam: { from: [8, 4, 8], to: [5, 3, 5] }, look: [0, 1.2, 0], actors: [
        { id: 'aaji', avatar: 'f_cardigan', at: [-2, 1], yaw: 1.2, anim: 'laugh' },
        { id: 'fatima', avatar: 'f_salwar', at: [2, 1.5], yaw: -1.4, anim: 'cheer' },
        { id: 'chotu', avatar: 'chotu', at: [0.5, 3], yaw: 3.1, anim: 'dance' },
      ], line: { name: '', t: 'Haldi on the chawl terrace. Marigolds on the clothes lines, turmeric on everyone, the 9:20 slow rattling past like always.' } },
      { dur: 5, cam: { from: [-3, 1.7, 3], to: [-2.2, 1.6, 2.2] }, look: [0, 1.4, 0], actors: [
        { id: 'aaji', avatar: 'f_cardigan', at: [-1, 0.5], yaw: 0.9, anim: 'talk' },
      ], line: { name: 'Aaji', t: 'Hold still, baal. A little haldi on the cheek, and every bad eye in Mumbai looks away.' } },
      { dur: 6, cam: { from: [4, 2.2, -2] }, look: [-3, 1.5, -3], actors: [
        { id: 'fatima', avatar: 'f_salwar', at: [-2.5, -2.5], yaw: 0.6, anim: 'waiting' },
      ], line: { name: '', t: 'In the corner, Ramu Kaka’s photo, with a fresh garland. Fatima Aunty puts a cup of cutting chai in front of it.' } },
    ],
  },
  {
    id: 'sc_sangeet', place: 'sangeet_hall', radius: 25, turn: 0,
    shots: [
      { dur: 5, cam: { from: [10, 5, 10], to: [6, 3, 6] }, look: [0, 1.4, 0], actors: [
        { id: 'chotu', avatar: 'chotu', at: [0, 2], yaw: 3, anim: 'dance' },
        { id: 'kabir', avatar: 'm_casual1', at: [-2, 1], yaw: 2.2, anim: 'dance' },
        { id: 'mary', avatar: 'f_office1', at: [2.5, 1], yaw: -2.2, anim: 'cheer' },
      ], line: { name: '', t: 'Sangeet night. A dhol on one side, a DJ on the other, and both families trying to out-dance each other.' } },
      { dur: 5, cam: { from: [2, 1.6, 4] }, look: [0, 1.3, 0], actors: [
        { id: 'papa', avatar: 'm_office1', at: [1, 0.5], yaw: -2.6, anim: 'dance' },
      ], line: { name: 'Papa Joseph', t: 'Who says a Malayali can’t do the Lungi Dance in Dadar? Watch this. WATCH.' } },
      { dur: 5, cam: { from: [-6, 2.5, 6], to: [-3, 2, 3] }, look: [0, 1.4, 0], actors: [
        { id: 'chotu', avatar: 'chotu', at: [0, 1], yaw: 3.1, anim: 'cheer' },
      ], line: { name: 'Chotu', t: 'Bhaiya! Didi! Your turn now! Everybody, make some noise for the couple!' } },
    ],
  },
  {
    id: 'sc_mandap', place: 'wedding_mandap', radius: 25, turn: 0,
    shots: [
      { dur: 5, cam: { from: [12, 6, 12], to: [7, 4, 7] }, look: [0, 1.5, 0], actors: [
        { id: 'priest', avatar: 'm_kurta', at: [0, -1.5], yaw: 0, anim: 'talk' },
        { id: 'aaji', avatar: 'f_cardigan', at: [-3, 1], yaw: 1.2, anim: 'listen' },
        { id: 'mary', avatar: 'f_office1', at: [3, 1], yaw: -1.2, anim: 'listen' },
      ], line: { name: '', t: 'Shivaji Park, morning. Banana leaves, marigold torans, a mandap under the old trees, and the shehnai.' } },
      { dur: 6, cam: { from: [3, 1.8, 3], to: [2, 1.7, 2] }, look: [0, 1.3, 0], actors: [
        { id: 'priest', avatar: 'm_kurta', at: [0, -1.5], yaw: 0, anim: 'talk' },
      ], line: { name: 'Purohit', t: 'Seven steps around the fire. Seven promises. Food, strength, wealth, happiness, children, the seasons, and friendship. Walk slowly.' } },
      { dur: 6, cam: { from: [-2.5, 1.6, 2], to: [-1.8, 1.6, 1.5] }, look: [0, 1.4, 0], actors: [
        { id: 'aaji', avatar: 'f_cardigan', at: [-2, 1], yaw: 1.0, anim: 'cheer' },
      ], line: { name: '', t: 'The mangalsutra. Akshata rains down from every side. Aaji is crying and pretending it’s the smoke.' } },
    ],
  },
  {
    id: 'sc_church', place: 'mount_mary', radius: 25, turn: -Math.PI / 2,
    shots: [
      { dur: 5, cam: { from: [-10, 8, 14], to: [-6, 6, 10] }, look: [0, 4, -6], line: { name: '', t: 'Mount Mary Basilica, Bandra. The same afternoon. Candles, a choir, and a breeze from the sea.' } },
      { dur: 6, cam: { from: [2.5, 1.7, 3], to: [2, 1.6, 2.2] }, look: [0, 1.4, 0], actors: [
        { id: 'father', avatar: 'm_office2', at: [0, -1.6], yaw: 0, anim: 'talk' },
        { id: 'papa', avatar: 'm_office1', at: [2, 0.8], yaw: -1.5, anim: 'listen' },
      ], line: { name: 'Father D’Souza', t: 'Do you take each other, in this city of a crore people, to be the one you come home to?' } },
      { dur: 6, cam: { from: [-3, 1.8, 2.5] }, look: [1.5, 1.5, 0.5], actors: [
        { id: 'papa', avatar: 'm_office1', at: [1.5, 0.5], yaw: -2.0, anim: 'talk' },
      ], line: { name: 'Papa Joseph', t: 'Three months, I gave you. Look what you built. Thomas would have... Thomas would have loved this.' } },
    ],
  },
  {
    id: 'sc_reception', place: 'reception_hall', radius: 30, turn: Math.PI,
    shots: [
      { dur: 5, cam: { from: [14, 8, 14], to: [9, 5, 9] }, look: [0, 2, 0], actors: [
        { id: 'fatima', avatar: 'f_salwar', at: [-3, 2], yaw: 1, anim: 'laugh' },
        { id: 'kadam', avatar: 'm_office2', at: [3, 2.5], yaw: -1.2, anim: 'talk' },
        { id: 'kabir', avatar: 'm_casual1', at: [0, 4], yaw: 3, anim: 'cheer' },
        { id: 'chotu', avatar: 'chotu', at: [1.5, 3], yaw: 2.8, anim: 'dance' },
      ], line: { name: '', t: 'The reception at the Dome, Worli. Fatima Aunty runs the kheema counter herself. Inspector Kadam brought his whole family. Kabir is in a suit.' } },
      { dur: 6, cam: { from: [3, 2, 3], to: [2, 1.8, 2] }, look: [0, 1.4, 0], line: { name: '', t: 'The lights go down. The first song starts. Everyone you met in this city is watching the two of you dance.' } },
      { dur: 6, cam: { from: [0, 12, 18], to: [0, 18, 26] }, look: [0, 1, 0], line: { name: '', t: 'Two people who came to Mumbai with nothing. Not strangers. Not friends. Family.' } },
    ],
  },
];

const quests: QuestDef[] = [
  {
    id: 'w1_plan', act: 4, chapter: 'Act 4 · Shaadi', title: 'Two Weddings', who: 'both',
    summary: 'You’re engaged. Now, the small matter of two families and two traditions.',
    requires: { flag: 'engaged' },
    steps: [
      { k: 'talk', npc: 'partner', dialogue: 'wedding_talk', text: 'Plan the wedding with {partner}' },
      { k: 'flag', flag: 'wedding_booked', text: 'Book it in the Wedding app (paid from the joint account)' },
    ],
  },
  {
    id: 'w2_haldi', act: 4, chapter: 'Act 4 · Shaadi', title: 'Haldi', who: 'both',
    summary: 'Turmeric, marigolds and family on the chawl terrace.',
    requires: { quests: ['w1_plan'], hour: [8, 13] },
    steps: [
      { k: 'together', place: 'terrace', radius: 10, text: 'Meet everyone on the Shanti Niwas terrace for the haldi (morning)' },
      { k: 'scene', id: 'sc_haldi', text: 'Haldi' },
    ],
    reward: { mood: 15 },
  },
  {
    id: 'w3_sangeet', act: 4, chapter: 'Act 4 · Shaadi', title: 'Sangeet', who: 'both',
    summary: 'Both families, one dance floor.',
    requires: { quests: ['w2_haldi'], hour: [18, 24] },
    steps: [
      { k: 'together', place: 'sangeet_hall', radius: 20, text: 'Go to the sangeet hall near Shivaji Park together (evening)' },
      { k: 'scene', id: 'sc_sangeet', text: 'Sangeet night' },
    ],
    reward: { mood: 15 },
  },
  {
    id: 'w4_mandap', act: 4, chapter: 'Act 4 · Shaadi', title: 'Saat Phere', who: 'both',
    summary: 'The Maharashtrian wedding under the trees at Shivaji Park.',
    requires: { quests: ['w3_sangeet'], hour: [8, 13] },
    steps: [
      { k: 'together', place: 'wedding_mandap', radius: 20, text: 'Come to the mandap at Shivaji Park (morning)' },
      { k: 'scene', id: 'sc_mandap', text: 'The pheras' },
    ],
  },
  {
    id: 'w5_church', act: 4, chapter: 'Act 4 · Shaadi', title: 'Mount Mary', who: 'both',
    summary: 'The Kerala Christian wedding at the basilica in Bandra.',
    requires: { quests: ['w4_mandap'], hour: [13, 19] },
    steps: [
      { k: 'together', place: 'mount_mary', radius: 20, text: 'Go to Mount Mary Basilica in Bandra together (afternoon)' },
      { k: 'scene', id: 'sc_church', text: 'The vows' },
    ],
  },
  {
    id: 'w6_reception', act: 4, chapter: 'Act 4 · Shaadi', title: 'Reception', who: 'both',
    summary: 'Everyone you met in this city, in one room.',
    requires: { quests: ['w5_church'], hour: [19, 24] },
    steps: [
      { k: 'together', place: 'reception_hall', radius: 25, text: 'Go to the reception at the Dome, Worli (evening)' },
      { k: 'scene', id: 'sc_reception', text: 'The first dance' },
    ],
    reward: { mood: 30, stage: 'married', flags: { married: true } },
    outro: 'Married. Whatever comes next in this city, it comes to both of you.',
  },
];

function register() {
  if (QUEST_BY_ID.w1_plan) return;
  for (const d of dialogues) DIALOGUES[d.id] = d;
  for (const q of quests) {
    QUESTS.push(q);
    QUEST_BY_ID[q.id] = q;
  }
  registerScenes(scenes);
}

register();
