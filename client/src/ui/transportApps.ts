import * as THREE from 'three';
import { VEHICLE_SPECS, formatClock, nextDepartures, toGameTime, travelMinutes, type RailLineData, type RunProfile } from '@ml/shared';
import type { PlacesData } from '../game/PlacesData.ts';
import type { PlayerState } from '../game/PlayerState.ts';
import { RIDE_TYPES, type Transport } from '../game/Transport.ts';
import type { Trains } from '../world/Trains.ts';
import { CAR_COLORS } from '../world/vehicleModels.ts';
import type { Phone } from './Phone.ts';

const rupees = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
function el(html: string) {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild as HTMLElement;
}

export interface TransportAppsCtx {
  state: PlayerState;
  me: string;
  places: PlacesData;
  transport: Transport;
  trains: Trains;
  stations: { n: string; x: number; z: number; k: string }[];
  gameMinutes: () => number;
  player: () => THREE.Vector3;
}

/** Destinations offered in the ride app: story places, stations and a few city favourites. */
function destinations(ctx: TransportAppsCtx) {
  const out: { name: string; pos: THREE.Vector3 }[] = [];
  const add = (name: string, id: string) => {
    const p = ctx.places.pos(id, ctx.me);
    if (p) out.push({ name, pos: p });
  };
  add('Home (Shanti Niwas)', 'chawl_gate');
  add("Fatima Aunty's stall", 'fatima_stall');
  add('Kamala Mills (office)', 'office');
  add("Meera's café", 'meera_cafe');
  add('Dadar market', 'vicky_hangout');
  add('Police station', 'police_station');
  add('Hospital', 'hospital');
  for (const s of ctx.stations.filter((s) => s.k === 'rail')) out.push({ name: `${s.n} station`, pos: new THREE.Vector3(s.x, 0, s.z) });
  return out;
}

export function uberApp(ctx: TransportAppsCtx) {
  return (body: HTMLElement) => {
    const dests = destinations(ctx);
    const p = ctx.player();
    dests.sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p));
    body.innerHTML = '';
    const status = ctx.transport.status();
    if (status && ctx.transport.mode !== 'drive' && ctx.transport.mode !== 'train') {
      const card = el(`<div class="card"><small>Current ride</small><h4></h4><p class="tip"></p><button class="ghost">Cancel ride</button></div>`);
      card.querySelector('h4')!.textContent = status.title;
      card.querySelector('p')!.textContent = status.text;
      card.querySelector('button')!.onclick = () => { ctx.transport.cancelRide(); uberApp(ctx)(body); };
      body.appendChild(card);
      return;
    }
    const search = el('<input class="search" placeholder="Where to?" />') as HTMLInputElement;
    search.addEventListener('keydown', (e) => e.stopPropagation());
    body.appendChild(search);
    const list = el('<div></div>');
    body.appendChild(list);
    const render = () => {
      list.innerHTML = '';
      const q = search.value.toLowerCase();
      for (const d of dests.filter((d) => d.name.toLowerCase().includes(q)).slice(0, 12)) {
        const km = d.pos.distanceTo(p) / 1000;
        if (km < 0.15) continue;
        const row = el(`<div class="card dest"><h4></h4><small>${km.toFixed(1)} km away</small><div class="actions"></div></div>`);
        row.querySelector('h4')!.textContent = d.name;
        const actions = row.querySelector('.actions')!;
        for (const t of RIDE_TYPES) {
          const est = Math.round(t.base + t.perKm * km * 1.3);
          const b = el(`<button class="${t.id === 'auto' ? 'buy' : 'ghost'}">${t.id === 'auto' ? '🛺' : '🚕'} ${t.name} ~${rupees(est)}</button>`);
          b.onclick = () => {
            const qte = ctx.transport.quote(t, d.pos);
            if (!qte) return;
            ctx.transport.requestRide(t, d.pos, d.name);
            uberApp(ctx)(body);
          };
          actions.appendChild(b);
        }
        list.appendChild(row);
      }
    };
    search.oninput = render;
    render();
  };
}

export function wheelsApp(ctx: TransportAppsCtx) {
  return (body: HTMLElement) => {
    const s = ctx.state;
    let color = CAR_COLORS[4];
    const render = () => {
      body.innerHTML = '';
      const owned = s.save.vehicles ?? [];
      body.appendChild(el('<h4 class="section">Your garage</h4>'));
      if (!owned.length) body.appendChild(el('<p class="tip">No vehicles yet. A used scooter makes deliveries much faster.</p>'));
      for (const v of owned) {
        const spec = VEHICLE_SPECS[v.kind];
        const d = Math.hypot(v.x - ctx.player().x, v.z - ctx.player().z);
        body.appendChild(el(`<div class="card"><h4>${v.kind === 'scooter' ? '🛵' : '🚗'} ${spec.name}</h4><p class="tip">Parked ${d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(1) + ' km'} away · fuel ${v.fuel.toFixed(1)}/${spec.tank} L</p></div>`));
      }
      body.appendChild(el('<h4 class="section">Dealer · delivered to your home</h4>'));
      const swatches = el('<div class="chips"></div>');
      for (const c of CAR_COLORS) {
        const b = document.createElement('button');
        b.className = `opt ${c === color ? 'on' : ''}`;
        b.style.background = `#${c.toString(16).padStart(6, '0')}`;
        b.style.minWidth = '34px';
        b.onclick = () => { color = c; render(); };
        swatches.appendChild(b);
      }
      body.appendChild(swatches);
      for (const spec of Object.values(VEHICLE_SPECS)) {
        const card = el(`<div class="card"><h4>${spec.kind === 'scooter' ? '🛵' : '🚗'} ${spec.name}</h4><p class="tip"></p><div class="meta">${rupees(spec.price)} · ${spec.mileage} km/L · top ${Math.round(spec.top * 3.6)} km/h</div></div>`);
        card.querySelector('p')!.textContent = spec.desc;
        const b = el('<button class="buy">Buy</button>') as HTMLButtonElement;
        b.disabled = s.save.money + s.save.bank < spec.price;
        b.onclick = () => s.act({ k: 'buy_vehicle', kind: spec.kind, color });
        card.appendChild(b);
        body.appendChild(card);
      }
    };
    render();
    return s.onChange(render);
  };
}

/** UTS: buy train tickets and passes. */
export function utsApp(ctx: TransportAppsCtx) {
  return (body: HTMLElement) => {
    const s = ctx.state;
    const render = () => {
      const day = toGameTime(ctx.gameMinutes()).day;
      const pass = Number(s.save.flags.pass_until ?? 0);
      body.innerHTML = '';
      body.appendChild(el(`<div class="bank-card" style="background:linear-gradient(135deg,#0d47a1,#1565c0)"><small>Tickets in hand</small><b>${s.save.inventory.local_ticket ?? 0}</b><span>${pass >= day ? `Monthly pass valid until Day ${pass}` : 'No pass'}</span></div>`));
      const t = el('<div class="card"><h4>🎫 Single journey · second class</h4><p class="tip">Any station to any station. Ticket checkers fine ticketless travellers ₹250.</p><button class="buy">Buy · ₹10</button></div>');
      t.querySelector('button')!.onclick = () => s.act({ k: 'buy', shop: 'uts', item: 'local_ticket', qty: 1 });
      const p = el('<div class="card"><h4>🪪 Monthly pass</h4><p class="tip">Unlimited second-class rides for 30 days.</p><button class="buy">Buy · ₹150</button></div>');
      p.querySelector('button')!.onclick = () => s.act({ k: 'buy', shop: 'uts', item: 'local_pass', qty: 1 });
      body.append(t, p);
    };
    render();
    return s.onChange(render);
  };
}

/** Mindicator's Trains tab: next departures from a station and a simple route planner. */
export function buildTrainsTab(body: HTMLElement, ctx: TransportAppsCtx) {
  const lines: { data: RailLineData; prof: { 1: RunProfile; [-1]: RunProfile } }[] = [...ctx.trains.lines.values()].map((l) => ({ data: l.data, prof: l.prof }));
  const allStations = [...new Set(lines.flatMap((l) => l.data.stops.map((s) => s.n)))];
  const p = ctx.player();
  const nearest = ctx.stations.filter((s) => s.k === 'rail').sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]?.n ?? allStations[0];
  const wrap = el(`<div class="mind-list">
    <div class="field-row"><select class="from"></select><span style="align-self:center">→</span><select class="to"><option value="">Any</option></select></div>
    <div class="deps"></div></div>`);
  const from = wrap.querySelector<HTMLSelectElement>('.from')!, to = wrap.querySelector<HTMLSelectElement>('.to')!;
  for (const n of allStations.sort()) {
    from.appendChild(new Option(n, n, false, n === nearest));
    to.appendChild(new Option(n, n));
  }
  const deps = wrap.querySelector<HTMLElement>('.deps')!;
  const render = () => {
    deps.innerHTML = '';
    const gm = ctx.gameMinutes();
    let any = false;
    for (const l of lines) {
      for (const dir of [1, -1] as const) {
        const prof = l.prof[dir];
        if (!prof.names.includes(from.value)) continue;
        if (to.value && !(prof.names.indexOf(to.value) > prof.names.indexOf(from.value))) continue;
        const next = nextDepartures(l.data, dir, prof, from.value, gm, 3);
        if (!next.length) continue;
        any = true;
        const term = prof.names[prof.names.length - 1];
        const tm = to.value ? travelMinutes(prof, from.value, to.value) : null;
        const card = el(`<div class="card"><small style="color:${l.data.color}">${l.data.name} · Slow</small><h4>→ ${term}</h4></div>`);
        for (const d of next) {
          const mins = Math.max(0, Math.round(d.at - gm));
          card.appendChild(el(`<div class="txn"><span><b>${formatClock(d.at)}</b><small>${mins === 0 ? 'Departing now' : `in ${mins} min`}${tm ? ` · arrives ${formatClock(d.at + tm)}` : ''}</small></span><em class="pos">${mins <= 2 ? 'Run!' : ''}</em></div>`));
        }
        deps.appendChild(card);
      }
    }
    if (!any) deps.appendChild(el(`<p class="tip">${to.value ? 'No direct train between these stations. Change at Dadar or CSMT.' : 'No more trains tonight. Service runs 4:30 AM to 1:00 AM.'}</p>`));
    deps.appendChild(el('<p class="tip">Board at any open door while a train stands at the platform (press E). Buy tickets in the UTS app.</p>'));
  };
  from.onchange = to.onchange = render;
  render();
  const timer = window.setInterval(render, 5000);
  body.appendChild(wrap);
  return () => clearInterval(timer);
}

export function registerTransportApps(phone: Phone, ctx: TransportAppsCtx) {
  phone.register('uber', uberApp(ctx));
  phone.register('wheels', wheelsApp(ctx));
  phone.register('uts', utsApp(ctx));
  phone.trainsTab = (body) => buildTrainsTab(body, ctx);
}
