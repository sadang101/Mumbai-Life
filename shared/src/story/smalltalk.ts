import type { Cond } from '../game/memory.ts';

/**
 * What NPCs say when there's no story business, chosen by what they remember (NPC_MEMORY.md). The
 * client keeps the lines whose `when` passes and prefers the most specific ones (with a condition) over
 * the plain ones, so a remembered kindness or insult always shows.
 */
export interface SmallTalkLine {
  t: string;
  when?: Cond;
  anim?: string;
}

export const SMALL_TALK: Record<string, SmallTalkLine[]> = {
  chotu: [
    { t: 'Chai, ten rupees only! ...What, you don’t have ten rupees?' },
    { t: 'Western line is late again. Signal failure at Bandra. Always Bandra.' },
    { t: 'Saturday I’m going to watch the new Sher-e-Bombay movie. Balcony seat!' },
    { t: 'Everybody on the platform is talking about you, boss. You helped that lady! Respect.', when: { fact: ['chotu', 'helped'] }, anim: 'cheer' },
    { t: 'For you, first chai of the day is half price. Don’t tell anyone.', when: { trust: ['chotu', 40] }, anim: 'laugh' },
    { t: 'Hmph. Ask somebody else.', when: { trustBelow: ['chotu', -20] }, anim: 'shrug' },
  ],
  kaka: [
    { t: 'In the mill days, the siren at six woke up all of Girangaon. Now it’s mobile phones.' },
    { t: 'Water comes at six. Don’t forget to fill your bucket.' },
    { t: 'You’re eating properly, na? You look thin.' },
    { t: 'Chotu tells me you’ve been helping people on the street. Your Aaji raised you well.', when: { fact: ['kaka', 'helped'] } },
    { t: 'Rent on time, no noise after ten. You’re my favourite tenant. Don’t tell the others.', when: { trust: ['kaka', 40] }, anim: 'laugh' },
    { t: 'Fatima says you were rude to her. In this chawl we respect our elders.', when: { fact: ['kaka', 'insulted'] }, anim: 'talk_angry' },
  ],
  fatima: [
    { t: 'Kheema is ready. Sit, eat.' },
    { t: 'Rush is coming. You want to earn something tonight? Start a shift.' },
    { t: 'My husband used to say: in Mumbai, nobody sleeps hungry if they work.' },
    { t: 'There’s my regular! Extra pav for you, don’t argue.', when: { fact: ['fatima', 'regular'] }, anim: 'laugh' },
    { t: 'I heard what you did for that stranger. Good. This city runs on small kindnesses.', when: { fact: ['fatima', 'helped'] } },
    { t: 'Buy if you’re buying. I’m busy.', when: { fact: ['fatima', 'insulted'] }, anim: 'shrug' },
    { t: 'Not now. Not after the way you spoke to me.', when: { moodBelow: ['fatima', -40] }, anim: 'talk_angry' },
  ],
  vicky: [
    { t: 'Boss! What’s up? Everything set?' },
    { t: 'Busy day, boss. Money doesn’t make itself.' },
    { t: 'You and me, boss, we’re going to own this city one day. Trust me.', when: { trust: ['vicky', 30] }, anim: 'laugh' },
  ],
  meera: [{ t: 'Can’t talk, client call in five.' }, { t: 'Send me your portfolio link again?' }],
  kadam: [{ t: 'Move along. Unless you’re here to report something.' }],
  clerk_hr: [{ t: 'Ten-thirty sharp. Not ten thirty-one.' }],
  bhau: [{ t: 'Hmm.' }],
  bhau_man: [{ t: 'What are you looking at?' }],
  pinto: [{ t: 'That engine sounds like my mother-in-law.' }],
};
