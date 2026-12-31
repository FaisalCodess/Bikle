/** Bikles for the first ten on a map of the day, paid once its day is over. */
export const PRIZES: readonly number[] = [1100, 600, 300, 100, 100, 100, 100, 100, 100, 100];

export interface Prize { day: number; rank: number; pay: number }
/** What the server answers: the last day it has settled, and what this rider won. */
export interface Winnings { last: number; won: Prize[] }
