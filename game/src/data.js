// Paper Lantern Tactics — static data: heroes, ghosts, chapters, terrain.
export const COLS = 11, ROWS = 8, TILE = 72;
export const BOARD_X = 24, BOARD_Y = 84;

export const TERRAIN = {
  '.': { name: 'Paper Grass', cost: 1, cover: 0,  def: 0, color: '#2e4a3a', alt: '#33523f' },
  'F': { name: 'Bamboo Grove', cost: 2, cover: 25, def: 1, color: '#1f4030', alt: '#244736' },
  'W': { name: 'Black Water', cost: 99, cover: 0, def: 0, color: '#17384f', alt: '#1b4059' },
  '#': { name: 'Stone Wall', cost: 99, cover: 0, def: 0, color: '#4a4a58', alt: '#525262', blocks: true },
  'H': { name: 'Lantern Hill', cost: 2, cover: 10, def: 1, color: '#5a5136', alt: '#635a3d', high: true },
  'S': { name: 'Wayside Shrine', cost: 1, cover: 10, def: 1, color: '#5c4038', alt: '#66463d', heal: 4 },
  'B': { name: 'Paper Bridge', cost: 1, cover: 0, def: 0, color: '#6b5636', alt: '#75603c' },
  'G': { name: 'Tower Gate', cost: 1, cover: 15, def: 2, color: '#4c3a5e', alt: '#554268' },
};

export const HEROES = [
  { id: 'lantern', name: 'Lantern Knight', short: 'Knight', hp: 40, atk: 11, def: 4, mov: 4, rng: [1, 1], spd: 6,
    color: '#e8b34b', robe: '#8a5a1e', weapon: 'sword', hit: 90,
    ability: { name: 'Shield of Dawn', cd: 3, desc: 'Gain 8 shield; adjacent allies gain 4.' },
    blurb: 'Front line. Holds the gate so the light survives.' },
  { id: 'archer', name: 'Paper Archer', short: 'Archer', hp: 28, atk: 10, def: 2, mov: 5, rng: [2, 3], spd: 9,
    color: '#7fd4a8', robe: '#256b4a', weapon: 'bow', hit: 85,
    ability: { name: 'Piercing Crane', cd: 3, desc: 'Shot ignores cover and defense, +4 damage.' },
    blurb: 'Folds arrows from prayer paper. Never misses twice.' },
  { id: 'mage', name: 'Ash Widow', short: 'Widow', hp: 26, atk: 12, def: 2, mov: 4, rng: [1, 2], spd: 7,
    color: '#e07a5f', robe: '#6e2b3a', weapon: 'staff', hit: 85,
    ability: { name: 'Ember Nova', cd: 4, desc: 'Blast a tile and neighbours for 8, set burn.' },
    blurb: 'Burns talismans. The ashes remember every ghost.' },
  { id: 'monk', name: 'Crane Monk', short: 'Monk', hp: 30, atk: 8, def: 3, mov: 5, rng: [1, 1], spd: 8,
    color: '#a8c8ec', robe: '#33507a', weapon: 'staff', hit: 90,
    ability: { name: 'Mending Verse', cd: 2, desc: 'Heal an ally in range 3 for 12, cleanse.' },
    blurb: 'Reads the dead their names until they rest.' },
];

export const GHOSTS = {
  doll:    { name: 'Paper Doll', hp: 15, atk: 6,  def: 1, mov: 4, rng: [1, 1], spd: 5, color: '#d8d3c3', robe: '#8f8a7a', weapon: 'claw', hit: 78, xp: 30 },
  jiangshi:{ name: 'Jiangshi', hp: 24, atk: 9, def: 3, mov: 3, rng: [1, 1], spd: 4, color: '#9fc48f', robe: '#3d5a3a', weapon: 'claw', hit: 82, xp: 45 },
  archer:  { name: 'Bone Archer', hp: 16, atk: 8, def: 1, mov: 4, rng: [2, 3], spd: 7, color: '#cfc4a5', robe: '#5e5638', weapon: 'bow', hit: 78, xp: 45 },
  moth:    { name: 'Wick Moth', hp: 13, atk: 7,  def: 0, mov: 6, rng: [1, 2], spd: 11, color: '#e8d28a', robe: '#7a6428', weapon: 'staff', hit: 82, xp: 40, fly: true },
  brute:   { name: 'Gate Brute', hp: 34, atk: 11, def: 4, mov: 3, rng: [1, 1], spd: 3, color: '#c48a8a', robe: '#5e2b2b', weapon: 'club', hit: 78, xp: 70, heavy: true },
  keeper:  { name: 'Keeper of the Ninth Tower', hp: 52, atk: 11, def: 4, mov: 3, rng: [1, 2], spd: 6, color: '#f0e6ff', robe: '#3a2b5e', weapon: 'staff', hit: 88, xp: 200, boss: true },
};

export const CHAPTERS = [
  {
    title: 'Chapter I — The Drowned Causeway',
    objective: 'Rout the paper host. Reach the shrine to mend wounds.',
    map: [
      '....F...F..',
      '.F...WW..F.',
      '...F.WW....',
      '.H...BB..S.',
      '....FBB....',
      '.F...WW..H.',
      '....F.WW...',
      '..F....F...',
    ],
    heroes: [[1, 3], [0, 4], [1, 5], [0, 2]],
    foes: [['doll', 8, 2], ['doll', 9, 4], ['archer', 10, 3], ['doll', 8, 5], ['moth', 9, 1], ['jiangshi', 9, 6]],
  },
  {
    title: 'Chapter II — Bamboo of Bells',
    objective: 'The grove rings with bone bells. Silence every ghost.',
    map: [
      '.FF....FF..',
      '.F..##...F.',
      '...F##.F...',
      '.H....S..H.',
      '...F....F..',
      '.F..WW...F.',
      '....WW.F...',
      '..F....FF..',
    ],
    heroes: [[0, 3], [1, 4], [0, 5], [1, 2]],
    foes: [['jiangshi', 8, 3], ['archer', 10, 2], ['archer', 10, 5], ['moth', 7, 1], ['doll', 9, 4], ['brute', 9, 3]],
  },
  {
    title: 'Chapter III — The Ninth Tower Gate',
    objective: 'Defeat the Keeper. The dawn is behind that gate.',
    map: [
      '....#G#....',
      '.F..#.#..F.',
      '...F...F...',
      '.H..FFF..H.',
      '....F.F....',
      '.F.......F.',
      '...S...S...',
      '....F.F....',
    ],
    heroes: [[4, 7], [3, 6], [6, 7], [7, 6]],
    foes: [['keeper', 5, 1], ['brute', 3, 2], ['brute', 7, 2], ['archer', 1, 1], ['archer', 9, 1], ['moth', 2, 4], ['moth', 8, 4], ['jiangshi', 5, 3]],
  },
];

// Difficulty tiers: foe toughness, between-chapter mending, draughts.
// Story is a gentle tale, Normal the intended climb, Hard for wardens
// who read every forecast twice.
export const DIFFICULTIES = [
  { id: 'story', name: 'Story', foeHp: 0.8, foeAtk: -2, mend: 1, rise: 0.75, potions: 6,
    desc: 'A gentle tale. Ghosts are frailer, wounds mend fully.' },
  { id: 'normal', name: 'Normal', foeHp: 0.9, foeAtk: 0, mend: 0.85, rise: 0.5, potions: 5,
    desc: 'The intended climb. Fair forecasts, real danger.' },
  { id: 'hard', name: 'Hard', foeHp: 1.2, foeAtk: 1, mend: 0.5, rise: 0.5, potions: 3,
    desc: 'The tower is hungry. Tougher ghosts, thinner mercy.' },
];
export const difficultyById = id =>
  DIFFICULTIES.find(d => d.id === id) || DIFFICULTIES[1];

export const BOONS = [
  { id: 'hp', name: 'Paper Heart', desc: 'All heroes +6 max HP and heal 6.' },
  { id: 'atk', name: 'Sharpened Ink', desc: 'All heroes +2 attack.' },
  { id: 'def', name: 'Woven Wards', desc: 'All heroes +1 defense.' },
  { id: 'mov', name: 'Swift Sandals', desc: 'All heroes +1 movement.' },
  { id: 'potion', name: 'Full Satchel', desc: 'Gain 2 healing draughts.' },
  { id: 'crit', name: 'Keen Lantern', desc: 'All heroes +10% critical chance.' },
];
