/** Occupations. Pay scales with level; levels come from XP earned by completing tasks. */
export interface JobDef {
  id: string;
  name: string;
  employer: string;
  icon: string;
  desc: string;
  /** Where shifts start (place id); null = work anywhere (app-based). */
  place: string | null;
  /** Shift window in game hours [start, end); null = any time. */
  hours: [number, number] | null;
  /** Days of week (0 = Monday) the job runs; null = every day. */
  days: number[] | null;
  /** Base pay per completed task, or per shift for shift jobs. */
  payPerTask: number;
  payPerShift: number;
  /** Max tasks that count per game day (prevents grinding one job forever). */
  maxTasksPerDay: number;
  levels: { title: string; xp: number; payBonus: number }[];
  /** Story flag needed before the job appears. */
  unlock?: string;
  locked?: string;
}

export const JOBS: JobDef[] = [
  {
    id: 'delivery',
    name: 'Delivery partner',
    employer: 'Zappy Eats',
    icon: '🛵',
    desc: 'Pick up orders from restaurants and deliver them across the neighbourhood. Work any time, on foot until you own a scooter. Pay per delivery plus distance and tips.',
    place: null,
    hours: null,
    days: null,
    payPerTask: 40,
    payPerShift: 0,
    maxTasksPerDay: 14,
    levels: [
      { title: 'New partner', xp: 0, payBonus: 0 },
      { title: 'Trusted partner', xp: 60, payBonus: 0.15 },
      { title: 'Star partner', xp: 180, payBonus: 0.3 },
      { title: 'Fleet captain', xp: 400, payBonus: 0.5 },
    ],
  },
  {
    id: 'stall_helper',
    name: 'Stall helper',
    employer: "Fatima Aunty's stall, Dadar",
    icon: '☕',
    desc: 'Serve chai and snacks to the evening rush outside Dadar station. Fast, correct orders earn tips. Shifts run 6 PM to 10 PM.',
    place: 'fatima_stall',
    hours: [18, 22],
    days: null,
    payPerTask: 6,
    payPerShift: 350,
    maxTasksPerDay: 40,
    levels: [
      { title: 'Helper', xp: 0, payBonus: 0 },
      { title: 'Chai master', xp: 80, payBonus: 0.2 },
      { title: 'Stall manager', xp: 250, payBonus: 0.45 },
    ],
    unlock: 'met_fatima',
  },
  {
    id: 'freelance_design',
    name: 'Freelance designer',
    employer: 'Clients via the Gigs app',
    icon: '🎨',
    desc: 'Design posters, logos and menus for small businesses from your phone. Match the brief to get paid; great work brings repeat clients.',
    place: null,
    hours: null,
    days: null,
    payPerTask: 700,
    payPerShift: 0,
    maxTasksPerDay: 3,
    levels: [
      { title: 'Freelancer', xp: 0, payBonus: 0 },
      { title: 'Rising designer', xp: 50, payBonus: 0.3 },
      { title: 'In-demand designer', xp: 150, payBonus: 0.7 },
    ],
    unlock: 'met_meera',
  },
  {
    id: 'office_clerk',
    name: 'Data entry clerk',
    employer: 'Kamala Mills Logistics, Lower Parel',
    icon: '🗂️',
    desc: 'A steady desk job. Clock in by 10:30 AM on weekdays, finish your files, leave at 6 PM. Late or absent days are noticed.',
    place: 'office',
    hours: [10, 18],
    days: [0, 1, 2, 3, 4],
    payPerTask: 25,
    payPerShift: 900,
    maxTasksPerDay: 20,
    levels: [
      { title: 'Trainee', xp: 0, payBonus: 0 },
      { title: 'Clerk', xp: 100, payBonus: 0.25 },
      { title: 'Senior clerk', xp: 300, payBonus: 0.55 },
    ],
    unlock: 'office_interview_passed',
  },
  {
    id: 'shop_owner',
    name: 'Shop owner',
    employer: 'Yourself',
    icon: '🏪',
    desc: 'Run your own shop: stock it, price it, keep customers happy. Requires owning or renting a shop.',
    place: null,
    hours: null,
    days: null,
    payPerTask: 0,
    payPerShift: 0,
    maxTasksPerDay: 0,
    levels: [{ title: 'Owner', xp: 0, payBonus: 0 }],
    locked: 'Needs a shop: arrives with properties in Phase 5',
  },
];

export const JOB_BY_ID: Record<string, JobDef> = Object.fromEntries(JOBS.map((j) => [j.id, j]));

export function jobLevel(job: JobDef, xp: number) {
  let level = 0;
  for (let i = 0; i < job.levels.length; i++) if (xp >= job.levels[i].xp) level = i;
  return level;
}
