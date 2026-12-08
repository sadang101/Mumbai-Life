import './systems.css';

/**
 * Small UI pieces for crime and jail: a timing-bar mini-game, the fight rounds, an arrest cutscene
 * overlay, the wanted-stars HUD and the jail HUD. The server decides every outcome; these only measure
 * how well you did (quality 0..1) and show what came back.
 */

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', html = '') {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (html) e.innerHTML = html;
  return e;
}

/**
 * A cursor sweeps a bar; press Space/E (or tap) inside the green zone. `rounds` presses, faster each
 * time. Resolves with quality 0..1 (accuracy averaged over rounds), or 0 if cancelled with Esc.
 */
export function timingGame(ui: HTMLElement, title: string, hint: string, rounds = 1, zone = 0.18, speed = 1.1): Promise<number> {
  return new Promise((resolve) => {
    const root = el('div', 'mg', `<h4></h4><p></p><div class="bar"><div class="zone"></div><div class="cursor"></div></div><div class="keys"><button>Now! <kbd>Space</kbd></button></div><div class="result"></div>`);
    root.querySelector('h4')!.textContent = title;
    root.querySelector('p')!.textContent = hint;
    ui.appendChild(root);
    const zoneEl = root.querySelector<HTMLElement>('.zone')!;
    const cursor = root.querySelector<HTMLElement>('.cursor')!;
    const result = root.querySelector<HTMLElement>('.result')!;
    let round = 0, t = 0, dir = 1, pos = 0, last = performance.now(), raf = 0, done = false;
    let center = 0.5;
    const scores: number[] = [];
    const place = () => {
      center = 0.2 + Math.random() * 0.6;
      zoneEl.style.left = `${(center - zone / 2) * 100}%`;
      zoneEl.style.width = `${zone * 100}%`;
    };
    place();
    const finish = (q: number) => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      clearInterval(fallback);
      window.removeEventListener('keydown', key, true);
      setTimeout(() => root.remove(), 450);
      resolve(q);
    };
    const press = () => {
      if (done) return;
      const d = Math.abs(pos - center);
      const s = d <= zone / 2 ? 1 - (d / (zone / 2)) * 0.4 : Math.max(0, 0.5 - (d - zone / 2) * 3);
      scores.push(s);
      result.textContent = s > 0.85 ? 'Perfect' : s > 0.6 ? 'Good' : s > 0.3 ? 'Shaky' : 'Missed';
      round++;
      if (round >= rounds) finish(scores.reduce((a, b) => a + b, 0) / scores.length);
      else {
        speed *= 1.25;
        place();
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'KeyE') {
        e.preventDefault();
        e.stopPropagation();
        press();
      } else if (e.code === 'Escape') finish(0);
    };
    window.addEventListener('keydown', key, true);
    root.querySelector('button')!.onclick = press;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      pos += dir * speed * dt;
      if (pos > 1) { pos = 1; dir = -1; }
      if (pos < 0) { pos = 0; dir = 1; }
      cursor.style.left = `${pos * 100}%`;
      // Too slow to react: counts as a miss after 6 s.
      if (t > 6 * rounds) finish(scores.length ? scores.reduce((a, b) => a + b, 0) / (rounds) : 0);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    // Background tabs don't run animation frames; keep the cursor alive anyway.
    const fallback = setInterval(() => {
      if (performance.now() - last > 200) step(performance.now());
    }, 100);
  });
}

/** Letterbox bars with a caption, for arrests and release. Returns a function that ends it. */
export function cutscene(ui: HTMLElement, caption: string, ms = 2600) {
  const root = el('div', 'cutscene', `<div class="bars t"></div><div class="bars b"></div><div class="caption"></div>`);
  root.querySelector('.caption')!.textContent = caption;
  ui.appendChild(root);
  requestAnimationFrame(() => root.classList.add('on'));
  // A scene is a film, not play: the status bars, minimap and buttons step out of the picture until it ends.
  ui.classList.add('in-scene');
  const end = () => {
    root.classList.remove('on');
    if (!ui.querySelector('.cutscene.on')) ui.classList.remove('in-scene');
    setTimeout(() => root.remove(), 600);
  };
  setTimeout(end, ms);
  return end;
}

/** ★★★☆☆ at the top of the screen, flashing during a chase, with a red/blue siren glow at the edges. */
export class WantedHud {
  private root = el('div', 'wanted');
  private glow = el('div', 'siren-glow');
  private stars: HTMLElement[] = [];
  private stateEl = el('div', 'state');

  constructor(ui: HTMLElement) {
    for (let i = 0; i < 5; i++) {
      const s = el('i', '', '★');
      this.stars.push(s);
      this.root.appendChild(s);
    }
    this.root.appendChild(this.stateEl);
    ui.append(this.glow, this.root);
  }

  set(wanted: number, chase: boolean, label = '') {
    this.root.classList.toggle('show', wanted > 0);
    this.root.classList.toggle('flash', chase);
    this.glow.classList.toggle('on', chase);
    this.stars.forEach((s, i) => s.classList.toggle('on', i < wanted));
    this.stateEl.textContent = label;
  }
}

/** The jail routine and sentence, top left while inside. */
export class JailHud {
  private root = el('div', 'jail-hud');

  constructor(ui: HTMLElement) {
    this.root.style.display = 'none';
    ui.appendChild(this.root);
  }

  set(lines: { title: string; sub: string[] } | null) {
    if (!lines) {
      this.root.style.display = 'none';
      return;
    }
    this.root.style.display = '';
    this.root.innerHTML = '<b></b>';
    this.root.querySelector('b')!.textContent = lines.title;
    for (const s of lines.sub) {
      const small = el('small');
      small.textContent = s;
      this.root.appendChild(small);
    }
  }
}

/** Two round touch buttons (steal / fight) shown only near a target. */
export class CrimeButtons {
  private root = el('div', 'crime-btns');
  readonly steal = el('button', '', '🫳');
  readonly fight = el('button', '', '👊');

  constructor(ui: HTMLElement, touch: boolean) {
    this.steal.title = 'Steal (G)';
    this.fight.title = 'Fight (F)';
    this.root.append(this.steal, this.fight);
    ui.appendChild(this.root);
    this.touch = touch;
  }

  private touch: boolean;

  show(steal: boolean, fight: boolean) {
    this.root.classList.toggle('show', this.touch && (steal || fight));
    this.steal.style.display = steal ? '' : 'none';
    this.fight.style.display = fight ? '' : 'none';
  }
}
