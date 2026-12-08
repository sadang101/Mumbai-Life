import { NPC_BY_ID, SPEAKER_NAMES, evalCond, fillText, type Choice, type CondContext, type DialogueDef, type FlagValue, type Line, type MemEffect } from '@ml/shared';

export interface DialogueResult {
  choices: Record<string, FlagValue>;
  money: number;
  /** Memory effects carried by the choices the player picked, reported to the server. */
  mem: MemEffect[];
}

export interface DialogueContext {
  me: string;
  meName: string;
  partnerName: string;
  /** Cash + bank, to grey out choices the player can't afford. */
  funds: () => number;
  /** Memory/rep context for `when` conditions on lines and choices (NPC_MEMORY.md). */
  conds?: CondContext;
  /** Called when a line starts, so the game can animate and frame the speaker. */
  onLine?: (line: Line) => void;
  /** Is your partner beside you right now? Decisions for two (`big` choices) say so when they are not. */
  partnerHere?: () => boolean;
}

/**
 * Cinematic conversation box: letterbox bars, speaker name, typewriter text and choices.
 * Phone calls use the same flow with a call-screen header.
 */
export class DialogueUI {
  /** Every line shown, whoever asked for the conversation (the game plays a small sound). */
  onAnyLine?: () => void;
  private root: HTMLElement;
  private nameEl: HTMLElement;
  private textEl: HTMLElement;
  private choicesEl: HTMLElement;
  private hintEl: HTMLElement;
  private callEl: HTMLElement;
  private typing = 0;
  private advance: (() => void) | null = null;
  open = false;

  constructor(ui: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'dialogue';
    this.root.innerHTML = `
      <div class="bar top"></div><div class="bar bottom"></div>
      <div class="call"><div class="avatar">📞</div><div><b class="caller"></b><small>Call in progress</small></div></div>
      <div class="box"><div class="name"></div><div class="text"></div><div class="choices"></div><div class="hint">Click or press Space to continue</div></div>`;
    ui.appendChild(this.root);
    this.nameEl = this.root.querySelector('.name')!;
    this.textEl = this.root.querySelector('.text')!;
    this.choicesEl = this.root.querySelector('.choices')!;
    this.hintEl = this.root.querySelector('.hint')!;
    this.callEl = this.root.querySelector('.call')!;
    this.root.querySelector('.box')!.addEventListener('click', () => this.advance?.());
    window.addEventListener('keydown', (e) => {
      if (!this.open) return;
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE') {
        e.preventDefault();
        e.stopPropagation();
        this.advance?.();
      }
      const n = Number(e.key);
      if (n >= 1 && n <= 9) (this.choicesEl.children[n - 1] as HTMLButtonElement | undefined)?.click();
    }, true);
  }

  private speakerName(s: string, ctx: DialogueContext) {
    if (s === 'me') return ctx.meName;
    if (s === 'partner') return ctx.partnerName;
    return NPC_BY_ID[s]?.name ?? SPEAKER_NAMES[s] ?? s;
  }

  /** Plays a dialogue to the end and resolves with the flags/money from the choices made. */
  play(d: DialogueDef, ctx: DialogueContext): Promise<DialogueResult> {
    const result: DialogueResult = { choices: {}, money: 0, mem: [] };
    const lines = d.lines;
    this.open = true;
    this.root.classList.add('open');
    this.root.classList.toggle('phone', !!d.phone);
    if (d.phone) {
      const caller = lines.find((l) => l.s !== 'me' && l.s !== 'narrator');
      this.callEl.querySelector('.caller')!.textContent = caller ? this.speakerName(caller.s, ctx) : 'Unknown';
    }

    const conds: CondContext = ctx.conds ?? { view: null, flags: {}, stage: 'strangers', stageIndex: () => 0, factions: {} };

    return new Promise((resolve) => {
      const finish = () => {
        this.open = false;
        this.root.classList.remove('open');
        this.advance = null;
        resolve(result);
      };
      const show = (i: number) => {
        // Skip lines meant only for the other player, and lines gated off by a `when` condition.
        while (i < lines.length && ((lines[i].only && lines[i].only !== ctx.me) || !evalCond(lines[i].when, conds))) i++;
        if (i >= lines.length) return finish();
        const line = lines[i];
        ctx.onLine?.(line);
        this.onAnyLine?.();
        const name = this.speakerName(line.s, ctx);
        this.nameEl.textContent = name;
        this.nameEl.className = `name ${line.s === 'me' ? 'me' : line.s === 'narrator' ? 'narrator' : ''}`;
        const text = fillText(line.t, ctx.meName, ctx.partnerName);
        this.choicesEl.innerHTML = '';
        this.typeText(text);
        const next = () => {
          if (line.end) return finish();
          show(line.next ?? i + 1);
        };
        const visible = line.choices?.filter((c) => evalCond(c.when, conds)) ?? [];
        if (visible.length) {
          this.hintEl.style.display = 'none';
          this.advance = () => this.skipTyping();
          visible.forEach((c: Choice, k) => {
            const b = document.createElement('button');
            const cost = c.money && c.money < 0 ? -c.money : 0;
            const afford = cost <= ctx.funds() + result.money;
            b.innerHTML = `<span>${k + 1}</span>`;
            b.append(document.createTextNode(fillText(c.t, ctx.meName, ctx.partnerName)));
            if (c.big) {
              // RELATIONSHIP.md "Trust": deciding this alone costs trust, so say it before the click.
              const tag = document.createElement('small');
              tag.className = 'for-two';
              tag.textContent = ctx.partnerHere?.() ? 'A decision for two' : `A decision for two · ${ctx.partnerName} isn’t here`;
              b.append(tag);
            }
            b.disabled = !afford;
            if (!afford) b.title = 'Not enough money';
            b.onclick = (e) => {
              e.stopPropagation();
              if (c.set) Object.assign(result.choices, c.set);
              if (c.money) result.money += c.money;
              if (c.mem) result.mem.push(c.mem);
              if (c.end) return finish();
              show(c.next ?? i + 1);
            };
            this.choicesEl.appendChild(b);
          });
        } else {
          this.hintEl.style.display = '';
          this.advance = () => (this.typing ? this.skipTyping() : next());
        }
      };
      show(0);
    });
  }

  private fullText = '';
  private typeText(text: string) {
    this.fullText = text;
    this.textEl.textContent = '';
    let i = 0;
    clearInterval(this.typing);
    this.typing = window.setInterval(() => {
      i += 2;
      this.textEl.textContent = text.slice(0, i);
      if (i >= text.length) this.skipTyping();
    }, 18);
  }

  private skipTyping() {
    clearInterval(this.typing);
    this.typing = 0;
    this.textEl.textContent = this.fullText;
  }
}
