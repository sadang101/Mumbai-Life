import { Modal } from './Panels.ts';
import type { Sound } from '../engine/Sound.ts';

/**
 * The game menu (Esc, or the gear button): sound, graphics, the controls, a way out when you are
 * stuck, and signing out. The city does not stop while it is open (your partner is still playing),
 * so it says "Menu", not "Paused".
 */
export interface PauseMenuHost {
  ui: HTMLElement;
  sound: Sound;
  touch: boolean;
  /** The camera, for look speed and the inverted-look switch. */
  rig: { lookSpeed: number; invertY: boolean };
  /** Name of the graphics level this session is running with. */
  quality: string;
  /** Why "I'm stuck" is not available right now, or null when it is. */
  stuckBlocked(): string | null;
  /** Moves you back to the street outside your home. */
  unstick(): void;
  /** Sends a development command (only shown on a development build). */
  dev?(command: string): void;
  onClose(): void;
}

const KEYS: [string, string][] = [
  ['W A S D', 'Walk'],
  ['Shift', 'Run'],
  ['Space', 'Jump · climb onto a balcony (face the wall under it) or over its rail · brake in a vehicle'],
  ['Walk into a door', 'Catch a train (it can be crawling out); walk out at a stop to get off'],
  ['Mouse', 'Look around (click the city first)'],
  ['Scroll', 'Zoom the camera'],
  ['E', 'Use, talk, get in or out · sit down on a train'],
  ['B', 'Hop on or off your bicycle'],
  ['V', 'First person / third person'],
  ['P', 'Phone (P, Esc or a click outside puts it away)'],
  ['M', 'Map (or click the minimap; Esc or M closes it)'],
  ['I', 'Bag'],
  ['Enter', 'Chat with your partner'],
  ['J', 'Skip a ride or a scene'],
  ['Esc', 'Close a window · this menu'],
];
const TOUCH: [string, string][] = [
  ['Left thumb', 'Walk (push further to run)'],
  ['Drag on the city', 'Look around'],
  ['Pinch', 'Zoom the camera'],
  ['Hand button', 'Use, talk, get in or out'],
  ['Cycle button', 'Hop on or off your bicycle'],
  ['Phone button', 'Phone and apps'],
  ['Tap the minimap', 'The city map'],
  ['Bag button', 'What you are carrying'],
];

const DEV: [string, string][] = [
  ['/time 18:30', 'Jump to a time of day'],
  ['/day 22', 'Jump to a day'],
  ['/money 5000', 'Cash in hand'],
  ['/bank 50000', 'Money in the bank'],
  ['/need hunger 100', 'Set hunger, energy or mood'],
  ['/tp chawl_gate', 'Go to a place by its id'],
  ['/quest done a2_bag', 'Mark a chapter finished'],
  ['/flag act2_bag_done', 'Set a story flag'],
  ['/bond 60 dating', 'Bond and relationship stage'],
  ['/trust 70', 'Trust between the two of you'],
  ['/wanted 3', 'Police stars'],
  ['/release', 'Out of jail'],
  ['/reset', 'Start this character again'],
];

function section(title: string) {
  const s = document.createElement('section');
  s.className = 'menu-sec';
  const h = document.createElement('h4');
  h.textContent = title;
  s.appendChild(h);
  return s;
}

function table(rows: [string, string][], onPick?: (key: string) => void) {
  const t = document.createElement('div');
  t.className = 'menu-keys';
  for (const [k, what] of rows) {
    const key = document.createElement(onPick ? 'button' : 'kbd');
    key.textContent = k;
    if (onPick) (key as HTMLButtonElement).onclick = () => onPick(k);
    const d = document.createElement('span');
    d.textContent = what;
    t.append(key, d);
  }
  return t;
}

export function openPauseMenu(h: PauseMenuHost) {
  const m = new Modal(h.ui, 'Menu', 'The city keeps moving while this is open');
  m.root.classList.add('menu');
  m.onClose = h.onClose;

  // --- Sound
  const snd = section('Sound');
  const vol = document.createElement('label');
  vol.className = 'menu-line';
  vol.innerHTML = '<span>Volume</span><input type="range" min="0" max="100" step="1" /><b></b>';
  const slider = vol.querySelector('input')!;
  const pct = vol.querySelector('b')!;
  slider.value = String(Math.round(h.sound.volume * 100));
  pct.textContent = `${slider.value}%`;
  slider.oninput = () => {
    h.sound.volume = Number(slider.value) / 100;
    pct.textContent = `${slider.value}%`;
  };
  slider.onchange = () => h.sound.cue('money');
  const mus = document.createElement('label');
  mus.className = 'menu-line';
  mus.innerHTML = '<span>Music</span><input type="range" min="0" max="100" step="1" /><b></b>';
  const musIn = mus.querySelector('input')!;
  const musOut = mus.querySelector('b')!;
  const musText = () => (musOut.textContent = musIn.value === '0' ? 'Off' : `${musIn.value}%`);
  musIn.value = String(Math.round(h.sound.music * 100));
  musText();
  musIn.oninput = () => {
    h.sound.music = Number(musIn.value) / 100;
    musText();
  };
  const amb = document.createElement('label');
  amb.className = 'menu-line';
  amb.innerHTML = '<span>City sounds (traffic, crowd, horns)</span><input type="checkbox" />';
  const ambBox = amb.querySelector('input')!;
  ambBox.checked = h.sound.ambience;
  ambBox.onchange = () => (h.sound.ambience = ambBox.checked);
  snd.append(vol, mus, amb);

  // --- Graphics
  const gfx = section('Graphics');
  const gl = document.createElement('label');
  gl.className = 'menu-line';
  gl.innerHTML = `<span>Detail <small>now running: ${h.quality}</small></span><select>
    <option value="auto">Auto</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low (fastest)</option></select>`;
  const sel = gl.querySelector('select')!;
  let saved = 'auto';
  try {
    saved = localStorage.getItem('ml.quality') ?? 'auto';
  } catch {
    /* private mode */
  }
  sel.value = saved;
  const note = document.createElement('p');
  note.className = 'menu-note';
  note.textContent = 'If the game feels slow, pick Low. A new level takes effect after you sign in again.';
  const apply = document.createElement('button');
  apply.className = 'opt';
  apply.textContent = 'Save and sign in again';
  apply.hidden = true;
  sel.onchange = () => {
    try {
      localStorage.setItem('ml.quality', sel.value);
    } catch {
      /* private mode */
    }
    apply.hidden = sel.value === saved;
  };
  apply.onclick = () => location.reload();
  gfx.append(gl, note, apply);

  // --- Controls
  const ctl = section('Controls');
  const save = (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode */
    }
  };
  const look = document.createElement('label');
  look.className = 'menu-line';
  look.innerHTML = '<span>Look speed</span><input type="range" min="30" max="250" step="5" /><b></b>';
  const lookIn = look.querySelector('input')!;
  const lookOut = look.querySelector('b')!;
  lookIn.value = String(Math.round(h.rig.lookSpeed * 100));
  lookOut.textContent = `${lookIn.value}%`;
  lookIn.oninput = () => {
    h.rig.lookSpeed = Number(lookIn.value) / 100;
    lookOut.textContent = `${lookIn.value}%`;
    save('ml.look', String(h.rig.lookSpeed));
  };
  const inv = document.createElement('label');
  inv.className = 'menu-line';
  inv.innerHTML = '<span>Invert up and down</span><input type="checkbox" />';
  const invBox = inv.querySelector('input')!;
  invBox.checked = h.rig.invertY;
  invBox.onchange = () => {
    h.rig.invertY = invBox.checked;
    save('ml.invertY', invBox.checked ? '1' : '0');
  };
  ctl.append(look, inv);
  ctl.appendChild(table(h.touch ? TOUCH : KEYS));

  // --- Help
  const help = section('Help');
  const stuck = document.createElement('button');
  stuck.className = 'opt';
  stuck.textContent = "🧭 I'm stuck — take me home";
  const why = h.stuckBlocked();
  const stuckNote = document.createElement('p');
  stuckNote.className = 'menu-note';
  stuckNote.textContent = why ?? 'Puts you back on the street outside your building. Use it if you are wedged somewhere or cannot find a way out.';
  stuck.disabled = !!why;
  stuck.onclick = () => {
    m.close();
    h.unstick();
  };
  const out = document.createElement('button');
  out.className = 'opt';
  out.textContent = '🚪 Sign out';
  out.onclick = () => location.reload();
  const outNote = document.createElement('p');
  outNote.className = 'menu-note';
  outNote.textContent = 'Your progress is saved as you play; signing out loses nothing.';
  help.append(stuck, stuckNote, out, outNote);

  m.body.append(snd, gfx, ctl, help);

  // --- Testing (development builds only)
  if (h.dev) {
    const dev = section('Testing shortcuts');
    const p = document.createElement('p');
    p.className = 'menu-note';
    p.textContent = 'Only on your own computer. Click one to run it as written, or type your own version in chat (Enter).';
    dev.append(p, table(DEV, (cmd) => h.dev!(cmd)));
    m.body.appendChild(dev);
  }
  return m;
}
