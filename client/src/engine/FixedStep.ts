/**
 * Fixed-timestep accumulator (PRINCIPLES.md B1 "Game Loop", A5). Simulation advances in exact steps
 * regardless of frame rate; rendering interpolates between the last two steps with `alpha`.
 */
export class FixedStep {
  /** Leftover fraction of a step after the last advance (0..1), for render interpolation. */
  alpha = 0;
  private acc = 0;

  constructor(readonly step = 1 / 60, private maxSteps = 5) {}

  /** Runs `simulate(step)` as many times as real time requires; returns how many steps ran. */
  advance(frameDt: number, simulate: (h: number) => void) {
    // Clamp huge gaps (tab switch, breakpoint) so we don't spiral trying to catch up.
    this.acc += Math.min(frameDt, 0.25);
    let n = 0;
    while (this.acc >= this.step && n < this.maxSteps) {
      simulate(this.step);
      this.acc -= this.step;
      n++;
    }
    // Still behind after maxSteps: drop the backlog rather than slow-motion the next frames.
    if (n === this.maxSteps) this.acc = Math.min(this.acc, this.step);
    this.alpha = this.acc / this.step;
    return n;
  }
}
