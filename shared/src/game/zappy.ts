/** Zappy Eats ordering from the phone (PHASE5 5A). The server owns prices, fees, timing and payouts. */

export const ZAPPY_KINDS = ['restaurant', 'udupi', 'irani_cafe', 'vada_pav_stall', 'chaat_stall', 'fatima_stall'] as const;
/** Orders only from restaurants within this many metres of where you stand. */
export const ZAPPY_RADIUS = 3000;
/** Platform fee on the food total. */
export const ZAPPY_PLATFORM = 0.05;
export const ZAPPY_BASE_FEE = 30;
/** Extra delivery charge past this distance (₹1 per 50 m). */
export const ZAPPY_FREE_M = 500;
/** Game minutes from order to the rider arriving (bot delivery). */
export const ZAPPY_ETA: [number, number] = [15, 40];
/** Game minutes the kitchen needs before a partner rider can pick up. */
export const ZAPPY_PACK: [number, number] = [6, 12];
/** A bot rider's order is thrown away this long after arriving if nobody collects. */
export const ZAPPY_EXPIRE = 180;
export const ZAPPY_REACH = 14;
export const ZAPPY_MAX_ACTIVE = 3;

export interface ZappyOrder {
  id: number;
  shop: string;
  shopName: string;
  /** Shop position (for the rider's pickup and the tracker). */
  sx: number;
  sz: number;
  items: string[];
  /** Food + fees + tip actually charged. */
  paid: number;
  /** Delivery address. */
  x: number;
  z: number;
  label: string;
  customer: string;
  placedAt: number;
  /** Game minute the kitchen finishes (partner pickup) and a bot rider arrives. */
  readyAt: number;
  eta: number;
  /** 'bot' or the partner's id (♥). */
  rider: string;
  picked: boolean;
  tip: number;
  /** Delivery fee charged (the rider's pay with the tip). */
  fee: number;
  state: 'cooking' | 'arrived';
  arrivedAt?: number;
}

export function zappyDeliveryFee(distance: number) {
  return ZAPPY_BASE_FEE + Math.round(Math.max(0, distance - ZAPPY_FREE_M) / 50);
}

export function zappyQuote(subtotal: number, distance: number, tipRate: number) {
  const fee = zappyDeliveryFee(distance);
  const platform = Math.ceil(subtotal * ZAPPY_PLATFORM);
  const tip = Math.round(subtotal * tipRate);
  return { subtotal, fee, platform, tip, total: subtotal + fee + platform + tip };
}
