export type Gender = 'male' | 'female';

export interface AccountInfo {
  id: string;
  displayName: string;
  gender: Gender;
}

/** The only two humans in the world. Everyone else is a bot. */
export const ACCOUNTS: readonly AccountInfo[] = [
  { id: 'sarang', displayName: 'Sarang', gender: 'male' },
  { id: 'anna', displayName: 'Anna', gender: 'female' },
];

export const DEFAULT_PORT = 2567;

/** 1 game day = 48 real minutes, so 1440 game minutes / 2880 real seconds. */
export const GAME_MINUTES_PER_REAL_SECOND = 1440 / (48 * 60);

/** New worlds start on day 1 at 06:30. */
export const START_GAME_MINUTES = 6 * 60 + 30;

/** How often clients send their own state, and the server broadcasts snapshots. */
export const NET_SEND_HZ = 15;

/** Remote players are rendered this far in the past so we can interpolate smoothly. */
export const NET_INTERP_DELAY_MS = 120;

export const STARTING_MONEY = 500;
