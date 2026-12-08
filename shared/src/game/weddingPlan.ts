/** The Wedding app (RELATIONSHIP.md "Wedding"): budget tiers. The server charges from this table (E9). */
export type WeddingTier = 'simple' | 'classic' | 'grand';

export interface WeddingTierDef {
  label: string;
  price: number;
  guests: number;
  blurb: string;
}

export const WEDDING_TIERS: Record<WeddingTier, WeddingTierDef> = {
  simple: { label: 'Simple', price: 150000, guests: 40, blurb: 'Terrace haldi, a small hall, family and close friends.' },
  classic: { label: 'Classic', price: 350000, guests: 120, blurb: 'A proper sangeet hall, a decorated mandap, a caterer who does not run out of jalebi.' },
  grand: { label: 'Grand', price: 600000, guests: 300, blurb: 'Dhol, a horse, a band, flower arches, and a reception people will talk about for years.' },
};

/** Minimum trust (either of you) for an NPC to make the guest list. */
export const GUEST_TRUST = 20;

export interface WeddingGuest {
  id: string;
  name: string;
  title: string;
  /** Trust of [sarang, anna]. */
  trust: [number, number];
}
