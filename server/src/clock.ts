import { DEFAULT_RATE, START_GAME_MINUTES, type ClockState } from '@ml/shared';

/** The authoritative world clock. Only the server advances time. */
export class WorldClock {
  gameMinutes: number;
  running = false;
  rate = DEFAULT_RATE;

  constructor(gameMinutes = START_GAME_MINUTES) {
    this.gameMinutes = gameMinutes;
  }

  tick(realMs: number) {
    if (this.running) this.gameMinutes += (realMs / 1000) * this.rate;
  }

  state(): ClockState {
    return { gameMinutes: this.gameMinutes, running: this.running, rate: this.rate };
  }
}
