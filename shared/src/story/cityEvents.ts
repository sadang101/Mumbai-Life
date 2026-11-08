/**
 * Small street encounters the server spawns near a player outdoors (MISSIONS.md §5; the Toy, Surprise
 * and Indirect Control lenses in PRINCIPLES.md D). Each plays one dialogue; the choice picks an outcome
 * by setting `ev`, and the server applies only outcomes declared here (PRINCIPLES.md E9).
 */
export interface CityEventOutcome {
  /** Counts as helping someone: street reputation in this neighbourhood (NPC memory). */
  helped?: boolean;
  /** Money the player receives (positive, from the event) or pays (negative). */
  money?: number;
  mood?: number;
  /** Story flag the encounter can set (seeds for later chapters). */
  flag?: string;
}

export interface CityEventDef {
  id: string;
  weight: number;
  /** Game hours it can happen in [from, to). */
  hours?: [number, number];
  npc: { name: string; avatar: string; action?: string };
  dialogue: string;
  outcomes: Record<string, CityEventOutcome>;
  /** Only after this story flag (e.g. the thriller has started). */
  needsFlag?: string;
}

export const CITY_EVENTS: CityEventDef[] = [
  {
    id: 'directions', weight: 3, hours: [7, 22],
    npc: { name: 'Lost visitor', avatar: 'f_casual2', action: 'look_around' },
    dialogue: 'ev_directions',
    outcomes: { helped: { helped: true, mood: 4 }, ignored: {} },
  },
  {
    id: 'shop_help', weight: 2, hours: [8, 20],
    npc: { name: 'Shopkeeper', avatar: 'm_worker', action: 'work' },
    dialogue: 'ev_shop_help',
    outcomes: { helped: { helped: true, money: 50, mood: 3 }, ignored: {} },
  },
  {
    id: 'argument', weight: 2, hours: [9, 23],
    npc: { name: 'Angry auto driver', avatar: 'm_casual1', action: 'talk_angry' },
    dialogue: 'ev_argument',
    outcomes: { calmed: { helped: true, mood: 2 }, sided: { mood: -2 }, left: {} },
  },
  {
    id: 'musician', weight: 2, hours: [10, 23],
    npc: { name: 'Street musician', avatar: 'm_kurta', action: 'cheer' },
    dialogue: 'ev_musician',
    outcomes: { tipped: { money: -20, mood: 6 }, clapped: { mood: 2 } },
  },
  {
    id: 'follower', weight: 1, hours: [19, 24], needsFlag: 'dockyard_noticed',
    npc: { name: 'Man in a black jacket', avatar: 'm_hoodie', action: 'phone_text' },
    dialogue: 'ev_follower',
    outcomes: { confronted: { flag: 'follower_confronted', mood: -3 }, photo: { flag: 'follower_photo' }, ignored: {} },
  },
];

export const CITY_EVENT_BY_ID: Record<string, CityEventDef> = Object.fromEntries(CITY_EVENTS.map((e) => [e.id, e]));
