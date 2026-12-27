import type { SkyKind, Theme } from './spec';

/** How the people here build. */
export interface Homes { wall: string[]; trim: string; roof: string[]; stone: string; shape: 'gable' | 'flat' | 'cone' | 'pagoda'; glow: string }
/** Colours for one kind of island. Plain data, shared by the worker and the renderer. */
export interface Look {
  grass: string[];
  dirt: string[];
  rock: string[];
  sand: string[];
  water: string;
  shallow: string;
  foam: string;
  lava: boolean;
  blade: [string, string];
  blades: number; // 0..1
  leaves: [string, string, string];
  trunk: string;
  flowers: string[];
  homes: Homes;
}

export const LOOKS: Record<Theme, Look> = {
  meadow: {
    grass: ['#6f9a3a', '#83ab42', '#98b84e', '#b0c25a'], dirt: ['#a8713f', '#b98250', '#c7935f'], rock: ['#85797a', '#9a8d8a', '#746a6e'], sand: ['#e2c893', '#dabd85'],
    water: '#2a86a0', shallow: '#6fd0c4', foam: '#f3fbf0', lava: false, blade: ['#7d9f3f', '#d3d676'], blades: 1, leaves: ['#5f8f42', '#74a34c', '#4f7f44'], trunk: '#6d4635',
    flowers: ['#fff6e0', '#ffd24a', '#e8584a'], homes: { wall: ['#f4e6cd', '#ead5b4', '#f7efdf'], trim: '#6b4634', roof: ['#b8483a', '#a43f35', '#c65c42'], stone: '#8d8484', shape: 'gable', glow: '#ffd27a' },
  },
  copper: {
    grass: ['#9d8238', '#b39544', '#c4a54f', '#b87f3e'], dirt: ['#7d5a48', '#8d6853', '#9c7660'], rock: ['#776e74', '#8a8084', '#676067'], sand: ['#d8bd92', '#ceb184'],
    water: '#35778e', shallow: '#7fc0b6', foam: '#fbf3e4', lava: false, blade: ['#a88c3d', '#ecd07e'], blades: 0.9, leaves: ['#c9703a', '#b1502a', '#de9a42'], trunk: '#5d3d31',
    flowers: ['#e2562f', '#f2b134', '#c9793a'], homes: { wall: ['#9b4a36', '#ad5840', '#8c4433'], trim: '#f0e0c6', roof: ['#4a4250', '#564c5b', '#403948'], stone: '#7d7479', shape: 'gable', glow: '#ffc765' },
  },
  desert: {
    grass: ['#d08850', '#dd9a63', '#e8ad77', '#c97a52'], dirt: ['#e6bd8a', '#efcd9e', '#f6dbb2'], rock: ['#a94f38', '#c2654a', '#93432f'], sand: ['#f3d6a4', '#edcc97'],
    water: '#1f9aa0', shallow: '#74dcc9', foam: '#fff8ea', lava: false, blade: ['#c79a55', '#e9cf83'], blades: 0.22, leaves: ['#5f9160', '#6fa36c', '#8a9a4d'], trunk: '#7a5240',
    flowers: ['#f27aa5', '#ffd24a', '#fff3dc'], homes: { wall: ['#edc692', '#e2b27c', '#f3d5aa'], trim: '#8a5138', roof: ['#d9a06c', '#cf925d', '#e0ab78'], stone: '#c98a60', shape: 'flat', glow: '#ffbe6b' },
  },
  frost: {
    grass: ['#d5e2ec', '#e2ecf2', '#f0f5f7', '#c8d8e6'], dirt: ['#7f8494', '#8d92a2', '#9ba0ae'], rock: ['#66768a', '#7c8c9e', '#57667a'], sand: ['#c9d8e0', '#bccdd8'],
    water: '#2b6c93', shallow: '#8ecfe0', foam: '#ffffff', lava: false, blade: ['#b9c9cf', '#eaf2f4'], blades: 0.3, leaves: ['#3f7268', '#4d8175', '#35645e'], trunk: '#5b4a48',
    flowers: ['#8fb8e8', '#ffffff', '#c7d7f2'], homes: { wall: ['#8a5a41', '#7c4f39', '#99664a'], trim: '#5a392b', roof: ['#f2f6f8', '#e6eef3', '#dbe6ee'], stone: '#74808f', shape: 'gable', glow: '#ffcb70' },
  },
  ember: {
    grass: ['#4d4552', '#5d5560', '#6b616c', '#59485a'], dirt: ['#94796f', '#a68b80', '#b69b8f'], rock: ['#37303c', '#4b4250', '#2e2833'], sand: ['#453a42', '#3d333b'],
    water: '#d8401c', shallow: '#ffb23a', foam: '#ffe27a', lava: true, blade: ['#6f6570', '#b58a6a'], blades: 0.25, leaves: ['#8a4a3c', '#a35a40', '#6f3f3c'], trunk: '#3a2f38',
    flowers: ['#ff7a35', '#ffb23a', '#c9402c'], homes: { wall: ['#5b5160', '#675c6b', '#4f4654'], trim: '#2d2632', roof: ['#8d3527', '#a03f2b', '#7a2d23'], stone: '#453d49', shape: 'cone', glow: '#ff8b3d' },
  },
  blossom: {
    grass: ['#7fae5c', '#94bd68', '#a9c873', '#c6cf8a'], dirt: ['#b08a72', '#bf9a80', '#ccaa90'], rock: ['#7e8590', '#949aa3', '#6d7480'], sand: ['#eedcc0', '#e6d1b2'],
    water: '#3a9db0', shallow: '#9fe0d2', foam: '#ffffff', lava: false, blade: ['#8bb562', '#dbe6a0'], blades: 0.9, leaves: ['#f3a6c0', '#ea86ab', '#fbc7d6'], trunk: '#5f4240',
    flowers: ['#ffd9e6', '#f27aa5', '#ffffff'], homes: { wall: ['#fbf3e6', '#f3e7d4', '#ede0cb'], trim: '#a83a30', roof: ['#3f5a6b', '#4a6678', '#354c5b'], stone: '#8c9099', shape: 'pagoda', glow: '#ffd98a' },
  },
  jungle: {
    grass: ['#3f8a45', '#55994a', '#6fac4e', '#8bb94f'], dirt: ['#b5673c', '#c4784a', '#d08a5a'], rock: ['#6f7a68', '#838d77', '#5e6859'], sand: ['#f6e3b4', '#efd8a2'],
    water: '#129aa8', shallow: '#76ebd2', foam: '#ffffff', lava: false, blade: ['#4f9a48', '#b9dc6a'], blades: 1, leaves: ['#3f9a52', '#58b052', '#2f8450'], trunk: '#8a6446',
    flowers: ['#ff5f6d', '#ffb534', '#ff8fd0'], homes: { wall: ['#c99a5f', '#b98a52', '#d8ab70'], trim: '#7a5234', roof: ['#d6b46a', '#c7a35a', '#e0c27c'], stone: '#8b8f7a', shape: 'cone', glow: '#ffd27a' },
  },
  moor: {
    grass: ['#6f6f4f', '#857a5c', '#8a6a86', '#a07a9c'], dirt: ['#6e5c58', '#7e6a64', '#8d7871'], rock: ['#6c7080', '#838796', '#5b5f70'], sand: ['#c9bba6', '#bdae98'],
    water: '#37607f', shallow: '#86b3bd', foam: '#f0f2f4', lava: false, blade: ['#7d7458', '#c39ac2'], blades: 0.95, leaves: ['#4f6b52', '#5f7d5c', '#40594a'], trunk: '#4d3f42',
    flowers: ['#b070c4', '#d79be0', '#8f5fb5'], homes: { wall: ['#8b8c96', '#9a9ba4', '#7c7d88'], trim: '#4a3f45', roof: ['#6f5a44', '#7d664d', '#614e3b'], stone: '#70737f', shape: 'gable', glow: '#ffcf80' },
  },
};

/** One kind of sunset. `side` is how far the sun sits left or right of the way you ride. */
export interface SkyLook { top: string; mid: string; low: string; glow: string; fog: string; cloud: string; cloudDark: string; sun: string; power: number; above: string; below: string; ambient: number; high: number }
export const SKY_LOOKS: Record<SkyKind, SkyLook> = {
  gold: { top: '#4f8fb8', mid: '#e9c79a', low: '#ffb861', glow: '#ff9a3c', fog: '#f0c48c', cloud: '#ffe2b0', cloudDark: '#d99a86', sun: '#ffc27a', power: 4.4, above: '#d8dcf0', below: '#c08a58', ambient: 1.75, high: 0.17 },
  fire: { top: '#4a4f86', mid: '#e58a6a', low: '#ff8a3d', glow: '#ff5a2a', fog: '#e79a70', cloud: '#ffc08a', cloudDark: '#a4567a', sun: '#ff9d58', power: 4.6, above: '#c9bfe2', below: '#b86a48', ambient: 1.7, high: 0.11 },
  rose: { top: '#6a7fc0', mid: '#eeb0b8', low: '#ffc08f', glow: '#ff8c78', fog: '#efbdae', cloud: '#ffdcd2', cloudDark: '#b583a8', sun: '#ffb690', power: 4.2, above: '#dcd6f4', below: '#b9857a', ambient: 1.8, high: 0.14 },
  dusk: { top: '#2f3568', mid: '#8f6a9a', low: '#ff9a62', glow: '#ff6a45', fog: '#b58a98', cloud: '#e59a92', cloudDark: '#5d4a80', sun: '#ff9a68', power: 4.3, above: '#b4b4e2', below: '#8f6070', ambient: 1.75, high: 0.075 },
};
