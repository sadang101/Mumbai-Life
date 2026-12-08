import './act3.ts'; // Act 4 starts from Act 3's ending
import { DIALOGUES } from './dialogues.ts';
import { NPCS, NPC_BY_ID } from './npcs.ts';
import { QUESTS, QUEST_BY_ID } from './quests.ts';
import { registerScenes, type SceneDef } from './scenes.ts';
import type { DialogueDef, NpcDef, QuestDef } from './types.ts';

/**
 * Act 4, "Udaan" (Rise), first half: STORY.md ch. 30–36. The file under the water tank, starting over
 * after jail, Dalal Street, Papa's truth about Thomas, Rohan's offer, a home of your own, the ring and
 * the two families. It ends where the wedding (wedding.ts, ch. 37) begins.
 *
 * Mostly life chapters, on purpose: after Act 3 the game gives the two of you room to build. They lean
 * on systems that exist (jobs, the Badhao market app, homes, the proposal). The second half of the act
 * (the double agent, the hotel, the chase, "Missing") is not written yet. Registered on import.
 */

const npcs: NpcDef[] = [
  {
    id: 'kabir', name: 'Kabir Ansari', avatar: 'm_casual1', title: 'Out of Arthur Road',
    where: [{ place: 'chawl_gate', quest: 'a4_start_over', action: 'idle2' }],
  },
  {
    id: 'lucky', name: 'Lakshmi "Lucky" Rao', avatar: 'f_dress', title: 'Broker, Dalal Street',
    where: [{ place: 'bse', quest: 'a4_dalal', action: 'phone_talk' }],
  },
  {
    id: 'rohan', name: 'Rohan Mehta', avatar: 'm_office2', title: 'Founder, Mehta Ventures',
    where: [{ place: 'rohan_office', quest: 'a4_bandra', action: 'phone_text' }],
  },
];

const dialogues: DialogueDef[] = [
  {
    id: 'thomas_file',
    lines: [
      { s: 'narrator', t: 'A biscuit tin wrapped in three plastic bags. Inside: a reporter’s notebook, a pen drive, and forty pages of land records with names circled in the same red ink as the list in the bag.' },
      { s: 'partner', t: 'This is his handwriting. I learned to read from his postcards.', only: 'sarang' },
      { s: 'me', t: 'This is his handwriting. I learned to read from his postcards.', only: 'anna' },
      { s: 'narrator', t: 'The first page says: RAAT. Mills, chawls, salt pans. Who sold what they did not own, and who signed. T.J., June 2019.' },
      { s: 'me', t: 'So Project Raat started as a story. His story.', only: 'sarang' },
      { s: 'partner', t: 'So Project Raat started as a story. His story.', only: 'anna' },
      {
        s: 'narrator', t: 'Shanti Niwas is on page eleven.',
        choices: [
          { t: '"Nobody hears about this tin until we both say so."', set: { file_pact: 'both' }, trust: 4 },
          { t: '"We make a copy tonight. One each. In case."', set: { file_pact: 'copies' }, trust: 2 },
        ],
      },
      { s: 'narrator', t: 'Downstairs, Sunil is locking the gate. The city sounds exactly the way it did yesterday.', end: true },
    ],
  },
  {
    id: 'kabir_out',
    lines: [
      { s: 'kabir', t: 'Barrack 6! Don’t look so surprised. Good behaviour. Also the jailer hates my singing.', anim: 'talk' },
      { s: 'me', t: 'Kabir. How did you find this place?' },
      { s: 'kabir', t: 'You talked about this gate every night for two weeks. A man listens. I heard about the old man. I’m sorry, bhai.', anim: 'listen' },
      { s: 'kabir', t: 'Listen. Men like us come out and the city has already given our seat to someone else. So you take a new seat. Any work. Three honest days and your hands remember.', anim: 'talk' },
      {
        s: 'narrator', t: 'He is holding out a steel tiffin. It is still warm.',
        choices: [
          { t: 'Take it. "Eat with me. Then I’ll go find work."', set: { kabir_friend: true } },
          { t: '"I’m fine, Kabir. But thank you for coming."', set: { kabir_friend: false } },
        ],
      },
      { s: 'kabir', t: 'I’m at the garage in Mahim now. Pinto took me. If anybody follows you, you tell me first, then the police.', anim: 'talk', end: true },
    ],
  },
  {
    id: 'lucky_meet',
    lines: [
      { s: 'narrator', t: 'Dalal Street at 9:14 AM. Everybody is walking fast towards a building with a bull outside it.' },
      { s: 'lucky', t: 'You’re staring at the ticker like it owes you money. First time?', anim: 'talk' },
      { s: 'me', t: 'Is it that obvious?' },
      { s: 'lucky', t: 'Twenty years I’ve stood on this pavement. Three rules, free, because someone told me once. One: never put in the rent. Two: a tip from a friend is a favour to the friend. Three: when the chaiwala starts giving stock advice, sell.', anim: 'talk' },
      { s: 'lucky', t: 'Open the Badhao app. Buy something small and boring. Watch it for a week before you get clever.', anim: 'listen', end: true },
    ],
  },
  {
    id: 'papa_truth', phone: true,
    lines: [
      { s: 'narrator', t: 'It rings for a long time.' },
      { s: 'joseph', t: 'Anna? It is late. What has happened?' },
      { s: 'me', t: 'Papa. I found Thomas Uncle’s notebook. In Mumbai. In the building where I live.' },
      { s: 'narrator', t: 'You can hear the ceiling fan in Kochi. Then a chair being pulled out.' },
      { s: 'joseph', t: 'He called me the night he vanished. He said, "Joseph, if I stop writing, do not come looking. They take families." I did what he asked. For five years I did what he asked.' },
      { s: 'joseph', t: 'And then my own daughter bought a ticket to the same city, and I had no reason I could say out loud.' },
      {
        s: 'narrator', t: 'He is crying. You have never heard that before.',
        choices: [
          { t: '"I’m not alone here, Papa. I’m not doing this alone."', set: { papa_truth: 'not_alone' }, trust: 3 },
          { t: '"You should have told me."', set: { papa_truth: 'angry' } },
        ],
      },
      { s: 'joseph', t: 'Three months, I gave you. Take whatever time you need. But Anna: find out if my brother is alive.', end: true },
    ],
  },
  {
    id: 'rohan_offer',
    lines: [
      { s: 'narrator', t: 'Mehta Ventures, Bandra. A glass office over a café that sells ₹400 coffee. Your Kesari Chai boards are pinned on his wall, with Meera’s name cut off the corner.' },
      { s: 'rohan', t: 'I know whose work that is. I fired the agency that lied to me about it. Sit.', anim: 'talk' },
      { s: 'rohan', t: 'Creative director. One lakh twenty a month. A team of six. We are rebuilding old Mumbai, mill by mill, and I want it to look like something people love instead of something people fear.', anim: 'talk' },
      { s: 'me', t: 'Which mills?' },
      { s: 'rohan', t: 'Parel. Byculla. A few chawls in Dadar that are frankly falling down. All legal, all paperwork done years ago.', anim: 'listen' },
      {
        s: 'narrator', t: 'Page eleven of the notebook is in your bag.',
        choices: [
          { t: '"Let me think about it. I’ll call you."', set: { rohan_job: 'thinking' }, trust: 2 },
          { t: '"Yes. When do I start?"', set: { rohan_job: 'yes' }, big: true },
          { t: '"I don’t build on other people’s homes."', set: { rohan_job: 'no' }, trust: 2 },
        ],
      },
      { s: 'rohan', t: 'Take the card either way. Talent like yours should not be living in a chawl.', anim: 'talk', end: true },
    ],
  },
  {
    id: 'families_after',
    lines: [
      { s: 'narrator', t: 'The plates are stacked. Aaji is asleep in a plastic chair with her mouth open. Papa is teaching Chotu a card trick and losing.' },
      { s: 'partner', t: 'An hour ago your grandmother asked my mother if Christians eat with their hands.', only: 'sarang' },
      { s: 'partner', t: 'An hour ago my father asked your Aaji what "the boy’s prospects" were. In front of the boy.', only: 'anna' },
      { s: 'me', t: 'And then they found out they both think we are too thin.' },
      {
        s: 'narrator', t: 'Somebody has put a Yesudas song on. Somebody else has turned it into a Lata song. Nobody is complaining.',
        choices: [
          { t: '"Both. We do both weddings. Nobody loses."', set: { wedding_plan: 'both' }, trust: 3 },
          { t: '"Let them fight over the menu. We’ll just turn up."', set: { wedding_plan: 'turn_up' }, trust: 1 },
        ],
      },
      { s: 'narrator', t: 'The Shaadi Planner on your phone has three packages. The mothers have opinions about all of them.', end: true },
    ],
  },
];

const scenes: SceneDef[] = [
  {
    id: 'sc_tank', place: 'terrace', radius: 14,
    shots: [
      { dur: 5, cam: { from: [6, 2.2, 6], to: [4, 1.8, 4] }, look: [0, 0.8, 0], line: { name: '', t: 'The water tank on the terrace. Behind its legs, under a loose tile, something wrapped in plastic.' } },
      { dur: 5, cam: { from: [1.6, 1.4, 1.8] }, look: [0, 0.4, 0], line: { name: '', t: 'A biscuit tin. Parle-G, the old design. It has been here for years and it is perfectly dry.' } },
      { dur: 5, cam: { from: [-2, 1.7, 2.2], to: [-1.4, 1.6, 1.6] }, look: [0, 1, 0], line: { name: 'Ramu Kaka’s letter', t: '"I never opened it. A man is allowed one thing he does not look at."' } },
    ],
  },
  {
    id: 'sc_families', place: 'terrace', radius: 14,
    shots: [
      { dur: 5, cam: { from: [7, 2.4, 7], to: [5, 2, 5] }, look: [0, 1, 0], line: { name: '', t: 'A borrowed table on the terrace, fairy lights from Fatima Aunty’s stall, two families who have travelled a thousand kilometres to inspect each other.' } },
      { dur: 6, cam: { from: [2.4, 1.6, 2.6] }, look: [0, 1.2, 0], line: { name: 'Aaji', t: 'In our house the bride’s side brings the sweets. I am only saying what is done.' } },
      { dur: 6, cam: { from: [-2.4, 1.6, 2.6] }, look: [0, 1.2, 0], line: { name: 'Papa Joseph', t: 'In our house the groom’s side explains his salary. I am only asking what is asked.' } },
      { dur: 6, cam: { from: [0, 1.7, 3.4], to: [0, 1.6, 2.6] }, look: [0, 1.1, 0], line: { name: 'Fatima Aunty', t: 'In MY house everybody eats first and fights after. Sit. All of you. Kheema is getting cold.' } },
      { dur: 5, cam: { from: [6, 3.5, 8], to: [5, 4, 7] }, look: [0, 1, 0], line: { name: '', t: 'It goes badly for forty minutes. Then Aaji tastes the fish curry, and Mary Joseph tastes the puran poli, and it goes well.' } },
    ],
  },
];

const quests: QuestDef[] = [
  {
    id: 'a4_file', act: 4, chapter: 'Act 4 · Rise', title: 'Under the Water Tank', who: 'both',
    summary: 'Kaka’s letter says Thomas Joseph left a file on the terrace and never came back for it.',
    requires: { quests: ['a3_inside_man'] },
    steps: [
      { k: 'together', place: 'terrace', radius: 12, text: 'Go up to the chawl terrace with {partner}' },
      { k: 'scene', id: 'sc_tank', text: 'Look under the water tank' },
      { k: 'talk', npc: 'partner', dialogue: 'thomas_file', text: 'Open the tin with {partner}' },
    ],
    reward: { flags: { raat_file: true } },
    outro: 'Project Raat began as Thomas Joseph’s newspaper story. Shanti Niwas is on page eleven.',
  },
  {
    id: 'a4_start_over', act: 4, chapter: 'Act 4 · Rise', title: 'Starting Over', who: 'sarang',
    summary: 'Out on bail, no delivery account, and a familiar voice at the gate.',
    requires: { quests: ['a3_inside_man'] },
    steps: [
      { k: 'talk', npc: 'kabir', dialogue: 'kabir_out', text: 'Someone is asking for you at the chawl gate' },
      { k: 'job', tasks: 3, text: 'Take any work and finish 3 tasks. Your hands will remember.' },
    ],
    reward: { mood: 10, flags: { started_over: true } },
    outro: 'Three honest days. Kabir was right.',
  },
  {
    id: 'a4_dalal', act: 4, chapter: 'Act 4 · Rise', title: 'Dalal Street', who: 'each',
    summary: 'Money that works while you sleep. Or disappears while you sleep.',
    requires: { quests: ['a4_file'] },
    steps: [
      { k: 'goto', place: 'bse', radius: 22, text: 'Go to the Bombay Stock Exchange on Dalal Street' },
      { k: 'talk', npc: 'lucky', dialogue: 'lucky_meet', text: 'Talk to the broker by the bull' },
      { k: 'app', app: 'badhao', text: 'Open the Badhao app on your phone' },
    ],
    reward: { flags: { met_lucky: true }, mood: 4 },
    outro: 'Lucky’s three rules: never the rent, never a friend’s tip, and sell when the chaiwala talks stocks.',
  },
  {
    id: 'a4_papa_truth', act: 4, chapter: 'Act 4 · Rise', title: 'Anna’s Secret', who: 'anna',
    summary: 'There is one person who can say why Thomas Joseph’s name was never spoken at home.',
    requires: { quests: ['a4_file'] },
    steps: [{ k: 'call', dialogue: 'papa_truth', text: 'Call Papa. Tell him what you found.' }],
    reward: { flags: { papa_told: true }, mood: -5 },
    outro: 'Papa knew. He kept quiet for five years because Thomas asked him to.',
  },
  {
    id: 'a4_bandra', act: 4, chapter: 'Act 4 · Rise', title: 'The Bandra Offer', who: 'anna',
    summary: 'A founder in Bandra has your stolen campaign on his wall, and wants the person who made it.',
    requires: { quests: ['a4_papa_truth'], hour: [10, 19] },
    steps: [
      { k: 'goto', place: 'rohan_office', radius: 22, text: 'Go to Mehta Ventures in Bandra (office hours)' },
      { k: 'choose', npc: 'rohan', dialogue: 'rohan_offer', text: 'Hear Rohan Mehta out. A decision for two.' },
    ],
    outro: 'Parel. Byculla. A few chawls in Dadar. All the paperwork done years ago.',
  },
  {
    id: 'a4_four_walls', act: 4, chapter: 'Act 4 · Rise', title: 'Own Four Walls', who: 'both', side: true,
    summary: 'A door that locks from the inside, and nobody’s radio through the wall.',
    requires: { quests: ['a4_file'] },
    steps: [{ k: 'own', what: 'flat', text: 'Rent or buy a flat with the Homes app (yours or joint)' }],
    reward: { mood: 12 },
    outro: 'Four walls. The first night is very quiet.',
  },
  {
    id: 'a4_ring', act: 4, chapter: 'Act 4 · Rise', title: 'The Ring', who: 'both',
    summary: 'Some questions you ask once.',
    requires: { quests: ['a4_file'] },
    steps: [
      { k: 'stage', stage: 'dating', text: 'Start dating: walk up to {partner}, press E, "Ask out on a date" (close friends, bond 60)' },
      { k: 'stage', stage: 'engaged', text: 'Buy a ring at the jewellers in Phoenix Pallazo and propose (bond 85). Marine Drive at sunset is the place.' },
    ],
    reward: { mood: 15 },
    outro: 'Engaged. Now somebody has to tell Aaji, and somebody has to tell Papa.',
  },
  {
    id: 'a4_families', act: 4, chapter: 'Act 4 · Rise', title: 'Two Families', who: 'both',
    summary: 'Aaji from Satara, the Josephs from Kochi, one terrace in Dadar.',
    requires: { quests: ['a4_ring'], hour: [18, 23] },
    steps: [
      { k: 'together', place: 'terrace', radius: 12, text: 'Evening: go up to the terrace with {partner}. Both families are waiting.' },
      { k: 'scene', id: 'sc_families', text: 'Dinner' },
      { k: 'talk', npc: 'partner', dialogue: 'families_after', text: 'Talk to {partner} once the plates are cleared' },
    ],
    reward: { flags: { families_met: true }, mood: 12 },
    outro: 'Two families, one terrace. The Shaadi Planner on your phone books the wedding.',
  },
];

function register() {
  if (QUEST_BY_ID.a4_file) return;
  for (const n of npcs) {
    if (NPC_BY_ID[n.id]) continue;
    NPCS.push(n);
    NPC_BY_ID[n.id] = n;
  }
  for (const d of dialogues) DIALOGUES[d.id] = d;
  for (const q of quests) {
    QUESTS.push(q);
    QUEST_BY_ID[q.id] = q;
  }
  registerScenes(scenes);
}

register();
