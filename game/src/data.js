// data.js — every static table in Emberfall Tactics: terrain, unit classes,
// the weapon triangle, the three campaign maps and their briefings.
// No logic lives here; engine.js reads these tables, render.js paints them.

export const COLS = 14;
export const ROWS = 10;

// Terrain: move cost per movement type, avoidance, defence, healing.
// cost 99 = impassable for that movement type. Flyers pay 1 everywhere.
export const TERRAIN = {
  '.': { name: 'Ember Plain', cost: { foot: 1, horse: 1, fly: 1 }, avo: 0, def: 0, heal: 0, blurb: 'Open ash-grass. No cover.' },
  '=': { name: 'Old Road', cost: { foot: 1, horse: 1, fly: 1 }, avo: 0, def: 0, heal: 0, blurb: 'Fast going, no cover.' },
  'F': { name: 'Cinderwood', cost: { foot: 2, horse: 3, fly: 1 }, avo: 20, def: 1, heal: 0, blurb: '+20 avoid, +1 def. Slows horses.' },
  'H': { name: 'High Knoll', cost: { foot: 2, horse: 3, fly: 1 }, avo: 15, def: 1, heal: 0, blurb: '+15 avoid, +1 def, +1 range for bows & tomes.' },
  'W': { name: 'Glasswater', cost: { foot: 99, horse: 99, fly: 1 }, avo: 0, def: 0, heal: 0, blurb: 'Only flyers cross.' },
  'B': { name: 'Stone Bridge', cost: { foot: 1, horse: 1, fly: 1 }, avo: 0, def: 0, heal: 0, blurb: 'A narrow crossing. Hold it.' },
  'T': { name: 'Bastion', cost: { foot: 1, horse: 2, fly: 1 }, avo: 20, def: 2, heal: 6, blurb: '+20 avoid, +2 def, heals 6 HP a turn.' },
  'M': { name: 'Slag Peak', cost: { foot: 99, horse: 99, fly: 1 }, avo: 10, def: 2, heal: 0, blurb: 'Impassable except to flyers.' },
  'V': { name: 'Hearth Village', cost: { foot: 1, horse: 1, fly: 1 }, avo: 10, def: 1, heal: 4, blurb: '+10 avoid, +1 def, heals 4 HP a turn.' },
  'S': { name: 'Seize Point', cost: { foot: 1, horse: 1, fly: 1 }, avo: 15, def: 2, heal: 0, blurb: 'Stand here to seize the map.' },
};

// Weapon families form a triangle: Edge > Haft > Point > Edge.
// Bow and Tome stand outside it; bows shred flyers, tomes ignore armour.
export const TRIANGLE = { edge: 'haft', haft: 'point', point: 'edge' };
export function triangleBonus(attFamily, defFamily) {
  if (TRIANGLE[attFamily] === defFamily) return { dmg: 2, hit: 15 };
  if (TRIANGLE[defFamily] === attFamily) return { dmg: -2, hit: -15 };
  return { dmg: 0, hit: 0 };
}

// Unit classes. range: [min, max] Manhattan distance. moveType picks the
// terrain cost column. growth: % chance each stat rises on level-up.
export const CLASSES = {
  blade: {
    title: 'Oathblade', family: 'edge', moveType: 'foot', range: [1, 1],
    hp: 26, atk: 10, def: 6, spd: 8, skl: 9, mov: 5, weapon: 'Oath Edge',
    desc: 'Balanced sword arm. Beats Haft, fears Point.',
    growth: { hp: 70, atk: 55, def: 40, spd: 55, skl: 60 },
  },
  lancer: {
    title: 'Ash Lancer', family: 'point', moveType: 'horse', range: [1, 1],
    hp: 27, atk: 11, def: 7, spd: 7, skl: 7, mov: 7, weapon: 'Cinder Lance',
    desc: 'Fast cavalry. Beats Edge, fears Haft. Can move after attacking.',
    growth: { hp: 75, atk: 55, def: 45, spd: 50, skl: 45 },
    canto: true,
  },
  archer: {
    title: 'Thorn Archer', family: 'bow', moveType: 'foot', range: [2, 3],
    hp: 21, atk: 10, def: 4, spd: 9, skl: 11, mov: 5, weapon: 'Thornbow',
    desc: 'Range 2-3. Triple damage to flyers. Cannot counter up close.',
    growth: { hp: 55, atk: 50, def: 30, spd: 60, skl: 70 },
    antiFlyer: true,
  },
  mage: {
    title: 'Embermage', family: 'tome', moveType: 'foot', range: [1, 2],
    hp: 20, atk: 12, def: 3, spd: 7, skl: 9, mov: 5, weapon: 'Ember Tome',
    desc: 'Magic ignores half of defence. Fragile.',
    growth: { hp: 50, atk: 65, def: 25, spd: 50, skl: 55 },
    magic: true,
  },
  mender: {
    title: 'Field Mender', family: 'staff', moveType: 'foot', range: [1, 1],
    hp: 20, atk: 4, def: 4, spd: 8, skl: 8, mov: 5, weapon: 'Mend Staff',
    desc: 'Heals an adjacent ally for 12 HP instead of attacking.',
    growth: { hp: 60, atk: 35, def: 35, spd: 55, skl: 50 },
    healer: true, healPower: 12,
  },
  skyrider: {
    title: 'Skyrider', family: 'point', moveType: 'fly', range: [1, 1],
    hp: 24, atk: 10, def: 5, spd: 11, skl: 9, mov: 7, weapon: 'Gale Spear',
    desc: 'Flies over any terrain. Bows deal triple damage to her.',
    growth: { hp: 60, atk: 50, def: 35, spd: 70, skl: 60 },
    flyer: true, canto: true,
  },
  brute: {
    title: 'Haft Brute', family: 'haft', moveType: 'foot', range: [1, 1],
    hp: 30, atk: 11, def: 5, spd: 4, skl: 5, mov: 4, weapon: 'Slag Maul',
    desc: 'Slow, huge, hits like a falling beam. Beats Point.',
    growth: { hp: 85, atk: 65, def: 40, spd: 25, skl: 35 },
  },
  raider: {
    title: 'Ash Raider', family: 'edge', moveType: 'foot', range: [1, 1],
    hp: 22, atk: 8, def: 5, spd: 8, skl: 7, mov: 5, weapon: 'Rust Edge',
    desc: 'Rank-and-file ash soldier.',
    growth: { hp: 65, atk: 50, def: 35, spd: 50, skl: 45 },
  },
  hexer: {
    title: 'Hex Archer', family: 'bow', moveType: 'foot', range: [2, 3],
    hp: 19, atk: 8, def: 3, spd: 8, skl: 10, mov: 5, weapon: 'Hexbow',
    desc: 'Enemy bowman. Deadly to flyers.',
    growth: { hp: 55, atk: 50, def: 25, spd: 55, skl: 65 },
    antiFlyer: true,
  },
  cultist: {
    title: 'Cinder Cultist', family: 'tome', moveType: 'foot', range: [1, 2],
    hp: 18, atk: 10, def: 2, spd: 6, skl: 8, mov: 5, weapon: 'Cinder Tome',
    desc: 'Enemy mage. Magic ignores half of defence.',
    growth: { hp: 50, atk: 60, def: 20, spd: 45, skl: 50 },
    magic: true,
  },
  warden: {
    title: 'Gate Warden', family: 'point', moveType: 'foot', range: [1, 1],
    hp: 32, atk: 11, def: 8, spd: 3, skl: 6, mov: 4, weapon: 'Gate Pike',
    desc: 'Armoured wall of a soldier. Bring magic or Haft.',
    growth: { hp: 85, atk: 55, def: 65, spd: 20, skl: 40 },
  },
};

// The six heroes who march through all three maps. Levels, XP and wounds
// carry over; a fallen hero is out for the rest of the campaign.
export const HEROES = [
  { id: 'kael', name: 'Kael', cls: 'blade', x: 1, y: 5, quote: 'The oath holds. Forward.' },
  { id: 'mira', name: 'Mira', cls: 'lancer', x: 1, y: 3, quote: 'Give me a lane and I will break them.' },
  { id: 'tobin', name: 'Tobin', cls: 'archer', x: 0, y: 4, quote: 'Three fields away is close enough.' },
  { id: 'sera', name: 'Sera', cls: 'mage', x: 0, y: 6, quote: 'Embers remember every fire.' },
  { id: 'juno', name: 'Juno', cls: 'mender', x: 0, y: 5, quote: 'Stand still. This will sting, then stop.' },
  { id: 'pip', name: 'Pip', cls: 'skyrider', x: 1, y: 7, quote: 'Roads are for people without wings.' },
];

// Campaign maps. rows: 10 strings of 14 terrain chars.
// foes: [class, x, y, level, behaviour] — behaviour: chase | hold | guard.
// objective: rout (defeat all) | seize (stand on S) | survive (hold N turns).
export const MAPS = [
  {
    name: 'Map 1 — The Cinderwood Road',
    objective: 'rout', objectiveText: 'Rout the ash patrol — defeat every enemy',
    briefing: 'Ash raiders have cut the cinderwood road and burned the tollhouse. Kael\'s oath-band marches at dawn. Use the forest for cover, keep Tobin three fields from trouble, and remember: Edge beats Haft, Haft beats Point, Point beats Edge.',
    rows: [
      '..F....==...F.',
      '.FF..H.==..FF.',
      '....F.==..H...',
      '..H...==.F..T.',
      '......==......',
      '.V....==...F..',
      '....F.==..FF..',
      '..F...==......',
      '...H..==.F..H.',
      '..F...==....F.',
    ],
    foes: [
      ['raider', 9, 4, 1, 'chase'], ['raider', 10, 6, 1, 'chase'],
      ['brute', 11, 5, 1, 'chase'], ['hexer', 12, 3, 1, 'hold'],
      ['raider', 8, 2, 1, 'chase'], ['cultist', 12, 7, 1, 'hold'],
      ['raider', 10, 8, 1, 'chase'],
    ],
    heroesAt: null,
  },
  {
    name: 'Map 2 — Glasswater Bridge',
    objective: 'seize', objectiveText: 'Seize the far bastion point (gold tile)',
    briefing: 'The Glasswater runs too fast to ford. One stone bridge, one bastion, and a warden who has never stepped aside. Pip can cross the river anywhere — but the hex archers know it too. Seize the gold point beyond the bridge.',
    rows: [
      '....F.WW..F...',
      '.H....WW...H..',
      '...F..WW.F....',
      '......WW...T..',
      '..V...BB....S.',
      '......BB..F...',
      '.F....WW......',
      '....H.WW..F.H.',
      '..F...WW......',
      '......WW..F...',
    ],
    foes: [
      ['warden', 8, 4, 2, 'hold'], ['raider', 9, 5, 2, 'chase'],
      ['hexer', 10, 2, 2, 'hold'], ['hexer', 10, 7, 2, 'hold'],
      ['brute', 11, 4, 2, 'chase'], ['cultist', 12, 5, 2, 'hold'],
      ['raider', 12, 3, 2, 'chase'], ['raider', 11, 6, 2, 'chase'],
      ['mender', 13, 5, 2, 'guard'],
    ],
    reinforcements: { turn: 4, foes: [['raider', 13, 1, 2, 'chase'], ['raider', 13, 8, 2, 'chase']] },
    heroesAt: null,
  },
  {
    name: 'Map 3 — The Ashen Gate',
    objective: 'rout', objectiveText: 'Defeat Warlord Vess and rout the gate guard',
    briefing: 'Warlord Vess holds the Ashen Gate with wardens, cultists and a mender of his own. The peaks funnel you into bow range; the bastions heal whoever holds them. Break the line, drop Vess, and the road home is yours.',
    rows: [
      '..M..F....F.M.',
      '.MM....TT...M.',
      '..M..F....F...',
      '....H..==..H..',
      '.F.....==...F.',
      '...T...==..T..',
      '.F.....==...F.',
      '....H..==..H..',
      '..F....==..F..',
      '....F..==.....',
    ],
    foes: [
      ['warden', 8, 4, 4, 'hold'], ['warden', 8, 5, 4, 'hold'],
      ['brute', 10, 3, 4, 'chase'], ['brute', 10, 6, 4, 'chase'],
      ['hexer', 11, 2, 4, 'hold'], ['hexer', 11, 7, 4, 'hold'],
      ['cultist', 12, 4, 4, 'hold'], ['cultist', 12, 5, 4, 'hold'],
      ['mender', 13, 4, 4, 'guard'],
      ['brute', 12, 1, 5, 'hold', 'Vess'],
    ],
    reinforcements: { turn: 5, foes: [['raider', 13, 0, 4, 'chase'], ['raider', 13, 9, 4, 'chase']] },
    heroesAt: null,
  },
];

export const ENEMY_NAMES = {
  raider: ['Ash Raider', 'Road Reaver', 'Toll Burner'],
  brute: ['Haft Brute', 'Beam Breaker', 'Slag Maul'],
  hexer: ['Hex Archer', 'Thorn Hexer'],
  cultist: ['Cinder Cultist', 'Ember Acolyte'],
  warden: ['Gate Warden', 'Bastion Pike'],
  mender: ['Ash Mender'],
};

// Palette: warm parchment UI over a dusk-teal board, ember orange accents.
export const PAL = {
  ink: '#241a12', parchment: '#f3e5c3', parchment2: '#e8d5a8',
  panel: '#2b2118', panel2: '#3a2c1e', gold: '#e8a33d', ember: '#e4572e',
  player: '#2e7fb8', playerDark: '#1c4f73', enemy: '#c0392b', enemyDark: '#7c241a',
  move: 'rgba(64,156,255,0.42)', moveEdge: 'rgba(140,205,255,0.95)',
  atk: 'rgba(255,72,56,0.40)', atkEdge: 'rgba(255,150,130,0.95)',
  heal: 'rgba(90,220,140,0.42)',
  plainA: '#7d9b57', plainB: '#74914f', road: '#c9b083', forest: '#4a7a45',
  hill: '#a98f5f', water: '#3d7ea6', bridge: '#9a7b55', bastion: '#8d8578',
  peak: '#6f6a72', village: '#b08d57', seize: '#e8a33d',
};
