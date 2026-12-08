import type { Needs } from '@ml/shared';

const NEED_UI: { key: keyof Needs; icon: string; label: string }[] = [
  { key: 'hunger', icon: '🍽', label: 'Hunger' },
  { key: 'energy', icon: '⚡', label: 'Energy' },
  { key: 'hygiene', icon: '🚿', label: 'Hygiene' },
  { key: 'mood', icon: '🙂', label: 'Mood' },
  { key: 'health', icon: '❤', label: 'Health' },
];

/** Needs bars, quest tracker, notification feed, interaction prompt and full-screen fades. */
export class LifeHud {
  private needsEl: HTMLElement;
  private bars = new Map<keyof Needs, HTMLElement>();
  private trackerEl: HTMLElement;
  private feedEl: HTMLElement;
  private promptEl: HTMLElement;
  private fadeEl: HTMLElement;
  private sleepEl: HTMLElement;
  private bankEl: HTMLElement;
  onUse?: () => void;
  onWake?: () => void;

  constructor(ui: HTMLElement, touch: boolean) {
    this.needsEl = document.createElement('div');
    this.needsEl.className = 'needs';
    for (const n of NEED_UI) {
      const row = document.createElement('div');
      row.className = 'need';
      row.title = n.label;
      row.innerHTML = `<span>${n.icon}</span><div class="track"><i></i></div>`;
      this.needsEl.appendChild(row);
      this.bars.set(n.key, row);
    }
    this.trackerEl = document.createElement('div');
    this.trackerEl.className = 'tracker';
    this.feedEl = document.createElement('div');
    this.feedEl.className = 'feed';
    this.promptEl = document.createElement('button');
    this.promptEl.className = 'prompt';
    this.promptEl.onclick = () => this.onUse?.();
    this.fadeEl = document.createElement('div');
    this.fadeEl.className = 'fade';
    this.sleepEl = document.createElement('div');
    this.sleepEl.className = 'sleep';
    this.sleepEl.innerHTML = `<div><div class="zzz">Z z z</div><p>Sleeping…</p><small></small><button>Wake up</button></div>`;
    this.sleepEl.querySelector('button')!.onclick = () => this.onWake?.();
    this.bankEl = document.createElement('span');
    this.bankEl.className = 'dim';
    ui.append(this.needsEl, this.trackerEl, this.feedEl, this.promptEl, this.fadeEl, this.sleepEl);
    if (touch) this.promptEl.classList.add('is-touch');
  }

  /** Small bank-balance chip next to cash. */
  get bankChip() {
    return this.bankEl;
  }

  setNeeds(n: Needs) {
    for (const def of NEED_UI) {
      const row = this.bars.get(def.key)!;
      const v = n[def.key];
      const bar = row.querySelector('i') as HTMLElement;
      bar.style.width = `${v}%`;
      row.classList.toggle('low', v < 25);
      row.title = `${def.label}: ${Math.round(v)}`;
    }
  }

  setTracker(title: string | null, objective: string, distance: number | null, extra = '') {
    if (!title) {
      this.trackerEl.style.display = 'none';
      return;
    }
    this.trackerEl.style.display = '';
    const d = distance == null ? '' : distance < 1000 ? `${Math.round(distance)} m` : `${(distance / 1000).toFixed(1)} km`;
    this.trackerEl.innerHTML = `<small></small><b></b>${d ? `<span class="dist">${d}</span>` : ''}${extra ? `<em></em>` : ''}`;
    this.trackerEl.querySelector('small')!.textContent = title;
    this.trackerEl.querySelector('b')!.textContent = objective;
    if (extra) this.trackerEl.querySelector('em')!.textContent = extra;
  }

  /** Called with the kind of every notification shown (the game plays a sound for it). */
  onNote?: (kind: string) => void;

  notify(text: string, kind: string) {
    this.onNote?.(kind);
    const el = document.createElement('div');
    el.className = `note ${kind}`;
    el.textContent = text;
    this.feedEl.prepend(el);
    while (this.feedEl.children.length > 4) this.feedEl.lastElementChild!.remove();
    setTimeout(() => el.classList.add('out'), kind === 'quest' ? 6500 : 4000);
    setTimeout(() => el.remove(), kind === 'quest' ? 7200 : 4700);
  }

  setPrompt(label: string | null, key = 'E') {
    if (!label) {
      this.promptEl.style.display = 'none';
      return;
    }
    this.promptEl.style.display = '';
    this.promptEl.innerHTML = `<kbd>${key}</kbd><span></span>`;
    this.promptEl.querySelector('span')!.textContent = label;
  }

  /** Fades to black, runs `during`, then fades back. */
  async fade(during: () => Promise<void> | void, ms = 350) {
    this.fadeEl.classList.add('on');
    await new Promise((r) => setTimeout(r, ms));
    try {
      await during();
    } finally {
      this.fadeEl.classList.remove('on');
    }
  }

  setSleeping(on: boolean, info = '') {
    this.sleepEl.classList.toggle('on', on);
    this.sleepEl.querySelector('small')!.textContent = info;
  }
}
