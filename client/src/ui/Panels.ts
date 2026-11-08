import { ITEMS, PAY_LATER_MAX, RECIPES, REGULAR_DISCOUNT, hoodOf, shopMenu, type ItemDef } from '@ml/shared';
import type { PlayerState } from '../game/PlayerState.ts';

const rupees = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

/** A centred modal panel with a title and a close button. Only one is open at a time. */
export class Modal {
  private static current: Modal | null = null;
  readonly root: HTMLElement;
  readonly body: HTMLElement;
  onClose?: () => void;

  constructor(ui: HTMLElement, title: string, subtitle = '') {
    Modal.current?.close();
    Modal.current = this;
    this.root = document.createElement('div');
    this.root.className = 'modal';
    this.root.innerHTML = `<div class="sheet"><header><div><h3></h3><small></small></div><button class="x" title="Close (Esc)">✕</button></header><div class="body"></div></div>`;
    this.root.querySelector('h3')!.textContent = title;
    this.root.querySelector('small')!.textContent = subtitle;
    this.body = this.root.querySelector('.body')!;
    this.root.querySelector<HTMLButtonElement>('.x')!.onclick = () => this.close();
    this.root.addEventListener('click', (e) => e.target === this.root && this.close());
    ui.appendChild(this.root);
  }

  static get isOpen() {
    return !!Modal.current;
  }

  static closeCurrent() {
    Modal.current?.close();
  }

  close() {
    if (Modal.current === this) Modal.current = null;
    this.root.remove();
    this.onClose?.();
  }
}

function itemRow(item: ItemDef, right: HTMLElement, sub?: string) {
  const row = document.createElement('div');
  row.className = 'row';
  row.innerHTML = `<span class="ic">${item.icon}</span><span class="nm"><b></b><small></small></span>`;
  row.querySelector('b')!.textContent = item.name;
  const effects = [item.hunger && `🍽 +${item.hunger}`, item.energy && `⚡ +${item.energy}`, item.mood && `🙂 +${item.mood}`].filter(Boolean).join('  ');
  row.querySelector('small')!.textContent = sub ?? (effects || item.desc || '');
  row.appendChild(right);
  return row;
}

export function openShop(ui: HTMLElement, state: PlayerState, shop: { id: string; kind: string; name: string; x?: number; z?: number; cu?: string }) {
  // Menus and prices from the shared table the server charges from (PHASE5 5A).
  const menu = shopMenu(shop, shop.x != null ? hoodOf(shop.x, shop.z!) : undefined);
  const stock = menu.map((e) => e.item);
  const m = new Modal(ui, shop.name, kindLabel(shop.kind));
  const wallet = document.createElement('div');
  wallet.className = 'wallet';
  // The city remembers you (NPC_MEMORY.md): regulars get a greeting, 5% off and a small tab.
  const greet = document.createElement('div');
  greet.className = 'regular-note';
  const rows: { btn: HTMLButtonElement; later: HTMLButtonElement; price: number }[] = [];
  const render = () => {
    wallet.textContent = `Cash ${rupees(state.save.money)} · Bank ${rupees(state.save.bank)} (UPI)`;
    const v = state.memoryView;
    const regular = !!v?.regular.includes(shop.id);
    const banned = !!v?.banned.includes(shop.id);
    const owes = v?.owes[shop.id] ?? 0;
    greet.style.display = regular || banned || owes ? '' : 'none';
    greet.textContent = banned
      ? '“Settle your tab first. Then we talk.”'
      : `${owes ? `On your tab: ${rupees(owes)}. ` : ''}${regular ? '“Arre, you again! Regular price for a regular: 5% off.”' : ''}`;
    greet.classList.toggle('bad', banned);
    for (const r of rows) {
      const price = regular ? Math.floor(r.price * (1 - REGULAR_DISCOUNT)) : r.price;
      r.btn.textContent = rupees(price);
      r.btn.disabled = banned;
      r.later.style.display = regular && !banned && r.price <= PAY_LATER_MAX && owes + r.price <= PAY_LATER_MAX ? '' : 'none';
    }
    settle.style.display = owes > 0 ? '' : 'none';
    settle.textContent = `Settle tab (${rupees(owes)})`;
  };
  const settle = document.createElement('button');
  settle.className = 'ghost';
  settle.onclick = () => state.act({ k: 'settle_debt', shop: shop.id });
  m.body.append(wallet, greet);
  for (const id of stock) {
    const item = ITEMS[id];
    if (!item) continue;
    const btn = document.createElement('button');
    btn.className = 'buy';
    btn.onclick = async () => {
      btn.disabled = true;
      await state.act({ k: 'buy', shop: shop.id, item: id, qty: 1 });
      btn.disabled = false;
    };
    const later = document.createElement('button');
    later.className = 'ghost';
    later.textContent = 'Pay later';
    later.title = 'Put it on your tab (pay within 3 days)';
    later.onclick = () => state.act({ k: 'pay_later', shop: shop.id, item: id });
    const right = document.createElement('span');
    right.className = 'right';
    right.append(later, btn);
    rows.push({ btn, later, price: menu.find((e) => e.item === id)?.price ?? item.price });
    m.body.appendChild(itemRow(item, right));
  }
  m.body.appendChild(settle);
  render();
  const off = state.onChange(render);
  m.onClose = () => off();
  const tip = document.createElement('p');
  tip.className = 'tip';
  tip.textContent = 'Bought food goes to your bag. Press I to eat or drink.';
  m.body.appendChild(tip);
  return m;
}

export function kindLabel(kind: string) {
  return ({
    chai_stall: 'Chai stall', vada_pav_stall: 'Vada pav stall', fatima_stall: 'Chai & kheema pav',
    chaat_stall: 'Chaat corner', udupi: 'Udupi restaurant', irani_cafe: 'Café', restaurant: 'Restaurant',
    kirana: 'Kirana · groceries', fish_market: 'Fish & meat', flower: 'Flowers', clothes: 'Clothing store',
  } as Record<string, string>)[kind] ?? kind;
}

export function openInventory(ui: HTMLElement, state: PlayerState, give?: { label: string; can: () => boolean; act: (item: string) => void }) {
  const m = new Modal(ui, 'Your bag', 'Click to eat or drink');
  const render = () => {
    m.body.innerHTML = '';
    const entries = Object.entries(state.save.inventory).filter(([, n]) => n > 0);
    if (!entries.length) {
      m.body.innerHTML = '<p class="tip">Your bag is empty. Street stalls sell food from ₹10.</p>';
      return;
    }
    for (const [id, n] of entries) {
      const item = ITEMS[id];
      if (!item) continue;
      const right = document.createElement('div');
      right.className = 'right';
      const count = document.createElement('span');
      count.className = 'count';
      count.textContent = `×${n}`;
      right.appendChild(count);
      if (item.kind === 'food' || item.kind === 'drink') {
        const b = document.createElement('button');
        b.className = 'buy';
        b.textContent = item.kind === 'drink' ? 'Drink' : 'Eat';
        b.onclick = () => state.act({ k: 'consume', item: id });
        right.appendChild(b);
      }
      // Hand it to the partner standing next to you.
      if (give?.can()) {
        const g = document.createElement('button');
        g.className = 'ghost';
        g.textContent = give.label;
        g.onclick = () => give.act(id);
        right.appendChild(g);
      }
      m.body.appendChild(itemRow(item, right));
    }
  };
  render();
  const off = state.onChange(render);
  m.onClose = () => off();
  return m;
}

export function openKitchen(ui: HTMLElement, state: PlayerState, onCooked: (minutes: number) => void) {
  const m = new Modal(ui, 'Kitchen', 'Cook with groceries from the kirana store');
  const render = () => {
    m.body.innerHTML = '';
    const skill = Math.round(state.save.skills.cooking ?? 0);
    const head = document.createElement('div');
    head.className = 'wallet';
    head.textContent = `Cooking skill ${skill}/100`;
    m.body.appendChild(head);
    for (const r of RECIPES) {
      if (r.unlock && !state.save.flags[r.unlock]) continue;
      const dish = ITEMS[r.makes];
      const missing = Object.entries(r.needs).filter(([ing, n]) => (state.save.inventory[ing] ?? 0) < n);
      const btn = document.createElement('button');
      btn.className = 'buy';
      btn.textContent = skill < r.skill ? `Skill ${r.skill}` : 'Cook';
      btn.disabled = skill < r.skill || missing.length > 0;
      btn.onclick = async () => {
        btn.disabled = true;
        const res = await state.act({ k: 'cook', recipe: r.id });
        if (res.ok) onCooked(r.minutes);
      };
      const needs = Object.entries(r.needs).map(([ing, n]) => {
        const have = (state.save.inventory[ing] ?? 0) >= n;
        return `${have ? '✓' : '✗'} ${ITEMS[ing]?.name ?? ing}`;
      }).join(' · ');
      m.body.appendChild(itemRow(dish, btn, `${r.minutes} min · makes ${r.servings} · ${needs}`));
    }
  };
  render();
  const off = state.onChange(render);
  m.onClose = () => off();
  return m;
}

/** Simple confirm/choice sheet used for doors, beds and the like. */
export function openChoice(ui: HTMLElement, title: string, text: string, options: { label: string; primary?: boolean; act: () => void }[]) {
  const m = new Modal(ui, title);
  const p = document.createElement('p');
  p.className = 'tip';
  p.textContent = text;
  m.body.appendChild(p);
  const row = document.createElement('div');
  row.className = 'actions';
  for (const o of options) {
    const b = document.createElement('button');
    b.className = o.primary ? 'buy' : 'ghost';
    b.textContent = o.label;
    b.onclick = () => {
      m.close();
      o.act();
    };
    row.appendChild(b);
  }
  m.body.appendChild(row);
  return m;
}
