import type { Difficulty, Layout } from './spec';

export interface Rules { half: number; swing: [number, number]; legs: [number, number]; rivers: [number, number]; width: [number, number]; mesas: number; drops: number; gaps: number; gap: number; trees: number; rocks: number; walls: number; clutter: number; ramps: number; trail: number }
export const RULES: Record<Difficulty, Rules> = {
  easy: { half: 7.5, swing: [80, 170], legs: [3, 4], rivers: [1, 2], width: [18, 25], mesas: 2, drops: 1, gaps: 0, gap: 0, trees: 1250, rocks: 210, walls: 5, clutter: 9, ramps: 6, trail: 4.8 },
  normal: { half: 6.5, swing: [110, 220], legs: [3, 5], rivers: [2, 2], width: [23, 30], mesas: 3, drops: 1, gaps: 1, gap: 18, trees: 1350, rocks: 260, walls: 8, clutter: 14, ramps: 6, trail: 4.3 },
  hard: { half: 5.5, swing: [130, 250], legs: [4, 5], rivers: [2, 3], width: [27, 34], mesas: 4, drops: 2, gaps: 2, gap: 24, trees: 1400, rocks: 300, walls: 10, clutter: 19, ramps: 5, trail: 3.8 },
  extreme: { half: 4.5, swing: [150, 270], legs: [4, 5], rivers: [3, 3], width: [30, 36], mesas: 5, drops: 2, gaps: 3, gap: 29, trees: 1450, rocks: 340, walls: 12, clutter: 23, ramps: 5, trail: 3.4 },
};

/** The outline of the island. The road always keeps a strip of land around it, whatever the shape. */
export type Shore = 'oval' | 'star' | 'bite' | 'shards' | 'slim' | 'lagoon' | 'none';

/** What makes one shape of land different from another. Heights in metres. */
export interface Land {
  /** Height of the rolling hills, and of the sharp ridges on top of them. */
  hills: number;
  ridges: number;
  legs?: [number, number];
  /** Scales how far the road swings to each side. */
  swing?: number;
  /** Stretches of road keep at least this far apart. */
  apart: number;
  rivers: boolean;
  drops: number; // added to the difficulty's own
  mesas: number; // likewise
  ponds: [number, number];
  /** How far the coast wanders: 0 is a neat outline. */
  ragged: number;
  shores: Shore[];
  /** Mountains standing beside the road: how many, and how high. */
  crags: [number, number];
  high: [number, number];
}
export const LANDS: Record<Layout, Land> = {
  rivers: { hills: 25, ridges: 12, apart: 56, rivers: true, drops: 0, mesas: 0, ponds: [3, 5], ragged: 0.26, shores: ['oval', 'star', 'bite'], crags: [3, 5], high: [24, 46] },
  peak: { hills: 20, ridges: 13, swing: 1.15, apart: 66, rivers: false, drops: 0, mesas: -1, ponds: [4, 6], ragged: 0.2, shores: ['oval', 'star'], crags: [3, 5], high: [26, 44] },
  snake: { hills: 19, ridges: 7, legs: [4, 5], swing: 1.7, apart: 84, rivers: false, drops: 0, mesas: -9, ponds: [1, 2], ragged: 0.3, shores: ['slim'], crags: [0, 0], high: [0, 0] },
  lakes: { hills: 20, ridges: 8, apart: 60, rivers: false, drops: 0, mesas: -2, ponds: [6, 9], ragged: 0.34, shores: ['star', 'oval', 'bite'], crags: [2, 4], high: [20, 40] },
  gorge: { hills: 21, ridges: 20, apart: 60, rivers: false, drops: 0, mesas: 1, ponds: [2, 3], ragged: 0.18, shores: ['oval', 'star'], crags: [2, 4], high: [24, 44] },
  downhill: { hills: 18, ridges: 9, legs: [3, 5], apart: 58, rivers: false, drops: 2, mesas: -1, ponds: [3, 5], ragged: 0.24, shores: ['oval', 'star', 'bite'], crags: [2, 4], high: [20, 38] },
  dunes: { hills: 13, ridges: 0, legs: [3, 4], swing: 0.85, apart: 60, rivers: false, drops: 0, mesas: -2, ponds: [4, 6], ragged: 0.22, shores: ['oval', 'bite', 'star'], crags: [1, 3], high: [18, 34] },
  strait: { hills: 26, ridges: 11, apart: 56, rivers: false, drops: 1, mesas: 0, ponds: [3, 5], ragged: 0.3, shores: ['oval', 'star'], crags: [3, 5], high: [24, 46] },
  volcano: { hills: 16, ridges: 9, apart: 64, rivers: false, drops: 0, mesas: -2, ponds: [1, 3], ragged: 0.2, shores: ['oval', 'star'], crags: [1, 3], high: [18, 30] },
  atoll: { hills: 24, ridges: 4, apart: 96, rivers: false, drops: 0, mesas: -9, ponds: [1, 3], ragged: 0.3, shores: ['lagoon'], crags: [2, 4], high: [18, 32] },
  terraces: { hills: 34, ridges: 0, apart: 62, rivers: false, drops: 0, mesas: -1, ponds: [3, 5], ragged: 0.24, shores: ['oval', 'star', 'bite'], crags: [1, 2], high: [22, 36] },
  spires: { hills: 14, ridges: 5, apart: 64, rivers: false, drops: 0, mesas: -2, ponds: [3, 6], ragged: 0.34, shores: ['star', 'shards'], crags: [0, 1], high: [20, 30] },
  archipelago: { hills: 20, ridges: 8, apart: 64, rivers: false, drops: 0, mesas: -2, ponds: [1, 3], ragged: 0.36, shores: ['shards', 'star'], crags: [2, 4], high: [18, 36] },
  islets: { hills: 10, ridges: 0, apart: 74, rivers: false, drops: 0, mesas: -9, ponds: [0, 0], ragged: 0, shores: ['none'], crags: [0, 0], high: [0, 0] },
  pillars: { hills: 8, ridges: 0, apart: 74, rivers: false, drops: 0, mesas: -9, ponds: [0, 0], ragged: 0, shores: ['none'], crags: [0, 0], high: [0, 0] },
  ridge: { hills: 18, ridges: 9, apart: 60, rivers: false, drops: 0, mesas: -1, ponds: [3, 5], ragged: 0.24, shores: ['oval', 'star', 'bite'], crags: [1, 2], high: [22, 34] },
};
