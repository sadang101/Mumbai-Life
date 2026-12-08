// Checks the whole story for broken references: every conversation ends and has no unreachable
// lines, speakers exist, chapters point at real places, characters, cutscenes, texts, jobs and items.
// Run from the repo root:  npx tsx tools/validate-story.ts
import fs from 'node:fs';
import { DIALOGUES, NPCS, NPC_BY_ID, QUESTS, QUEST_BY_ID, SCENES, TEXTS, SPEAKER_NAMES, JOB_BY_ID, ITEMS, RECIPES } from '@ml/shared';
const places = JSON.parse(fs.readFileSync('client/public/map/places.json', 'utf8')).places;
const avatars = new Set(fs.readdirSync('client/public/models/avatars'));
const P = (id: string) => id === 'home' || !!places[id];
const out: string[] = [];
const bad = (m: string) => out.push(m);
// 'ev' is the street-encounter stranger (CityEvents names them at run time).
const speakers = new Set(['me', 'partner', 'narrator', 'ev', ...Object.keys(SPEAKER_NAMES), ...NPCS.map((n) => n.id)]);
// dialogues
for (const [id, d] of Object.entries(DIALOGUES)) {
  const L = d.lines;
  if (!L.length) bad(`dialogue ${id}: empty`);
  L.forEach((l, i) => {
    if (!speakers.has(l.s)) bad(`dialogue ${id} line ${i}: unknown speaker "${l.s}"`);
    if (l.next != null && (l.next < 0 || l.next >= L.length)) bad(`dialogue ${id} line ${i}: next ${l.next} out of range`);
    if (!l.t || !l.t.trim()) bad(`dialogue ${id} line ${i}: empty text`);
    for (const c of l.choices ?? []) {
      if (c.next != null && (c.next < 0 || c.next >= L.length)) bad(`dialogue ${id} line ${i} choice "${c.t.slice(0, 24)}": next ${c.next} out of range`);
      if ((c.trust != null || c.big) && !Object.keys(c.set ?? {}).length) bad(`dialogue ${id} line ${i}: trust/big choice sets no flag`);
      if (c.money && c.money > 5000) bad(`dialogue ${id} line ${i}: money ${c.money} above the 5000 cap`);
    }
    if (l.choices?.length && l.end) bad(`dialogue ${id} line ${i}: choices on an end line`);
  });
  // reachability and termination per player
  for (const me of ['sarang', 'anna']) {
    if (id.includes('@') && !id.endsWith('@' + me)) continue;
    const seen = new Set<number>(); const stack = [0]; let ends = 0, guard = 0;
    while (stack.length && guard++ < 5000) {
      let i = stack.pop()!;
      while (i < L.length && L[i].only && L[i].only !== me) i++;
      if (i >= L.length) { ends++; continue; }
      if (seen.has(i)) continue; seen.add(i);
      const l = L[i];
      if (l.choices?.length) { for (const c of l.choices) { if (c.end) ends++; else stack.push(c.next ?? i + 1); } continue; }
      if (l.end) { ends++; continue; }
      stack.push(l.next ?? i + 1);
    }
    if (!ends) bad(`dialogue ${id} (${me}): never ends`);
    L.forEach((l, i) => { if (!seen.has(i) && (!l.only || l.only === me)) bad(`dialogue ${id} (${me}): line ${i} unreachable: "${l.t.slice(0, 40)}"`); });
  }
}
// NPCs
for (const n of NPCS) {
  if (!avatars.has(n.avatar)) bad(`npc ${n.id}: avatar ${n.avatar} missing`);
  for (const w of n.where) { if (!P(w.place)) bad(`npc ${n.id}: place ${w.place} missing`); if (w.quest && !QUEST_BY_ID[w.quest]) bad(`npc ${n.id}: quest ${w.quest} missing`); }
}
// scenes
for (const [id, s] of Object.entries(SCENES)) { if (!P(s.place)) bad(`scene ${id}: place ${s.place} missing`); for (const sh of s.shots) for (const a of sh.actors ?? []) if (!avatars.has(a.avatar)) bad(`scene ${id}: avatar ${a.avatar} missing`); }
// quests
const dlg = (id: string, where: string) => { if (!DIALOGUES[id] && !DIALOGUES[id + '@sarang'] && !DIALOGUES[id + '@anna']) bad(`${where}: dialogue ${id} missing`); };
const npcAt = (qid: string, npc: string, where: string) => {
  if (npc === 'partner') return; const n = NPC_BY_ID[npc]; if (!n) return bad(`${where}: npc ${npc} missing`);
  if (!n.where.some((w) => !w.quest || w.quest === qid)) bad(`${where}: npc ${npc} has no placement usable during ${qid}`);
};
const checkStep = (q: any, st: any, where: string) => {
  if (st.k === 'timed') { if (!st.text?.trim()) bad(`${where}: timed step has no text`); return checkStep(q, { ...st.inner, text: st.inner.text || st.text }, where); }
  if (st.place && !P(st.place)) bad(`${where}: place ${st.place} missing`);
  if (st.from && !P(st.from)) bad(`${where}: place ${st.from} missing`);
  if (['talk', 'choose'].includes(st.k)) { dlg(st.dialogue, where); npcAt(q.id, st.npc, where); }
  if (st.k === 'call' || st.k === 'agree') dlg(st.dialogue, where);
  if (st.k === 'agree' && st.argue) dlg(st.argue, where);
  if (st.k === 'scene' && !SCENES[st.id]) bad(`${where}: scene ${st.id} missing`);
  if (st.k === 'text' && !TEXTS[st.script]) bad(`${where}: text ${st.script} missing`);
  if (st.k === 'chase' && !avatars.has(st.target)) bad(`${where}: chase avatar ${st.target} missing`);
  if ((st.k === 'job' || st.k === 'take_job') && st.job && !JOB_BY_ID[st.job]) bad(`${where}: job ${st.job} missing`);
  if ((st.k === 'buy' || st.k === 'consume' || st.k === 'deliver') && st.item && !ITEMS[st.item]) bad(`${where}: item ${st.item} missing`);
  if (st.k === 'cook' && st.recipe && !RECIPES.some((r: any) => r.id === st.recipe)) bad(`${where}: recipe ${st.recipe} missing`);
  if (st.k !== 'timed' && (!st.text || !st.text.trim()) ) bad(`${where}: step has no text`);
};
for (const q of QUESTS) {
  if (q.id.startsWith('dev_')) continue;
  for (const r of q.requires?.quests ?? []) if (!QUEST_BY_ID[r]) bad(`quest ${q.id}: requires missing quest ${r}`);
  for (const b of q.branches ?? []) if (!QUEST_BY_ID[b.next]) bad(`quest ${q.id}: branch ${b.next} missing`);
  q.steps.forEach((st, i) => checkStep(q, st, `quest ${q.id} step ${i}`));
  for (const [who, steps] of Object.entries(q.roles ?? {})) (steps as any[]).forEach((st, i) => checkStep(q, st, `quest ${q.id} ${who} step ${i}`));
  if (!q.steps.length && !q.roles) bad(`quest ${q.id}: no steps`);
}
// dialogues nobody uses
const used = new Set<string>();
const collect = (st: any) => { if (st.k === 'timed') collect(st.inner); if (st.dialogue) used.add(st.dialogue); if (st.argue) used.add(st.argue); };
for (const q of QUESTS) { q.steps.forEach(collect); for (const s of Object.values(q.roles ?? {})) (s as any[]).forEach(collect); }
console.log(`${Object.keys(DIALOGUES).length} dialogues, ${QUESTS.filter((q) => !q.id.startsWith('dev_')).length} quests, ${NPCS.length} NPCs, ${Object.keys(SCENES).length} scenes, ${Object.keys(TEXTS).length} texts`);
console.log(out.length ? out.join('\n') : 'no problems found');
