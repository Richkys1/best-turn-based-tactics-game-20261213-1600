// main.js — Emberfall Tactics game shell: screens (title, briefing, battle,
// victory, campaign end), mouse + keyboard input, combat animation,
// floating damage numbers, particles, the enemy phase, demo autopilot and
// the deterministic ?shot= states used for screenshots.

import { COLS, ROWS, TERRAIN, CLASSES, MAPS, PAL } from './data.js';
import { makeRng } from './rng.js';
import * as E from './engine.js';
import * as R from './render.js';
import { initAudio, startMusic, toggleMute, isMuted, sfx } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const seed = parseInt(params.get('seed') || '20261213', 10);
const rng = makeRng(seed);
const shot = params.get('shot');

const G = {
  screen: 'title', // title | briefing | battle | mapVictory | defeat | campaignEnd
  campaign: E.newCampaign(rng),
  battle: null,
  mode: 'idle', // idle | move | menu | target | forecast | canto | busy
  selected: null, range: null, threat: null,
  cursor: { x: 1, y: 5 }, hover: null,
  menuUnit: null, movedFrom: null, movedCost: 0,
  forecastTarget: null, forecastData: null,
  buttons: [], floaters: [], particles: [], projectiles: [],
  banner: null, help: false, demo: false, time: 0,
  log: [], hint: '', shake: 0, lastLevelUps: [],
  stats: { turns: 0, kills: 0, heals: 0 },
};

// ?fast=1 speeds every animation up (demo/testing); normal play is 1x.
const SPEED = params.get('fast') === '1' ? 0.12 : 1;
const sleep = (ms) => new Promise((res) => setTimeout(res, ms * SPEED));
const clamp = E.clamp;

function log(msg) {
  G.log.push(msg);
  if (G.log.length > 40) G.log.shift();
  if (G.battle) G.battle.log.push(msg);
}

function startCampaign() {
  G.campaign = E.newCampaign(rng);
  G.stats = { turns: 0, kills: 0, heals: 0 };
  G.screen = 'briefing';
}

function beginBattle() {
  G.battle = E.startMap(G.campaign, rng);
  G.mode = 'idle'; G.selected = null; G.range = null; G.threat = null;
  G.cursor = { x: 1, y: 5 };
  G.log = [G.battle.log[0]];
  G.screen = 'battle';
  showBanner('PLAYER PHASE', G.battle.map.objectiveText, PAL.player);
  sfx.turnPlayer();
  if (G.demo) setTimeout(() => runAutoPhase('player'), 900);
}

function showBanner(title, sub, color, ms = 1400) {
  G.banner = { title, sub, color, until: performance.now() + ms };
}

function unitByUid(uid) { return G.battle.units.find((u) => u.uid === uid); }
function readyHeroes() { return E.living(G.battle, 'player').filter((u) => !u.acted); }

// ---- Selection, movement, menus ----------------------------------------

function selectUnit(unit) {
  G.selected = unit;
  G.range = E.moveRange(G.battle, unit);
  G.threat = E.threatTiles(G.battle, unit, G.range);
  G.mode = 'move';
  G.cursor = { x: unit.x, y: unit.y };
  sfx.select();
}

function clearSelection() {
  G.selected = null; G.range = null; G.threat = null;
  G.forecastTarget = null; G.forecastData = null;
  if (G.mode !== 'busy') G.mode = 'idle';
}

async function animateMove(unit, path) {
  if (!path || path.length < 2) { unit.px = unit.x; unit.py = unit.y; return; }
  sfx.move();
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1], to = path[i];
    const steps = 6;
    for (let s = 1; s <= steps; s++) {
      unit.px = from.x + (to.x - from.x) * (s / steps);
      unit.py = from.y + (to.y - from.y) * (s / steps)
        - Math.sin((s / steps) * Math.PI) * 0.12; // little hop per tile
      await sleep(13);
    }
  }
  unit.px = unit.x; unit.py = unit.y;
}

async function moveSelectedTo(x, y) {
  const unit = G.selected;
  const node = G.range.get(E.key(x, y));
  if (!node) return;
  const path = E.pathTo(G.range, x, y);
  G.movedFrom = { x: unit.x, y: unit.y };
  G.movedCost = node.cost;
  G.mode = 'busy';
  unit.x = x; unit.y = y;
  await animateMove(unit, path);
  G.menuUnit = unit;
  G.mode = 'menu';
  // Standing on the seize point ends the map at once.
  if (checkEnd()) return;
}

function targetsFor(unit) {
  const cls = CLASSES[unit.cls];
  if (cls.healer) {
    return E.living(G.battle, unit.side)
      .filter((a) => a !== unit && a.hp < a.maxHp && E.dist(unit, a) === 1);
  }
  return E.living(G.battle, unit.side === 'player' ? 'enemy' : 'player')
    .filter((t) => E.canAttackFrom(G.battle, unit, unit.x, unit.y, t));
}

function openForecast(target) {
  G.forecastTarget = target;
  G.forecastData = E.forecast(G.battle, G.menuUnit, target);
  G.mode = 'forecast';
  sfx.select();
}

async function undoMove() {
  const unit = G.menuUnit;
  if (!unit || !G.movedFrom) return;
  G.mode = 'busy';
  const back = [{ x: unit.x, y: unit.y }, G.movedFrom];
  unit.x = G.movedFrom.x; unit.y = G.movedFrom.y;
  // Walk back along a fresh shortest path for a clean reverse slide.
  const range = E.moveRange(G.battle, { ...unit, x: back[0].x, y: back[0].y, mov: 99 });
  const path = E.pathTo(range, unit.x, unit.y) || back;
  unit.px = back[0].x; unit.py = back[0].y;
  await animateMove(unit, path);
  G.movedFrom = null;
  selectUnit(unit);
}

function finishUnit(unit) {
  unit.acted = true;
  clearSelection();
  G.menuUnit = null; G.movedFrom = null;
  if (checkEnd()) return;
  if (G.battle.phase === 'player' && !readyHeroes().length && !G.demo) {
    log('All heroes have acted — enemy phase.');
    setTimeout(() => endPlayerTurn(), 500);
  }
}

// ---- Combat presentation -------------------------------------------------

function floater(unit, textStr, color, size = 26) {
  const { cx, cy } = R.tileCenter(unit.px, unit.py);
  G.floaters.push({ x: cx, y: cy - 34, text: textStr, color, size, born: performance.now(), life: 1300 });
}

function burst(unit, color, n = 16, speed = 130) {
  const { cx, cy } = R.tileCenter(unit.px, unit.py);
  for (let i = 0; i < n; i++) {
    const a = rng.next() * Math.PI * 2, v = speed * (0.3 + rng.next() * 0.9);
    G.particles.push({
      x: cx, y: cy - 6, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60,
      r: 1.6 + rng.next() * 3, color, born: performance.now(), life: 550 + rng.next() * 450,
    });
  }
}

async function projectile(att, def, kind) {
  const a = R.tileCenter(att.px, att.py), b = R.tileCenter(def.px, def.py);
  const p = { x: a.cx, y: a.cy - 18, kind };
  G.projectiles.push(p);
  const steps = 13;
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    p.x = a.cx + (b.cx - a.cx) * t;
    p.y = (a.cy - 18) + (b.cy - 18 - (a.cy - 18)) * t - Math.sin(t * Math.PI) * (kind === 'arrow' ? 46 : 14);
    p.angle = Math.atan2(b.cy - a.cy, b.cx - a.cx);
    await sleep(17);
  }
  G.projectiles = G.projectiles.filter((q) => q !== p);
}

async function strikeAnim(att, def, fc, isCounter) {
  const cls = CLASSES[att.cls];
  const ranged = E.dist(att, def) > 1 || cls.family === 'bow' || cls.family === 'tome';
  // Lunge toward the target (melee) or loose a projectile (ranged).
  const dx = Math.sign(def.x - att.x), dy = Math.sign(def.y - att.y);
  if (cls.family === 'bow') sfx.bow();
  else if (cls.family === 'tome') sfx.magic();
  else if (cls.family === 'point') sfx.lance();
  else sfx.sword();
  if (ranged) {
    await projectile(att, def, cls.family === 'bow' ? 'arrow' : 'ember');
  } else {
    for (let s = 0; s <= 5; s++) { att.lungeX = dx * s * 4.4; att.lungeY = dy * s * 4.4; await sleep(15); }
  }
  const ev = E.strike(G.battle, att, def, fc, rng, isCounter);
  if (ev.type === 'miss') {
    sfx.miss();
    floater(def, 'MISS', '#d8e6f2', 24);
    log(`${att.name} misses ${def.name} (${ev.hitChance}% to hit) — ${ev.reason}.`);
    // Defender sidesteps.
    def.lungeX = (rng.next() > 0.5 ? 1 : -1) * 13;
    await sleep(210); def.lungeX = 0;
  } else {
    def.flash = 1;
    if (ev.type === 'crit') { sfx.crit(); G.shake = 7; floater(def, `CRIT ${ev.dmg}!`, '#ffd23d', 34); burst(def, '#ffd23d', 24, 190); }
    else { sfx.hit(); floater(def, `-${ev.dmg}`, '#ff8a76', 28); burst(def, '#e4572e', 13, 130); }
    log(`${att.name} ${ev.type === 'crit' ? 'CRITS' : 'hits'} ${def.name} for ${ev.dmg}${ev.killed ? ' — defeated!' : ` (${def.hp}/${def.maxHp} HP left)`}.`);
    await sleep(300);
    def.flash = 0;
  }
  att.lungeX = 0; att.lungeY = 0;
  if (ev.killed) {
    sfx.death();
    burst(def, '#c9c9c9', 22, 110);
    for (let s = 0; s <= 10; s++) { def.fade = 1 - s / 10; await sleep(34); }
    if (att.side === 'player') G.stats.kills++;
  }
  await sleep(170);
  return ev;
}

async function resolveCombat(att, def) {
  const fc = E.forecast(G.battle, att, def);
  const first = await strikeAnim(att, def, fc, false);
  if (def.alive && fc.counter) {
    await strikeAnim(def, att, fc, true);
  }
  if (att.alive && def.alive && fc.doubles) {
    log(`${att.name} is fast enough to strike again!`);
    await strikeAnim(att, def, fc, false);
  } else if (att.alive && def.alive && fc.counter && fc.counter.doubles) {
    await strikeAnim(def, att, fc, true);
  }
  // XP for the player-side participant, win or lose the exchange.
  const hero = att.side === 'player' ? att : def.side === 'player' ? def : null;
  const foe = hero === att ? def : att;
  if (hero && hero.alive) {
    const killed = !foe.alive && hero === att;
    const amount = E.xpForCombat(hero, foe, killed);
    const up = E.gainXp(hero, amount, rng);
    floater(hero, `+${amount} XP`, '#9fd8ff', 17);
    if (up) {
      sfx.levelup();
      burst(hero, '#ffd98a', 26, 150);
      const gains = Object.entries(up.gains).map(([k, v]) => `${k.toUpperCase()} +${v}`).join(', ');
      floater(hero, `LEVEL ${up.level}!`, '#ffd98a', 26);
      log(`${hero.name} reaches level ${up.level}! (${gains})`);
      G.lastLevelUps.push(`${hero.name} Lv${up.level}: ${gains}`);
      await sleep(650);
    }
  }
  return first;
}

async function resolveHeal(mender, ally) {
  sfx.heal();
  const amount = Math.min(CLASSES[mender.cls].healPower, ally.maxHp - ally.hp);
  ally.hp += amount;
  floater(ally, `+${amount} HP`, '#7df0a8', 26);
  burst(ally, '#7df0a8', 18, 90);
  log(`${mender.name} mends ${ally.name} for ${amount} HP (${ally.hp}/${ally.maxHp}).`);
  if (mender.side === 'player') G.stats.heals++;
  const up = E.gainXp(mender, 22, rng);
  if (up) { sfx.levelup(); floater(mender, `LEVEL ${up.level}!`, '#ffd98a', 24); await sleep(500); }
  await sleep(420);
}

// ---- Turn flow -----------------------------------------------------------

function checkEnd() {
  const result = E.checkObjective(G.battle);
  if (!result) return false;
  G.battle.phase = 'over';
  G.mode = 'busy';
  clearSelection();
  setTimeout(() => {
    if (result === 'victory') {
      sfx.victory();
      carryHeroesForward();
      G.screen = G.campaign.mapIndex >= MAPS.length - 1 ? 'campaignEnd' : 'mapVictory';
    } else {
      sfx.defeat();
      G.screen = 'defeat';
    }
  }, 900);
  showBanner(result === 'victory' ? 'VICTORY!' : 'DEFEAT',
    result === 'victory' ? G.battle.map.objectiveText : 'The oath-band has fallen.',
    result === 'victory' ? PAL.gold : PAL.enemy, 1600);
  return true;
}

function carryHeroesForward() {
  for (const hero of G.campaign.heroes) {
    const unit = G.battle.units.find((u) => u.id === hero.id);
    if (!unit) continue;
    hero.alive = unit.alive;
    hero.level = unit.level; hero.xp = unit.xp; hero.kills = unit.kills;
    hero.stats = { maxHp: unit.maxHp, atk: unit.atk, def: unit.def, spd: unit.spd, skl: unit.skl };
    // Between maps the band rests: heal half of missing HP.
    hero.hp = unit.alive ? Math.min(unit.maxHp, unit.hp + Math.ceil((unit.maxHp - unit.hp) / 2)) : null;
  }
}

async function endPlayerTurn() {
  if (G.battle.phase !== 'player' || G.mode === 'busy') return;
  clearSelection(); G.menuUnit = null;
  G.mode = 'busy';
  for (const ev of E.applyTerrainHealing(G.battle, 'player')) {
    floater(ev.unit, `+${ev.amount}`, '#7df0a8', 18);
    log(`${ev.unit.name} rests on the ${ev.terrain.toLowerCase()} (+${ev.amount} HP).`);
  }
  await sleep(350);
  G.battle.phase = 'enemy';
  showBanner('ENEMY PHASE', `Turn ${G.battle.turn} — the ash host moves`, PAL.enemy, 1100);
  sfx.turnEnemy();
  await sleep(950);
  await runEnemyPhase();
  if (G.battle.result) return;
  // Reinforcements arrive at the start of the named player turn.
  G.battle.turn++;
  G.stats.turns++;
  const re = G.battle.map.reinforcements;
  if (re && !G.battle.reinforcementsSent && G.battle.turn >= re.turn) {
    G.battle.reinforcementsSent = true;
    re.foes.forEach((f, i) => {
      if (!E.unitAt(G.battle, f[1], f[2])) G.battle.units.push(E.spawnFoe(f, i + 20, rng));
    });
    log('Reinforcements! More ash soldiers pour in from the east.');
    showBanner('REINFORCEMENTS', 'Fresh enemies from the east!', PAL.enemy, 1100);
    await sleep(900);
  }
  for (const u of E.living(G.battle, 'player')) u.acted = false;
  G.battle.phase = 'player';
  G.mode = 'idle';
  showBanner('PLAYER PHASE', `Turn ${G.battle.turn} — ${G.battle.map.objectiveText}`, PAL.player, 1100);
  sfx.turnPlayer();
  if (G.demo) setTimeout(() => runAutoPhase('player'), 1000);
}

async function runEnemyPhase() {
  for (const unit of E.living(G.battle, 'enemy')) {
    if (G.battle.result) return;
    if (!unit.alive) continue;
    const plan = E.planEnemy(G.battle, unit, rng);
    G.cursor = { x: unit.x, y: unit.y };
    await sleep(150);
    if (plan.dest.x !== unit.x || plan.dest.y !== unit.y) {
      unit.x = plan.dest.x; unit.y = plan.dest.y;
      await animateMove(unit, plan.path);
    }
    if (plan.healTarget && plan.healTarget.alive) {
      await resolveHeal(unit, plan.healTarget);
    } else if (plan.target && plan.target.alive) {
      await resolveCombat(unit, plan.target);
    }
    unit.acted = true;
    if (checkEnd()) return;
    await sleep(160);
  }
  for (const ev of E.applyTerrainHealing(G.battle, 'enemy')) {
    floater(ev.unit, `+${ev.amount}`, '#7df0a8', 16);
  }
  for (const u of E.living(G.battle, 'enemy')) u.acted = false;
}

// Demo autopilot: the same scoring brain drives the heroes, so the title
// screen demo is a real battle, and playthrough tests can run hands-free.
async function runAutoPhase(side) {
  if (!G.battle || G.battle.result) return;
  G.mode = 'busy';
  for (const unit of E.living(G.battle, side)) {
    if (G.battle.result || !unit.alive || unit.acted) continue;
    const plan = planForSide(unit);
    if (plan.dest.x !== unit.x || plan.dest.y !== unit.y) {
      unit.x = plan.dest.x; unit.y = plan.dest.y;
      await animateMove(unit, plan.path);
    }
    if (plan.healTarget) await resolveHeal(unit, plan.healTarget);
    else if (plan.target) await resolveCombat(unit, plan.target);
    unit.acted = true;
    if (checkEnd()) return;
    await sleep(140);
  }
  G.mode = 'idle';
  if (side === 'player' && !G.battle.result) {
    G.battle.phase = 'player';
    await endPlayerTurn();
  }
}

function planForSide(unit) {
  // Mirror of the enemy planner, aimed at the opposing side.
  const cls = CLASSES[unit.cls];
  const range = E.moveRange(G.battle, unit);
  const foes = E.living(G.battle, unit.side === 'player' ? 'enemy' : 'player');
  const stay = { path: [{ x: unit.x, y: unit.y }], dest: { x: unit.x, y: unit.y }, target: null, healTarget: null };
  if (cls.healer) {
    const wounded = E.living(G.battle, unit.side).filter((a) => a !== unit && a.hp < a.maxHp)
      .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
    for (const ally of wounded) {
      for (const node of range.values()) {
        if (Math.abs(node.x - ally.x) + Math.abs(node.y - ally.y) === 1) {
          return { path: E.pathTo(range, node.x, node.y), dest: node, target: null, healTarget: ally };
        }
      }
    }
    // Trail behind the front line.
    let best = stay, bestScore = -Infinity;
    for (const node of range.values()) {
      const near = Math.min(...foes.map((f) => E.dist(node, f)), 99);
      const score = -Math.abs(near - 4) * 3 - node.cost * 0.2;
      if (score > bestScore) { bestScore = score; best = { path: E.pathTo(range, node.x, node.y), dest: node, target: null, healTarget: null }; }
    }
    return best;
  }
  let best = null;
  for (const node of range.values()) {
    // Seize maps: the gold tile outranks any single kill.
    if (G.battle.map.objective === 'seize' && G.battle.map.rows[node.y][node.x] === 'S') {
      return { path: E.pathTo(range, node.x, node.y), dest: node, target: null, healTarget: null };
    }
    for (const target of foes) {
      if (!E.canAttackFrom(G.battle, unit, node.x, node.y, target)) continue;
      const fc = E.forecast(G.battle, unit, target, node);
      let score = fc.dmg * (fc.hit / 100) * 3 + (fc.lethal ? 60 : 0)
        - (fc.counter ? fc.counter.dmg * (fc.counter.hit / 100) * 2.2 : 0)
        + E.terrainAt(G.battle, node.x, node.y).avo / 8 - node.cost * 0.3 + rng.next() * 2;
      if (CLASSES[target.cls].healer) score += 18;
      if (!best || score > best.score) best = { score, node, target };
    }
  }
  if (best) return { path: E.pathTo(range, best.node.x, best.node.y), dest: best.node, target: best.target, healTarget: null };
  let advance = stay, advanceScore = -Infinity;
  const goal = G.battle.map.objective === 'seize' ? seizeTile() : null;
  for (const node of range.values()) {
    const near = goal ? Math.abs(node.x - goal.x) + Math.abs(node.y - goal.y)
      : Math.min(...foes.map((f) => E.dist(node, f)), 99);
    const score = -near * 3 + E.terrainAt(G.battle, node.x, node.y).avo / 6 - node.cost * 0.2;
    if (score > advanceScore) { advanceScore = score; advance = { path: E.pathTo(range, node.x, node.y), dest: node, target: null, healTarget: null }; }
  }
  return advance;
}

function seizeTile() {
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    if (G.battle.map.rows[y][x] === 'S') return { x, y };
  }
  return null;
}

// ---- Drawing: battle -----------------------------------------------------

// Static terrain is cached on an offscreen canvas (rebuilt per map) so
// each frame only paints overlays, units and UI — smooth even on a
// software-rendered canvas.
let tileCache = null, tileCacheKey = '';
function cachedTiles(b) {
  const key = b.map.name;
  if (tileCache && tileCacheKey === key) return tileCache;
  tileCache = document.createElement('canvas');
  tileCache.width = R.W; tileCache.height = R.H;
  const c = tileCache.getContext('2d');
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    R.drawTile(c, b.map.rows[y][x], x, y, 0);
  }
  tileCacheKey = key;
  return tileCache;
}

function drawBoard() {
  const b = G.battle;
  ctx.save();
  if (G.shake > 0) ctx.translate((rng.next() - 0.5) * G.shake, (rng.next() - 0.5) * G.shake);
  // Board frame.
  R.panel(ctx, R.OX - 8, R.OY - 8, R.BW + 16, R.BH + 16, '#241a12');
  ctx.drawImage(cachedTiles(b), 0, 0);
  // Animated seize-point pulse over the cached tile.
  const seize = seizeTile();
  if (seize) {
    const { cx, cy } = R.tileCenter(seize.x, seize.y);
    ctx.strokeStyle = `rgba(255,217,138,${0.5 + 0.4 * Math.sin(G.time * 3)})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(cx, cy, 23 + Math.sin(G.time * 3) * 2.5, 0, Math.PI * 2); ctx.stroke();
  }
  // Range overlays under the units.
  if ((G.mode === 'move' || G.mode === 'canto') && G.range && G.selected) {
    const moveTiles = [...G.range.values()];
    R.drawRangeTiles(ctx, moveTiles, 'move', G.time);
    if (G.threat) {
      const atkTiles = [...G.threat.tiles].map((k) => {
        const [x, y] = k.split(',').map(Number); return { x, y };
      }).filter((t) => !G.range.has(E.key(t.x, t.y)));
      R.drawRangeTiles(ctx, atkTiles, 'atk', G.time);
    }
    const hoverTile = G.hover || G.cursor;
    if (G.range.has(E.key(hoverTile.x, hoverTile.y))) {
      R.drawPath(ctx, E.pathTo(G.range, hoverTile.x, hoverTile.y));
    }
  }
  if (G.mode === 'target' && G.menuUnit) {
    const cls = CLASSES[G.menuUnit.cls];
    R.drawRangeTiles(ctx, E.tilesInRange(b, G.menuUnit, G.menuUnit.x, G.menuUnit.y),
      cls.healer ? 'heal' : 'atk', G.time);
  }
  // Units, back row first so overlaps layer correctly.
  const sorted = b.units.filter((u) => u.alive || u.fade > 0)
    .sort((a, c) => a.py - c.py);
  for (const u of sorted) R.drawUnit(ctx, u, G.time);
  if (G.selected && (G.mode === 'move' || G.mode === 'canto')) R.drawSelectedRing(ctx, G.selected, G.time);
  if (G.mode === 'target' && G.menuUnit) {
    for (const t of targetsFor(G.menuUnit)) {
      R.drawTargetMarker(ctx, t, G.time, CLASSES[G.menuUnit.cls].healer ? 'heal' : 'atk');
    }
  }
  if (G.mode === 'forecast' && G.forecastTarget) {
    R.drawTargetMarker(ctx, G.forecastTarget, G.time, 'atk');
    if (G.menuUnit) R.drawSelectedRing(ctx, G.menuUnit, G.time);
  }
  if (G.mode !== 'busy') R.drawCursor(ctx, G.cursor.x, G.cursor.y, G.time);
  // Projectiles.
  for (const p of G.projectiles) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle || 0);
    if (p.kind === 'arrow') {
      ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(11, 0); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.beginPath();
      ctx.moveTo(15, 0); ctx.lineTo(8, -3.4); ctx.lineTo(8, 3.4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e4572e'; ctx.fillRect(-15, -3, 5, 6);
    } else {
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 13);
      g.addColorStop(0, '#fff3d6'); g.addColorStop(0.4, '#ffb35c'); g.addColorStop(1, 'rgba(228,87,46,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
  drawParticlesAndFloaters();
}

function drawParticlesAndFloaters() {
  const now = performance.now();
  G.particles = G.particles.filter((p) => now - p.born < p.life);
  for (const p of G.particles) {
    const t = (now - p.born) / 1000;
    ctx.globalAlpha = 1 - (now - p.born) / p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x + p.vx * t, p.y + p.vy * t + 220 * t * t, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  G.floaters = G.floaters.filter((f) => now - f.born < f.life);
  for (const f of G.floaters) {
    const t = (now - f.born) / f.life;
    ctx.save();
    ctx.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
    ctx.font = `800 ${f.size}px Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(24,16,8,0.9)';
    const y = f.y - t * 44;
    ctx.strokeText(f.text, f.x, y);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, y);
    ctx.restore();
  }
}

function drawTopBar() {
  const b = G.battle;
  R.panel(ctx, 10, 10, R.W - 20, 66, '#241a12');
  R.text(ctx, 'EMBERFALL TACTICS', 28, 34, 21, PAL.gold, 'left', 800);
  R.text(ctx, b ? b.map.name : 'A three-map campaign', 28, 58, 14.5, '#c9b083', 'left', 600);
  if (b) {
    const phase = b.phase === 'player' ? 'PLAYER PHASE' : b.phase === 'enemy' ? 'ENEMY PHASE' : 'BATTLE OVER';
    const color = b.phase === 'player' ? PAL.player : PAL.enemy;
    R.roundRect(ctx, R.W / 2 - 170, 20, 340, 46, 23);
    ctx.fillStyle = color; ctx.fill();
    ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 1.6; ctx.stroke();
    R.text(ctx, `TURN ${b.turn}  •  ${phase}`, R.W / 2, 43, 20, '#fff', 'center', 800);
    const heroes = E.living(b, 'player').length, foes = E.living(b, 'enemy').length;
    R.text(ctx, `Heroes ${heroes}   ⚔   Enemies ${foes}`, R.W - 28, 34, 18, PAL.parchment, 'right', 700);
    R.text(ctx, `Ready: ${readyHeroes().length}/${heroes}`, R.W - 28, 58, 14.5, '#c9b083', 'right', 600);
  }
}

function drawSidePanel() {
  const b = G.battle;
  const x = R.PANEL_X, w = R.PANEL_W;
  // Objective.
  R.panel(ctx, x, R.OY, w, 66);
  R.text(ctx, 'OBJECTIVE', x + 14, R.OY + 16, 12.5, PAL.gold, 'left', 800);
  R.wrapText(ctx, b.map.objectiveText, x + 14, R.OY + 38, w - 28, 16.5, PAL.parchment, 20, 700);

  // Turn order strip: every living unit, heroes then foes; acted = dimmed,
  // the unit currently choosing gets a gold ring.
  const oy = R.OY + 76;
  R.panel(ctx, x, oy, w, 58);
  R.text(ctx, 'TURN ORDER', x + 14, oy + 14, 12.5, PAL.gold, 'left', 800);
  R.text(ctx, b.phase === 'player' ? 'your move' : 'enemy moving', x + w - 14, oy + 14, 12.5, '#c9b083', 'right', 600);
  const order = E.turnOrder(b);
  const step = Math.min(34, (w - 36) / Math.max(1, order.length));
  order.forEach((u, i) => {
    const cx = x + 22 + i * step, cy = oy + 38;
    ctx.save();
    if (u.acted) ctx.globalAlpha = 0.35;
    ctx.fillStyle = u.side === 'player' ? PAL.player : PAL.enemy;
    ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = (G.selected === u || G.menuUnit === u) ? '#ffd98a' : 'rgba(243,229,195,0.5)';
    ctx.lineWidth = (G.selected === u || G.menuUnit === u) ? 3 : 1.4; ctx.stroke();
    R.text(ctx, u.name[0], cx, cy + 1, 14, '#fff', 'center', 800);
    // Mini HP arc.
    ctx.strokeStyle = '#5ec95e'; ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 15.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (u.hp / u.maxHp));
    ctx.stroke();
    ctx.restore();
  });

  // Main card: forecast, action menu, or unit details.
  const cy0 = oy + 68;
  if (G.mode === 'forecast' && G.forecastData) drawForecastCard(x, cy0, w, 356);
  else if (G.mode === 'menu' && G.menuUnit) drawMenuCard(x, cy0, w, 356);
  else drawUnitCard(x, cy0, w, 356);

  // Terrain under cursor.
  const ty = cy0 + 366;
  R.panel(ctx, x, ty, w, 62);
  const t = E.terrainAt(b, G.cursor.x, G.cursor.y);
  const occ = E.unitAt(b, G.cursor.x, G.cursor.y);
  R.text(ctx, `${t.name}${occ ? ' — ' + occ.name : ''}`, x + 14, ty + 17, 15.5, PAL.parchment, 'left', 700);
  R.text(ctx, t.blurb, x + 14, ty + 40, 13.5, '#c9b083', 'left', 500);
}

function focusUnit() {
  if (G.menuUnit) return G.menuUnit;
  if (G.selected) return G.selected;
  return E.unitAt(G.battle, G.cursor.x, G.cursor.y)
    || E.living(G.battle, 'player')[0];
}

function drawUnitCard(x, y, w, h) {
  const u = focusUnit();
  R.panel(ctx, x, y, w, h);
  if (!u) return;
  const cls = CLASSES[u.cls];
  const sideColor = u.side === 'player' ? '#7cc4ff' : '#ff8a76';
  R.text(ctx, u.name.toUpperCase(), x + 16, y + 28, 26, PAL.parchment, 'left', 800);
  R.text(ctx, `${cls.title}  •  Lv ${u.level}${u.boss ? '  •  BOSS' : ''}`,
    x + w - 16, y + 28, 15, sideColor, 'right', 700);
  // Portrait: the unit's own silhouette, large.
  const ghost = { ...u, px: 0, py: 0, fade: 1, flash: 0, lungeX: 0, lungeY: 0, acted: false };
  const origin = R.tileCenter(0, 0);
  ctx.save();
  R.roundRect(ctx, x + 14, y + 48, 76, 92, 10);
  ctx.fillStyle = 'rgba(243,229,195,0.08)'; ctx.fill();
  ctx.strokeStyle = 'rgba(232,163,61,0.35)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.beginPath(); R.roundRect(ctx, x + 14, y + 48, 76, 92, 10); ctx.clip();
  ctx.translate(x + 52, y + 92);
  ctx.scale(1.3, 1.3);
  ctx.translate(-origin.cx, -origin.cy);
  R.drawUnit(ctx, ghost, G.time, { forceColor: true });
  ctx.restore();
  // HP + XP bars.
  const bx = x + 104, bw = w - 120;
  R.text(ctx, `HP ${u.hp}/${u.maxHp}`, bx, y + 62, 15, PAL.parchment, 'left', 700);
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; R.roundRect(ctx, bx, y + 74, bw, 13, 6); ctx.fill();
  const frac = u.hp / u.maxHp;
  ctx.fillStyle = frac > 0.5 ? '#5ec95e' : frac > 0.25 ? PAL.gold : PAL.ember;
  if (frac > 0) { R.roundRect(ctx, bx, y + 74, bw * frac, 13, 6); ctx.fill(); }
  if (u.side === 'player') {
    R.text(ctx, `XP ${u.xp}/100`, bx, y + 102, 13, '#9fd8ff', 'left', 600);
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; R.roundRect(ctx, bx + 76, y + 96, bw - 76, 9, 4); ctx.fill();
    ctx.fillStyle = '#5aa7d8';
    if (u.xp > 0) { R.roundRect(ctx, bx + 76, y + 96, (bw - 76) * u.xp / 100, 9, 4); ctx.fill(); }
  }
  R.text(ctx, u.acted ? '✓ Done this turn' : u.side === 'player' ? '● Ready to act' : '● Enemy',
    bx, y + 126, 14, u.acted ? '#9a8a6a' : '#7df0a8', 'left', 700);
  // Stat grid.
  const stats = [
    ['ATK', u.atk], ['DEF', u.def], ['SPD', u.spd],
    ['SKL', u.skl], ['MOV', u.mov], ['RNG', u.range[0] === u.range[1] ? u.range[0] : `${u.range[0]}-${u.range[1]}`],
  ];
  stats.forEach(([label, val], i) => {
    const sx = x + 16 + (i % 3) * ((w - 32) / 3);
    const sy = y + 158 + Math.floor(i / 3) * 52;
    R.roundRect(ctx, sx, sy, (w - 48) / 3, 44, 8);
    ctx.fillStyle = 'rgba(243,229,195,0.08)'; ctx.fill();
    ctx.strokeStyle = 'rgba(232,163,61,0.35)'; ctx.lineWidth = 1; ctx.stroke();
    R.text(ctx, label, sx + (w - 48) / 6, sy + 13, 12, PAL.gold, 'center', 800);
    R.text(ctx, String(val), sx + (w - 48) / 6, sy + 31, 20, PAL.parchment, 'center', 800);
  });
  R.text(ctx, `Weapon: ${cls.weapon}`, x + 16, y + 278, 15, PAL.parchment, 'left', 700);
  R.wrapText(ctx, cls.desc, x + 16, y + 300, w - 32, 14, '#c9b083', 19, 500);
  if (u.quote) R.text(ctx, `“${u.quote}”`, x + 16, y + h - 18, 13.5, '#9fd8ff', 'left', 600);
}

function drawMenuCard(x, y, w, h) {
  const u = G.menuUnit;
  const cls = CLASSES[u.cls];
  R.panel(ctx, x, y, w, h);
  R.text(ctx, `${u.name} — choose an action`, x + 16, y + 28, 21, PAL.parchment, 'left', 800);
  R.text(ctx, `${cls.title} • HP ${u.hp}/${u.maxHp} • ${cls.weapon}`, x + 16, y + 54, 14.5, '#c9b083', 'left', 600);
  const targets = targetsFor(u);
  const bw = w - 32;
  let by = y + 78;
  const addBtn = (label, sub, action, disabled = false, primary = false) => {
    G.buttons.push({ x: x + 16, y: by, w: bw, h: 52, label, sub, action, disabled, primary });
    by += 62;
  };
  if (cls.healer) {
    addBtn('✚  Mend ally', targets.length ? `${targets.length} wounded ally in reach (+${cls.healPower} HP)` : 'no wounded ally adjacent',
      () => { G.mode = 'target'; }, !targets.length, true);
  } else {
    addBtn('⚔  Attack', targets.length ? `${targets.length} target${targets.length > 1 ? 's' : ''} in range — see forecast first` : 'no enemy in weapon range',
      () => { G.mode = 'target'; }, !targets.length, true);
  }
  addBtn('◉  Wait', cls.canto ? 'end action (cavalry/flyers move after attacking instead)' : 'stay here and end this unit\'s turn',
    () => finishUnit(u));
  addBtn('↩  Undo move', 'walk back and choose a different tile',
    () => undoMove(), !G.movedFrom || (G.movedFrom.x === u.x && G.movedFrom.y === u.y));
  R.wrapText(ctx, 'Tip: blue tiles are movement, red tiles are weapon reach after moving. Forest and bastions grant avoid + defence; hills extend bow and tome range.',
    x + 16, by + 16, w - 32, 13.5, '#9a8a6a', 18, 500);
}

function drawForecastCard(x, y, w, h) {
  const att = G.menuUnit, def = G.forecastTarget, fc = G.forecastData;
  R.panel(ctx, x, y, w, h, '#33241a');
  R.text(ctx, 'COMBAT FORECAST', x + w / 2, y + 24, 15, PAL.gold, 'center', 800);
  // Attacker vs defender headers.
  const colW = (w - 48) / 2;
  const header = (u, cx, color) => {
    R.text(ctx, u.name, cx, y + 56, 21, color, 'center', 800);
    R.text(ctx, `${CLASSES[u.cls].title} Lv${u.level}`, cx, y + 78, 13, '#c9b083', 'center', 600);
    R.text(ctx, `HP ${u.hp}/${u.maxHp}`, cx, y + 98, 15, PAL.parchment, 'center', 700);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    R.roundRect(ctx, cx - colW / 2 + 8, y + 108, colW - 16, 10, 5); ctx.fill();
    ctx.fillStyle = color;
    R.roundRect(ctx, cx - colW / 2 + 8, y + 108, (colW - 16) * (u.hp / u.maxHp), 10, 5); ctx.fill();
  };
  header(att, x + 16 + colW / 2, '#7cc4ff');
  header(def, x + 32 + colW + colW / 2, '#ff8a76');
  R.text(ctx, 'VS', x + w / 2, y + 72, 20, PAL.gold, 'center', 800);
  // Rows: damage / hit / crit, both directions.
  const rows = [
    ['DMG', `${fc.dmg}${fc.doubles ? ' ×2' : ''}`, fc.counter ? `${fc.counter.dmg}${fc.counter.doubles ? ' ×2' : ''}` : '—'],
    ['HIT', `${fc.hit}%`, fc.counter ? `${fc.counter.hit}%` : 'no counter'],
    ['CRIT', `${fc.crit}%`, fc.counter ? `${fc.counter.crit}%` : '—'],
  ];
  rows.forEach(([label, a, d], i) => {
    const ry = y + 138 + i * 38;
    R.roundRect(ctx, x + 16, ry - 16, w - 32, 34, 7);
    ctx.fillStyle = 'rgba(243,229,195,0.07)'; ctx.fill();
    R.text(ctx, a, x + 16 + colW / 2, ry + 1, 20, '#fff', 'center', 800);
    R.text(ctx, label, x + w / 2, ry + 1, 13, PAL.gold, 'center', 800);
    R.text(ctx, d, x + 32 + colW + colW / 2, ry + 1, 20, '#fff', 'center', 800);
  });
  const notes = [];
  if (fc.tri === 'advantage') notes.push('▲ Weapon triangle: advantage (+2 dmg, +15 hit)');
  if (fc.tri === 'disadvantage') notes.push('▼ Weapon triangle: disadvantage (−2 dmg, −15 hit)');
  if (fc.support) notes.push(`✦ Support: ${fc.support} adjacent ${fc.support > 1 ? 'allies' : 'ally'} (+${fc.support * 5} hit, +${fc.support} dmg)`);
  notes.push(`Terrain: ${def.name} on ${fc.defTerrain}, ${att.name} on ${fc.attTerrain}`);
  if (fc.lethal) notes.push('☠ Lethal — this attack can defeat the target');
  if (!fc.counter) notes.push('No counterattack: target cannot reach back');
  let ny = y + 254;
  for (const n of notes.slice(0, 3)) {
    R.text(ctx, n, x + 16, ny, 13, n.startsWith('☠') ? '#ffd23d' : '#c9b083', 'left', 600);
    ny += 17;
  }
  const bw = (w - 44) / 2;
  G.buttons.push({ x: x + 16, y: y + h - 62, w: bw, h: 48, label: '⚔ Strike!', action: confirmAttack, primary: true });
  G.buttons.push({ x: x + 28 + bw, y: y + h - 62, w: bw, h: 48, label: 'Back', action: () => { G.mode = 'target'; G.forecastTarget = null; } });
}

async function confirmAttack() {
  const att = G.menuUnit, def = G.forecastTarget;
  G.mode = 'busy';
  G.forecastTarget = null; G.forecastData = null;
  await resolveCombat(att, def);
  if (checkEnd()) return;
  if (!att.alive) { finishUnit(att); return; }
  // Canto: cavalry and flyers may spend leftover movement after attacking.
  const cls = CLASSES[att.cls];
  const leftover = cls.canto ? att.mov - G.movedCost : 0;
  if (leftover > 0) {
    const fullMov = att.mov;
    att.mov = leftover;
    G.selected = att;
    G.range = E.moveRange(G.battle, att);
    att.mov = fullMov;
    G.threat = null;
    G.mode = 'canto';
    log(`${att.name} can still move ${leftover} (Canto). Click a blue tile or press Esc.`);
    return;
  }
  finishUnit(att);
}

function drawBottomBar() {
  const y = R.OY + R.BH + 14;
  R.panel(ctx, 10, y, R.BW + 6, 34, '#241a12');
  const last = G.log[G.log.length - 1] || '';
  R.text(ctx, last, 24, y + 17, 14.5, PAL.parchment, 'left', 600);
  // Context hint.
  const hints = {
    idle: 'Click a hero (or Tab)  •  E end turn  •  H help',
    move: 'Blue = move, red = reach  •  Esc cancel',
    menu: 'Undo walks back before you commit',
    target: 'Click a marked target for the forecast',
    forecast: 'Forecast is exact — two-roll hit %',
    canto: 'Canto: click blue to reposition, Esc stay',
    busy: '…',
  };
  G.hint = hints[G.mode] || '';
  R.text(ctx, G.hint, R.PANEL_X + R.PANEL_W / 2, y - 11, 13, '#9a8a6a', 'center', 600);
  // Panel buttons.
  const bx = R.PANEL_X, bw = R.PANEL_W;
  const canEnd = G.battle.phase === 'player' && G.mode !== 'busy' && !G.demo;
  G.buttons.push({
    x: bx, y, w: bw - 118, h: 34, label: 'End Turn  (E)', primary: canEnd, disabled: !canEnd,
    action: () => endPlayerTurn(),
  });
  G.buttons.push({
    x: bx + bw - 108, y, w: 52, h: 34, label: isMuted() ? '🔇' : '🔊',
    action: () => { initAudio(); toggleMute(); },
  });
  G.buttons.push({
    x: bx + bw - 50, y, w: 50, h: 34, label: '?',
    action: () => { G.help = !G.help; },
  });
}

// ---- Screens -------------------------------------------------------------

function drawTitle() {
  // Live board behind the title: map 1 with both forces in place.
  if (!G.battle) {
    G.campaign = E.newCampaign(rng);
    G.battle = E.startMap(G.campaign, rng);
  }
  drawBoard();
  ctx.fillStyle = 'rgba(14,18,20,0.62)';
  ctx.fillRect(0, 0, R.W, R.H);
  R.panel(ctx, 290, 84, 700, 552, 'rgba(36,26,18,0.92)');
  R.text(ctx, 'EMBERFALL', R.W / 2, 150, 84, '#fff3d6', 'center', 800);
  R.text(ctx, 'T A C T I C S', R.W / 2, 216, 40, PAL.gold, 'center', 800);
  R.text(ctx, 'Six heroes. Three maps. One road home through the ash.',
    R.W / 2, 262, 20, PAL.parchment, 'center', 600);
  const feats = 'Grid tactics with weapon triangle • combat forecast • terrain that matters • level-ups • enemy AI';
  R.text(ctx, feats, R.W / 2, 292, 15.5, '#c9b083', 'center', 600);
  const bw = 340, bx = R.W / 2 - bw / 2;
  G.buttons.push({ x: bx, y: 336, w: bw, h: 60, label: '▶  Start Campaign', sub: 'Map 1 — The Cinderwood Road', primary: true, action: () => { G.demo = false; startCampaign(); } });
  G.buttons.push({ x: bx, y: 410, w: bw, h: 52, label: 'How to Play', action: () => { G.help = true; } });
  G.buttons.push({ x: bx, y: 474, w: bw, h: 52, label: 'Watch Demo Battle (AI vs AI)', action: () => { G.demo = true; startCampaign(); beginBattle(); } });
  R.text(ctx, 'Mouse + keyboard  •  Arrows/WASD cursor  •  Enter confirm  •  Esc cancel  •  Tab next hero  •  E end turn',
    R.W / 2, 568, 15, '#c9b083', 'center', 600);
  R.text(ctx, 'An original tactics game — all art and sound drawn and synthesized in code.',
    R.W / 2, 596, 14, '#9a8a6a', 'center', 500);
}

function drawBriefing() {
  const map = MAPS[G.campaign.mapIndex];
  R.drawBackdrop(ctx, G.time);
  R.panel(ctx, 190, 70, 900, 580);
  R.text(ctx, map.name.toUpperCase(), R.W / 2, 128, 34, PAL.gold, 'center', 800);
  R.text(ctx, `Objective: ${map.objectiveText}`, R.W / 2, 168, 19, PAL.parchment, 'center', 700);
  let y = R.wrapText(ctx, map.briefing, 260, 212, 760, 17, PAL.parchment, 25, 500);
  // Roster with carry-over levels.
  y += 14;
  R.text(ctx, 'THE OATH-BAND', 260, y, 14, PAL.gold, 'left', 800); y += 30;
  G.campaign.heroes.forEach((hero, i) => {
    const hx = 260 + (i % 3) * 260, hy = y + Math.floor(i / 3) * 74;
    const cls = CLASSES[hero.cls];
    R.roundRect(ctx, hx, hy, 244, 62, 9);
    ctx.fillStyle = hero.alive ? 'rgba(243,229,195,0.08)' : 'rgba(0,0,0,0.35)'; ctx.fill();
    ctx.strokeStyle = 'rgba(232,163,61,0.4)'; ctx.lineWidth = 1.2; ctx.stroke();
    R.text(ctx, hero.alive ? `${hero.name} — ${cls.title}` : `${hero.name} — fallen`,
      hx + 14, hy + 20, 16.5, hero.alive ? PAL.parchment : '#8a7a5f', 'left', 700);
    R.text(ctx, hero.alive
      ? `Lv ${hero.level} • HP ${hero.hp ?? cls.hp}/${hero.stats?.maxHp ?? cls.hp} • ${cls.weapon}`
      : 'Out for the rest of the campaign',
    hx + 14, hy + 42, 13.5, '#c9b083', 'left', 500);
  });
  const bw = 360;
  G.buttons.push({
    x: R.W / 2 - bw / 2, y: 556, w: bw, h: 58,
    label: '⚔  Begin Battle', sub: 'heroes heal half their wounds between maps', primary: true,
    action: beginBattle,
  });
}

function drawEndScreen(kind) {
  drawBoard();
  ctx.fillStyle = 'rgba(14,12,10,0.68)';
  ctx.fillRect(0, 0, R.W, R.H);
  R.panel(ctx, 250, 104, 780, 536, 'rgba(36,26,18,0.92)');
  const titles = {
    mapVictory: ['MAP CLEARED!', `${G.battle.map.name} is yours.`],
    defeat: ['THE BAND HAS FALLEN', 'The ash keeps the road… this time.'],
    campaignEnd: ['THE ROAD HOME IS YOURS', 'Warlord Vess is defeated. Emberfall is free.'],
  };
  const [title, sub] = titles[kind];
  R.text(ctx, title, R.W / 2, 150, 56, kind === 'defeat' ? '#ff8a76' : '#ffd98a', 'center', 800);
  R.text(ctx, sub, R.W / 2, 198, 20, PAL.parchment, 'center', 600);
  // Hero report card.
  R.panel(ctx, 340, 238, 600, 252);
  R.text(ctx, 'HERO REPORT', R.W / 2, 266, 14, PAL.gold, 'center', 800);
  G.campaign.heroes.forEach((hero, i) => {
    const y = 300 + i * 30;
    const cls = CLASSES[hero.cls];
    R.text(ctx, `${hero.name} — ${cls.title}`, 380, y, 16.5, hero.alive ? PAL.parchment : '#8a7a5f', 'left', 700);
    R.text(ctx, hero.alive ? `Lv ${hero.level} • ${hero.kills} defeats` : 'fallen', 900, y, 16, '#c9b083', 'right', 600);
  });
  R.text(ctx, `Campaign: ${G.stats.turns} turns • ${G.stats.kills} enemies defeated • ${G.stats.heals} mends`,
    R.W / 2, 520, 16, '#c9b083', 'center', 600);
  if (kind === 'mapVictory') {
    G.buttons.push({
      x: R.W / 2 - 190, y: 552, w: 380, h: 58, label: '▶  Next Map', primary: true,
      sub: MAPS[G.campaign.mapIndex + 1].name,
      action: () => { G.campaign.mapIndex++; G.screen = 'briefing'; },
    });
  } else {
    G.buttons.push({
      x: R.W / 2 - 190, y: 552, w: 380, h: 58,
      label: kind === 'defeat' ? '↻  Try the Campaign Again' : '▶  Play Again', primary: true,
      action: () => { G.battle = null; G.screen = 'title'; },
    });
  }
}

function drawHelp() {
  ctx.fillStyle = 'rgba(10,10,12,0.72)';
  ctx.fillRect(0, 0, R.W, R.H);
  R.panel(ctx, 240, 56, 800, 608);
  R.text(ctx, 'HOW TO PLAY', R.W / 2, 98, 32, PAL.gold, 'center', 800);
  const lines = [
    ['Goal', 'Win all three maps: rout the patrol, seize the gold point, then defeat Warlord Vess. If every hero falls, the campaign ends.'],
    ['Your turn', 'Click a hero: blue tiles are movement, red tiles are weapon reach after moving. Click a blue tile, then Attack / Mend / Wait. Undo walks back before you commit.'],
    ['Forecast', 'Attacking first shows exact damage, hit % and crit % for both sides — including the counterattack. Nothing is hidden.'],
    ['Triangle', 'Edge beats Haft, Haft beats Point, Point beats Edge (+2 damage, +15 hit). Bows deal double to flyers; tomes ignore half of defence.'],
    ['Terrain', 'Forest +20 avoid, bastion +20 avoid/+2 def/heals 6, village heals 4, hills +1 bow/tome range. Water and peaks: flyers only.'],
    ['Support & speed', 'Adjacent allies grant +5 hit and +1 damage each (max 2). A unit 4+ SPD faster strikes twice.'],
    ['Canto', 'Mira (lancer) and Pip (skyrider) may spend leftover movement after attacking.'],
    ['Growth', 'XP from fighting and mending; level-ups raise stats. Heroes heal half their wounds between maps — the fallen stay fallen.'],
    ['Keys', 'Arrows/WASD cursor • Enter/Space confirm • Esc cancel • Tab next ready hero • E end turn • M mute • H help'],
  ];
  let y = 140;
  for (const [head, body] of lines) {
    R.text(ctx, head, 286, y + 8, 16, PAL.gold, 'left', 800);
    y = R.wrapText(ctx, body, 420, y + 8, 570, 15, PAL.parchment, 20, 500) + 8;
  }
  G.buttons.push({ x: R.W / 2 - 130, y: 596, w: 260, h: 48, label: 'Close  (H)', primary: true, action: () => { G.help = false; } });
}

// ---- Input ---------------------------------------------------------------

function canvasPos(ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (ev.clientX - rect.left) * (R.W / rect.width),
    y: (ev.clientY - rect.top) * (R.H / rect.height),
  };
}
function tileAtPos(p) {
  const x = Math.floor((p.x - R.OX) / R.TILE);
  const y = Math.floor((p.y - R.OY) / R.TILE);
  return E.inBounds(x, y) ? { x, y } : null;
}

canvas.addEventListener('pointermove', (ev) => {
  const p = canvasPos(ev);
  G.mouse = p;
  const t = tileAtPos(p);
  if (t && G.screen === 'battle') { G.hover = t; G.cursor = t; }
});

canvas.addEventListener('pointerdown', (ev) => {
  initAudio(); startMusic();
  const p = canvasPos(ev);
  for (const b of [...G.buttons].reverse()) {
    if (!b.disabled && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
      sfx.select();
      b.action();
      return;
    }
  }
  if (G.screen !== 'battle' || G.help || G.demo) return;
  const t = tileAtPos(p);
  if (t) handleTileClick(t.x, t.y);
});

async function handleTileClick(x, y) {
  const b = G.battle;
  if (!b || b.phase !== 'player' || G.mode === 'busy') return;
  G.cursor = { x, y };
  const occ = E.unitAt(b, x, y);
  if (G.mode === 'idle') {
    if (occ && occ.side === 'player' && !occ.acted) selectUnit(occ);
    else if (occ) { G.selected = null; sfx.cancel(); }
  } else if (G.mode === 'move') {
    if (occ === G.selected) { // clicked self: open menu without moving
      G.movedFrom = { x, y }; G.movedCost = 0; G.menuUnit = G.selected; G.mode = 'menu';
    } else if (G.range.has(E.key(x, y))) {
      await moveSelectedTo(x, y);
    } else if (occ && occ.side === 'player' && !occ.acted) {
      selectUnit(occ);
    } else { sfx.error(); }
  } else if (G.mode === 'target') {
    const targets = targetsFor(G.menuUnit);
    const target = targets.find((t) => t.x === x && t.y === y);
    if (target) {
      if (CLASSES[G.menuUnit.cls].healer) {
        G.mode = 'busy';
        await resolveHeal(G.menuUnit, target);
        finishUnit(G.menuUnit);
      } else openForecast(target);
    } else sfx.error();
  } else if (G.mode === 'canto') {
    if (G.range.has(E.key(x, y)) && !(x === G.selected.x && y === G.selected.y)) {
      const unit = G.selected;
      const path = E.pathTo(G.range, x, y);
      G.mode = 'busy';
      unit.x = x; unit.y = y;
      await animateMove(unit, path);
      finishUnit(unit);
    } else if (x === G.selected.x && y === G.selected.y) {
      finishUnit(G.selected);
    } else sfx.error();
  }
}

function cancelAction() {
  if (G.help) { G.help = false; return; }
  if (G.mode === 'forecast') { G.mode = 'target'; G.forecastTarget = null; }
  else if (G.mode === 'target') { G.mode = 'menu'; }
  else if (G.mode === 'menu') { undoMove(); }
  else if (G.mode === 'move') { clearSelection(); }
  else if (G.mode === 'canto' && G.selected) { finishUnit(G.selected); }
  sfx.cancel();
}

window.addEventListener('keydown', (ev) => {
  initAudio(); startMusic();
  const k = ev.key.toLowerCase();
  if (k === 'h') { G.help = !G.help; return; }
  if (k === 'm') { toggleMute(); return; }
  if (G.screen === 'title' && (k === 'enter' || k === ' ')) { G.demo = false; startCampaign(); return; }
  if (G.screen === 'briefing' && (k === 'enter' || k === ' ')) { beginBattle(); return; }
  if (G.screen !== 'battle') return;
  const moves = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
  if (moves[k]) {
    ev.preventDefault();
    G.cursor.x = clamp(G.cursor.x + moves[k][0], 0, COLS - 1);
    G.cursor.y = clamp(G.cursor.y + moves[k][1], 0, ROWS - 1);
    G.hover = { ...G.cursor };
  } else if (k === 'enter' || k === ' ') {
    ev.preventDefault();
    if (!G.demo) handleTileClick(G.cursor.x, G.cursor.y);
  } else if (k === 'escape') {
    cancelAction();
  } else if (k === 'tab') {
    ev.preventDefault();
    const ready = readyHeroes();
    if (ready.length && G.mode !== 'busy') {
      const idx = G.selected ? ready.indexOf(G.selected) : -1;
      const next = ready[(idx + 1) % ready.length];
      selectUnit(next);
      G.cursor = { x: next.x, y: next.y };
    }
  } else if (k === 'e') {
    if (!G.demo) endPlayerTurn();
  }
});

// ---- Frame loop ------------------------------------------------------------

let frameCount = 0;
function frame(now) {
  G.time = now / 1000;
  // In fast (demo/test) mode, paint every 8th frame so timers run freely.
  if (SPEED < 1 && (frameCount++ % 8 !== 0)) { requestAnimationFrame(frame); return; }
  if (G.shake > 0) G.shake = Math.max(0, G.shake - 0.6);
  G.buttons = [];
  R.drawBackdrop(ctx, G.time);
  if (G.screen === 'title') {
    drawTitle();
  } else if (G.screen === 'briefing') {
    drawBriefing();
  } else if (G.screen === 'battle') {
    drawTopBar();
    drawBoard();
    drawSidePanel();
    drawBottomBar();
  } else {
    drawTopBar();
    drawEndScreen(G.screen);
  }
  if (G.banner && performance.now() < G.banner.until) {
    R.drawBanner(ctx, G.banner.title, G.banner.sub, G.banner.color);
  } else G.banner = null;
  if (G.help) drawHelp();
  // Buttons last, so they sit on top of every panel.
  for (const b of G.buttons) {
    const hover = G.mouse && G.mouse.x >= b.x && G.mouse.x <= b.x + b.w
      && G.mouse.y >= b.y && G.mouse.y <= b.y + b.h;
    R.drawButton(ctx, b, hover);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- Deterministic screenshot states (?shot=...) ---------------------------
// Real game states, arranged mid-battle: the cover shows movement + weapon
// range overlays and the turn order; forecast shows the damage preview;
// victory shows the campaign report. Seed pinned via ?seed=.

function place(unit, x, y, hp = null, acted = false) {
  unit.x = x; unit.y = y; unit.px = x; unit.py = y;
  if (hp != null) unit.hp = hp;
  unit.acted = acted;
  return unit;
}
function hero(id) { return G.battle.units.find((u) => u.id === id); }
function foeAt(x, y) { return E.unitAt(G.battle, x, y); }

function setupShot(name) {
  G.demo = false;
  if (name === 'title') { G.screen = 'title'; return; }
  if (name === 'cover') {
    // Map 2, turn 4: Mira selected at the bridgehead, blue move range
    // spilling over the bridge, red weapon reach beyond, Pip over the river.
    G.campaign = E.newCampaign(rng);
    G.campaign.mapIndex = 1;
    G.campaign.heroes.forEach((h, i) => { h.level = 3; h.xp = 40 + i * 8; });
    G.battle = E.startMap(G.campaign, rng);
    G.battle.turn = 4;
    place(hero('mira'), 4, 4);
    place(hero('kael'), 5, 3, 21);
    place(hero('tobin'), 3, 5);
    place(hero('sera'), 4, 6, 16);
    place(hero('juno'), 3, 4);
    place(hero('pip'), 6, 2, 19);
    hero('kael').level = 3; hero('mira').level = 4;
    const warden = foeAt(8, 4); if (warden) warden.hp = 26;
    const raider = foeAt(9, 5); if (raider) raider.hp = 14;
    G.screen = 'battle';
    G.log = ['Tobin hits Hex Archer for 9 (10/19 HP left).',
      'Mira can cross the bridge — blue is movement, red is lance reach.'];
    selectUnit(hero('mira'));
    G.cursor = { x: 7, y: 4 };
    G.hover = { x: 7, y: 4 };
    return;
  }
  if (name === 'forecast') {
    // Map 1: Kael about to strike the Haft Brute — triangle disadvantage
    // spelled out, counterattack priced in, support from Mira.
    G.campaign = E.newCampaign(rng);
    G.battle = E.startMap(G.campaign, rng);
    G.battle.turn = 3;
    place(hero('kael'), 8, 5, 22);
    place(hero('mira'), 8, 4);
    place(hero('tobin'), 6, 5);
    place(hero('sera'), 6, 7, 15);
    place(hero('juno'), 7, 6);
    place(hero('pip'), 7, 3);
    const brute = G.battle.units.find((u) => u.cls === 'brute');
    place(brute, 9, 5, 24);
    const raider = foeAt(9, 4); if (raider) raider.hp = 13;
    G.screen = 'battle';
    G.log = ['Kael weighs the strike — the forecast hides nothing.'];
    G.menuUnit = hero('kael');
    G.movedFrom = { x: 7, y: 5 }; G.movedCost = 2;
    openForecast(brute);
    G.cursor = { x: 9, y: 5 };
    return;
  }
  if (name === 'victory') {
    G.campaign = E.newCampaign(rng);
    G.campaign.mapIndex = 2;
    const levels = [7, 7, 6, 7, 6, 6], kills = [9, 8, 7, 9, 1, 6];
    G.campaign.heroes.forEach((h, i) => { h.level = levels[i]; h.kills = kills[i]; h.alive = true; });
    G.battle = E.startMap(G.campaign, rng);
    G.battle.turn = 9;
    G.stats = { turns: 21, kills: 40, heals: 11 };
    G.screen = 'campaignEnd';
    return;
  }
  if (name === 'briefing') { G.campaign = E.newCampaign(rng); G.screen = 'briefing'; return; }
}

if (shot) setupShot(shot);
if (params.get('demo') === '1') { G.demo = true; startCampaign(); beginBattle(); }

// Exposed for headless playthrough tests (not used by the game itself).
window.__emberfall = { G, E, CLASSES, startCampaign, beginBattle, endPlayerTurn, selectUnit, handleTileClick };
