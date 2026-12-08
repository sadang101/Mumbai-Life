import './act2.ts'; // its dialogues must exist before the trust marks below are applied
import { DIALOGUES } from './dialogues.ts';
import { QUESTS, QUEST_BY_ID } from './quests.ts';
import type { DialogueDef, QuestDef } from './types.ts';

/**
 * Trust between Sarang and Anna (RELATIONSHIP.md "Trust"): the conversations that repair it, and the
 * trust values on choices that already exist elsewhere in the story. Registered on import.
 *
 * Authoring rule: a choice with `trust` or `big` must also `set` a flag (the server recognises the
 * picked choice by its flags, see dialogueTrust()).
 */

const dialogues: DialogueDef[] = [
  // You made a big decision alone. Either of you can start this from the partner menu ("Talk it out").
  {
    id: 'argument_talk',
    lines: [
      { s: 'narrator', t: 'It has been sitting between you all day, like a third person at the table.' },
      { s: 'partner', t: 'You decided that without me. I heard it from the street before I heard it from you.' },
      {
        s: 'narrator', t: 'What do you say?',
        choices: [
          { t: '"You’re right. I should have waited for you. I’m sorry."', set: { argument: 'sorry' }, trust: 6, next: 3 },
          { t: '"There was no time. Sit, I’ll tell you all of it, start to end."', set: { argument: 'explained' }, trust: 3, next: 5 },
          { t: '"I don’t need permission to live my life."', set: { argument: 'defiant' }, trust: -4, next: 7 },
        ],
      },
      { s: 'partner', t: 'That’s all I wanted to hear. Next time, one phone call. Even from the middle of it.' },
      { s: 'narrator', t: 'The third person at the table gets up and leaves.', end: true },
      { s: 'narrator', t: 'You tell it properly this time, including the parts that don’t make you look good.' },
      { s: 'partner', t: 'Okay. I’d probably have done the same. I just hate finding out second.', end: true },
      { s: 'partner', t: 'No. You don’t. But I thought we were doing this city together.' },
      { s: 'narrator', t: 'Nobody shouts. That is somehow worse.', end: true },
    ],
  },
  // The same evening from the other chair: your partner decided alone.
  {
    id: 'argument_hear',
    lines: [
      { s: 'narrator', t: 'You have been rehearsing this in your head since the afternoon.' },
      { s: 'me', t: 'You decided that without me.' },
      { s: 'partner', t: 'I know. It happened fast. I kept thinking I’d tell you after.' },
      {
        s: 'narrator', t: 'What do you say?',
        choices: [
          { t: '"I was scared for you, that’s all. Call me first next time."', set: { argument_heard: 'kind' }, trust: 3, next: 4 },
          { t: '"Fine. Just don’t expect me to clean up after it."', set: { argument_heard: 'cold' }, trust: -3, next: 6 },
        ],
      },
      { s: 'partner', t: 'First call. Promise.' },
      { s: 'narrator', t: 'You split a cutting chai. It is over.', end: true },
      { s: 'partner', t: 'I didn’t ask you to.' },
      { s: 'narrator', t: 'It is over. It doesn’t feel over.', end: true },
    ],
  },
  // "Something's wrong": trust has run low. The long talk on the sea wall.
  {
    id: 'heart_to_heart',
    lines: [
      { s: 'narrator', t: 'Marine Drive again. The same sea, the same tetrapods. You sit a little further apart than last time.' },
      { s: 'partner', t: 'When did we start keeping things from each other? I’m asking honestly. I can’t find the day.', only: 'sarang' },
      { s: 'partner', t: 'I have a list in my head of things I didn’t tell you. It got long. I don’t like who that makes me.', only: 'anna' },
      {
        s: 'narrator', t: 'What do you say?',
        choices: [
          { t: 'Tell everything. Every decision, every lie, even the small ones.', set: { heart_to_heart: 'everything' }, next: 4 },
          { t: '"I can’t undo it. But from tonight, nothing hidden. Ask me anything."', set: { heart_to_heart: 'from_now' }, next: 6 },
        ],
      },
      { s: 'narrator', t: 'It takes an hour. Twice one of you gets up to leave, and sits back down.' },
      { s: 'partner', t: 'Okay. That was horrible. Thank you.', next: 8 },
      { s: 'partner', t: 'Anything?' },
      { s: 'me', t: 'Anything.' },
      { s: 'narrator', t: 'The lights of the Queen’s Necklace come on, one stretch at a time. You move a little closer on the wall.', end: true },
    ],
  },
];

const quests: QuestDef[] = [
  {
    id: 'rel_something_wrong', act: 2, chapter: 'Us', title: 'Something’s Wrong', who: 'both', side: true,
    summary: 'You have both been deciding things alone. It is starting to show.',
    requires: { flag: 'trust_low' },
    steps: [
      { k: 'together', place: 'marine_drive', radius: 60, text: 'Meet {partner} at Marine Drive' },
      { k: 'talk', npc: 'partner', dialogue: 'heart_to_heart', text: 'Have the long talk with {partner}' },
    ],
    reward: { mood: 15, flags: { made_up: true } },
    outro: 'Trust is not a thing you have. It is a thing you keep doing.',
  },
];

/** Trust values for choices that live in other story files: [dialogue id, flag, value, patch]. */
const marks: [string, string, string | number | boolean, { trust?: number; big?: boolean }][] = [
  // Chai on the Terrace: what you promise each other on the first evening.
  ['terrace', 'terrace_pact', 'backs', { trust: 5 }],
  ['terrace', 'terrace_pact', 'car', { trust: 2 }],
  // Marine Drive (Act 2).
  ['marine_talk', 'marine_promise', 'stay', { trust: 4 }],
  ['marine_talk', 'marine_promise', 'return', { trust: 3 }],
  ['marine_talk', 'marine_promise', 'quiet', { trust: 1 }],
  // Owing a gangster's fixer a favour, and lending him your delivery ID, are decisions for two.
  ['hafta', 'hafta', 'vicky', { big: true }],
  ['vicky_favour', 'lent_id', true, { big: true }],
];

function register() {
  if (QUEST_BY_ID.rel_something_wrong) return;
  for (const d of dialogues) DIALOGUES[d.id] = d;
  for (const q of quests) {
    QUESTS.push(q);
    QUEST_BY_ID[q.id] = q;
  }
  for (const [id, flag, value, patch] of marks) {
    for (const d of [DIALOGUES[id], DIALOGUES[`${id}@sarang`], DIALOGUES[`${id}@anna`]]) {
      for (const line of d?.lines ?? []) {
        for (const c of line.choices ?? []) if (c.set?.[flag] === value) Object.assign(c, patch);
      }
    }
  }
}

register();

/** Which "talk it out" conversation a player gets: their own decision, or their partner's. */
export function argumentDialogue(me: string, decidedBy: unknown) {
  return decidedBy === me ? 'argument_talk' : 'argument_hear';
}
