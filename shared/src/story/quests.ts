import type { QuestDef } from './types.ts';

/**
 * The main story and side quests, in order. A quest becomes available when its `requires` are met and
 * starts automatically. Places are resolved from the map (see tools/osm/build.mjs -> places.json).
 * Later acts (jail, markets, wedding) are added as the systems they need arrive (see docs/STORY.md).
 */
export const QUESTS: QuestDef[] = [
  // ================================================================== Prologue
  {
    id: 'p0_csmt', act: 0, chapter: 'Prologue · 0', title: 'The Kochi Express', who: 'anna', solo: true,
    summary: 'Twenty-six hours on a train from Kochi, and Mumbai is louder than you imagined.',
    steps: [
      { k: 'talk', npc: 'porter', dialogue: 'porter_csmt', text: 'Ask the porter on the platform for directions' },
      { k: 'buy', item: 'local_ticket', text: 'Buy a local ticket in the UTS app (phone)' },
      { k: 'ride_train', to: 'Dadar', text: 'Take a local train to Dadar' },
    ],
    reward: { flags: { arrived: true }, mood: 5 },
    outro: 'Dadar. The porter said to ask for a chai boy here.',
  },
  {
    id: 'p1_platform', act: 0, chapter: 'Prologue · 1', title: 'Platform Number 5', who: 'each', solo: true,
    summary: 'You have just arrived in Mumbai with ₹500 and a bag. Find your feet.',
    requires: { flag: 'arrived' },
    steps: [
      { k: 'talk', npc: 'chotu', dialogue: 'chotu_intro', text: 'Talk to the chai boy near the station exit' },
      { k: 'app', app: 'mindicator', text: 'Open Mindicator on your phone (press P or M)' },
      { k: 'goto', place: 'chawl_gate', radius: 8, text: 'Find Shanti Niwas chawl' },
    ],
    reward: { mood: 5 },
  },
  {
    id: 'p2_room', act: 0, chapter: 'Prologue · 2', title: 'A Room in Shanti Niwas', who: 'each', solo: true,
    summary: 'Ramu Kaka runs the chawl Chotu told you about.',
    requires: { quests: ['p1_platform'] },
    steps: [
      { k: 'talk', npc: 'kaka', dialogue: 'kaka_room', text: 'Talk to Ramu Kaka at the chawl gate' },
      { k: 'goto', place: 'home', radius: 3, text: 'Go to your room (enter the chawl)' },
      { k: 'sleep', text: 'Rest on your bed for a while' },
    ],
    reward: { flags: { has_home: true }, mood: 10 },
    outro: 'You have a home in Mumbai. Small, noisy, yours.',
  },
  {
    id: 'p3_call_home', act: 0, chapter: 'Prologue · 3', title: 'Calling Home', who: 'sarang', solo: true,
    summary: 'Aaji will be worried sick.',
    requires: { quests: ['p2_room'] },
    steps: [{ k: 'call', dialogue: 'aaji_first_call', text: 'Answer the call from Aaji' }],
  },
  {
    id: 'p3_call_home_anna', act: 0, chapter: 'Prologue · 3', title: 'Calling Home', who: 'anna', solo: true,
    summary: 'Papa will want to know where you are.',
    requires: { quests: ['p2_room'] },
    steps: [{ k: 'call', dialogue: 'papa_first_call', text: 'Answer the call from Papa' }],
  },

  // ================================================================== Act 1: Sangharsh
  {
    id: 'a1_work', act: 1, chapter: 'Act 1 · Struggle', title: 'Work Is Worship', who: 'each',
    summary: 'Rent is due on Day 10. Money doesn\'t grow on Dadar\'s trees.',
    requires: { quests: ['p2_room'] },
    steps: [
      { k: 'app', app: 'jobs', text: 'Open the Jobs app on your phone' },
      { k: 'take_job', text: 'Take a job' },
      { k: 'job', tasks: 3, text: 'Complete 3 tasks at work' },
    ],
    reward: { mood: 8 },
    outro: 'Your first money earned in Mumbai. It feels different from any other money.',
  },
  {
    id: 'a1_eat', act: 1, chapter: 'Act 1 · Struggle', title: 'Pet Pooja', who: 'each', side: true,
    summary: 'An empty stomach makes for a bad day. Mumbai feeds everyone for twenty rupees.',
    requires: { quests: ['p1_platform'] },
    steps: [
      { k: 'buy', item: 'vada_pav', text: 'Buy a vada pav from a street stall' },
      { k: 'consume', item: 'vada_pav', text: 'Eat it (open Inventory with I)' },
    ],
    reward: { mood: 4 },
  },
  {
    id: 'a1_fatima', act: 1, chapter: 'Act 1 · Struggle', title: "Fatima's Kitchen", who: 'each',
    summary: 'Kaka says the best kheema pav in Dadar is outside the station, and the woman who makes it needs help.',
    requires: { quests: ['p2_room'], day: 2, hour: [17, 23] },
    steps: [
      { k: 'talk', npc: 'fatima', dialogue: 'fatima_meet', text: 'Meet Fatima Aunty at her stall (evenings)' },
      { k: 'job', job: 'stall_helper', tasks: 8, text: 'Serve 8 customers during a stall shift' },
      { k: 'talk', npc: 'fatima', dialogue: 'fatima_recipe', text: 'Talk to Fatima Aunty after your shift' },
    ],
    reward: { flags: { recipe_kheema: true }, skill: ['cooking', 5] },
    outro: 'Learned: Fatima\'s kheema pav.',
  },
  {
    id: 'a1_vicky', act: 1, chapter: 'Act 1 · Struggle', title: 'The 8:14 Fast', who: 'each',
    summary: 'Every morning the platforms of Dadar fill up with a million people. One of them will change your life.',
    requires: { quests: ['a1_work'], day: 3 },
    steps: [
      { k: 'wait', hour: [8, 10], text: 'Be at Dadar station between 8 and 10 AM' },
      { k: 'talk', npc: 'vicky', dialogue: 'vicky_meet', text: 'Someone on the platform is waving at you' },
    ],
    reward: { flags: { met_vicky: true } },
  },
  {
    id: 'a1_rent', act: 1, chapter: 'Act 1 · Struggle', title: 'Rent Day Is Coming', who: 'each',
    summary: 'Ramu Kaka trusted you with ten days. Six thousand rupees.',
    requires: { quests: ['p2_room'], day: 4 },
    steps: [
      { k: 'money', amount: 6000, text: 'Save ₹6,000 for rent (wallet + bank)' },
      { k: 'flag', flag: 'rent_paid_1', text: 'Pay Ramu Kaka (talk to him at the chawl gate)' },
    ],
    reward: { mood: 10, flags: { kaka_trust_plus: true } },
    outro: 'Kaka counts the notes twice, then once more, and smiles. "First rent in Mumbai. Frame the receipt."',
  },
  {
    id: 'a1_meera', act: 1, chapter: 'Act 1 · Struggle', title: 'Meera', who: 'anna',
    summary: 'An old friend from college has made it big in Lower Parel.',
    requires: { quests: ['a1_work'], day: 3 },
    steps: [
      { k: 'call', dialogue: 'meera_call', text: 'Meera is calling' },
      { k: 'talk', npc: 'meera', dialogue: 'meera_cafe', text: 'Meet Meera at the café near Lower Parel station' },
    ],
    reward: { flags: { met_meera: true } },
  },
  {
    id: 'a1_hafta', act: 1, chapter: 'Act 1 · Struggle', title: "Bhau's Hafta", who: 'each',
    summary: 'Men in white kurtas have been seen near Fatima Aunty\'s stall.',
    requires: { quests: ['a1_fatima'], day: 5, hour: [17, 23] },
    steps: [
      { k: 'goto', place: 'fatima_stall', radius: 12, text: 'Go to Fatima Aunty\'s stall' },
      { k: 'talk', npc: 'bhau_man', dialogue: 'hafta', text: 'Deal with Bhau\'s man' },
      { k: 'talk', npc: 'fatima', dialogue: 'hafta_after', text: 'Check on Fatima Aunty' },
    ],
    reward: { flags: { met_bhau: true } },
  },
  {
    id: 'a1_terrace', act: 1, chapter: 'Act 1 · Struggle', title: 'Chai on the Terrace', who: 'both',
    summary: 'Your neighbour seems to be on the terrace every evening. Maybe go up together.',
    requires: { quests: ['p2_room'], day: 4, hour: [19, 23] },
    steps: [
      { k: 'together', place: 'terrace', radius: 10, text: 'Meet {partner} on the chawl terrace in the evening' },
      { k: 'talk', npc: 'partner', dialogue: 'terrace', text: 'Talk to {partner}' },
    ],
    reward: { mood: 20, flags: { terrace_friends: true }, stage: 'friends' },
    outro: 'Two strangers in a big city. Not strangers any more.',
  },
  {
    // Curiosity lens (PRINCIPLES.md D): the first thread of the thriller, planted in Act 1.
    id: 'a1_package', act: 1, chapter: 'Act 1 · Struggle', title: 'The Missing Package', who: 'both',
    summary: 'A parcel with no name on it has been left at the chawl door. Someone will come looking.',
    requires: { quests: ['a1_terrace'], day: 8, hour: [21, 24] },
    steps: [
      { k: 'together', place: 'chawl_gate', radius: 9, text: 'Meet {partner} at the Shanti Niwas gate' },
      { k: 'talk', npc: 'partner', dialogue: 'package_found', text: 'Look at the parcel with {partner}' },
      { k: 'talk', npc: 'dock_men', dialogue: 'package_men', text: 'Two men are asking for the parcel' },
    ],
    reward: { mood: -5, flags: { dockyard_noticed: true } },
    outro: 'They know your faces now. Mumbai is a big city, but not that big.',
  },
  {
    id: 'a1_aaji', act: 1, chapter: 'Act 1 · Struggle', title: 'Aaji Calls', who: 'sarang',
    summary: 'A call from Nashik on a Sunday morning is never good news.',
    requires: { quests: ['a1_rent'], day: 7 },
    steps: [{ k: 'call', dialogue: 'aaji_sick', text: 'Answer the call from Nashik' }],
    reward: { flags: { aaji_sick: true } },
  },
  {
    id: 'a1_papa', act: 1, chapter: 'Act 1 · Struggle', title: 'Papa Calls', who: 'anna',
    summary: 'Somebody in Kochi has been looking at your Instagram.',
    requires: { quests: ['a1_meera'], day: 7 },
    steps: [
      { k: 'job', job: 'freelance_design', tasks: 2, text: 'Finish 2 freelance design gigs' },
      { k: 'call', dialogue: 'papa_ultimatum', text: 'Papa is calling' },
    ],
    reward: { mood: 12 },
  },

  // ================================================================== Act 2: Jugaad
  {
    id: 'a2_office', act: 2, chapter: 'Act 2 · Hustle', title: 'A Desk Job', who: 'each', side: true,
    summary: 'Kamala Mills Logistics in Lower Parel is hiring clerks. Steady money, boring work.',
    requires: { quests: ['a1_rent'], day: 9 },
    steps: [
      { k: 'wait', hour: [10, 17], text: 'Go during office hours (10 AM to 5 PM)' },
      { k: 'talk', npc: 'clerk_hr', dialogue: 'office_interview', text: 'Interview with Mrs. Shah at Kamala Mills' },
    ],
  },
  {
    id: 'a2_aaji_money', act: 2, chapter: 'Act 2 · Hustle', title: 'Twenty Thousand', who: 'sarang',
    summary: 'Aaji\'s operation can\'t wait for ever.',
    requires: { quests: ['a1_aaji'] },
    steps: [
      { k: 'money', amount: 20000, text: 'Save ₹20,000 for Aaji\'s operation' },
      { k: 'flag', flag: 'sent_aaji', text: 'Send the money home (Bank app → Send home)' },
      { k: 'call', dialogue: 'aaji_thanks', text: 'Aaji is calling' },
    ],
    reward: { mood: 25 },
    outro: 'The operation went well. Some debts are paid in money; this one was paid in love.',
  },
  {
    id: 'a2_cart', act: 2, chapter: 'Act 2 · Hustle', title: 'The Vada Pav Plan', who: 'sarang',
    summary: 'Every second man in Dadar has a vada pav cart. Yours will be different.',
    requires: { quests: ['a2_aaji_money'], day: 16 },
    steps: [
      { k: 'talk', npc: 'kaka', dialogue: 'vadapav_plan', text: 'Tell Ramu Kaka about your plan' },
      { k: 'money', amount: 25000, text: 'Save ₹25,000 for a cart and a licence' },
      { k: 'cook', recipe: 'aloo_sabzi', text: 'Practise: cook aloo sabzi at home (needs cooking skill 10; chai and poha build it)' },
    ],
    reward: { flags: { cart_ready: true } },
    outro: 'The cart maker in Parel shakes your hand. "For Ramu, anything." Your cart will be ready soon.',
  },
  {
    id: 'a2_pitch', act: 2, chapter: 'Act 2 · Hustle', title: 'Pitch Night', who: 'anna',
    summary: 'A big client. A long night. A friend you thought you knew.',
    requires: { quests: ['a1_papa'], day: 15 },
    steps: [
      { k: 'job', job: 'freelance_design', tasks: 3, text: 'Warm up: finish 3 more design gigs' },
      { k: 'talk', npc: 'meera', dialogue: 'pitch_night', text: 'Meet Meera at her office in Lower Parel' },
      { k: 'talk', npc: 'meera', dialogue: 'pitch_confront', text: 'Confront Meera' },
    ],
    reward: { flags: { meera_betrayed: true }, mood: -15 },
    outro: 'Lesson one in Mumbai: protect your work.',
  },
  {
    id: 'a2_vicky_favour', act: 2, chapter: 'Act 2 · Hustle', title: "Vicky's Favour", who: 'sarang',
    summary: 'Friends help friends. Right?',
    requires: { quests: ['a1_vicky'], day: 20, hour: [17, 23] },
    steps: [{ k: 'talk', npc: 'vicky', dialogue: 'vicky_favour', text: 'Vicky wants to talk (Dadar market, evenings)' }],
  },
];

export const QUEST_BY_ID: Record<string, QuestDef> = Object.fromEntries(QUESTS.map((q) => [q.id, q]));
