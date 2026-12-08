import './act4.ts'; // the second half of Act 4 follows the first
import { DIALOGUES } from './dialogues.ts';
import { NPCS, NPC_BY_ID } from './npcs.ts';
import { QUESTS, QUEST_BY_ID } from './quests.ts';
import { registerScenes, type SceneDef } from './scenes.ts';
import { registerTexts, type TextScript } from './texts.ts';
import type { DialogueDef, NpcDef, QuestDef } from './types.ts';

/**
 * Act 4, "Udaan" (Rise), second half: STORY.md ch. 38–43. Meera confesses she has been reporting to
 * Rohan and hands over two passes; at the Black File's gala someone shoots at two men and the two of
 * you can reach only one; Rane's men chase you through the Fort; Anna is taken for the tin and gets
 * herself out of a dock godown while Sarang crosses the city for her; Nandini explains what Project
 * Raat is; one quiet evening at Fatima's; and a sting with Kadam that puts Bhau in a lock-up and
 * leaves a decision about Vicky. It ends with flag `act4_done`.
 *
 * It starts once Rohan's offer has been heard and the two families have met (`a4_bandra`,
 * `a4_families`). The wedding itself is booked whenever you like, so no line here assumes you are
 * married yet. Everything uses step kinds that exist; the one engine addition is `reward.move`
 * (the server puts a player somewhere, used when Anna is taken). Registered on import.
 *
 * Flags for Act 5: `meera_forgiven`, `gala_saved` (vora / salim), `godown_exit`, `rescue_plan`,
 * `pact`, `raat_plan`, `sting_plan`, `vicky_deal` (testify / no_deal), `bhau_down`, `act4_done`.
 */

const npcs: NpcDef[] = [
  {
    // The boy left to guard Anna. He is why nobody gets hurt in the godown.
    id: 'munna', name: 'Munna', avatar: 'm_hoodie', title: 'Dockyard Boys, the youngest',
    where: [{ place: 'docks_godown', quest: 'a4_missing', action: 'phone_text' }],
  },
  // These two are seen at the gala (as scene actors) and heard on the phone; they stand nowhere.
  { id: 'vora', name: 'Seth Dharamdas Vora', avatar: 'm_kurta', title: 'Mill owner, Parel', where: [] },
  { id: 'salim', name: 'Salim "Docks" Qureshi', avatar: 'm_casual4', title: 'Mazagaon', where: [] },
];

const dialogues: DialogueDef[] = [
  {
    id: 'meera_confession',
    lines: [
      { s: 'narrator', t: 'Meera has not touched her coffee. She looks like she has not slept since the monsoon.' },
      { s: 'meera', t: 'The Kesari Chai pitch. Rohan Mehta was the client. He did not fire the agency. He paid me to bring him the girl who made it.', anim: 'talk' },
      { s: 'me', t: 'Bring him.' },
      { s: 'meera', t: 'Where you live. Who you live with. What time you leave in the morning. I told myself it was recruitment.', anim: 'listen' },
      { s: 'meera', t: 'Then last month he asked what you had found on your terrace. And I understood I was never working in advertising.', anim: 'talk' },
      { s: 'narrator', t: 'She pushes two cards across the table. Thick cream paper, a gold edge.' },
      { s: 'meera', t: 'Saturday night. The Gateway Palace in Colaba. His investors, all in one place, signing for the last mill in Parel. Those are my passes. Go and see who he really works for.', anim: 'talk' },
      {
        s: 'narrator', t: 'She is waiting. Not for you to take the cards.',
        choices: [
          { t: '"You came and said it to my face. We are not fine. But we are not finished."', set: { meera_forgiven: true } },
          { t: '"I will take the passes. Do not message me again."', set: { meera_forgiven: false } },
        ],
      },
      { s: 'meera', t: 'One more thing. He has a policeman. Not a constable. Somebody with a whole floor of his own.', anim: 'listen', end: true },
    ],
  },
  {
    id: 'gala_choice',
    lines: [
      { s: 'narrator', t: 'Dark. Screaming. A waiter drops a whole tray of glasses. The two of you are close enough to reach one man before the second shot.' },
      { s: 'partner', t: 'We can only get to one of them!' },
      {
        s: 'narrator', t: 'Who do you pull down?',
        choices: [
          { t: 'The old man. Vora wrote something down, and paper survives.', set: { gala_saved: 'vora' } },
          { t: 'Salim Qureshi. He knows who gives the orders.', set: { gala_saved: 'salim' } },
        ],
      },
    ],
  },
  {
    id: 'gala_argue',
    lines: [
      { s: 'narrator', t: 'One of you went left and one went right, and for a whole second nobody was holding anybody.' },
      { s: 'partner', t: 'Not like that! The same one. Whichever, but the same one!' },
      { s: 'me', t: 'On three. Decide.', end: true },
    ],
  },
  {
    id: 'lucky_hide',
    lines: [
      { s: 'narrator', t: 'A shutter, half down. Lucky Rao pulls you under it by the collar and drops it behind you.' },
      { s: 'lucky', t: 'Twenty years on this street and I have never once hidden anybody. Sit on the ledgers. Do not touch the ledgers.', anim: 'talk' },
      { s: 'me', t: 'There were men behind us. Not in uniform.' },
      { s: 'lucky', t: 'I know whose men. Half this street holds Mehta paper. If Vora does not sign, a lot of people here are poor by Monday, and poor men talk.', anim: 'listen' },
      { s: 'narrator', t: 'Your phone buzzes. A landline. "This is Dharamdas Vora’s daughter. My father says he owes two strangers a conversation."', when: { flagIs: ['gala_saved', 'vora'] } },
      { s: 'narrator', t: 'Your phone buzzes. No number. "Salim bhai pays what he owes. He says: not today. But he pays."', when: { flagIs: ['gala_saved', 'salim'] } },
      { s: 'lucky', t: 'Rule four. I never told you rule four. When you know something that can move the market, you are not an investor any more. You are a target.', anim: 'talk' },
      { s: 'lucky', t: 'The shutter stays down till the sweepers come. Then you walk out like two people who slept late.', anim: 'listen', end: true },
    ],
  },
  {
    id: 'chotu_van',
    lines: [
      { s: 'chotu', t: 'Sarang bhaiya! I ran to your building and you were not there. White Bolero. MH-01, last four 4471. I wrote it on my hand, look.', anim: 'talk' },
      { s: 'me', t: 'Which way, Chotu?' },
      { s: 'chotu', t: 'Tilak Bridge side, then the fast road. One of them had a card on a blue string round his neck. Like the men who load ships.', anim: 'talk' },
      { s: 'narrator', t: 'A dock pass. The Dockyard Boys wear the same blue lanyards.' },
      { s: 'chotu', t: 'Go to Kadam saheb. He listens to me now. I already told him the number.', anim: 'listen', end: true },
    ],
  },
  {
    id: 'kadam_van',
    lines: [
      { s: 'kadam', t: 'Sit. No, don’t sit. The Bolero belongs to a clearing agent at Mazagaon Dock. Godown 7 is in the same name.', anim: 'talk' },
      { s: 'me', t: 'Then send a van. Send ten vans.' },
      { s: 'kadam', t: 'If I log a raid it is on Rane’s desk in four minutes, and she is moved in five. I have two constables I would trust with my own daughter. That is my raid.', anim: 'talk_angry' },
      {
        s: 'narrator', t: 'He is already taking his cap off the hook.',
        choices: [
          { t: '"We go together. I will do what you say."', set: { rescue_plan: 'together' }, trust: 2 },
          { t: '"I go in first. It is me they want."', set: { rescue_plan: 'first' } },
        ],
      },
      { s: 'kadam', t: 'Harbour road, the dock gate. Do not go past the gate until you see my jeep. Twenty minutes.', anim: 'listen', end: true },
    ],
  },
  {
    id: 'godown_guard',
    lines: [
      { s: 'munna', t: 'Don’t talk. They said don’t let her talk.', anim: 'talk' },
      { s: 'me', t: 'What is your name?' },
      { s: 'munna', t: '...Munna.', anim: 'listen' },
      { s: 'me', t: 'Munna, my hands are going numb. I draw for a living. I need them.' },
      {
        s: 'narrator', t: 'He looks at the knot. He looks at the gap between the containers, where the cranes are.',
        choices: [
          { t: '"Somebody is waiting for you at home too. Who?"', set: { godown_exit: 'talked' }, next: 5 },
          { t: 'Say nothing. Work the knot against the container edge while he checks his phone.', set: { godown_exit: 'knot' }, next: 6 },
        ],
      },
      { s: 'munna', t: 'My mother thinks I load fish. ...The gate is past the yellow crane. I am going to the toilet. I was in the toilet the whole time.', anim: 'talk', end: true },
      { s: 'narrator', t: 'The rope gives. He sees it. For a long second neither of you moves. Then he turns his back and studies the wall very carefully.', end: true },
    ],
  },
  {
    id: 'after_godown',
    lines: [
      { s: 'narrator', t: 'The harbour road. A tea stall. Two glasses that nobody is drinking.' },
      { s: 'partner', t: 'They kept saying "the boy will bring it". They were so sure you would trade.', only: 'sarang' },
      { s: 'me', t: 'I would have. The tin was in my bag the whole way here.', only: 'sarang' },
      { s: 'me', t: 'They kept saying "the boy will bring it". They were so sure you would trade.', only: 'anna' },
      { s: 'partner', t: 'I would have. The tin was in my bag the whole way here.', only: 'anna' },
      { s: 'narrator', t: 'It is the first time either of you has said out loud what the other one is worth.' },
      { s: 'partner', t: 'I heard one more thing in there. Rane is not guarding that file. He is selling it. A buyer, before the rains.', only: 'sarang' },
      { s: 'me', t: 'I heard one more thing in there. Rane is not guarding that file. He is selling it. A buyer, before the rains.', only: 'anna' },
      {
        s: 'narrator', t: 'What now?',
        choices: [
          { t: '"No more deciding alone. Either of us. Ever."', set: { pact: 'together' }, trust: 5 },
          { t: '"We finish this. Then we get as far from it as we can."', set: { pact: 'finish' }, trust: 3 },
        ],
      },
      { s: 'narrator', t: 'Nandini Desai’s number is still in the phone from the bail hearing.', end: true },
    ],
  },
  {
    id: 'nandini_raat',
    lines: [
      { s: 'narrator', t: 'Nandini reads forty pages standing up. It takes her twelve minutes.' },
      { s: 'nandini', t: 'Everyone thinks Project Raat is a list of crimes. It is not. Crimes get old. This is a list of signatures.', anim: 'talk' },
      { s: 'nandini', t: 'Every clerk, corporator and officer who signed something he should not have, since the mill strike. Whoever holds it never needs to bribe anybody again. He only needs to ask.', anim: 'talk' },
      { s: 'me', t: 'So the Black File...' },
      { s: 'nandini', t: 'Are the people who took Thomas Joseph’s story and kept adding pages. Mehta is their clean face. Corporator Shinde gets the permissions. Rane makes sure nobody like me ever sees a page.', anim: 'listen' },
      { s: 'nandini', t: 'And you two are holding the first forty, in the author’s own handwriting. It is the one thing they cannot forge and cannot explain.', anim: 'talk' },
      {
        s: 'narrator', t: 'She puts the tin back in your hands. Not in her drawer.',
        choices: [
          { t: '"Tell us what to do with it."', set: { raat_plan: 'ask' } },
          { t: '"Nothing is published until Thomas is found."', set: { raat_plan: 'thomas' }, trust: 2 },
        ],
      },
      { s: 'nandini', t: 'First we take away their muscle. Bhau collects for them in Dadar, and Kadam has wanted him for six years. Give Kadam something a judge will sign.', anim: 'talk', end: true },
    ],
  },
  {
    id: 'ally_call', phone: true,
    lines: [
      { s: 'narrator', t: 'An unknown number. You almost do not answer.' },
      { s: 'vora', t: 'I am Dharamdas Vora. Two young people pulled an old fool to the floor on Saturday. I sold my conscience in 1994. I would like to buy a little of it back. When your lawyer needs a witness who signed, she has one.', when: { flagIs: ['gala_saved', 'vora'] } },
      { s: 'salim', t: 'Salim. From the docks. You know which Saturday. I do not like owing. The boy who guarded your girl walked home untouched: that was me. When you go for Bhau, my people will not be on his street. After that we are even.', when: { flagIs: ['gala_saved', 'salim'] } },
      { s: 'me', t: 'Why are you telling us?' },
      { s: 'vora', t: 'Because Rane was not aiming at Salim Qureshi.', when: { flagIs: ['gala_saved', 'vora'] } },
      { s: 'salim', t: 'Because Rane was not aiming at the old man.', when: { flagIs: ['gala_saved', 'salim'] } },
      { s: 'narrator', t: 'The line goes dead. Over the harbour, the first real clouds of the season are stacking up.', end: true },
    ],
  },
  {
    id: 'fatima_feeds',
    lines: [
      { s: 'fatima', t: 'Sit. Both. I do not want to hear one word about docks or police until those plates are clean.', anim: 'talk' },
      { s: 'narrator', t: 'Kheema pav. The pav is buttered on both sides, which she only does for weddings and funerals.' },
      { s: 'fatima', t: 'Ramu used to sit exactly there. He told me, "Fatima, those two will either open a hotel or burn the building down." I said both. He laughed for a week.', anim: 'laugh' },
      { s: 'me', t: 'We are sorry, Aunty. The jeeps, the shouting, all of it.' },
      { s: 'fatima', t: 'Sorry is for people who had a choice. You had a bag thrown at you. Eat.', anim: 'talk' },
      {
        s: 'narrator', t: 'Chotu is doing homework on an upturned crate, tongue out, pressing too hard with the pencil.',
        choices: [
          { t: 'Pay for Chotu’s school books this term. (₹500)', money: -500, set: { chotu_books: true } },
          { t: '"Aunty, teach me the kheema. Properly this time."', set: { fatima_kheema: true } },
        ],
      },
      { s: 'fatima', t: 'Tomorrow you can be brave again. Tonight you are two children at my stall. Second plate is coming.', anim: 'talk', end: true },
    ],
  },
  {
    id: 'sting_plan',
    lines: [
      { s: 'kadam', t: 'Dagdu Bhosale has collected hafta on my streets for six years, and I have never had one witness who stayed a witness. Tonight I have a diary.', anim: 'talk' },
      { s: 'kadam', t: 'Every rupee he collects for the people above him goes in a red diary, in his own hand. With the diary, a judge signs. Without it, he is a social worker.', anim: 'talk' },
      { s: 'me', t: 'What do you need from us?' },
      { s: 'kadam', t: 'He knows your faces. Good. Walk in and offer to sell him the tin. He will not be able to stop himself opening the diary to see what you are worth.', anim: 'listen' },
      {
        s: 'narrator', t: 'Two constables are checking a radio that looks older than they are.',
        choices: [
          { t: '"We go in together or not at all."', set: { sting_plan: 'together' }, trust: 3 },
          { t: '"Tell us where to stand."', set: { sting_plan: 'orders' } },
        ],
      },
      { s: 'kadam', t: 'When I blow the whistle, get on the floor. Somebody always runs. If it is the one holding the diary, he does not reach the station road.', anim: 'talk_angry', end: true },
    ],
  },
  {
    id: 'vicky_choice',
    lines: [
      { s: 'narrator', t: 'The diary is in an evidence bag. Bhau is in the jeep, explaining to nobody that he is a social worker.' },
      { s: 'narrator', t: 'Kadam, quietly: "Vicky Shetty wants to testify. Bhau, the nine boxes, Rane’s orders, all of it, in open court. His price is that the charge for framing Sarang is dropped. Your case. Your call. Both of you."' },
      { s: 'partner', t: 'He sent you to Arthur Road. I stood at that mesh.', only: 'sarang' },
      { s: 'partner', t: 'He was my first friend in this city. And he sold me for nine boxes.', only: 'anna' },
      {
        s: 'narrator', t: 'What do you tell Kadam?',
        choices: [
          { t: 'Let him testify. A second chance, in front of a judge.', set: { vicky_deal: 'testify' } },
          { t: 'No deal. He serves what he earned.', set: { vicky_deal: 'no_deal' } },
        ],
      },
    ],
  },
  {
    id: 'vicky_argue',
    lines: [
      { s: 'narrator', t: 'One of you is thinking about the 8:14 fast. The other is thinking about a visiting-room mesh.' },
      { s: 'partner', t: 'I am not angry at you. I am angry that he gets a vote in our life again.' },
      { s: 'me', t: 'Then we make it our vote. Once more.', end: true },
    ],
  },
];

const scenes: SceneDef[] = [
  {
    // On the sea deck (client/src/world/StorySets.ts). +z is the land side, so the cameras look out to
    // sea: the stage is at z -7.6 (0.45 m high), the bar down the left, the carpet up the middle.
    id: 'sc_gala', place: 'gala_deck', radius: 36, face: 'hotel_gala',
    shots: [
      { dur: 6, cam: { from: [9, 4, 13], to: [6, 3, 9] }, look: [0, 1.6, -6], actors: [
        { id: 'rohan', avatar: 'm_office2', at: [-2, -7.3], yaw: 0, anim: 'talk' },
        { id: 'vora', avatar: 'm_kurta', at: [2, -8], yaw: 0, anim: 'listen' },
        { id: 'salim', avatar: 'm_casual4', at: [5.8, -4.4], yaw: 5.4, anim: 'look_around' },
        { id: 'rane', avatar: 'm_office1', at: [-10.6, 1.4], yaw: 1.9, anim: 'drink' },
        { id: 'g1', avatar: 'f_casual1', at: [-7, -0.2], yaw: 3.3, anim: 'listen' },
        { id: 'g2', avatar: 'f_office1', at: [-9.9, -2.9], yaw: 2.8, anim: 'drink' },
        { id: 'g3', avatar: 'f_casual3', at: [7.1, 0], yaw: 3, anim: 'listen' },
        { id: 'g4', avatar: 'f_dress', at: [9.8, -2.8], yaw: 3.5, anim: 'phone_text' },
        { id: 'g5', avatar: 'f_casual2', at: [-7.1, 3.2], yaw: 3.1, anim: 'talk' },
        { id: 'g6', avatar: 'f_student', at: [7.3, 3.4], yaw: 3.2, anim: 'listen' },
        { id: 'g7', avatar: 'm_casual2', at: [3.1, 4.9], yaw: 3.1, anim: 'drink' },
      ], line: { name: '', t: 'The Gateway Palace, Colaba. A shamiana on the sea deck, and two hundred people who own most of what you can see from it.' } },
      { dur: 6, cam: { from: [-0.4, 2.3, -2], to: [-0.9, 2.2, -2.9] }, look: [-2, 2.05, -7.3], line: { name: 'Rohan Mehta', t: '"Tonight Seth Dharamdas Vora signs over the last mill in Parel. Old Mumbai, in safe hands."' } },
      { dur: 6, cam: { from: [4.8, 2.2, -3.8] }, look: [2, 1.95, -8], line: { name: '', t: 'The old man holds the pen and does not sign. He is looking at a man by the bar: a policeman out of uniform. ACP Rane.' } },
      { dur: 5, cam: { from: [3.8, 2.1, -4.4], to: [3.2, 2.1, -5] }, look: [2, 1.95, -8], actors: [
        { id: 'vora', avatar: 'm_kurta', at: [2, -8], yaw: 0, anim: 'talk' },
      ], line: { name: 'Seth Vora', t: '"I have changed my mind, Rohan. And I have written down why."' } },
      { dur: 6, cam: { from: [-9, 1.7, 8.2], to: [-8, 1.6, 6.6] }, look: [3, 1.6, -6], actors: [
        { id: 'rane', avatar: 'm_office1', at: [-10.6, 1.4], yaw: 1.2, anim: 'phone_talk' },
      ], line: { name: '', t: 'The lights go out. Somebody near the bar has a gun, and two men are standing where it points: Vora, and Salim Qureshi of the docks, who knows where everything is buried.' } },
    ],
  },
  {
    id: 'sc_taken', place: 'chawl_gate', radius: 16,
    vehicles: [{ kind: 'suv', at: [-6, 4.4], yaw: 1.5, color: 0xf1f1ee }],
    shots: [
      { dur: 5, cam: { from: [8, 2.6, 9], to: [6, 2.2, 7] }, look: [1, 1, 1], actors: [
        { id: 'safari', avatar: 'm_office1', at: [2.6, 1.2], yaw: 4.2, anim: 'waiting' },
        { id: 'driver', avatar: 'm_casual4', at: [-3.6, 3], yaw: 0.8, anim: 'look_around' },
      ], line: { name: '', t: 'A white Bolero with its back door open. Sunil is sitting on the step holding his arm. Nobody on the street is looking this way, very carefully.' } },
      { dur: 6, cam: { from: [4, 1.7, 3.2] }, look: [2.6, 1.4, 1.2], actors: [
        { id: 'safari', avatar: 'm_office1', at: [2.6, 1.2], yaw: 5, anim: 'talk' },
      ], line: { name: 'A man in a grey safari suit', t: '"Nobody is hurting anybody. Madam is coming for a drive. Her friend will get a message."' } },
      { dur: 5, cam: { from: [3, 1.8, 6], to: [5, 2.2, 9] }, look: [-1, 3.5, -4], line: { name: '', t: 'A hand over your mouth. The door slams. Through the back window, Shanti Niwas gets smaller.' } },
    ],
  },
  {
    // The yard (client/src/world/DockYard.ts) opens towards the dock gate, so the cameras stand on that side.
    id: 'sc_godown', place: 'docks_godown', radius: 40, face: 'docks_pickup',
    shots: [
      { dur: 5, cam: { from: [4, 3.4, 9], to: [3, 2.6, 6.5] }, look: [0, 1.4, -4], line: { name: '', t: 'The yard behind Godown 7. Containers on three sides, cumin and diesel in the air. Your hands are tied in front, badly, by somebody in a hurry.' } },
      { dur: 6, cam: { from: [-4, 1.8, 2.5] }, look: [3, 1.6, -8], line: { name: 'A voice on a phone, behind the containers', t: '"...sahab says nobody touches her. He wants the tin, not a body. The boy will bring it."' } },
      { dur: 5, cam: { from: [3.2, 1.7, 3.4], to: [2.4, 1.6, 2.6] }, look: [0.6, 1.3, 0.2], line: { name: '', t: 'One guard left behind. He is seventeen at most, and he keeps looking at his phone as if it might forgive him.' } },
    ],
  },
  {
    // On Bhau's pavement (StorySets.ts). +z is the road side; Bhau himself (the story character) stands at
    // the origin with the carrom board on his left (x +2.4) and the folding table on his right (x -2.2).
    id: 'sc_sting', place: 'bhau_office', radius: 34, face: 'road',
    vehicles: [{ kind: 'police', at: [-8, 6.2], yaw: 1.57 }],
    shots: [
      { dur: 5, cam: { from: [7, 2.8, 8], to: [5, 2.2, 6] }, look: [0.5, 1.2, 0], actors: [
        { id: 'runner', avatar: 'm_worker', at: [3.6, -0.5], yaw: 4.6, anim: 'idle2' },
      ], line: { name: '', t: 'Bhau’s “office” is the pavement outside it: a carrom board, a cash-counting machine on a folding table, and a tarpaulin the municipality has never once asked about.' } },
      { dur: 6, cam: { from: [-0.4, 1.6, 2.8] }, look: [0.6, 1.4, 0.4], line: { name: 'Bhau', t: '"The tin! Everybody in this city wants a biscuit tin. Sit, sit. What is the price of forty pages?"' } },
      { dur: 6, cam: { from: [-2.6, 1.6, 2], to: [-2.3, 1.35, 1.3] }, look: [-1.5, 0.8, 0.3], line: { name: '', t: 'He opens a red diary to see what Rane sahab has authorised for you, and reads the number out loud. Kadam’s radio hears every word.' } },
      { dur: 5, cam: { from: [1.5, 1.7, 5.6] }, look: [-3.4, 1.4, 3.4], actors: [
        { id: 'kadam', avatar: 'm_police', at: [-3.4, 3.4], yaw: 2.4, anim: 'talk_angry' },
        { id: 'pc', avatar: 'm_police', at: [-4.8, 4.2], yaw: 2.4, anim: 'look_around' },
      ], line: { name: 'Inspector Kadam', t: '"Dagdu Bhosale. Both hands on the carrom board."' } },
      { dur: 4, cam: { from: [9, 3, 6], to: [11, 3.4, 7] }, look: [6, 1, 0], actors: [
        { id: 'runner', avatar: 'm_worker', at: [7.5, 0], yaw: 1.57, anim: 'run' },
      ], line: { name: '', t: 'The man by the carrom board grabs the diary and runs for the station road.' } },
    ],
  },
];

const texts: TextScript[] = [
  {
    id: 'tx_meera_sorry', from: 'meera', name: 'Meera',
    lines: ['Anna. I know I am the last person you want a message from.', 'CCD, Lower Parel, today. It is about Rohan Mehta and it is about you. Please.'],
    replies: [{ t: 'One coffee. You talk, I listen.', set: { meera_meet: 'listen' } }, { t: 'Give me one reason.', set: { meera_meet: 'reason' } }],
    timeout: 120, timeoutFlag: 'meera_meet_silent',
  },
  {
    id: 'tx_kabir_van', from: 'kabir', name: 'Kabir',
    lines: ['Bhai. White Bolero outside your building since six. Two men, engine running.', 'I am coming from Mahim. Where is Anna?'],
    replies: [{ t: 'Upstairs. I am going home now.', set: { van_warned: 'home' } }, { t: 'Which way is it facing? Stay on the line.', set: { van_warned: 'line' } }],
    timeout: 30, timeoutFlag: 'van_ignored',
  },
  {
    id: 'tx_car_downstairs', from: 'unknown', name: 'Unknown number',
    lines: ['Ms Joseph. Mr Mehta’s car is at your gate. He would like to explain Saturday night in person.', 'Please come down. It will take five minutes.'],
    replies: [{ t: 'I am not getting into any car.', set: { car_reply: 'no' } }, { t: 'Tell him to come up himself.', set: { car_reply: 'come_up' } }],
    timeout: 30, timeoutFlag: 'car_ignored',
  },
  {
    id: 'tx_warned', from: 'unknown', name: 'Unknown number',
    lines: ['You were warned.', 'The tin from the terrace for the girl. Tonight. No police, or you get her back the way Thomas Joseph’s family got him.'],
    replies: [{ t: 'Where is she?', set: { warned_reply: 'where' } }, { t: 'Touch her and I will find every one of you.', set: { warned_reply: 'threat' } }],
    timeout: 60, timeoutFlag: 'warned_ignored',
  },
];

const quests: QuestDef[] = [
  {
    id: 'a4_double_agent', act: 4, chapter: 'Act 4 · Rise', title: 'The Double Agent', who: 'anna',
    summary: 'A message from the last person you expected, about the man who offered you a job.',
    requires: { quests: ['a4_bandra', 'a4_families'], hour: [10, 21] },
    steps: [
      { k: 'text', script: 'tx_meera_sorry', text: 'A message from Meera' },
      { k: 'goto', place: 'meera_cafe', radius: 18, text: 'Meet Meera at the café in Lower Parel' },
      { k: 'choose', npc: 'meera', dialogue: 'meera_confession', text: 'Hear Meera out' },
    ],
    reward: { flags: { meera_confessed: true, gala_pass: true } },
    outro: 'Meera was reporting to Rohan from the start. She gave you two passes to his investors’ gala in Colaba.',
  },
  {
    id: 'a4_gala', act: 4, chapter: 'Act 4 · Rise', title: 'The Hotel Incident', who: 'both',
    summary: 'Two passes, one evening, and every person who owns Project Raat on the same deck.',
    requires: { quests: ['a4_double_agent'], hour: [18, 24] },
    steps: [
      { k: 'together', place: 'hotel_gala', radius: 22, text: 'Evening: go to the Gateway Palace Hotel in Colaba with {partner}' },
      { k: 'scene', id: 'sc_gala', text: 'Walk out onto the sea deck as if you were invited' },
      { k: 'agree', key: 'gala_saved', dialogue: 'gala_choice', argue: 'gala_argue', text: 'The lights are out. Decide with {partner} who you reach' },
    ],
    reward: { flags: { gala_done: true }, mood: -8 },
    outro: 'One of them is alive because of you two. Rane saw both your faces.',
  },
  {
    id: 'a4_chase', act: 4, chapter: 'Act 4 · Rise', title: 'The Great Mumbai Chase', who: 'both',
    summary: 'Men who are not in uniform, closing Colaba one lane at a time.',
    requires: { quests: ['a4_gala'] },
    steps: [],
    roles: {
      sarang: [
        { k: 'timed', seconds: 360, inner: { k: 'goto', place: 'bse', radius: 24, text: '' }, text: 'Rane’s men are closing Colaba. Get to Dalal Street: Lucky Rao has a back room. 6 minutes.' },
        { k: 'talk', npc: 'lucky', dialogue: 'lucky_hide', text: 'Lucky is holding a shutter open. Get under it.' },
      ],
      anna: [
        { k: 'timed', seconds: 360, inner: { k: 'goto', place: 'bse', radius: 24, text: '' }, text: 'Rane’s men are closing Colaba. Get to Dalal Street: Lucky Rao has a back room. 6 minutes.' },
        { k: 'talk', npc: 'lucky', dialogue: 'lucky_hide', text: 'Lucky is holding a shutter open. Get under it.' },
      ],
    },
    reward: { flags: { chase_done: true } },
    outro: 'A night on a pile of ledgers. Lucky’s rule four: when you know something that moves the market, you are a target.',
  },
  {
    id: 'a4_taken', act: 4, chapter: 'Act 4 · Rise', title: 'A White Bolero', who: 'both',
    summary: 'They know your faces, your building and your room number.',
    requires: { quests: ['a4_chase'], hour: [7, 19] },
    steps: [],
    roles: {
      sarang: [{ k: 'text', script: 'tx_kabir_van', text: 'A message from Kabir' }],
      anna: [
        { k: 'text', script: 'tx_car_downstairs', text: 'A message from an unknown number' },
        { k: 'goto', place: 'chawl_gate', radius: 12, text: 'Somebody is shouting your name at the gate. It sounds like Sunil.' },
        { k: 'scene', id: 'sc_taken', text: 'Go and look' },
      ],
    },
    reward: { flags: { anna_taken: true }, mood: -15, move: { anna: 'docks_godown' } },
    outro: 'Anna is gone. A white Bolero, MH-01, heading for the harbour.',
  },
  {
    id: 'a4_missing', act: 4, chapter: 'Act 4 · Rise', title: 'Missing', who: 'both',
    summary: 'One of you has a city to cross. The other has a knot, a boy with a phone, and a yellow crane.',
    requires: { quests: ['a4_taken'] },
    steps: [],
    roles: {
      sarang: [
        { k: 'text', script: 'tx_warned', text: 'A message from an unknown number' },
        { k: 'talk', npc: 'chotu', dialogue: 'chotu_van', text: 'Chotu sees everything at Dadar. Find him at the station exit.' },
        { k: 'talk', npc: 'kadam', dialogue: 'kadam_van', text: 'Take the number plate to Inspector Kadam at the police station' },
        { k: 'goto', place: 'docks_pickup', radius: 30, text: 'Get to the Mazagaon Dock gate. Kadam is twenty minutes behind you.' },
      ],
      anna: [
        { k: 'scene', id: 'sc_godown', text: 'Where are you?' },
        { k: 'choose', npc: 'munna', dialogue: 'godown_guard', text: 'There is one guard. Talk to him.' },
        { k: 'timed', seconds: 200, inner: { k: 'goto', place: 'docks_pickup', radius: 30, text: '' }, text: 'Run. The dock gate is past the yellow crane. You have about 3 minutes before anyone looks.' },
      ],
    },
    reward: { flags: { anna_freed: true }, mood: 10 },
    outro: 'She got herself out. You were at the gate when she came through it. Kadam’s jeep was four minutes late.',
  },
  {
    id: 'a4_black_file', act: 4, chapter: 'Act 4 · Rise', title: 'The Black File', who: 'both',
    summary: 'They took one of you for a biscuit tin. Time to find out what is really in it.',
    requires: { quests: ['a4_missing'] },
    steps: [
      { k: 'talk', npc: 'partner', dialogue: 'after_godown', text: 'Talk to {partner}. Just talk.' },
      { k: 'goto', place: 'court', radius: 18, text: 'Take the tin to Advocate Nandini Desai at the Sessions Court' },
      { k: 'talk', npc: 'nandini', dialogue: 'nandini_raat', text: 'Show Nandini the forty pages' },
      { k: 'call', dialogue: 'ally_call', text: 'Your phone is ringing' },
    ],
    reward: { flags: { raat_understood: true } },
    outro: 'Project Raat is a book of signatures. You hold the first forty pages, and they know you do.',
  },
  {
    id: 'a4_breath', act: 4, chapter: 'Act 4 · Rise', title: 'Kheema at Ten', who: 'both',
    summary: 'Fatima Aunty has sent word. It was not a request.',
    requires: { quests: ['a4_black_file'], hour: [17, 23] },
    steps: [
      { k: 'together', place: 'fatima_stall', radius: 14, text: 'Evening: go to Fatima Aunty’s stall with {partner}' },
      { k: 'talk', npc: 'fatima', dialogue: 'fatima_feeds', text: 'Sit down and eat' },
    ],
    reward: { flags: { fatima_fed: true }, mood: 15 },
    outro: 'Two plates each. For one evening nobody was chasing anybody.',
  },
  {
    id: 'a4_sting', act: 4, chapter: 'Act 4 · Rise', title: 'Bhau’s Downfall', who: 'both',
    summary: 'Kadam has waited six years for a reason a judge will sign.',
    requires: { quests: ['a4_breath'], hour: [16, 23] },
    steps: [
      { k: 'talk', npc: 'kadam', dialogue: 'sting_plan', text: 'Evening: Inspector Kadam has a plan. Hear it at the police station.' },
      { k: 'together', place: 'bhau_office', radius: 30, text: 'Go to Bhau’s office with {partner}. Offer to sell him the tin.' },
      { k: 'scene', id: 'sc_sting', text: 'Walk in' },
      { k: 'chase', target: 'm_worker', place: 'bhau_office', seconds: 120, text: 'Bhau’s man has the red diary. Catch him!' },
      { k: 'agree', key: 'vicky_deal', dialogue: 'vicky_choice', argue: 'vicky_argue', text: 'Kadam needs an answer about Vicky. Decide with {partner}.' },
    ],
    reward: { flags: { bhau_down: true, act4_done: true }, mood: 10 },
    outro: 'End of Act 4. Bhau is in a lock-up, Rane’s orders are in a red diary, and the first rain of the season is hitting the windscreen of Kadam’s jeep.',
  },
];

/** Where existing cast members stand for these chapters. */
const npcPlacements: { id: string; where: NpcDef['where'][number] }[] = [
  { id: 'meera', where: { place: 'meera_cafe', quest: 'a4_double_agent', action: 'sit_table' } },
  { id: 'lucky', where: { place: 'bse', quest: 'a4_chase', action: 'look_around' } },
  { id: 'chotu', where: { place: 'chotu_spot', quest: 'a4_missing', action: 'look_around' } },
  { id: 'kadam', where: { place: 'police_station', quest: 'a4_missing', action: 'phone_talk' } },
  { id: 'nandini', where: { place: 'court', quest: 'a4_black_file', action: 'phone_talk' } },
  { id: 'fatima', where: { place: 'fatima_stall', quest: 'a4_breath', action: 'work' } },
  { id: 'kadam', where: { place: 'police_station', quest: 'a4_sting', action: 'listen' } },
  { id: 'bhau', where: { place: 'bhau_office', quest: 'a4_sting', action: 'talk' } },
];

function register() {
  if (QUEST_BY_ID.a4_double_agent) return;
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
