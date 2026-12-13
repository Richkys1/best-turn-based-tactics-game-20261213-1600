// engine.js — the rules of Emberfall Tactics: unit creation, movement
// ranges (Dijkstra over terrain costs), combat forecasts, hit/crit
// resolution, XP and level-ups, objectives, and the enemy AI planner.
// Pure logic: no canvas, no DOM. main.js animates what this decides.

import { COLS, ROWS, TERRAIN, CLASSES, MAPS, HEROES, ENEMY_NAMES, triangleBonus } from './data.js';

export const key = (x, y) => x + ',' + y;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

let uidCounter = 1;

export function makeUnit(spec, side, rng) {
  const cls = CLASSES[spec.cls];
  const level = spec.level || 1;
  const u = {
    uid: uidCounter++,
    id: spec.id || null,
    name: spec.name,
    cls: spec.cls,
    side, // 'player' | 'enemy'
    x: spec.x, y: spec.y,
    level, xp: spec.xp || 0,
    maxHp: cls.hp, hp: cls.hp,
    atk: cls.atk, def: cls.def, spd: cls.spd, skl: cls.skl,
    mov: cls.mov, range: cls.range.slice(),
    acted: false, alive: true,
    behaviour: spec.behaviour || 'chase',
    boss: !!spec.boss,
    kills: spec.kills || 0,
    quote: spec.quote || '',
    // render-only fields, animated by main.js
    px: spec.x, py: spec.y, bob: rng.next() * Math.PI * 2,
    flash: 0, lungeX: 0, lungeY: 0, fade: 1,
  };
  // Enemy levels are baked in as flat stat gains so a level-5 warden
  // really is a wall; heroes instead grow through play.
  if (side === 'enemy' && level > 1) {
    const g = level - 1;
    u.maxHp += g * 2; u.hp = u.maxHp;
    u.atk += Math.floor(g * 0.8); u.def += Math.floor(g * 0.6);
    u.spd += Math.floor(g * 0.4); u.skl += Math.floor(g * 0.5);
  }
  if (u.boss) { u.maxHp += 8; u.hp = u.maxHp; u.atk += 2; u.def += 1; }
  if (spec.hp != null) u.hp = Math.min(spec.hp, u.maxHp);
  if (spec.stats) Object.assign(u, spec.stats);
  return u;
}

export function newCampaign(rng) {
  return {
    mapIndex: 0,
    heroes: HEROES.map((h) => ({ ...h, level: 1, xp: 0, kills: 0, alive: true, stats: null, hp: null })),
    totalTurns: 0, totalKills: 0,
  };
}

// Build the battle state for one map from the campaign roster.
export function startMap(campaign, rng) {
  const map = MAPS[campaign.mapIndex];
  const units = [];
  campaign.heroes.forEach((h, i) => {
    if (!h.alive) return;
    const spot = HEROES[i];
    units.push(makeUnit({
      id: h.id, name: h.name, cls: h.cls, x: spot.x, y: spot.y,
      level: h.level, xp: h.xp, kills: h.kills, quote: h.quote,
      stats: h.stats, hp: h.hp,
    }, 'player', rng));
  });
  map.foes.forEach((f, i) => units.push(spawnFoe(f, i, rng)));
  return {
    map, mapIndex: campaign.mapIndex, units,
    turn: 1, phase: 'player', // 'player' | 'enemy' | 'over'
    log: [`${map.name} — ${map.objectiveText}`],
    result: null, // 'victory' | 'defeat'
    reinforcementsSent: false,
    seizedBy: null,
  };
}

export function spawnFoe(f, i, rng) {
  const [cls, x, y, level, behaviour, bossName] = f;
  const names = ENEMY_NAMES[cls] || [CLASSES[cls].title];
  return makeUnit({
    name: bossName || names[i % names.length], cls, x, y, level,
    behaviour, boss: !!bossName,
  }, 'enemy', rng);
}

export function terrainAt(state, x, y) {
  return TERRAIN[state.map.rows[y][x]];
}
export function unitAt(state, x, y) {
  return state.units.find((u) => u.alive && u.x === x && u.y === y) || null;
}
export function living(state, side) {
  return state.units.filter((u) => u.alive && u.side === side);
}

// Movement range: Dijkstra from the unit over terrain costs. Enemy units
// block passage entirely; allies may be passed through but not stopped on.
// Returns a Map key -> {x, y, cost, prev} for path reconstruction.
export function moveRange(state, unit) {
  const cls = CLASSES[unit.cls];
  const best = new Map();
  const start = { x: unit.x, y: unit.y, cost: 0, prev: null };
  best.set(key(unit.x, unit.y), start);
  const queue = [start];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    if (cur.cost > best.get(key(cur.x, cur.y)).cost) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!inBounds(nx, ny)) continue;
      const step = terrainAt(state, nx, ny).cost[cls.moveType];
      if (step >= 99) continue;
      const occupant = unitAt(state, nx, ny);
      if (occupant && occupant.side !== unit.side) continue; // blocked
      const cost = cur.cost + step;
      if (cost > unit.mov) continue;
      const k = key(nx, ny);
      if (!best.has(k) || cost < best.get(k).cost) {
        const node = { x: nx, y: ny, cost, prev: cur };
        best.set(k, node);
        queue.push(node);
      }
    }
  }
  // Tiles occupied by allies are pass-through only, never a destination.
  for (const [k, node] of [...best]) {
    const occupant = unitAt(state, node.x, node.y);
    if (occupant && occupant !== unit) best.delete(k);
  }
  return best;
}

export function pathTo(range, x, y) {
  let node = range.get(key(x, y));
  if (!node) return null;
  const path = [];
  while (node) { path.unshift({ x: node.x, y: node.y }); node = node.prev; }
  return path;
}

// Effective weapon range from a tile: bows and tomes reach one further
// from a High Knoll, which makes hills worth fighting over.
export function rangeFrom(state, unit, x, y) {
  const cls = CLASSES[unit.cls];
  let [lo, hi] = unit.range;
  if ((cls.family === 'bow' || cls.family === 'tome') && state.map.rows[y][x] === 'H') hi += 1;
  return [lo, hi];
}

export function tilesInRange(state, unit, fromX, fromY) {
  const [lo, hi] = rangeFrom(state, unit, fromX, fromY);
  const out = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const d = Math.abs(x - fromX) + Math.abs(y - fromY);
    if (d >= lo && d <= hi) out.push({ x, y });
  }
  return out;
}

// Every tile the unit could attack after moving (for the red overlay),
// plus the set of enemy units it could reach this turn.
export function threatTiles(state, unit, range) {
  const tiles = new Set();
  const foes = new Set();
  for (const node of range.values()) {
    for (const t of tilesInRange(state, unit, node.x, node.y)) {
      tiles.add(key(t.x, t.y));
      const occ = unitAt(state, t.x, t.y);
      if (occ && occ.side !== unit.side) foes.add(occ.uid);
    }
  }
  return { tiles, foes };
}

export function canAttackFrom(state, unit, fromX, fromY, target) {
  const [lo, hi] = rangeFrom(state, unit, fromX, fromY);
  const d = Math.abs(target.x - fromX) + Math.abs(target.y - fromY);
  return d >= lo && d <= hi;
}

// Adjacent allies grant support: +5 hit and +1 damage each, max +2 allies.
// Standing shoulder to shoulder is a real tactic, not decoration.
export function supportBonus(state, unit, x = unit.x, y = unit.y) {
  let n = 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const ally = unitAt(state, x + dx, y + dy);
    if (ally && ally.side === unit.side && ally !== unit) n++;
  }
  n = Math.min(n, 2);
  return { hit: n * 5, dmg: n, count: n };
}

// Combat forecast: the exact numbers the preview panel shows and the
// resolver uses, so the preview never lies. attPos lets the forecast be
// computed from the tile the attacker will stand on.
export function forecast(state, att, def, attPos = att) {
  const aCls = CLASSES[att.cls], dCls = CLASSES[def.cls];
  const tri = triangleBonus(aCls.family, dCls.family);
  const defTerrain = terrainAt(state, def.x, def.y);
  const attTerrain = terrainAt(state, attPos.x, attPos.y);
  const support = supportBonus(state, att, attPos.x, attPos.y);

  let rawAtk = att.atk + tri.dmg + support.dmg;
  if (aCls.antiFlyer && dCls.flyer) rawAtk = att.atk * 2 + tri.dmg; // bows vs wings
  const defStat = aCls.magic ? Math.floor(def.def / 2) : def.def;
  const dmg = Math.max(0, rawAtk - defStat - defTerrain.def);

  const hit = clamp(85 + att.skl * 2 + tri.hit + support.hit
    - def.spd * 2 - defTerrain.avo, 5, 100);
  const crit = clamp(5 + Math.floor(att.skl / 2) - Math.floor(def.spd / 2)
    + (aCls.family === 'edge' ? 5 : 0), 0, 60);
  // Follow-up strike when clearly faster.
  const doubles = att.spd >= def.spd + 4;

  // Counterattack: only if the defender's weapon reaches the attacker.
  let counter = null;
  if (!dCls.healer && canAttackFrom(state, def, def.x, def.y, attPos)) {
    const cTri = triangleBonus(dCls.family, aCls.family);
    let cRaw = def.atk + cTri.dmg;
    if (dCls.antiFlyer && aCls.flyer) cRaw = def.atk * 2 + cTri.dmg;
    const cDefStat = dCls.magic ? Math.floor(att.def / 2) : att.def;
    counter = {
      dmg: Math.max(0, cRaw - cDefStat - attTerrain.def),
      hit: clamp(85 + def.skl * 2 + cTri.hit - att.spd * 2 - attTerrain.avo, 5, 100),
      crit: clamp(5 + Math.floor(def.skl / 2) - Math.floor(att.spd / 2), 0, 60),
      doubles: def.spd >= att.spd + 4,
    };
  }
  return {
    dmg, hit, crit, doubles, counter,
    tri: tri.dmg > 0 ? 'advantage' : tri.dmg < 0 ? 'disadvantage' : 'even',
    support: support.count,
    defTerrain: defTerrain.name, attTerrain: attTerrain.name,
    lethal: dmg * (doubles ? 2 : 1) >= def.hp,
  };
}

export function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

// Resolve one strike. Returns an event the UI animates and narrates, with
// the reason a miss happened (terrain / speed / triangle) spelled out.
export function strike(state, att, def, fc, rng, isCounter = false) {
  const roll = rng.hitRoll();
  const hitChance = isCounter ? fc.counter.hit : fc.hit;
  const critChance = isCounter ? fc.counter.crit : fc.crit;
  const baseDmg = isCounter ? fc.counter.dmg : fc.dmg;
  if (roll >= hitChance) {
    const t = terrainAt(state, def.x, def.y);
    let reason = 'dodged — too quick';
    if (t.avo >= 15) reason = `the ${t.name.toLowerCase()} hid the mark (+${t.avo} avoid)`;
    else if (fc.tri === 'disadvantage' && !isCounter) reason = 'weapon triangle against the attacker';
    return { type: 'miss', att, def, roll: Math.round(roll), hitChance, reason, isCounter };
  }
  const crit = rng.chance(critChance);
  const dmg = crit ? baseDmg * 3 : baseDmg;
  def.hp = Math.max(0, def.hp - dmg);
  const killed = def.hp <= 0;
  if (killed) { def.alive = false; att.kills++; }
  return { type: crit ? 'crit' : 'hit', att, def, dmg, killed, isCounter };
}

// XP: chip damage teaches a little, a kill teaches a lot, and beating a
// higher-level foe teaches most. Returns level-up details or null.
export function gainXp(unit, amount, rng) {
  if (unit.side !== 'player') return null;
  unit.xp += amount;
  if (unit.xp < 100) return null;
  unit.xp -= 100;
  unit.level++;
  const growth = CLASSES[unit.cls].growth;
  const gains = {};
  for (const stat of ['hp', 'atk', 'def', 'spd', 'skl']) {
    if (rng.chance(growth[stat])) gains[stat] = 1;
  }
  if (!Object.keys(gains).length) gains.hp = 1; // never an empty level
  if (gains.hp) { unit.maxHp += gains.hp; unit.hp += gains.hp; }
  for (const s of ['atk', 'def', 'spd', 'skl']) if (gains[s]) unit[s] += gains[s];
  return { unit, level: unit.level, gains };
}

export function xpForCombat(att, def, killed) {
  const levelGap = clamp((def.level - att.level) * 4, -12, 24);
  return killed ? 42 + levelGap : 14 + Math.max(0, levelGap);
}

// End-of-turn upkeep: bastions and villages heal whoever stands on them.
export function applyTerrainHealing(state, side) {
  const events = [];
  for (const u of living(state, side)) {
    const t = terrainAt(state, u.x, u.y);
    if (t.heal > 0 && u.hp < u.maxHp) {
      const amount = Math.min(t.heal, u.maxHp - u.hp);
      u.hp += amount;
      events.push({ type: 'terrain-heal', unit: u, amount, terrain: t.name });
    }
  }
  return events;
}

// Check win/lose after any action. Returns 'victory' | 'defeat' | null.
export function checkObjective(state) {
  if (state.result) return state.result;
  const players = living(state, 'player');
  const enemies = living(state, 'enemy');
  if (!players.length) { state.result = 'defeat'; return 'defeat'; }
  const obj = state.map.objective;
  if (obj === 'rout' && !enemies.length) { state.result = 'victory'; return 'victory'; }
  if (obj === 'seize') {
    const onPoint = players.find((u) => state.map.rows[u.y][u.x] === 'S');
    if (onPoint) { state.seizedBy = onPoint; state.result = 'victory'; return 'victory'; }
  }
  return null;
}

// Enemy AI planner. For one enemy unit, choose the best action:
//  - menders heal the most wounded ally in reach, else retreat to safety
//  - attackers score every (destination, target) pair by expected damage,
//    kill bonus, counter risk and terrain safety, then take the best
//  - 'hold' units only strike targets already in range; 'guard' units
//    stay near their post unless a kill is on offer
// Returns { path, dest, target|null, healTarget|null }.
export function planEnemy(state, unit, rng) {
  const cls = CLASSES[unit.cls];
  const range = moveRange(state, unit);
  const players = living(state, 'player');
  const stay = { path: [{ x: unit.x, y: unit.y }], dest: { x: unit.x, y: unit.y }, target: null, healTarget: null };

  if (cls.healer) {
    const wounded = living(state, 'enemy')
      .filter((a) => a !== unit && a.hp < a.maxHp)
      .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp));
    let best = null;
    for (const ally of wounded) {
      for (const node of range.values()) {
        if (Math.abs(node.x - ally.x) + Math.abs(node.y - ally.y) === 1) {
          const score = (ally.maxHp - ally.hp) * 2 - node.cost;
          if (!best || score > best.score) best = { score, node, ally };
        }
      }
    }
    if (best) {
      return { path: pathTo(range, best.node.x, best.node.y), dest: best.node, target: null, healTarget: best.ally };
    }
    // No one to heal: drift away from the nearest hero.
    let safest = stay;
    let safestScore = -Infinity;
    for (const node of range.values()) {
      const near = Math.min(...players.map((p) => Math.abs(p.x - node.x) + Math.abs(p.y - node.y)), 99);
      const score = near * 2 + terrainAt(state, node.x, node.y).avo / 10 - node.cost * 0.2;
      if (score > safestScore) { safestScore = score; safest = { path: pathTo(range, node.x, node.y), dest: node, target: null, healTarget: null }; }
    }
    return safest;
  }

  const home = { x: unit.x, y: unit.y };
  let best = null;
  for (const node of range.values()) {
    const nodeTerrain = terrainAt(state, node.x, node.y);
    for (const target of players) {
      if (!canAttackFrom(state, unit, node.x, node.y, target)) continue;
      const fc = forecast(state, unit, target, node);
      const expected = fc.dmg * (fc.hit / 100) * (fc.doubles ? 1.8 : 1)
        + fc.dmg * (fc.crit / 100) * 1.5;
      let score = expected * 3;
      if (fc.lethal) score += 60;                       // finish them
      if (target.hp <= fc.dmg) score += 25;
      if (CLASSES[target.cls].healer) score += 18;      // kill the mender
      if (CLASSES[target.cls].flyer && cls.antiFlyer) score += 30;
      if (fc.counter) score -= fc.counter.dmg * (fc.counter.hit / 100) * 2.2;
      score += nodeTerrain.avo / 8 + nodeTerrain.def * 1.5; // safe footing
      score -= node.cost * 0.3;
      if (unit.behaviour === 'hold') score -= Math.abs(node.x - home.x) + Math.abs(node.y - home.y) > 0 ? 12 : 0;
      score += rng.next() * 2; // tie-break jitter
      if (!best || score > best.score) best = { score, node, target };
    }
  }
  if (best && best.score > -10) {
    return { path: pathTo(range, best.node.x, best.node.y), dest: best.node, target: best.target, healTarget: null };
  }

  if (unit.behaviour === 'hold' || unit.behaviour === 'guard') return stay;
  // No attack in reach: advance toward the nearest hero, preferring cover.
  let advance = stay, advanceScore = -Infinity;
  for (const node of range.values()) {
    const near = Math.min(...players.map((p) => Math.abs(p.x - node.x) + Math.abs(p.y - node.y)), 99);
    const t = terrainAt(state, node.x, node.y);
    const score = -near * 3 + t.avo / 6 + t.def - node.cost * 0.2 + rng.next();
    if (score > advanceScore) {
      advanceScore = score;
      advance = { path: pathTo(range, node.x, node.y), dest: node, target: null, healTarget: null };
    }
  }
  return advance;
}

// Turn order strip data: who still has to act this phase, heroes first.
export function turnOrder(state) {
  const order = [];
  for (const side of ['player', 'enemy']) {
    for (const u of living(state, side)) order.push(u);
  }
  return order;
}
