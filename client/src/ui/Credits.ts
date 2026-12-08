/**
 * The end credits (Epilogue, quest ep_sapno sets flag `story_done`). Shown once per player per
 * browser, slowly scrolling: the ending you reached, the cast, and a button back to the city, which
 * keeps going. Click, Space, Enter or Esc skips to the button.
 */
const ENDINGS: Record<string, [string, string]> = {
  ordinary: ['Ending A', 'The Ordinary Life'],
  empire: ['Ending B', 'The Business Empire'],
  underworld: ['Ending C', 'The Underworld'],
  truth: ['Ending D', 'The Truth'],
  together: ['Ending E', 'Together, Always'],
  apart: ['Hidden ending', 'Two Monsoons'],
  city: ['Hidden ending', 'The City Testifies'],
  raja: ['Hidden ending', 'Raja of the Docks'],
};

const CAST: [string, string][] = [
  ['Ramu Kaka', 'who gave two strangers a room'],
  ['Fatima Aunty', 'kheema pav, and the truth'],
  ['Chotu', 'who wrote down a number plate'],
  ['Inspector Prakash Kadam', 'one honest policeman'],
  ['Advocate Nandini Desai', 'who read forty pages standing up'],
  ['Thomas Joseph', 'who wrote it down first'],
  ['Kabir Ansari', 'cellmate, then family'],
  ['Pinto', 'engines, and raincoats'],
  ['Lucky Rao', 'rule four'],
  ['Meera Iyer', 'who came and said it to your face'],
  ['Vicky Shetty', 'the 8:14 fast'],
  ['Sunil', 'who held the candle'],
  ['Aaji, Papa and Mummy', 'who let you go'],
];

export function rollCredits(ui: HTMLElement, opts: { me: string; partner: string; finale?: string; days: number; onDone: () => void }) {
  const end = ENDINGS[opts.finale ?? ''] ?? ['', ''];
  const root = document.createElement('div');
  root.className = 'credits';
  const cast = CAST.map(([n, w]) => `<li><b>${n}</b><span>${w}</span></li>`).join('');
  root.innerHTML = `
    <div class="cr-roll">
      <p class="cr-small">Mumbai Life</p>
      <h1>Sapno Ka Sheher</h1>
      <p class="cr-small">City of Dreams</p>
      ${end[1] ? `<p class="cr-end"><small>${end[0]}</small>${end[1]}</p>` : ''}
      <p class="cr-line">${opts.me} and ${opts.partner}</p>
      <p class="cr-small">${opts.days} days in Mumbai</p>
      <h2>With</h2>
      <ul>${cast}</ul>
      <h2>And</h2>
      <p class="cr-line">Every commuter on the 8:14 fast, every chai at Dadar, and the rain.</p>
      <p class="cr-fin">The city keeps going.</p>
      <button class="opt cr-go">Back to Mumbai</button>
    </div>`;
  ui.appendChild(root);
  const roll = root.querySelector<HTMLElement>('.cr-roll')!;
  // Where the roll stops: its last line (the button) a little below the middle of the screen.
  const stopAt = () => window.innerHeight * 0.7 - roll.offsetHeight;
  let y = window.innerHeight;
  let last = performance.now();
  let done = false;
  let raf = 0;
  const tick = (t: number) => {
    const dt = Math.min(0.1, (t - last) / 1000);
    last = t;
    const stop = stopAt();
    y = Math.max(stop, y - dt * 46);
    roll.style.transform = `translateY(${y}px)`;
    if (y > stop) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  const skip = () => {
    y = stopAt();
    roll.style.transform = `translateY(${y}px)`;
  };
  const close = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', key, true);
    root.classList.add('out');
    setTimeout(() => root.remove(), 600);
    opts.onDone();
  };
  const key = (e: KeyboardEvent) => {
    if (!['Space', 'Enter', 'Escape'].includes(e.code)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Enter' && y <= stopAt() + 1) close();
    else skip();
  };
  window.addEventListener('keydown', key, true);
  root.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('.cr-go')) return;
    skip();
  });
  root.querySelector<HTMLButtonElement>('.cr-go')!.onclick = close;
  return { close, root };
}
