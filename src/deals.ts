import type { Chest } from './wallet';

/** What the shop sells for real money. */
export interface Deal {
  id: string;
  name: string;
  /** US dollars, in cents. */
  cents: number;
  bikles: number;
  chest: Chest;
  chests: number;
  /** Can only be bought once. */
  once?: boolean;
}
/** Something that has been paid for. */
export interface Order { id: string; deal: string }
export const DEALS: readonly Deal[] = [
  { id: 'starter', name: 'Starter pack', cents: 199, bikles: 900, chest: 'rare', chests: 1, once: true },
  { id: 'pocket', name: 'Pocketful', cents: 499, bikles: 1100, chest: 'rare', chests: 2 },
  { id: 'saddle', name: 'Saddlebag', cents: 999, bikles: 2400, chest: 'legendary', chests: 1 },
  { id: 'trailer', name: 'Trailer load', cents: 1999, bikles: 5200, chest: 'legendary', chests: 2 },
  { id: 'vault', name: 'The whole vault', cents: 4999, bikles: 14000, chest: 'legendary', chests: 6 },
];
export const priceText = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
