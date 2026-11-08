import type { NpcDef } from './types.ts';

/** The cast. Places resolve to world positions from client/public/map/places.json. */
export const NPCS: NpcDef[] = [
  {
    // Dockyard Boys, the first faction the players meet (STORY.md ch. 12).
    id: 'dock_men', name: 'Two men in a black car', avatar: 'm_casual4', title: '',
    where: [{ place: 'chawl_gate', quest: 'a1_package', hours: [20, 24], action: 'look_around' }],
  },
  {
    id: 'porter', name: 'Shankar', avatar: 'm_worker', title: 'Licensed porter, CSMT',
    where: [{ place: 'csmt_platform', quest: 'p0_csmt', action: 'waiting' }],
  },
  {
    id: 'chotu', name: 'Chotu', avatar: 'chotu', title: 'Chai boy', knows: ['fatima', 'kaka', 'vicky'], baseTrust: 10,
    where: [{ place: 'chotu_spot', hours: [6, 23], action: 'idle2' }],
  },
  {
    id: 'kaka', name: 'Ramu Kaka', avatar: 'm_shirt', title: 'Caretaker, Shanti Niwas', knows: ['fatima', 'chotu'], baseTrust: 5,
    where: [
      { place: 'chawl_gate', hours: [6, 22], notFlag: 'kaka_dead', action: 'look_around' },
    ],
  },
  {
    id: 'fatima', name: 'Fatima Aunty', avatar: 'f_salwar', title: 'Chai & kheema pav stall', knows: ['kaka', 'chotu'],
    where: [
      { place: 'fatima_stall', hours: [6, 11], action: 'work' },
      { place: 'fatima_stall', hours: [17, 23], action: 'work' },
    ],
  },
  {
    id: 'vicky', name: 'Vicky Shetty', avatar: 'm_casual3', title: 'Hustler', knows: ['bhau_man', 'chotu'], baseTrust: 15,
    where: [
      { place: 'dadar_platform', hours: [8, 10], notFlag: 'vicky_arrested', action: 'phone_text' },
      { place: 'vicky_hangout', hours: [17, 23], notFlag: 'vicky_arrested', action: 'phone_talk' },
    ],
  },
  {
    id: 'meera', name: 'Meera Iyer', avatar: 'f_office2', title: 'Art director',
    where: [{ place: 'meera_cafe', hours: [11, 21], quest: 'a1_meera', action: 'phone_text' }, { place: 'office', hours: [10, 19], flag: 'met_meera', action: 'work' }],
  },
  {
    id: 'bhau_man', name: "Bhau's man", avatar: 'm_worker', title: '', knows: ['bhau', 'vicky'], baseTrust: -10,
    where: [{ place: 'fatima_stall_side', hours: [17, 23], quest: 'a1_hafta', action: 'talk_angry' }],
  },
  {
    id: 'bhau', name: 'Dagdu "Bhau" Bhosale', avatar: 'm_kurta', title: 'Local strongman',
    where: [{ place: 'bhau_office', hours: [10, 22], flag: 'met_bhau', action: 'talk' }],
  },
  {
    id: 'kadam', name: 'Inspector Kadam', avatar: 'm_police', title: 'Dadar Police Station',
    where: [{ place: 'police_station', hours: [9, 21], action: 'waiting' }],
  },
  {
    id: 'clerk_hr', name: 'Mrs. Shah', avatar: 'f_office1', title: 'HR, Kamala Mills Logistics',
    where: [{ place: 'office', hours: [10, 18], action: 'sit_table' }],
  },
  {
    id: 'pinto', name: 'Pinto', avatar: 'm_delivery', title: 'Mechanic, Mahim',
    where: [{ place: 'garage', hours: [9, 20], flag: 'met_pinto', action: 'crouch' }],
  },
];

export const NPC_BY_ID: Record<string, NpcDef> = Object.fromEntries(NPCS.map((n) => [n.id, n]));
