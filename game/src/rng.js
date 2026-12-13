// rng.js — deterministic seeded randomness for Emberfall Tactics.
// Every combat roll, level-up and AI tie-break draws from one stream, so a
// seed fully replays a battle. Screenshots pin the seed for stable renders.

export function makeRng(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  const next = () => {
    // mulberry32: tiny, fast, good enough for hit rolls and shuffles.
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(lo, hi) { return lo + Math.floor(next() * (hi - lo + 1)); },
    chance(pct) { return next() * 100 < pct; },
    pick(list) { return list[Math.floor(next() * list.length)]; },
    shuffle(list) {
      const a = list.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
    // Two-roll average (the classic tactics hit roll): softens extremes,
    // so a displayed 80% lands a little more often than 80%.
    hitRoll() { return (next() * 100 + next() * 100) / 2; },
    get state() { return state; },
  };
}

// Small stable hash for per-tile decoration (grass tufts, pebbles) so the
// board looks hand-placed yet never flickers between frames.
export function tileHash(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
