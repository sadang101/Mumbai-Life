import './act2.ts'; // Act 3 hangs off Act 2's flags and reuses its cast
import { DIALOGUES } from './dialogues.ts';
import { NPCS, NPC_BY_ID } from './npcs.ts';
import { QUESTS, QUEST_BY_ID } from './quests.ts';
import { registerScenes, type SceneDef } from './scenes.ts';
import { registerTexts, type TextScript } from './texts.ts';
import type { DialogueDef, NpcDef, QuestDef } from './types.ts';

/**
 * Act 3, "Andhera" (Darkness), STORY.md ch. 22–29. The phone from the bag gets read, Vicky's offer
 * turns out to be bait, Sarang is framed and taken to Arthur Road, Anna fights for bail, Ramu Kaka
 * dies while Sarang is inside, and the list from the bag points at a name in the Crime Branch.
 *
 * Built on what already exists: the story arrest and bail in server/src/crime.ts (`reward.crime`,
 * `in_jail`, `visit`, `bail_paid`, flag `bail_allowed`), roles, scenes, texts and chases from the
 * mission engine, and trust (`trust` / `big` on choices, RELATIONSHIP.md). Registered on import.
 *
 * It starts from flag `act2_bag_done`, which every branch of the bag decision sets, so the lines
 * here never assume which branch was taken: whatever you did with the bag, Anna kept the phone.
 */

const npcs: NpcDef[] = [
  {
    id: 'iqbal', name: 'Iqbal bhai', avatar: 'm_kurta', title: 'Corner table, Noor Mohammadi',
    where: [{ place: 'dongri_contact', quest: 'a3_contact', action: 'idle2' }],
  },
  {
    id: 'nandini', name: 'Adv. Nandini Desai', avatar: 'f_cardigan', title: 'Legal aid, Sessions Court',
    where: [{ place: 'court', quest: 'a3_inside', action: 'phone_talk' }],
  },
  {
    // Ramu Kaka's nephew keeps the gate after him (and takes the rent).
    id: 'sunil', name: 'Sunil', avatar: 'm_casual2', title: 'Caretaker, Shanti Niwas',
    where: [{ place: 'kaka_spot', hours: [6, 22], flag: 'kaka_dead', action: 'look_around' }],
  },
];

const dialogues: DialogueDef[] = [
  {
    id: 'contact_offer',
    lines: [
      { s: 'narrator', t: 'Noor Mohammadi Hotel, Dongri. Nalli nihari on every table. A man at the corner table who has not looked up once, and has seen everything.' },
      { s: 'iqbal', t: 'Chotu’s people. Sit. Don’t put it on the table. I know what a phone looks like.', anim: 'talk' },
      { s: 'partner', t: 'They say you open things.' },
      { s: 'iqbal', t: 'I open things. I don’t ask whose. Phones like that one erase themselves if you look at them wrong, so I get one try. One.', anim: 'talk' },
      { s: 'iqbal', t: 'My price is not money. There is an envelope. It goes to Bharat Watch Company near Crawford Market, tonight, by hand. You carry it, I read your phone.', anim: 'listen' },
      {
        s: 'narrator', t: 'The envelope is thick and taped shut.',
        choices: [
          { t: '"We’ll carry it. Both of us, together."', set: { contact_deal: 'together' }, trust: 2 },
          { t: '"What’s in it?"', set: { contact_deal: 'asked' }, next: 7 },
        ],
      },
      { s: 'iqbal', t: 'Good. People who walk together get stopped less.', end: true },
      { s: 'iqbal', t: 'Paper. Everything in this city is paper. Carry it or keep your locked phone.', end: true },
    ],
  },
  {
    id: 'contact_result',
    lines: [
      { s: 'iqbal', t: 'Delivered. I had a call before you reached the corner.', anim: 'talk' },
      { s: 'narrator', t: 'He works on the phone under the table with something that looks like a dentist’s tool. Four minutes. Then the screen goes white and stays white.' },
      { s: 'iqbal', t: 'Gone. I told you, one try. But it showed me the last thing it did before it died: one call, eleven seconds, the night your man got cut in Byculla.', anim: 'listen' },
      { s: 'me', t: 'Who did he call?' },
      { s: 'iqbal', t: 'A desk line. Crime Branch, third floor. The name on the contact is V. Rane. Assistant Commissioner.', anim: 'talk' },
      { s: 'partner', t: 'He called the police. And then he told us not to trust the police.' },
      { s: 'iqbal', t: 'Now you know why. Finish your nihari and forget my table.', end: true },
    ],
  },
  {
    id: 'vicky_business',
    lines: [
      { s: 'vicky', t: 'Sarang! My brother. Sit, sit. You look like a man who counts coins. I hate that for you.', anim: 'talk' },
      { s: 'vicky', t: 'Simple thing. Parcels come to your delivery account, you drop them where I say, you don’t open them. Forty thousand a month. Advance today.', anim: 'talk' },
      { s: 'me', t: 'Parcels of what?' },
      { s: 'vicky', t: 'Of none-of-your-business. That’s why it pays forty.', anim: 'laugh' },
      {
        s: 'narrator', t: 'He slides five thousand across the table like it is nothing.',
        choices: [
          { t: 'Take the advance. "One month. Then we see."', set: { vicky_business: 'in' }, money: 5000, big: true, next: 5 },
          { t: 'Push it back. "I already lent you my ID once, Vicky."', set: { vicky_business: 'out' }, trust: 3, next: 7 },
        ],
      },
      { s: 'vicky', t: 'That’s my brother. First boxes come tomorrow. Don’t be curious.', anim: 'talk' },
      { s: 'narrator', t: 'The notes are warm from his pocket. They do not feel like your first salary did.', end: true },
      { s: 'vicky', t: 'Arre, relax. Offer stays open. You’ll come back when rent comes.', anim: 'talk' },
      { s: 'narrator', t: 'He is still smiling. He is also already on his phone, typing, before you reach the door.', end: true },
    ],
  },
  {
    id: 'raid_arrest',
    lines: [
      { s: 'kadam', t: 'Sarang Patil. Forty-two stolen phones in nine delivery boxes. All booked through your account. All found in your room.', anim: 'talk_angry' },
      { s: 'me', t: 'I’ve never seen those boxes.' },
      { s: 'kadam', t: 'Everybody has never seen the boxes.', anim: 'listen' },
      {
        s: 'narrator', t: 'Half of Shanti Niwas is watching from the balconies.',
        choices: [
          { t: '"Vicky Shetty had my delivery ID. Ask him."', set: { raid_said: 'vicky' }, next: 4 },
          { t: '"I want a lawyer. I’m not saying anything else."', set: { raid_said: 'lawyer' }, next: 6 },
        ],
      },
      { s: 'kadam', t: 'Shetty. Funny. His phone has been switched off since six this morning.', anim: 'talk' },
      { s: 'narrator', t: 'For one second Kadam looks less sure than a man with nine boxes should.', next: 7 },
      { s: 'kadam', t: 'First sensible thing anyone has said today.', anim: 'talk' },
      { s: 'kadam', t: 'Chalo. Don’t make me use the handcuffs in front of the old man.', anim: 'talk', end: true },
    ],
  },
  {
    id: 'nandini_meet',
    lines: [
      { s: 'narrator', t: 'The Sessions Court corridor smells of old files and cutting chai. A woman is eating a vada pav standing up, a case file open on a window sill.' },
      { s: 'nandini', t: 'Arthur Road, receiving stolen property, first offence, arrested on a tip nobody will sign. Yes. I know the type of case. Who are you to him?', anim: 'talk' },
      { s: 'me', t: 'I’m the person who is getting him out.' },
      { s: 'nandini', t: 'Good answer. Bail will be twenty-five thousand, and the judge will not hear it until someone gives him a reason. Bring me the man who really booked those boxes.', anim: 'talk' },
      {
        s: 'narrator', t: 'She has not mentioned her fee.',
        choices: [
          { t: 'Put ₹10,000 on the sill. "Your retainer."', set: { nandini_fee: 'paid' }, money: -10000, next: 5 },
          { t: '"I can’t pay you today. I will pay you every rupee."', set: { nandini_fee: 'later' }, next: 6 },
        ],
      },
      { s: 'nandini', t: 'Then I’m your lawyer. Keep the receipt; you’ll want to remember this was done properly.', anim: 'talk', next: 7 },
      { s: 'nandini', t: 'Legal aid pays me in tea and gratitude anyway. Keep your promise when you can.', anim: 'talk' },
      { s: 'nandini', t: 'Find Vicky Shetty. Chotu says a man like that leaves town from the same platform he works.', anim: 'talk', end: true },
    ],
  },
  {
    id: 'kadam_witness',
    lines: [
      { s: 'narrator', t: 'Vicky sits on the bench outside Kadam’s cabin, shirt torn at the shoulder, talking fast. You only hear pieces: "Salim bhai", "the bag", "they said only one night in lock-up".' },
      { s: 'kadam', t: 'He booked the boxes. He says the Dockyard Boys wanted your friend inside so somebody could search that room properly.', anim: 'talk' },
      { s: 'me', t: 'Then let Sarang go.' },
      { s: 'kadam', t: 'A confession on a bench is not an order from a judge. But I will not oppose bail, and I will say so in writing. That is all I can do from this chair.', anim: 'listen' },
      { s: 'kadam', t: 'And madam: the tip about the boxes did not come to my station. It came down from Crime Branch. Think about that on your way home.', anim: 'talk', end: true },
    ],
  },
  {
    id: 'visit_kaka',
    lines: [
      { s: 'narrator', t: 'The visiting room. A wire mesh, a scratched counter, a guard pretending not to listen.' },
      { s: 'partner', t: 'You look thin.', only: 'sarang' },
      { s: 'partner', t: 'They gave me a job in the workshop. I’m fine. Why is your face like that?', only: 'anna' },
      { s: 'me', t: 'Sarang. Kaka is gone. Last night, in his sleep. Fatima Aunty found him with the radio still on.', only: 'anna' },
      { s: 'partner', t: 'Sarang. Kaka is gone. Last night, in his sleep. Fatima Aunty found him with the radio still on.', only: 'sarang' },
      { s: 'narrator', t: 'Neither of you says anything. Somewhere behind the wall a roll call is being shouted, name by name.' },
      { s: 'partner', t: 'He left a letter with Sunil. For both of us. I haven’t opened it. I’m not opening it without you.', only: 'sarang' },
      { s: 'me', t: 'He left a letter with Sunil. For both of us. I haven’t opened it. I’m not opening it without you.', only: 'anna' },
      {
        s: 'narrator', t: 'Two minutes left.',
        choices: [
          { t: '"We read it together. Outside. Soon."', set: { visit_said: 'together' }, trust: 3 },
          { t: 'Put your hand flat against the mesh.', set: { visit_said: 'hand' }, trust: 2 },
        ],
      },
      { s: 'narrator', t: 'Nandini’s message arrives as the bell rings: the judge heard that the boy’s guardian has died. Bail is allowed. Twenty-five thousand rupees.', end: true },
    ],
  },
  {
    id: 'kadam_list',
    lines: [
      { s: 'narrator', t: 'Kadam shuts the cabin door himself, and then the window.' },
      { s: 'kadam', t: 'The tip that sent me to your room came from the third floor of Crime Branch. So did the order to hold you without bail. Same signature.', anim: 'talk' },
      { s: 'partner', t: 'V. Rane.' },
      { s: 'kadam', t: 'You say that name like you have seen it written. Where?', anim: 'listen' },
      {
        s: 'narrator', t: 'Kaka’s letter is in your pocket. So is everything you know.',
        choices: [
          { t: 'Tell him everything: the phone, the eleven-second call, Kaka’s letter.', set: { kadam_told: 'all' }, next: 5 },
          { t: 'Tell him about the call. Keep the letter to yourselves for now.', set: { kadam_told: 'some' }, next: 6 },
        ],
      },
      { s: 'kadam', t: 'A journalist in Room 9. Thomas Joseph. I was a sub-inspector when his missing complaint was closed in four days. I signed the register.', anim: 'talk', next: 7 },
      { s: 'kadam', t: 'It is enough to start. Whatever else you are holding, hold it carefully.', anim: 'talk' },
      { s: 'kadam', t: 'An ACP does not frame a delivery boy for forty-two phones. He does it for something he is afraid of. Go home. Change your locks. I will start listening on my side.', anim: 'talk', end: true },
    ],
  },
];

const scenes: SceneDef[] = [
  {
    id: 'sc_raid', place: 'chawl_gate', radius: 16,
    shots: [
      // Ramu Kaka himself stands at the gate (place + 0.6, 0.6), so he is in frame without a second actor.
      { dur: 4, cam: { from: [9, 3.2, 10], to: [6, 2.6, 7] }, look: [1, 1.2, 0.5], actors: [
        { id: 'kadam', avatar: 'm_police', at: [2.6, 0.2], yaw: 3.4, anim: 'look_around' },
        { id: 'pc', avatar: 'm_police', at: [-2.5, 2.5], yaw: 0.6, anim: 'idle2' },
      ], line: { name: '', t: '7:10 AM. Two jeeps outside Shanti Niwas. Constables carrying cardboard boxes down the stairs, one after another.' } },
      { dur: 5, cam: { from: [3.5, 1.6, 4.5] }, look: [1.4, 1.3, 0.5], actors: [
        { id: 'kadam', avatar: 'm_police', at: [2.6, 0.2], yaw: 5.2, anim: 'listen' },
      ], line: { name: 'Ramu Kaka', t: 'Saheb, I know this boy. He counts his change twice. He is not your thief.' } },
      { dur: 5, cam: { from: [-2.5, 1.7, 3.5], to: [-1.5, 1.6, 2.5] }, look: [1.8, 1.3, 0.4], actors: [
        { id: 'kadam', avatar: 'm_police', at: [2.6, 0.2], yaw: 5.2, anim: 'talk' },
      ], line: { name: 'Inspector Kadam', t: 'Nine boxes, Kaka. From his account, in his room. Bring him down.' } },
    ],
  },
  {
    id: 'sc_letter', place: 'chawl_gate', radius: 16,
    shots: [
      // Sunil himself stands at the gate once Kaka is gone (place + 0.6, 0.6): no second actor needed.
      { dur: 5, cam: { from: [4, 1.8, 5], to: [3, 1.7, 4] }, look: [0.6, 1.3, 0.6], line: { name: 'Sunil', t: 'Mama said give it only when both of you are standing here. And this. The Bajaj still starts if you kick it like you mean it.' } },
      { dur: 7, cam: { from: [1.2, 1.5, 2.2] }, look: [0, 1.2, 0], line: { name: 'Ramu Kaka’s letter', t: '"Beta, in 2019 a man took Room 9 for six months. Thomas Joseph, a newspaper man. He paid in advance and slept with the light on."' } },
      { dur: 7, cam: { from: [-1.5, 1.5, 2.4], to: [-1, 1.5, 1.8] }, look: [0, 1.2, 0], line: { name: 'Ramu Kaka’s letter', t: '"One night he left a file with me and did not come back. Anna beta has his eyes. The file is under the water tank on the terrace. Forgive an old man for waiting."' } },
      { dur: 5, cam: { from: [6, 4, 8], to: [5, 5, 7] }, look: [0, 9, -6], line: { name: '', t: 'You both look up at the terrace at the same time.' } },
    ],
  },
];

const texts: TextScript[] = [
  {
    id: 'tx_fatima_raid', from: 'fatima', name: 'Fatima Aunty',
    lines: ['Beta where are you', 'Police jeep outside Shanti Niwas. They are asking for Sarang by full name.'],
    replies: [{ t: 'Coming. Don’t let them take him.', set: { raid_reply: 'coming' } }, { t: 'What?? What did he do?', set: { raid_reply: 'what' } }],
    timeout: 30, timeoutFlag: 'raid_ignored',
  },
];

const quests: QuestDef[] = [
  {
    id: 'a3_contact', act: 3, chapter: 'Act 3 · Darkness', title: 'The Underground Contact', who: 'both',
    summary: 'Whatever happened to the bag, Anna kept the phone. It is still locked. Chotu knows a man in Dongri who opens things.',
    requires: { flag: 'act2_bag_done', day: 22, hour: [18, 24] },
    steps: [
      { k: 'together', place: 'dongri_contact', radius: 20, text: 'Go to Noor Mohammadi Hotel in Dongri with {partner} (evening)' },
      { k: 'talk', npc: 'iqbal', dialogue: 'contact_offer', text: 'Talk to the man at the corner table' },
      { k: 'goto', place: 'pawn_shop', radius: 14, text: 'Carry Iqbal’s envelope to Bharat Watch Co. near Crawford Market' },
      { k: 'talk', npc: 'iqbal', dialogue: 'contact_result', text: 'Go back to Iqbal bhai in Dongri' },
    ],
    reward: { flags: { phone_read: true }, mood: -5 },
    outro: 'One name came off the phone before it died: ACP V. Rane, Crime Branch.',
  },
  {
    id: 'a3_wrong_friends', act: 3, chapter: 'Act 3 · Darkness', title: 'The Wrong Friends', who: 'sarang',
    summary: 'Vicky has a "business" that pays too well. He wants an answer today.',
    requires: { quests: ['a3_contact'], day: 24, hour: [17, 23] },
    steps: [{ k: 'choose', npc: 'vicky', dialogue: 'vicky_business', text: 'Hear Vicky out at Dadar market (evening). A decision for two.' }],
    outro: 'Either way, Vicky now knows exactly how much you need money.',
  },
  {
    id: 'a3_raid', act: 3, chapter: 'Act 3 · Darkness', title: 'The Raid', who: 'both',
    summary: 'Seven in the morning. Jeeps outside Shanti Niwas.',
    requires: { quests: ['a3_contact'], day: 26, hour: [6, 12] },
    steps: [],
    roles: {
      sarang: [
        { k: 'goto', place: 'chawl_gate', radius: 12, text: 'There are police jeeps at the chawl gate. Go down.' },
        { k: 'scene', id: 'sc_raid', text: 'See what is happening' },
      ],
      anna: [
        { k: 'text', script: 'tx_fatima_raid', text: 'A message from Fatima Aunty' },
        { k: 'goto', place: 'chawl_gate', radius: 14, text: 'Get to Shanti Niwas. Now.' },
      ],
    },
    reward: { flags: { raid_done: true }, mood: -15 },
  },
  {
    id: 'a3_taken', act: 3, chapter: 'Act 3 · Darkness', title: 'Nine Boxes', who: 'sarang',
    summary: 'Forty-two stolen phones, booked through your delivery account.',
    requires: { quests: ['a3_raid'] },
    steps: [{ k: 'talk', npc: 'kadam', dialogue: 'raid_arrest', text: 'Inspector Kadam is waiting at the gate' }],
    reward: { flags: { framed: true }, crime: { arrest: 'framed', story: true } },
    outro: 'Arthur Road Jail. Vicky’s phone is still switched off.',
  },
  {
    id: 'a3_inside', act: 3, chapter: 'Act 3 · Darkness', title: 'Arthur Road · Anna’s Fight', who: 'both',
    summary: 'One of you is inside. The other one has a city to turn over.',
    requires: { quests: ['a3_taken'] },
    steps: [],
    roles: {
      sarang: [
        { k: 'in_jail', text: 'Arthur Road, Barrack 6. Learn the routine: roll call, mess, workshop. Keep your head down.' },
      ],
      anna: [
        { k: 'goto', place: 'court', radius: 16, text: 'Find a lawyer at the City Civil & Sessions Court' },
        { k: 'talk', npc: 'nandini', dialogue: 'nandini_meet', text: 'Talk to Advocate Nandini Desai' },
        { k: 'chase', target: 'm_casual3', place: 'dadar_station', seconds: 120, text: 'Vicky is leaving town from Dadar station. Catch him!' },
        { k: 'talk', npc: 'kadam', dialogue: 'kadam_witness', text: 'Bring Vicky to Inspector Kadam at the police station' },
      ],
    },
    reward: { flags: { nandini_hired: true, vicky_betrayed: true, vicky_arrested: true } },
    outro: 'Vicky booked the boxes. Kadam will not oppose bail. Now the court has to agree.',
  },
  {
    id: 'a3_kaka', act: 3, chapter: 'Act 3 · Darkness', title: 'Kaka', who: 'both',
    summary: 'There is news from Shanti Niwas, and it has to be said in person.',
    requires: { quests: ['a3_inside'] },
    steps: [
      { k: 'visit', text: 'Anna: visit Sarang at the Arthur Road gate (visiting hours 10–12 and 3–5)' },
      { k: 'talk', npc: 'partner', dialogue: 'visit_kaka', text: 'Talk to {partner} through the mesh' },
    ],
    reward: { flags: { kaka_dead: true, kaka_letter: true, bail_allowed: true }, mood: -20 },
    outro: 'Ramu Kaka, caretaker of Shanti Niwas, 1957–2026. The court has allowed bail.',
  },
  {
    id: 'a3_bail', act: 3, chapter: 'Act 3 · Darkness', title: 'Bail', who: 'both',
    summary: 'Twenty-five thousand rupees between Sarang and the gate.',
    requires: { quests: ['a3_kaka'] },
    steps: [],
    roles: {
      sarang: [{ k: 'bail_paid', who: 'sarang', text: 'Hold on. {partner} is raising your bail (₹25,000).' }],
      anna: [{ k: 'bail_paid', who: 'sarang', text: 'Pay Sarang’s bail: ₹25,000 at the Arthur Road gate, from your bank account or the joint account.' }],
    },
    reward: { flags: { out_on_bail: true }, mood: 15 },
    outro: 'Out. Jobless, watched, and Kaka’s chair at the gate is empty. But out.',
  },
  {
    id: 'a3_letter', act: 3, chapter: 'Act 3 · Darkness', title: 'Kaka’s Letter', who: 'both',
    summary: 'Sunil has been keeping an envelope and a scooter key for the two of you.',
    requires: { quests: ['a3_bail'] },
    steps: [
      { k: 'together', place: 'chawl_gate', radius: 14, text: 'Go to the chawl gate with {partner}. Sunil is waiting.' },
      { k: 'scene', id: 'sc_letter', text: 'Read Kaka’s letter together' },
    ],
    reward: { flags: { kaka_scooter: true, thomas_room9: true }, mood: 5 },
    outro: 'Thomas Joseph lived in Room 9. He left a file under the water tank.',
  },
  {
    id: 'a3_inside_man', act: 3, chapter: 'Act 3 · Darkness', title: 'The Inside Man', who: 'both',
    summary: 'Kadam has started asking who sent him to your room that morning.',
    requires: { quests: ['a3_letter'], hour: [9, 21] },
    steps: [
      { k: 'together', place: 'police_station', radius: 18, text: 'Go to the police station with {partner}' },
      { k: 'talk', npc: 'kadam', dialogue: 'kadam_list', text: 'Talk to Inspector Kadam, behind a closed door' },
    ],
    reward: { flags: { rane_known: true, act3_done: true }, mood: 5 },
    outro: 'End of Act 3. An honest inspector, a dead man’s letter, and a file under a water tank.',
  },
];

/** Where existing cast members stand for these chapters. */
const npcPlacements: { id: string; where: NpcDef['where'][number] }[] = [
  { id: 'vicky', where: { place: 'vicky_hangout', quest: 'a3_wrong_friends', action: 'phone_talk' } },
  { id: 'kadam', where: { place: 'chawl_gate', quest: 'a3_taken', action: 'look_around' } },
  { id: 'kadam', where: { place: 'police_station', quest: 'a3_inside', action: 'listen' } },
  { id: 'kadam', where: { place: 'police_station', quest: 'a3_inside_man', action: 'listen' } },
];

function register() {
  if (QUEST_BY_ID.a3_contact) return;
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
  registerTexts(texts);
  for (const p of npcPlacements) {
    const npc = NPC_BY_ID[p.id] ?? NPCS.find((n) => n.id === p.id);
    if (npc && !npc.where.some((w) => w.quest === p.where.quest)) npc.where.unshift(p.where);
  }
}

register();
