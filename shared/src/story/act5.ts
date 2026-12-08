import './act4b.ts'; // Act 5 follows the second half of Act 4
import { DIALOGUES } from './dialogues.ts';
import { NPCS, NPC_BY_ID } from './npcs.ts';
import { QUESTS, QUEST_BY_ID } from './quests.ts';
import { registerScenes, type SceneDef } from './scenes.ts';
import { registerTexts, type TextScript } from './texts.ts';
import type { DialogueDef, NpcDef, QuestDef } from './types.ts';

/**
 * Act 5, "The Last Monsoon" (STORY.md ch. 44–47), and the Epilogue, "Sapno Ka Sheher" (ch. 48–49).
 *
 * The rains arrive and the city goes blind; Thomas Joseph is found alive at Mount Mary; Vicky comes
 * back (out on his deal, or behind the Arthur Road mesh); each of you is handed half of what is left
 * to know; and on the terrace where it started the two of you choose what Project Raat becomes.
 *
 * Endings (quest `a5_final` branches; the first that holds wins, so the hidden ones come first):
 *   hidden  a5_end_apart     trust between you below 30, whatever you chose: "Two Monsoons"
 *   hidden  a5_end_city      The Truth + you saved Vora + Meera was forgiven: "The City Testifies"
 *   hidden  a5_end_raja      The Underworld + you saved Salim + you forgave Vicky: "Raja of the Docks"
 *   A       a5_end_ordinary  The Ordinary Life
 *   B       a5_end_empire    The Business Empire
 *   C       a5_end_underworld The Underworld
 *   D       a5_end_truth     The Truth
 *   E       a5_end_together  Together, Always
 * Each sets flag `finale` to its id and `act5_done`. The epilogue opens after any of them, and its
 * last chapter sets `story_done` (the client rolls the credits once).
 *
 * Flag `storm` is on from Flood City until an ending: the weather is a monsoon storm while it is set.
 * Starts from `act4_done` (quest a4_sting). Registered on import.
 */

const npcs: NpcDef[] = [
  {
    // Anna's uncle: five years as the caretaker of a church guest house in Bandra, under his mother's name.
    id: 'thomas', name: 'Thomas Joseph', avatar: 'm_worker', title: 'Journalist, in hiding',
    where: [{ place: 'mount_mary', flag: 'thomas_found', notFlag: 'act5_done', hours: [8, 20], action: 'idle2' }],
  },
];

const dialogues: DialogueDef[] = [
  // ------------------------------------------------------------------ 44 Flood City
  {
    id: 'flood_sunil',
    lines: [
      { s: 'narrator', t: 'Knee-deep water in the lane, and rising. The streetlights went at seven. Somebody upstairs is singing to keep a baby calm.' },
      { s: 'sunil', t: 'Two men came at six. Not police. They asked which room was the terrace room. I said there is no terrace, the building is flat. They laughed.', anim: 'talk' },
      { s: 'sunil', t: 'Kaka would have chased them with the broom. I just stood there holding a candle.', anim: 'listen' },
      { s: 'me', t: 'You did right, Sunil. Go inside. Lock the gate.' },
      { s: 'narrator', t: 'The tin is in your bag. Forty pages that every faction in the city wants, in a building with no lights.' },
      {
        s: 'narrator', t: 'Where do the pages sleep tonight?',
        choices: [
          { t: 'Back under the water tank. Nobody looks in the same place twice.', set: { tin_place: 'tank' } },
          { t: 'With us. Whoever wants them comes through both of us.', set: { tin_place: 'carry' }, trust: 2 },
          { t: 'Through the flood to Nandini’s office safe, tonight.', set: { tin_place: 'nandini' } },
        ],
      },
      { s: 'sunil', t: 'One more thing. The black car. It has gone round the block four times. Same car, no number plate.', anim: 'talk', end: true },
    ],
  },
  {
    id: 'kadam_flood',
    lines: [
      { s: 'narrator', t: 'The police station is running on a generator and a lot of shouting. A wireless set says the same thing every minute: Hindmata, Parel, Sion, all under water.' },
      { s: 'kadam', t: 'Rane walked out on bail at four. His lawyer had the order signed before the diary was even logged.', anim: 'talk_angry' },
      { s: 'kadam', t: 'And now everybody is moving. Bhau’s boys have no Bhau. The docks smell blood. Mehta is flying people in from Delhi. All of them want what you have, and the city cannot see.', anim: 'talk' },
      { s: 'me', t: 'Then what do we do?' },
      { s: 'kadam', t: 'Three days of red alert. Do not be predictable. And find the man who wrote those pages before Rane does, because Rane is looking.', anim: 'listen' },
      { s: 'kadam', t: 'Thomas Joseph is alive. A dock informant saw him buy medicine in Bandra two weeks ago. That is all I have. It is more than I had for five years.', anim: 'talk', end: true },
    ],
  },
  // ------------------------------------------------------------------ 45 Thomas
  {
    id: 'pinto_padmini',
    lines: [
      { s: 'pinto', t: 'Arre, the hero! You look like you swam here. Sit, sit, not on that, that is a carburettor.', anim: 'laugh' },
      { s: 'me', t: 'Pinto, an older man. Fifties. Bandra side. Keeps to himself, pays cash.' },
      { s: 'pinto', t: 'Half my customers. ...Wait. A Premier Padmini, 1989, black and yellow, but it has not been a taxi for years. Brings it every month for nothing. Pays cash and stays to watch me work.', anim: 'talk' },
      { s: 'pinto', t: 'A church parking sticker on the windscreen. Mount Mary. And he always asks about the news, but he never buys a paper. Like a man who used to write them.', anim: 'talk' },
      { s: 'pinto', t: 'Take my raincoat. And go slowly on the hill. The water runs down it like a river this week.', anim: 'listen', end: true },
    ],
  },
  {
    id: 'thomas_meet',
    lines: [
      { s: 'narrator', t: 'A guest-house kitchen behind the basilica. A pressure cooker, a stack of newspapers tied with string, and a man who looks at Anna as if she might disappear.' },
      { s: 'thomas', t: 'Annakutty. You were nine. You drew an elephant on the back of every letter your father sent me. I kept all of them.', anim: 'talk' },
      { s: 'me', t: 'Five years, Uncle. Papa thinks you are dead. Papa almost wanted you to be dead, it would have been easier.', only: 'anna' },
      { s: 'partner', t: 'Five years, Uncle. Papa thinks you are dead.', only: 'sarang' },
      { s: 'thomas', t: 'They told me what they would do to Joseph’s family if I wrote one more line. So I stopped writing and I became nobody. It is the only story I ever finished.', anim: 'listen' },
      { s: 'thomas', t: 'And then I read in the paper that a delivery boy from Dadar was in Arthur Road for a bag from Byculla, and I knew my pages had come up out of the ground.', anim: 'talk' },
      { s: 'narrator', t: 'He turns to Sarang.' },
      { s: 'thomas', t: 'Ramu Ramesh hid them for me in 2019. He never asked what they were. He fed me for a month and did not ask my name. Tell me how he died.', anim: 'listen' },
      { s: 'me', t: 'In his sleep, in his own chair. He left me his scooter and a letter with your room number.', only: 'sarang' },
      { s: 'partner', t: 'In his sleep, in his own chair. He left Sarang his scooter and a letter with your room number.', only: 'anna' },
      { s: 'thomas', t: 'Then he was braver than me to the end. ...Call your father, Anna. Tell him I am sorry, and tell him I am alive, in that order.', anim: 'talk' },
      {
        s: 'narrator', t: 'Thomas holds out his hand for the forty pages.',
        choices: [
          { t: 'Give him the pages. They were always his.', set: { thomas_pages: 'given' } },
          { t: '"We keep them, Uncle. You have carried them long enough."', set: { thomas_pages: 'kept' }, trust: 1 },
        ],
      },
      { s: 'thomas', t: 'Whichever. They are only the beginning. The rest of Project Raat is not on paper any more. Come back in a day. I need to think like a journalist again.', anim: 'talk', end: true },
    ],
  },
  // ------------------------------------------------------------------ 46 Vicky Returns
  {
    id: 'vicky_out_talk',
    lines: [
      { s: 'narrator', t: 'The market is shut, shutters down against the rain. Vicky is under a plastic sheet with a sports bag, the same jacket he wore on the 8:14 fast.' },
      { s: 'vicky', t: 'Six hours in the witness box. Rane’s lawyer looked at me the way a butcher looks at a goat. I told them everything. The nine boxes. Who paid. Who signed.', anim: 'talk' },
      { s: 'vicky', t: 'I am not saying sorry. Sorry is cheap, and you would be right to throw it back. I am saying I need to be out of Mumbai before the trains run again, and I have nobody else to say it to.', anim: 'listen' },
      { s: 'vicky', t: 'Take this. A locker key. Rane keeps his copy of everything at the Crime Branch, but he keeps his insurance at the docks. Locker 31. I carried the bag there myself.', anim: 'talk' },
      { s: 'narrator', t: 'The key is warm from his pocket. You remember the first time he handed you something: a vada pav, on a train, as if you had always been friends.' },
      { s: 'me', t: 'Why give it to us?', end: true },
    ],
  },
  {
    id: 'vicky_in_talk',
    lines: [
      { s: 'narrator', t: 'The visiting room at Arthur Road. The same mesh. This time the person on the other side of it is Vicky.' },
      { s: 'vicky', t: 'Look at that. You came. Did you bring a vada pav? No? Then it is not a real visit.', anim: 'laugh' },
      { s: 'vicky', t: 'They put me on Rane’s floor. Every night a constable tells me what happens to men who talk. I am not talking. But I am also not stupid.', anim: 'talk' },
      { s: 'vicky', t: 'Rane keeps his insurance at the docks. Locker 31. I carried the bag there myself. Nobody asked me, so I never told. Now I am telling you, so you know I am not only the thing I did.', anim: 'listen' },
      { s: 'narrator', t: 'He puts his palm flat on the mesh, the way Sarang once did from the other side.' },
      { s: 'me', t: 'What do you want for it?', end: true },
    ],
  },
  {
    id: 'vicky_end',
    lines: [
      { s: 'narrator', t: 'He does not answer. He is waiting to hear what the two of you think he is.' },
      {
        s: 'narrator', t: 'Forgiveness, or justice?',
        choices: [
          { t: 'Forgive him. A second chance, and a ticket out (or a word for his parole).', set: { vicky_end: 'forgive' } },
          { t: 'Justice. He keeps what he earned, and we keep our distance.', set: { vicky_end: 'justice' } },
        ],
      },
    ],
  },
  {
    id: 'vicky_end_argue',
    lines: [
      { s: 'partner', t: 'I cannot do this halfway. Either he is still our friend or he is not.' },
      { s: 'me', t: 'Then look at him and decide with me. Once.', end: true },
    ],
  },
  // ------------------------------------------------------------------ 47 The Final Decision
  {
    id: 'kadam_half', phone: true,
    lines: [
      { s: 'kadam', t: 'Listen and do not say anything. Rane is selling Project Raat. Not the paper, the drive: every signature, scanned, sorted. Day after tomorrow, at the docks, to Corporator Shinde’s people.', anim: 'talk' },
      { s: 'kadam', t: 'If you give me the forty pages officially, with Thomas Joseph’s statement, Crime Branch HQ cannot bury it. I arrest Rane at the sale. You two get protection, new papers if you want them, and a quiet life.', anim: 'talk' },
      { s: 'kadam', t: 'That is the honest offer. You should know there is another one. Mehta’s office has been calling the station asking for your number. They want to buy, not kill. That is new.', anim: 'listen' },
      { s: 'me', t: 'And if we say no to both of you?' },
      { s: 'kadam', t: 'Then you are the third person at that dock with something to sell, and I cannot protect a seller. Talk to Anna. Then call me.', anim: 'talk', end: true },
    ],
  },
  {
    id: 'thomas_half',
    lines: [
      { s: 'thomas', t: 'I have been up all night with the forty pages and the locker key. Sit. This is the part nobody else can tell you.', anim: 'talk' },
      { s: 'thomas', t: 'Rane’s drive has one weakness: it is a copy of my method. The page numbers on my forty match the index on the drive. With these, anybody can prove every signature on it is real. Without these, a good lawyer calls it a forgery.', anim: 'talk' },
      { s: 'thomas', t: 'So whoever holds my forty pages decides what the drive is. Evidence. A business. A weapon. Or nothing at all, if the pages burn.', anim: 'listen' },
      { s: 'me', t: 'What would you do?' },
      { s: 'thomas', t: 'At your age? Print it on the front page and stand under it. At my age, I have learned that the people beside you pay for your front pages. Do not ask me. Ask him.', anim: 'talk', end: true },
    ],
  },
  {
    id: 'ally_final', phone: true,
    lines: [
      { s: 'vora', t: 'Dharamdas Vora. My daughter tells me there is a sale at the docks. When it is over, whatever you choose, my diary goes to the court. Every name, since 1994. I would rather go to jail with a clean conscience than die with a dirty one.', when: { flagIs: ['gala_saved', 'vora'] } },
      { s: 'salim', t: 'Salim. The sale is at my docks, so it is my business. Rane thinks he is buying a city. If you two want it more than he does, my boys stand where you tell them. If not, stay home that night.', when: { flagIs: ['gala_saved', 'salim'] } },
      { s: 'me', t: 'Why would you do that?' },
      { s: 'vora', t: 'Because I owe two strangers my life, and I have run out of other ways to pay.', when: { flagIs: ['gala_saved', 'vora'] } },
      { s: 'salim', t: 'Because a man who owes you is the only kind you can trust.', when: { flagIs: ['gala_saved', 'salim'] } },
      { s: 'narrator', t: 'The line goes dead. The rain has not stopped for three days.', end: true },
    ],
  },
  {
    id: 'final_talk',
    lines: [
      { s: 'narrator', t: 'The terrace. The same water tank. The rain has turned the whole roof into a shallow lake, and Dadar below has no lights at all except the station.' },
      { s: 'me', t: 'Kadam called. Rane sells the drive day after tomorrow, at the docks, to Shinde. If we give Kadam the pages officially, he arrests Rane there and we get protection. A quiet life.', only: 'sarang' },
      { s: 'me', t: 'And Mehta wants to buy us. Not threaten. Buy. That is how scared they are.', only: 'sarang' },
      { s: 'partner', t: 'Kadam called. Rane sells the drive day after tomorrow, at the docks, to Shinde. If we give Kadam the pages officially, he arrests Rane there and we get protection.', only: 'anna' },
      { s: 'partner', t: 'And Mehta wants to buy us. Not threaten. Buy.', only: 'anna' },
      { s: 'me', t: 'Uncle Thomas says the forty pages are the key. With them, every signature on Rane’s drive is real. Without them, it is a forgery. Whoever holds them decides what Project Raat becomes.', only: 'anna' },
      { s: 'partner', t: 'Thomas says the forty pages are the key. With them, every signature on Rane’s drive is real. Without them, it is a forgery.', only: 'sarang' },
      { s: 'me', t: 'Vora’s diary goes to court whatever we do.', only: 'anna', when: { flagIs: ['gala_saved', 'vora'] } },
      { s: 'me', t: 'And Salim says his boys will stand wherever we tell them.', only: 'anna', when: { flagIs: ['gala_saved', 'salim'] } },
      { s: 'partner', t: 'Vora called. His diary goes to court whatever we do.', only: 'sarang', when: { flagIs: ['gala_saved', 'vora'] } },
      { s: 'partner', t: 'Salim called. His boys will stand wherever we tell them.', only: 'sarang', when: { flagIs: ['gala_saved', 'salim'] } },
      { s: 'narrator', t: 'For a while neither of you says anything. The rain does the talking.' },
      { s: 'partner', t: 'We came here with one bag each. Whatever we pick, we pick it the way we said. Together.', end: true },
    ],
  },
  {
    id: 'final_choice',
    lines: [
      { s: 'narrator', t: 'Forty pages, a locker key, and the whole city waiting under the rain. What does Project Raat become?' },
      {
        s: 'narrator', t: 'Choose. Your partner is choosing too.',
        choices: [
          { t: 'A — The Ordinary Life. Give it all to Kadam. Rane in handcuffs, and a quiet life after.', set: { ending: 'ordinary' } },
          { t: 'B — The Business Empire. Sell Mehta silence, at the price of his company.', set: { ending: 'empire' } },
          { t: 'C — The Underworld. Take the drive at the docks, and every signature on it works for us.', set: { ending: 'underworld' } },
          { t: 'D — The Truth. Thomas, Nandini, a printing press, and every name in public.', set: { ending: 'truth' } },
          { t: 'E — Together, Always. Burn the pages. The drive becomes a forgery. Then leave.', set: { ending: 'together' } },
        ],
      },
    ],
  },
  {
    id: 'final_argue',
    lines: [
      { s: 'narrator', t: 'You said different things at the same moment, and the rain was loud enough that for a second you both pretended not to hear.' },
      { s: 'partner', t: 'No. Not this one. We are not doing this one apart. Tell me why, and then we choose again.' },
      { s: 'me', t: 'All right. From the beginning. Slowly.', end: true },
    ],
  },
  // ------------------------------------------------------------------ the endings
  {
    id: 'end_ordinary_kadam',
    lines: [
      { s: 'kadam', t: 'Rane was holding the drive when we came through the gate. He tried to throw it in the harbour. Constable More can swim. Who knew.', anim: 'laugh' },
      { s: 'kadam', t: 'He will say it is forged. Then Thomas Joseph will stand in the box with forty pages in his own handwriting, and nobody will believe Rane again.', anim: 'talk' },
      { s: 'kadam', t: 'The Crime Branch pays informants. It is a small, stupid amount. I put your names on the form anyway. Go home. Be boring. That is an order.', anim: 'listen', end: true },
    ],
  },
  {
    id: 'end_apart_talk',
    lines: [
      { s: 'narrator', t: 'You did what you chose to do, and it worked. But somewhere between the bag and the drive you stopped telling each other things. You both know when.' },
      { s: 'partner', t: 'I am proud of what we did. I am not proud of how we were while we did it.' },
      { s: 'me', t: 'So what now?' },
      { s: 'partner', t: 'Now I need some time to be just me in this city. Not half of something. Is that all right?' },
      {
        s: 'narrator', t: 'The sea is very loud tonight.',
        choices: [
          { t: '"Take it. I will still be here."', set: { apart: 'wait' } },
          { t: '"Then we both do. And we see who we are after."', set: { apart: 'both' } },
        ],
      },
      { s: 'narrator', t: 'Two people walk away along Marine Drive in opposite directions, and both of them look back once.', end: true },
    ],
  },
  {
    id: 'end_truth_papa', phone: true,
    lines: [
      { s: 'joseph', t: 'It is on every channel. Your face, your uncle’s face. Mummy has not sat down since six o’clock.', anim: 'talk' },
      { s: 'joseph', t: 'Thomas called me. Thirty seconds. He said, "Joseph, she is braver than both of us." Then he cried and I cried and we spent the rest of the call saying nothing very expensively.', anim: 'talk' },
      { s: 'me', t: 'Are you angry, Papa?', only: 'anna' },
      { s: 'me', t: 'Is she all right? Is everyone at home all right?', only: 'sarang' },
      { s: 'joseph', t: 'Three months, I gave her. She took Mumbai instead. Come home for Christmas, both of you. Bring nothing. Just come.', end: true },
    ],
  },
  // ------------------------------------------------------------------ Epilogue
  {
    id: 'chotu_speech',
    lines: [
      { s: 'narrator', t: 'Kohinoor Hall, Dadar. Four hundred plastic chairs, a microphone that whistles, and a boy in a school uniform that still has the shop creases in it.' },
      { s: 'chotu', t: 'Good morning respected principal, teachers, parents and Fatima Aunty. My name is Imran Shaikh. On platform one, everybody calls me Chotu.', anim: 'talk' },
      { s: 'chotu', t: 'I want to say thank you to the two people who bought my books when I was still selling chai. They are sitting in the third row and they are trying not to cry.', anim: 'talk', when: { flag: 'chotu_books' } },
      { s: 'chotu', t: 'I want to say thank you to two people from my station who always paid for their chai, even when I forgot to ask. That is how I knew they were good.', anim: 'talk', when: { notFlag: 'chotu_books' } },
      { s: 'chotu', t: 'My essay is called "My City". In my city, a man who fixes scooters taught me engines, a lady who makes kheema taught me to count, and a policeman taught me that if you write down a number plate, you can change everything.', anim: 'talk' },
      { s: 'chotu', t: 'I wanted to say my city is the best city. But my teacher said an essay must be true. So: my city is the city where people come with nothing, and somebody gives them a room.', anim: 'talk' },
      { s: 'narrator', t: 'Fatima Aunty is crying so loudly that the principal stops to wait for her.' },
      { s: 'narrator', t: 'At the back of the hall, a familiar figure in a cheap new shirt slips out before the clapping ends. Vicky came after all.', when: { flagIs: ['vicky_end', 'forgive'] } },
      { s: 'chotu', t: 'When I grow up I will be a journalist, like Thomas uncle. Or an inspector, like Kadam sir. Or a mechanic. I will decide in eighth standard. Thank you.', anim: 'cheer', end: true },
    ],
  },
  {
    id: 'sapno_talk',
    lines: [
      { s: 'narrator', t: 'Marine Drive at sunset. The Queen’s Necklace lighting up one bulb at a time. The rain has finally stopped.' },
      { s: 'partner', t: 'I kept walking past this spot for a year, telling myself I was just taking the long way home.', when: { flagIs: ['finale', 'apart'] } },
      { s: 'me', t: 'So did I.', when: { flagIs: ['finale', 'apart'] } },
      { s: 'partner', t: 'We came back. I did not think we would. I thought we would buy a little house somewhere with a well and forget the name of this city.', when: { flagIs: ['finale', 'together'] } },
      { s: 'partner', t: 'Do you remember the first day? You at Dadar with five hundred rupees, me at CSMT with one suitcase and Papa’s three months.' },
      { s: 'me', t: 'I remember Kaka saying there were two rooms left, on the same floor. I remember thinking, what bad luck.' },
      { s: 'partner', t: 'And now?' },
      {
        s: 'narrator', t: 'The city is very big tonight, and for once it does not feel like it is chasing you.',
        choices: [
          { t: '"Now I think it was the best luck anybody ever had in this city."', set: { epilogue: 'luck' } },
          { t: '"Now we go home. Whichever one is ours this year."', set: { epilogue: 'home' } },
          { t: '"Now we get a dog. I have been waiting ninety days to say that."', set: { epilogue: 'dog' } },
        ],
      },
      { s: 'narrator', t: 'Sapno ka sheher. A city of dreams, built from ordinary people who refused to give up on each other. Yours keeps going.', end: true },
    ],
  },
];

// Cameras for open streets: the game turns each scene towards the most open view, so shots stay within
// about 9 m of the place and actors stand near its centre.
const scenes: SceneDef[] = [
  {
    id: 'sc_flood', place: 'chawl_gate', radius: 18,
    vehicles: [{ kind: 'police', at: [-7, 4.5], yaw: 1.57 }, { kind: 'sedan', at: [6, 4.8], yaw: -1.57, color: 0x111114 }],
    shots: [
      { dur: 5, cam: { from: [8, 3, 9], to: [6, 2.4, 7] }, look: [0, 0.8, 0], actors: [
        { id: 'sunil', avatar: 'm_casual2', at: [0.8, 0.6], yaw: 3.2, anim: 'waiting' },
        { id: 'n1', avatar: 'f_salwar', at: [-2.6, 1.4], yaw: 2.4, anim: 'look_around' },
      ], line: { name: '', t: 'The Last Monsoon. Three days of red alert. The power went at seven, and the lane in front of Shanti Niwas is a river.' } },
      { dur: 5, cam: { from: [-4, 1.7, 7.5] }, look: [-7, 1.2, 4.5], actors: [
        { id: 'pc', avatar: 'm_police', at: [-5.2, 3.2], yaw: 0.4, anim: 'look_around' },
      ], line: { name: '', t: 'A police checkpoint at the corner, checking every car going towards the station. Nobody is sure whose side the checkpoint is on.' } },
      { dur: 5, cam: { from: [3, 1.5, 7] }, look: [6, 1, 4.8], line: { name: '', t: 'A black car with no number plate goes past slowly, for the fourth time.' } },
    ],
  },
  {
    id: 'sc_thomas', place: 'mount_mary', radius: 24,
    shots: [
      { dur: 6, cam: { from: [7, 4, 9], to: [5, 3, 7] }, look: [0, 1.6, 0], actors: [
        { id: 'thomas', avatar: 'm_worker', at: [0, 0], yaw: 3.1, anim: 'waiting' },
      ], line: { name: '', t: 'Mount Mary, Bandra. Candles behind glass, the rain hissing on them. A caretaker is sweeping water off the steps that nobody will climb tonight.' } },
      { dur: 5, cam: { from: [1.6, 1.6, 2.6] }, look: [0, 1.6, 0], actors: [
        { id: 'thomas', avatar: 'm_worker', at: [0, 0], yaw: 2.6, anim: 'listen' },
      ], line: { name: '', t: 'He stops sweeping. He has his brother’s eyes, and Anna’s.' } },
      { dur: 5, cam: { from: [-2.2, 1.7, 2.4] }, look: [0, 1.5, 0], actors: [
        { id: 'thomas', avatar: 'm_worker', at: [0, 0], yaw: 2.6, anim: 'talk' },
      ], line: { name: 'The caretaker', t: '"You have to come inside. Quickly. In this city, the walls on the hill have ears too."' } },
    ],
  },
  {
    id: 'sc_last_night', place: 'terrace', radius: 14,
    shots: [
      { dur: 6, cam: { from: [6, 4, 6], to: [4, 3.2, 4.5] }, look: [0, 1, 0], line: { name: '', t: 'The terrace of Shanti Niwas. Where Kaka hung his washing, where you found the tin, where two families once ate on mats.' } },
      { dur: 5, cam: { from: [-5, 2.2, 3], to: [-4, 2, 2] }, look: [0, 1.4, -1], line: { name: '', t: 'Tomorrow somebody gets Project Raat. Tonight, it is still in a biscuit tin on a wet floor between two people.' } },
    ],
  },
  {
    id: 'sc_end_ordinary', place: 'court', radius: 22,
    vehicles: [{ kind: 'police', at: [-6, 4.4], yaw: 1.57 }],
    shots: [
      { dur: 6, cam: { from: [8, 3, 9], to: [6, 2.4, 7] }, look: [0, 1.4, 0], actors: [
        { id: 'rane', avatar: 'm_office1', at: [-2, 2], yaw: 1.4, anim: 'talk_angry' },
        { id: 'kadam', avatar: 'm_police', at: [-0.6, 1.4], yaw: 4.6, anim: 'talk' },
        { id: 'pc', avatar: 'm_police', at: [-3.2, 2.6], yaw: 1.2, anim: 'look_around' },
      ], line: { name: '', t: 'Two days later. ACP Vinod Rane comes up the court steps in handcuffs, explaining to the cameras that it is all a forgery.' } },
      { dur: 5, cam: { from: [2, 1.6, 4] }, look: [-1, 1.5, 1.6], line: { name: 'Inspector Kadam', t: '"Explain it to the judge, sir. She has been waiting for you since 2019."' } },
      { dur: 6, cam: { from: [4, 5, 10], to: [6, 9, 16] }, look: [0, 1, 0], line: { name: '', t: 'The Ordinary Life. A new job, a flat with a balcony, Sunday lunch at Fatima’s, and nobody following you home.' } },
    ],
  },
  {
    id: 'sc_end_empire', place: 'rohan_office', radius: 22,
    shots: [
      { dur: 6, cam: { from: [7, 3, 8], to: [5, 2.4, 6] }, look: [0, 1.5, 0], actors: [
        { id: 'rohan', avatar: 'm_office2', at: [0.6, 0], yaw: 3.6, anim: 'shrug' },
      ], line: { name: '', t: 'Mehta Ventures, Bandra. Rohan signs the last page of the transfer without reading it. He has read it eleven times already.' } },
      { dur: 5, cam: { from: [1.8, 1.6, 2.8] }, look: [0.6, 1.6, 0], line: { name: 'Rohan Mehta', t: '"The company, the land bank, the investors. And in exchange, the forty pages never meet a judge. You are better at this than I was."' } },
      { dur: 6, cam: { from: [4, 6, 10], to: [6, 10, 16] }, look: [0, 2, 0], line: { name: '', t: 'The Business Empire. Your names on the glass door. Shinde returns your calls in the first ring. Rane retires early, to Lonavala. Nobody in Bandra asks where the money came from.' } },
    ],
  },
  {
    id: 'sc_end_underworld', place: 'docks_godown', radius: 40, face: 'docks_pickup',
    shots: [
      { dur: 6, cam: { from: [4, 3.4, 9], to: [3, 2.6, 6.5] }, look: [0, 1.4, -4], actors: [
        { id: 'b1', avatar: 'm_hoodie', at: [-2.4, -2], yaw: 0.3, anim: 'waiting' },
        { id: 'b2', avatar: 'm_casual4', at: [2.6, -2.4], yaw: -0.3, anim: 'look_around' },
      ], line: { name: '', t: 'Godown 7. Rane came to sell a city. He left in the back of his own car with no drive, no buyer and no friends.' } },
      { dur: 5, cam: { from: [-3, 1.8, 2.5] }, look: [2, 1.4, -6], line: { name: '', t: 'Every signature on that drive belongs to you now. Clerks, corporators, officers. You do not bribe anybody. You only ask.' } },
      { dur: 6, cam: { from: [6, 7, 12], to: [8, 11, 18] }, look: [0, 1, -4], line: { name: '', t: 'The Underworld. Mumbai’s underground is yours, and so are its enemies. Somewhere across the city, a policeman pins your photograph to a board.' } },
    ],
  },
  {
    id: 'sc_end_truth', place: 'court', radius: 22,
    shots: [
      { dur: 6, cam: { from: [8, 3, 9], to: [6, 2.4, 7] }, look: [0, 1.5, 0], actors: [
        { id: 'thomas', avatar: 'm_worker', at: [0, 0.4], yaw: 3.1, anim: 'talk' },
        { id: 'nandini', avatar: 'f_cardigan', at: [-1.2, 0.8], yaw: 3, anim: 'listen' },
        { id: 'p1', avatar: 'f_office1', at: [-1, 3.4], yaw: 0.2, anim: 'phone_text' },
        { id: 'p2', avatar: 'm_casual2', at: [0.6, 3.6], yaw: -0.1, anim: 'phone_talk' },
        { id: 'p3', avatar: 'f_casual3', at: [2, 3.2], yaw: -0.4, anim: 'listen' },
      ], line: { name: '', t: 'The court steps. Every channel in the country. A man who has been dead for five years reads out three hundred names.' } },
      { dur: 5, cam: { from: [1.4, 1.6, 2.6] }, look: [0, 1.6, 0.4], line: { name: 'Thomas Joseph', t: '"These are the people who signed away your city while you slept. My niece and her husband found them. I only wrote it down."' } },
      { dur: 6, cam: { from: [4, 6, 11], to: [6, 10, 17] }, look: [0, 1, 0], line: { name: '', t: 'The Truth. Rane, Shinde and Rohan Mehta are named before lunch. It costs you: threats, lawyers, a year of looking over your shoulder. You never once regret it.' } },
    ],
  },
  {
    id: 'sc_end_together', place: 'terrace', radius: 14,
    shots: [
      { dur: 6, cam: { from: [4, 2.6, 4], to: [3, 2.2, 3] }, look: [0, 0.4, 0], line: { name: '', t: 'A steel bucket, a box of matches that takes four tries in the damp, and forty pages written by a brave man in 2019.' } },
      { dur: 5, cam: { from: [-3, 1.4, 2] }, look: [0, 0.5, 0], line: { name: '', t: 'Without the pages, Rane’s drive is a very expensive forgery. The sale at the docks falls apart in an hour. Nobody can prove anything. Nobody can use anything.' } },
      { dur: 6, cam: { from: [5, 6, 9], to: [7, 10, 14] }, look: [0, 1, 0], line: { name: '', t: 'Together, Always. Two tickets on the Konkan Kanya, a house near the sea with a well, and a promise that you will come back for Chotu’s annual day.' } },
    ],
  },
  {
    id: 'sc_end_apart', place: 'marine_drive', radius: 24,
    shots: [
      { dur: 6, cam: { from: [7, 3, 8], to: [5, 2.5, 6] }, look: [0, 1, 0], line: { name: '', t: 'Marine Drive, after the storm. The case is over. Everybody calls you heroes. It does not feel like it.' } },
      { dur: 6, cam: { from: [-6, 4, 7], to: [-8, 6, 11] }, look: [0, 1, 0], line: { name: '', t: 'Two Monsoons. A hidden ending: you won the fight for the city and lost the habit of each other. Trust between you was below 30 when it mattered.' } },
    ],
  },
  {
    id: 'sc_end_city', place: 'court', radius: 22,
    shots: [
      { dur: 6, cam: { from: [8, 3, 9], to: [6, 2.4, 7] }, look: [0, 1.5, 0], actors: [
        { id: 'vora', avatar: 'm_kurta', at: [-1, 0.4], yaw: 3, anim: 'talk' },
        { id: 'meera', avatar: 'f_office2', at: [1.2, 0.6], yaw: 3.3, anim: 'listen' },
        { id: 'thomas', avatar: 'm_worker', at: [0.1, -0.6], yaw: 3.1, anim: 'listen' },
        { id: 'nandini', avatar: 'f_cardigan', at: [-2.4, 0.2], yaw: 2.8, anim: 'phone_talk' },
      ], line: { name: '', t: 'They come up the court steps one after another. An old mill owner with a diary from 1994. An art director with three years of Rohan Mehta’s emails. A journalist back from the dead.' } },
      { dur: 5, cam: { from: [1.8, 1.6, 3] }, look: [-1, 1.6, 0.4], line: { name: 'Seth Vora', t: '"Two strangers pulled me to the floor. The least I can do is stand up."' } },
      { dur: 6, cam: { from: [4, 7, 12], to: [6, 12, 19] }, look: [0, 1, 0], line: { name: '', t: 'The City Testifies. A hidden ending: everyone you saved came back to stand beside you. Project Raat ends not with one witness but with forty.' } },
    ],
  },
  {
    id: 'sc_end_raja', place: 'docks_godown', radius: 40, face: 'docks_pickup',
    shots: [
      { dur: 6, cam: { from: [4, 3.4, 9], to: [3, 2.6, 6.5] }, look: [0, 1.4, -4], actors: [
        { id: 'salim', avatar: 'm_casual4', at: [-1.2, -1.6], yaw: 0.2, anim: 'talk' },
        { id: 'vicky', avatar: 'm_casual3', at: [1.4, -1.2], yaw: -0.3, anim: 'waiting' },
        { id: 'munna', avatar: 'm_hoodie', at: [3.4, -3], yaw: -0.6, anim: 'look_around' },
      ], line: { name: '', t: 'Godown 7. Salim Qureshi puts a set of keys on an oil drum and steps back from them, the way a man steps back from a fire.' } },
      { dur: 5, cam: { from: [-2.6, 1.7, 1.8] }, look: [-1.2, 1.6, -1.6], line: { name: 'Salim Qureshi', t: '"I paid what I owed. Now it is yours: the docks, the drive, the boys. Vicky knows where everything is. Munna makes good tea."' } },
      { dur: 6, cam: { from: [6, 7, 12], to: [8, 12, 19] }, look: [0, 1, -4], line: { name: '', t: 'Raja of the Docks. A hidden ending: the man you saved and the friend you forgave hand you the harbour. You own the night now. The night never sleeps.' } },
    ],
  },
  {
    id: 'sc_annual_day', place: 'sangeet_hall', radius: 24,
    shots: [
      { dur: 6, cam: { from: [7, 3, 8], to: [5, 2.4, 6] }, look: [0, 1.2, 0], actors: [
        { id: 'chotu', avatar: 'chotu', at: [0, 0], yaw: 3.1, anim: 'waiting' },
        { id: 'fatima', avatar: 'f_salwar', at: [-2.2, 1.6], yaw: 2.6, anim: 'cheer' },
        { id: 'kid', avatar: 'kid_girl', at: [1.6, 0.8], yaw: 3.4, anim: 'wave' },
      ], line: { name: '', t: 'Epilogue: Sapno Ka Sheher. Months later. Chotu’s school annual day, and he has the closing speech.' } },
    ],
  },
  {
    id: 'sc_sapno', place: 'marine_drive', radius: 24,
    shots: [
      { dur: 7, cam: { from: [6, 2.4, 7], to: [3, 3.5, 10] }, look: [0, 1.2, -6], line: { name: '', t: 'The rain has stopped. The sea is calm for the first time in weeks, and the whole city is out walking.' } },
    ],
  },
];

const texts: TextScript[] = [
  {
    id: 'tx_flood', from: 'kadam', name: 'Inspector Kadam',
    lines: ['Red alert, three days. Western and Central lines stopped.', 'Rane got bail an hour ago. Everybody who wants that tin knows the city is blind tonight. Get home, both of you, and do not open the gate for anybody.'],
    replies: [{ t: 'On our way home now.', set: { flood_reply: 'home' } }, { t: 'How did he get bail?', set: { flood_reply: 'how' } }],
    timeout: 40, timeoutFlag: 'flood_silent',
  },
  {
    id: 'tx_thomas', from: 'unknown', name: 'Unknown number',
    lines: ['Annakutty.', 'Do you still draw elephants on letters? Your father used to send me one every month.', 'Do not call this number. Mount Mary, after the evening Mass. Come with the boy from Room 4.'],
    replies: [{ t: 'Uncle? Is it really you?', set: { thomas_reply: 'uncle' } }, { t: 'If this is a trap, we are bringing the police.', set: { thomas_reply: 'police' } }],
    timeout: 60, timeoutFlag: 'thomas_silent',
  },
  {
    id: 'tx_rohan_offer', from: 'rohan', name: 'Rohan Mehta',
    lines: ['Sarang. I think we started badly.', 'Whatever Rane is selling at the docks, you two are holding the receipt. Name a price. A real one: a company, not an envelope.'],
    replies: [{ t: 'We will think about it.', set: { rohan_reply: 'think' } }, { t: 'You sent a car for her. We remember.', set: { rohan_reply: 'remember' } }],
    timeout: 60, timeoutFlag: 'rohan_silent',
  },
  {
    id: 'tx_vicky_out', from: 'vicky', name: 'Vicky',
    lines: ['Testified. Six hours.', 'They will find me by Thursday. I need to leave before the trains start again.', 'Dadar market, under the plastic. Please. I have something for you.'],
    replies: [{ t: 'Stay there. We are coming.', set: { vicky_reply: 'coming' } }, { t: 'Give us one reason.', set: { vicky_reply: 'reason' } }],
    timeout: 60, timeoutFlag: 'vicky_silent',
  },
];

const END_STEPS = (place: string, scene: string, text: string) => [
  { k: 'together' as const, place, radius: place === 'docks_godown' ? 30 : 22, text },
  { k: 'scene' as const, id: scene, text: 'Watch' },
];

const quests: QuestDef[] = [
  // ---------------------------------------------------------------- 44
  {
    id: 'a5_flood', act: 5, chapter: 'Act 5 · The Last Monsoon', title: 'Flood City', who: 'both',
    summary: 'The rains have come all at once. The city cannot see, and everybody wants what you have.',
    requires: { quests: ['a4_sting'] },
    steps: [
      { k: 'text', script: 'tx_flood', text: 'A message from Inspector Kadam' },
      { k: 'together', place: 'chawl_gate', radius: 14, text: 'Get home to Shanti Niwas with {partner} before the water rises' },
      { k: 'scene', id: 'sc_flood', text: 'The lane is flooding' },
      { k: 'choose', npc: 'sunil', dialogue: 'flood_sunil', text: 'Sunil is waiting at the gate with a candle' },
      { k: 'talk', npc: 'kadam', dialogue: 'kadam_flood', text: 'Wade to the police station. Kadam wants to see you both.' },
    ],
    reward: { flags: { storm: true, flood_done: true }, mood: -5 },
    outro: 'Rane is out on bail, every faction is moving, and Thomas Joseph is alive somewhere in Bandra.',
  },
  // ---------------------------------------------------------------- 45
  {
    id: 'a5_thomas', act: 5, chapter: 'Act 5 · The Last Monsoon', title: 'Thomas', who: 'both',
    summary: 'A man who has been dead for five years is buying medicine in Bandra.',
    requires: { quests: ['a5_flood'] },
    steps: [],
    roles: {
      anna: [
        { k: 'text', script: 'tx_thomas', text: 'A message from an unknown number' },
        { k: 'goto', place: 'mount_mary', radius: 26, text: 'Go to Mount Mary Basilica in Bandra' },
      ],
      sarang: [
        { k: 'talk', npc: 'pinto', dialogue: 'pinto_padmini', text: 'Pinto knows every old car in the western suburbs. Ask him at his garage in Mahim.' },
        { k: 'goto', place: 'mount_mary', radius: 26, text: 'Go to Mount Mary Basilica in Bandra' },
      ],
    },
    reward: { flags: { thomas_near: true } },
    outro: 'Both roads led up the same hill in the rain.',
  },
  {
    id: 'a5_uncle', act: 5, chapter: 'Act 5 · The Last Monsoon', title: 'The Caretaker', who: 'both',
    summary: 'A caretaker sweeping water off the basilica steps.',
    requires: { quests: ['a5_thomas'] },
    steps: [
      { k: 'together', place: 'mount_mary', radius: 26, text: 'Wait for {partner} at Mount Mary' },
      { k: 'scene', id: 'sc_thomas', text: 'The caretaker' },
      { k: 'choose', npc: 'thomas', dialogue: 'thomas_meet', text: 'Talk to Thomas Joseph' },
    ],
    reward: { flags: { thomas_found: true }, mood: 15 },
    outro: 'Thomas Joseph is alive. He has been a church caretaker for five years, and he still thinks like a journalist.',
    branches: [
      { when: { flagIs: ['vicky_deal', 'testify'] }, next: 'a5_vicky_out' },
      { when: {}, next: 'a5_vicky_in' },
    ],
  },
  // ---------------------------------------------------------------- 46
  {
    id: 'a5_vicky_out', act: 5, chapter: 'Act 5 · The Last Monsoon', title: 'Vicky Returns', who: 'both',
    summary: 'Vicky kept his word in the witness box. Now he needs a way out of the city.',
    requires: { quests: ['a5_uncle'], hour: [16, 24] },
    steps: [
      { k: 'text', script: 'tx_vicky_out', text: 'A message from Vicky' },
      { k: 'together', place: 'vicky_hangout', radius: 18, text: 'Evening: meet Vicky at Dadar market with {partner}' },
      { k: 'talk', npc: 'vicky', dialogue: 'vicky_out_talk', text: 'Talk to Vicky' },
      { k: 'agree', key: 'vicky_end', dialogue: 'vicky_end', argue: 'vicky_end_argue', text: 'Decide with {partner}: forgiveness or justice' },
    ],
    reward: { flags: { vicky_done: true, locker_key: true } },
    outro: 'Locker 31 at the docks. Rane’s insurance. Vicky carried the bag there himself.',
  },
  {
    id: 'a5_vicky_in', act: 5, chapter: 'Act 5 · The Last Monsoon', title: 'Vicky Returns', who: 'both',
    summary: 'No deal, you said. He has asked for a visit anyway.',
    requires: { quests: ['a5_uncle'], hour: [9, 18] },
    steps: [
      { k: 'together', place: 'jail_gate', radius: 18, text: 'Visiting hours: go to Arthur Road Jail with {partner}' },
      { k: 'talk', npc: 'vicky', dialogue: 'vicky_in_talk', text: 'Vicky is on the other side of the mesh' },
      { k: 'agree', key: 'vicky_end', dialogue: 'vicky_end', argue: 'vicky_end_argue', text: 'Decide with {partner}: forgiveness or justice' },
    ],
    reward: { flags: { vicky_done: true, locker_key: true } },
    outro: 'Locker 31 at the docks. Rane’s insurance. Vicky carried the bag there himself.',
  },
  // ---------------------------------------------------------------- 47
  {
    id: 'a5_halves', act: 5, chapter: 'Act 5 · The Last Monsoon', title: 'Two Halves', who: 'both',
    summary: 'Each of you is about to learn half of what is left to know.',
    requires: { any: ['a5_vicky_out', 'a5_vicky_in'] },
    steps: [],
    roles: {
      sarang: [
        { k: 'call', dialogue: 'kadam_half', text: 'Kadam is calling' },
        { k: 'text', script: 'tx_rohan_offer', text: 'A message from Rohan Mehta' },
      ],
      anna: [
        { k: 'talk', npc: 'thomas', dialogue: 'thomas_half', text: 'Uncle Thomas has been up all night. Go to Mount Mary.' },
        { k: 'call', dialogue: 'ally_final', text: 'Your phone is ringing' },
      ],
    },
    reward: { flags: { halves_done: true } },
    outro: 'You each know half. Tell each other the rest, on the terrace, where it started.',
  },
  {
    id: 'a5_final', act: 5, chapter: 'Act 5 · The Last Monsoon', title: 'The Final Decision', who: 'both',
    summary: 'Forty pages, a locker key, and the two of you. Talk first. Then choose.',
    requires: { quests: ['a5_halves'], hour: [18, 24] },
    steps: [
      { k: 'together', place: 'terrace', radius: 12, text: 'Night: go up to the terrace with {partner}' },
      { k: 'scene', id: 'sc_last_night', text: 'The last night of the rains' },
      { k: 'talk', npc: 'partner', dialogue: 'final_talk', text: 'Tell {partner} your half' },
      { k: 'agree', key: 'ending', dialogue: 'final_choice', argue: 'final_argue', text: 'Choose with {partner}: what does Project Raat become?' },
    ],
    reward: { flags: { final_chosen: true } },
    outro: 'You chose together.',
    branches: [
      { when: { coupleBelow: 30 }, next: 'a5_end_apart' },
      { when: { all: [{ flagIs: ['ending', 'truth'] }, { flagIs: ['gala_saved', 'vora'] }, { flagIs: ['meera_forgiven', true] }] }, next: 'a5_end_city' },
      { when: { all: [{ flagIs: ['ending', 'underworld'] }, { flagIs: ['gala_saved', 'salim'] }, { flagIs: ['vicky_end', 'forgive'] }] }, next: 'a5_end_raja' },
      { when: { flagIs: ['ending', 'ordinary'] }, next: 'a5_end_ordinary' },
      { when: { flagIs: ['ending', 'empire'] }, next: 'a5_end_empire' },
      { when: { flagIs: ['ending', 'underworld'] }, next: 'a5_end_underworld' },
      { when: { flagIs: ['ending', 'truth'] }, next: 'a5_end_truth' },
      { when: {}, next: 'a5_end_together' },
    ],
  },
  // ---------------------------------------------------------------- the endings
  {
    id: 'a5_end_ordinary', act: 5, chapter: 'Ending A', title: 'The Ordinary Life', who: 'both',
    summary: 'You give it all to Kadam, and the rest of your life back to yourselves.',
    requires: { quests: ['a5_final'] },
    steps: [
      ...END_STEPS('court', 'sc_end_ordinary', 'Two days later: the Sessions Court, with {partner}'),
      { k: 'talk', npc: 'kadam', dialogue: 'end_ordinary_kadam', text: 'Kadam has something to tell you' },
    ],
    reward: { flags: { finale: 'ordinary', act5_done: true, storm: false }, money: 100_000, mood: 25 },
    outro: 'Ending A: The Ordinary Life. The city is still yours to live in.',
  },
  {
    id: 'a5_end_empire', act: 5, chapter: 'Ending B', title: 'The Business Empire', who: 'both',
    summary: 'Silence has a price, and Rohan Mehta can afford it.',
    requires: { quests: ['a5_final'] },
    steps: END_STEPS('rohan_office', 'sc_end_empire', 'Go to Mehta Ventures in Bandra with {partner}. Bring the pages.'),
    reward: { flags: { finale: 'empire', act5_done: true, storm: false }, money: 2_000_000, mood: 10 },
    outro: 'Ending B: The Business Empire. Your names on the glass door.',
  },
  {
    id: 'a5_end_underworld', act: 5, chapter: 'Ending C', title: 'The Underworld', who: 'both',
    summary: 'A sale at the docks, and a third party nobody invited.',
    requires: { quests: ['a5_final'] },
    steps: END_STEPS('docks_godown', 'sc_end_underworld', 'The night of the sale: Godown 7, Mazagaon Dock, with {partner}'),
    reward: { flags: { finale: 'underworld', act5_done: true, storm: false }, money: 500_000, mood: 5, crime: { dirty: 500_000, wanted: 2 } },
    outro: 'Ending C: The Underworld. Mumbai’s underground is yours, and so are its enemies.',
  },
  {
    id: 'a5_end_truth', act: 5, chapter: 'Ending D', title: 'The Truth', who: 'both',
    summary: 'Every name, in public, whatever it costs.',
    requires: { quests: ['a5_final'] },
    steps: [
      ...END_STEPS('court', 'sc_end_truth', 'The Sessions Court steps, with {partner}. The cameras are waiting.'),
      { k: 'call', dialogue: 'end_truth_papa', text: 'Papa is calling' },
    ],
    reward: { flags: { finale: 'truth', act5_done: true, storm: false }, mood: 25 },
    outro: 'Ending D: The Truth. Three hundred names, read out on the court steps.',
  },
  {
    id: 'a5_end_together', act: 5, chapter: 'Ending E', title: 'Together, Always', who: 'both',
    summary: 'Nobody can use what nobody can prove.',
    requires: { quests: ['a5_final'] },
    steps: END_STEPS('terrace', 'sc_end_together', 'Up to the terrace with {partner}, and bring matches'),
    reward: { flags: { finale: 'together', act5_done: true, storm: false }, mood: 20 },
    outro: 'Ending E: Together, Always. The pages are ash. Two tickets on the Konkan Kanya.',
  },
  {
    id: 'a5_end_apart', act: 5, chapter: 'Hidden ending', title: 'Two Monsoons', who: 'both',
    summary: 'You won. It does not feel like it.',
    requires: { quests: ['a5_final'] },
    steps: [
      ...END_STEPS('marine_drive', 'sc_end_apart', 'After the storm: Marine Drive, with {partner}'),
      { k: 'talk', npc: 'partner', dialogue: 'end_apart_talk', text: 'Talk to {partner}' },
    ],
    reward: { flags: { finale: 'apart', act5_done: true, storm: false } },
    outro: 'Hidden ending: Two Monsoons. Trust is built in small choices, and you made too many of them alone.',
  },
  {
    id: 'a5_end_city', act: 5, chapter: 'Hidden ending', title: 'The City Testifies', who: 'both',
    summary: 'Everyone you saved along the way remembers.',
    requires: { quests: ['a5_final'] },
    steps: [
      ...END_STEPS('court', 'sc_end_city', 'The Sessions Court steps, with {partner}. You will not be alone up there.'),
      { k: 'call', dialogue: 'end_truth_papa', text: 'Papa is calling' },
    ],
    reward: { flags: { finale: 'city', act5_done: true, storm: false }, mood: 30 },
    outro: 'Hidden ending: The City Testifies. Not one witness, but forty.',
  },
  {
    id: 'a5_end_raja', act: 5, chapter: 'Hidden ending', title: 'Raja of the Docks', who: 'both',
    summary: 'A man who owes you, and a friend you forgave.',
    requires: { quests: ['a5_final'] },
    steps: END_STEPS('docks_godown', 'sc_end_raja', 'The night of the sale: Godown 7, with {partner}. Salim is waiting.'),
    reward: { flags: { finale: 'raja', act5_done: true, storm: false }, money: 1_000_000, crime: { dirty: 1_000_000, wanted: 3 } },
    outro: 'Hidden ending: Raja of the Docks. You own the night now.',
  },
  // ---------------------------------------------------------------- Epilogue
  {
    id: 'ep_annual_day', act: 6, chapter: 'Epilogue · Sapno Ka Sheher', title: 'Chotu’s Annual Day', who: 'both',
    summary: 'A school hall in Dadar, four hundred plastic chairs, and a speech.',
    requires: { any: ['a5_end_ordinary', 'a5_end_empire', 'a5_end_underworld', 'a5_end_truth', 'a5_end_together', 'a5_end_apart', 'a5_end_city', 'a5_end_raja'], hour: [9, 14] },
    steps: [
      { k: 'together', place: 'sangeet_hall', radius: 20, text: 'Morning: Chotu’s school annual day at Kohinoor Hall, Dadar. Go with {partner}.' },
      { k: 'scene', id: 'sc_annual_day', text: 'Take your seats' },
      { k: 'talk', npc: 'chotu', dialogue: 'chotu_speech', text: 'Chotu has the closing speech' },
    ],
    reward: { flags: { annual_day: true }, mood: 20 },
    outro: 'Chotu wants to be a journalist, an inspector or a mechanic. He will decide in eighth standard.',
  },
  {
    id: 'ep_sapno', act: 6, chapter: 'Epilogue · Sapno Ka Sheher', title: 'Sapno Ka Sheher', who: 'both',
    summary: 'The rain has stopped.',
    requires: { quests: ['ep_annual_day'], hour: [17, 21] },
    steps: [
      { k: 'together', place: 'marine_drive', radius: 22, text: 'Sunset: Marine Drive, with {partner}' },
      { k: 'scene', id: 'sc_sapno', text: 'Look at the city' },
      { k: 'talk', npc: 'partner', dialogue: 'sapno_talk', text: 'Talk to {partner}' },
    ],
    reward: { flags: { story_done: true }, mood: 30 },
    outro: 'The End. The city keeps going: your jobs, your home, your money, your friends. Mumbai is yours to live in.',
  },
];

/** Where existing cast members stand for these chapters. */
const npcPlacements: { id: string; where: NpcDef['where'][number] }[] = [
  { id: 'sunil', where: { place: 'chawl_gate', quest: 'a5_flood', action: 'waiting' } },
  { id: 'kadam', where: { place: 'police_station', quest: 'a5_flood', action: 'talk_angry' } },
  { id: 'pinto', where: { place: 'garage', quest: 'a5_thomas', action: 'crouch' } },
  { id: 'thomas', where: { place: 'mount_mary', quest: 'a5_uncle', action: 'idle2' } },
  { id: 'thomas', where: { place: 'mount_mary', quest: 'a5_halves', action: 'sit' } },
  { id: 'vicky', where: { place: 'vicky_hangout', quest: 'a5_vicky_out', action: 'waiting' } },
  { id: 'vicky', where: { place: 'jail_gate', quest: 'a5_vicky_in', action: 'waiting' } },
  { id: 'kadam', where: { place: 'court', quest: 'a5_end_ordinary', action: 'listen' } },
  { id: 'chotu', where: { place: 'sangeet_hall', quest: 'ep_annual_day', action: 'waiting' } },
];

function register() {
  if (QUEST_BY_ID.a5_flood) return;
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
