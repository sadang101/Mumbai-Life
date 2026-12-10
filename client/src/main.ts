import './ui/styles.css';
import { ACCOUNTS, registerDevQuests } from '@ml/shared';
import { Game } from './game/Game.ts';
import { isTouchDevice } from './engine/Input.ts';
import { QUALITY, autoQuality, type Quality } from './game/quality.ts';
import { Connection } from './net/Connection.ts';
import type { Manifest, Overview } from './world/mapTypes.ts';

// Dev-only test quests (MISSIONS.md features); the server registers the same set when not in production.
if (import.meta.env.DEV) registerDevQuests();

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ui = document.getElementById('ui')!;

function store(key: string, value?: string) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable (private mode) */
  }
  return null;
}

const isTouch = isTouchDevice();
// CSS hook for touch-sized tap targets (systems.css), also on desktop browsers emulating a coarse pointer.
if (isTouch || window.matchMedia('(pointer: coarse)').matches) document.body.classList.add('is-touch');

/** Phones play full-screen in landscape. Needs a user gesture; iOS ignores the lock and shows the rotate prompt instead. */
function enterLandscape() {
  if (!isTouch) return;
  const el = document.documentElement;
  const fs = el.requestFullscreen?.({ navigationUI: 'hide' }) ?? Promise.resolve();
  fs.then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
    .catch(() => {
      /* not supported (iOS Safari): the rotate overlay covers portrait */
    });
}

function addRotateOverlay() {
  const el = document.createElement('div');
  el.className = 'rotate';
  el.innerHTML = '<div><div>📱</div><p>Turn your phone sideways to play</p></div>';
  document.body.appendChild(el);
}

function showLogin(): Promise<{ conn: Connection; welcome: Awaited<ReturnType<Connection['connect']>>; quality: Quality }> {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'login';
    const savedQ = (store('ml.quality') as Quality['name'] | null) ?? 'auto';
    wrap.innerHTML = `
      <form class="login-card">
        <h1>Mumbai <span>Life</span></h1>
        <p class="sub">A city of dreams. Two players. Everyone else is a bot.</p>
        <div class="who">
          ${ACCOUNTS.map((a) => `<button type="button" data-id="${a.id}">${a.displayName}<small>${a.gender === 'male' ? 'He' : 'She'} plays here</small></button>`).join('')}
        </div>
        <label class="field"><span>Secret passcode</span><input type="password" autocomplete="current-password" required /></label>
        <label class="field"><span>Graphics</span>
          <select>
            <option value="auto">Auto</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low (phones)</option>
          </select>
        </label>
        <button class="primary" type="submit">Enter Mumbai</button>
        <p class="err"></p>
      </form>`;
    ui.appendChild(wrap);
    const form = wrap.querySelector('form')!;
    const pass = form.querySelector('input')!;
    const select = form.querySelector('select')!;
    const err = form.querySelector('.err')!;
    const submit = form.querySelector<HTMLButtonElement>('.primary')!;
    select.value = savedQ;
    let who = store('ml.who') ?? '';
    const whoBtns = form.querySelectorAll<HTMLButtonElement>('.who button');
    const pick = (id: string) => {
      who = id;
      whoBtns.forEach((b) => b.classList.toggle('on', b.dataset.id === id));
      pass.focus();
    };
    whoBtns.forEach((b) => (b.onclick = () => pick(b.dataset.id!)));
    if (who) pick(who);

    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!who) {
        err.textContent = 'Choose who you are.';
        return;
      }
      submit.disabled = true;
      err.textContent = '';
      enterLandscape();
      const conn = new Connection();
      try {
        const welcome = await conn.connect(who, pass.value);
        store('ml.who', who);
        store('ml.quality', select.value);
        const qName = select.value === 'auto' ? autoQuality() : (select.value as Quality['name']);
        wrap.remove();
        resolve({ conn, welcome, quality: QUALITY[qName] });
      } catch (ex) {
        err.textContent = (ex as Error).message;
        submit.disabled = false;
      }
    };
  });
}

function showLoading() {
  const el = document.createElement('div');
  el.className = 'loading';
  el.innerHTML = `<div class="box"><h2 style="margin:0">Mumbai <span style="color:var(--accent)">Life</span></h2><div class="bar"><i></i></div><div class="tip">Loading…</div></div>`;
  ui.appendChild(el);
  const bar = el.querySelector<HTMLElement>('.bar i')!;
  const tip = el.querySelector<HTMLElement>('.tip')!;
  return {
    set(f: number, label: string) {
      bar.style.width = `${Math.round(f * 100)}%`;
      tip.textContent = label;
    },
    done() {
      el.classList.add('done');
      setTimeout(() => el.remove(), 700);
    },
  };
}

async function main() {
  addRotateOverlay();
  const mapPromise = Promise.all([
    fetch('/map/manifest.json').then((r) => r.json() as Promise<Manifest>),
    fetch('/map/overview.json').then((r) => r.json() as Promise<Overview>),
  ]);
  const { conn, welcome, quality } = await showLogin();
  const loading = showLoading();
  const [manifest, overview] = await mapPromise;
  const game = new Game(canvas, ui, conn, welcome, manifest, overview, quality);
  await game.init((f, label) => loading.set(f, label));
  game.start();
  loading.done();
  (window as any).game = game;
  if (import.meta.env.DEV) import('./dev/walkBot.ts').then((m) => m.installWalkBot(game));
}

main().catch((e) => {
  console.error(e);
  ui.innerHTML = `<div class="login"><div class="login-card"><h1>Something broke</h1><p class="sub"></p></div></div>`;
  ui.querySelector('.sub')!.textContent = String(e?.message ?? e);
});
