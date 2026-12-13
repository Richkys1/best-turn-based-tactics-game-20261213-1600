// render.js — all painting for Emberfall Tactics: terrain tiles, unit
// silhouettes (one distinct shape per class), range overlays that tint
// without hiding the board, HP bars, panels and screen furniture.
// Everything is drawn in code; there are no image assets.

import { COLS, ROWS, TERRAIN, CLASSES, PAL } from './data.js';
import { tileHash } from './rng.js';

export const W = 1280, H = 720;
export const TILE = 58;
export const OX = 18, OY = 92;               // board origin
export const BW = COLS * TILE, BH = ROWS * TILE;
export const PANEL_X = OX + BW + 16;         // right-hand panel
export const PANEL_W = W - PANEL_X - 18;

export const tileCenter = (x, y) => ({ cx: OX + x * TILE + TILE / 2, cy: OY + y * TILE + TILE / 2 });

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function panel(ctx, x, y, w, h, fill = PAL.panel) {
  // Cheap offset shadow (shadowBlur is very slow in software rendering).
  roundRect(ctx, x, y + 4, w, h, 10);
  ctx.fillStyle = 'rgba(0,0,0,0.40)'; ctx.fill();
  roundRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = fill; ctx.fill();
  roundRect(ctx, x, y, w, h, 10);
  ctx.strokeStyle = 'rgba(232,163,61,0.55)'; ctx.lineWidth = 1.5; ctx.stroke();
  roundRect(ctx, x + 3, y + 3, w - 6, h - 6, 8);
  ctx.strokeStyle = 'rgba(243,229,195,0.14)'; ctx.lineWidth = 1; ctx.stroke();
}

export function text(ctx, str, x, y, size = 16, color = PAL.parchment, align = 'left', weight = 600, font = 'Georgia, serif') {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

export function wrapText(ctx, str, x, y, maxW, size = 15, color = PAL.parchment, lineH = 21, weight = 500) {
  ctx.font = `${weight} ${size}px Georgia, serif`;
  const words = str.split(' ');
  let line = '', cy = y;
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (ctx.measureText(test).width > maxW && line) {
      text(ctx, line, x, cy, size, color, 'left', weight);
      line = word; cy += lineH;
    } else line = test;
  }
  if (line) { text(ctx, line, x, cy, size, color, 'left', weight); cy += lineH; }
  return cy;
}

let backdropCache = null;
export function drawBackdrop(ctx, time) {
  if (!backdropCache) {
    backdropCache = document.createElement('canvas');
    backdropCache.width = W; backdropCache.height = H;
    const c = backdropCache.getContext('2d');
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1d2b33'); g.addColorStop(0.55, '#24343a'); g.addColorStop(1, '#171d20');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
  }
  ctx.drawImage(backdropCache, 0, 0);
  // Drifting embers over the whole scene.
  for (let i = 0; i < 42; i++) {
    const ex = (tileHash(i, 7) * W + time * (6 + tileHash(i, 8) * 14)) % W;
    const ey = H - ((tileHash(i, 9) * H + time * (10 + tileHash(i, 10) * 18)) % H);
    const r = 1 + tileHash(i, 11) * 2;
    ctx.globalAlpha = 0.25 + 0.45 * Math.abs(Math.sin(time * 1.7 + i));
    ctx.fillStyle = i % 3 ? '#e8a33d' : '#e4572e';
    ctx.beginPath(); ctx.arc(ex, ey, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---- Terrain ------------------------------------------------------------

function pine(ctx, cx, cy, s, dark) {
  ctx.fillStyle = '#5a4030';
  ctx.fillRect(cx - 2 * s, cy + 8 * s, 4 * s, 7 * s);
  ctx.fillStyle = dark ? '#2e5b38' : '#3a7048';
  for (let i = 0; i < 3; i++) {
    const w = (15 - i * 3.5) * s, top = cy - (16 - i * 7) * s;
    ctx.beginPath();
    ctx.moveTo(cx - w, top + 13 * s); ctx.lineTo(cx, top); ctx.lineTo(cx + w, top + 13 * s);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = 'rgba(232,163,61,0.5)';
  ctx.beginPath(); ctx.arc(cx, cy - 17 * s, 1.8 * s, 0, Math.PI * 2); ctx.fill();
}

function house(ctx, cx, cy, s) {
  ctx.fillStyle = '#e6d3ac'; ctx.fillRect(cx - 13 * s, cy - 2 * s, 26 * s, 16 * s);
  ctx.fillStyle = '#8a4a32';
  ctx.beginPath();
  ctx.moveTo(cx - 16 * s, cy - 2 * s); ctx.lineTo(cx, cy - 15 * s); ctx.lineTo(cx + 16 * s, cy - 2 * s);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5a4030'; ctx.fillRect(cx - 3.5 * s, cy + 4 * s, 7 * s, 10 * s);
  ctx.fillStyle = '#ffd98a'; ctx.fillRect(cx + 6 * s, cy + 2 * s, 5 * s, 5 * s);
}

export function drawTile(ctx, ch, x, y, time) {
  const px = OX + x * TILE, py = OY + y * TILE;
  const cx = px + TILE / 2, cy = py + TILE / 2;
  const checker = (x + y) % 2 === 0;
  // Base ground: ash-grass plain under everything but water.
  ctx.fillStyle = ch === 'W' ? PAL.water : (checker ? PAL.plainA : PAL.plainB);
  ctx.fillRect(px, py, TILE, TILE);
  // Deterministic grass tufts / pebbles so tiles feel hand-placed.
  for (let i = 0; i < 4; i++) {
    const gx = px + 6 + tileHash(x, y, i) * (TILE - 12);
    const gy = py + 6 + tileHash(y, x, i + 9) * (TILE - 12);
    if (ch === 'W') continue;
    ctx.strokeStyle = 'rgba(46,74,38,0.55)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(gx, gy); ctx.lineTo(gx - 2, gy - 5);
    ctx.moveTo(gx + 2, gy); ctx.lineTo(gx + 3, gy - 6);
    ctx.stroke();
  }
  switch (ch) {
    case '=': {
      ctx.fillStyle = PAL.road; ctx.fillRect(px, py + 6, TILE, TILE - 12);
      ctx.fillStyle = 'rgba(120,96,64,0.6)';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(px + 10 + tileHash(x, y, i + 20) * 38, py + 14 + tileHash(y, x, i + 30) * 30, 4, 2.6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'F':
      pine(ctx, cx - 13, cy + 6, 0.95, false);
      pine(ctx, cx + 12, cy + 9, 1.1, true);
      pine(ctx, cx + 1, cy - 4, 0.8, false);
      break;
    case 'H': {
      ctx.fillStyle = PAL.hill;
      ctx.beginPath(); ctx.ellipse(cx, cy + 10, 26, 15, 0, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#bda26f';
      ctx.beginPath(); ctx.ellipse(cx, cy + 6, 17, 10, 0, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#8a744a';
      ctx.beginPath(); ctx.ellipse(cx - 12, cy + 12, 5, 3.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + 14, cy + 14, 4, 2.8, 0, 0, Math.PI * 2); ctx.fill();
      // Little summit flag so the range bonus reads at a glance.
      ctx.strokeStyle = '#5a4030'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, cy - 4); ctx.lineTo(cx, cy - 20); ctx.stroke();
      ctx.fillStyle = PAL.ember;
      ctx.beginPath(); ctx.moveTo(cx, cy - 20); ctx.lineTo(cx + 11, cy - 16); ctx.lineTo(cx, cy - 12); ctx.closePath(); ctx.fill();
      break;
    }
    case 'W': {
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(px, py, TILE, 10);
      ctx.strokeStyle = 'rgba(210,240,255,0.65)'; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const wy = py + 14 + i * 16 + Math.sin(time * 2 + x + i) * 1.6;
        ctx.beginPath();
        ctx.arc(px + 14 + (i % 2) * 16, wy, 7, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();
      }
      break;
    }
    case 'B': {
      ctx.fillStyle = PAL.water; ctx.fillRect(px, py, TILE, TILE);
      ctx.fillStyle = PAL.bridge; ctx.fillRect(px, py + 8, TILE, TILE - 16);
      ctx.strokeStyle = 'rgba(70,50,30,0.7)'; ctx.lineWidth = 2;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath(); ctx.moveTo(px + i * TILE / 4, py + 8); ctx.lineTo(px + i * TILE / 4, py + TILE - 8); ctx.stroke();
      }
      ctx.fillStyle = '#7a5c3a';
      ctx.fillRect(px, py + 4, TILE, 5); ctx.fillRect(px, py + TILE - 9, TILE, 5);
      break;
    }
    case 'T': {
      ctx.fillStyle = '#7d7668'; ctx.fillRect(px + 5, py + 5, TILE - 10, TILE - 10);
      ctx.fillStyle = PAL.bastion; ctx.fillRect(px + 9, py + 9, TILE - 18, TILE - 18);
      ctx.strokeStyle = 'rgba(60,54,44,0.8)'; ctx.lineWidth = 1.6;
      ctx.strokeRect(px + 9, py + 9, TILE - 18, TILE - 18);
      ctx.beginPath();
      ctx.moveTo(px + 9, py + TILE / 2); ctx.lineTo(px + TILE - 9, py + TILE / 2);
      ctx.moveTo(px + TILE / 2, py + 9); ctx.lineTo(px + TILE / 2, py + TILE - 9);
      ctx.stroke();
      // Crenellations + banner.
      ctx.fillStyle = '#6b6455';
      for (let i = 0; i < 4; i++) ctx.fillRect(px + 6 + i * 13, py + 2, 8, 7);
      ctx.fillStyle = PAL.gold;
      ctx.beginPath(); ctx.moveTo(cx, py + 12); ctx.lineTo(cx + 10, py + 16); ctx.lineTo(cx, py + 20); ctx.closePath(); ctx.fill();
      break;
    }
    case 'M': {
      ctx.fillStyle = '#5d5963';
      ctx.beginPath(); ctx.moveTo(px + 2, py + TILE - 4); ctx.lineTo(cx - 6, py + 8); ctx.lineTo(cx + 12, py + TILE - 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = PAL.peak;
      ctx.beginPath(); ctx.moveTo(px + 16, py + TILE - 4); ctx.lineTo(cx + 8, py + 16); ctx.lineTo(px + TILE - 2, py + TILE - 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f2ede2';
      ctx.beginPath(); ctx.moveTo(cx - 11, py + 16); ctx.lineTo(cx - 6, py + 8); ctx.lineTo(cx - 1, py + 16); ctx.lineTo(cx - 6, py + 13); ctx.closePath(); ctx.fill();
      break;
    }
    case 'V':
      house(ctx, cx, cy + 2, 1);
      break;
    case 'S': {
      const pulse = 0.5 + 0.5 * Math.sin(time * 3);
      ctx.fillStyle = 'rgba(232,163,61,0.30)';
      ctx.beginPath(); ctx.arc(cx, cy, 22 + pulse * 4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = PAL.gold; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, 19, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#5a4030'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(cx, cy + 16); ctx.lineTo(cx, cy - 20); ctx.stroke();
      ctx.fillStyle = PAL.ember;
      ctx.beginPath(); ctx.moveTo(cx, cy - 20); ctx.lineTo(cx + 17, cy - 14); ctx.lineTo(cx, cy - 8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff3d6';
      ctx.beginPath(); ctx.arc(cx + 6, cy - 14, 2.6, 0, Math.PI * 2); ctx.fill();
      break;
    }
  }
  // Grid line, kept soft so overlays and units stay readable.
  ctx.strokeStyle = 'rgba(28,36,24,0.35)'; ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
}

// ---- Units --------------------------------------------------------------
// One silhouette per class: horse, wings, bow, pointed hat, shield wall,
// maul, staff. Side colour is the cloak; a coloured ring + HP bar under
// every unit keeps friend and foe unmistakable at screenshot size.

const CLASS_ACCENT = {
  blade: '#ffd98a', lancer: '#9fd8ff', archer: '#b8e986', mage: '#ff9a5c',
  mender: '#8ff0c0', skyrider: '#c9b8ff', brute: '#d8b28a', raider: '#c9c9c9',
  hexer: '#a8d86a', cultist: '#ff7a5c', warden: '#d8d2c4',
};

function cloak(ctx, cx, cy, main, dark, w = 13, h = 24) {
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.moveTo(cx - w, cy + h); ctx.quadraticCurveTo(cx - w - 2, cy - 2, cx, cy - 8);
  ctx.quadraticCurveTo(cx + w + 2, cy - 2, cx + w, cy + h);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = main;
  ctx.beginPath();
  ctx.moveTo(cx - w + 3, cy + h); ctx.quadraticCurveTo(cx - w, cy, cx, cy - 6);
  ctx.quadraticCurveTo(cx + w, cy, cx + w - 3, cy + h);
  ctx.closePath(); ctx.fill();
}

function head(ctx, cx, cy, skin = '#f0c8a0', hair = '#4a3220') {
  ctx.fillStyle = skin;
  ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = hair;
  ctx.beginPath(); ctx.arc(cx, cy - 2, 7, Math.PI, Math.PI * 2); ctx.fill();
}

export function drawUnit(ctx, unit, time, opts = {}) {
  const { cx, cy } = tileCenter(unit.px, unit.py);
  const bob = Math.sin(time * 2.4 + unit.bob) * 1.6;
  const flying = CLASSES[unit.cls].flyer;
  const lift = flying ? 10 + Math.sin(time * 3 + unit.bob) * 2.5 : 0;
  const main = unit.side === 'player' ? PAL.player : PAL.enemy;
  const dark = unit.side === 'player' ? PAL.playerDark : PAL.enemyDark;
  const accent = CLASS_ACCENT[unit.cls] || '#fff';
  ctx.save();
  ctx.globalAlpha = unit.fade;
  if (unit.acted && unit.side === 'player' && !opts.forceColor) ctx.filter = 'saturate(0.35) brightness(0.82)';

  // Ground shadow + side ring.
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath(); ctx.ellipse(cx, cy + 22, flying ? 13 : 16, 5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = unit.side === 'player' ? '#7cc4ff' : '#ff8a76';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.ellipse(cx, cy + 22, 17, 6, 0, 0, Math.PI * 2); ctx.stroke();

  const x = cx + (unit.lungeX || 0), y = cy + bob - lift + (unit.lungeY || 0);
  const flip = unit.side === 'enemy' ? -1 : 1;
  ctx.translate(x, y); ctx.scale(flip, 1); ctx.translate(-x, -y);

  switch (unit.cls) {
    case 'blade': case 'raider': {
      cloak(ctx, x, y - 2, main, dark);
      head(ctx, x, y - 14);
      // Sword held high, diagonal.
      ctx.strokeStyle = '#e8ecf2'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x + 9, y - 2); ctx.lineTo(x + 22, y - 20); ctx.stroke();
      ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x + 6, y + 1); ctx.lineTo(x + 11, y - 5); ctx.stroke();
      ctx.fillStyle = accent; ctx.fillRect(x - 8, y + 2, 16, 3.4); // belt sash
      break;
    }
    case 'lancer': {
      // Horse: body, neck, head, legs, tail, saddle cloth.
      ctx.fillStyle = '#7a5a40';
      ctx.beginPath(); ctx.ellipse(x, y + 10, 19, 9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x + 12, y + 6); ctx.lineTo(x + 22, y - 6); ctx.lineTo(x + 27, y - 3); ctx.lineTo(x + 18, y + 10); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#6a4c34'; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
      for (const lx of [-13, -6, 8, 14]) { ctx.beginPath(); ctx.moveTo(x + lx, y + 16); ctx.lineTo(x + lx + (lx > 0 ? 2 : -2), y + 26); ctx.stroke(); }
      ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x - 18, y + 6); ctx.quadraticCurveTo(x - 25, y + 14, x - 22, y + 24); ctx.stroke();
      ctx.fillStyle = main; ctx.fillRect(x - 9, y + 2, 17, 11);
      cloak(ctx, x - 1, y - 14, main, dark, 9, 15);
      head(ctx, x - 1, y - 24);
      ctx.strokeStyle = '#d8c9a8'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x + 2, y - 12); ctx.lineTo(x + 30, y - 20); ctx.stroke();
      ctx.fillStyle = '#e8ecf2';
      ctx.beginPath(); ctx.moveTo(x + 30, y - 20); ctx.lineTo(x + 37, y - 22); ctx.lineTo(x + 31, y - 16); ctx.closePath(); ctx.fill();
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.moveTo(x + 8, y - 15); ctx.lineTo(x + 15, y - 12); ctx.lineTo(x + 8, y - 9); ctx.closePath(); ctx.fill();
      break;
    }
    case 'archer': case 'hexer': {
      cloak(ctx, x, y - 2, main, dark, 11, 23);
      head(ctx, x, y - 14, '#f0c8a0', unit.cls === 'hexer' ? '#222' : '#3a5a34');
      // Hood peak.
      ctx.fillStyle = dark;
      ctx.beginPath(); ctx.moveTo(x - 8, y - 16); ctx.quadraticCurveTo(x, y - 28, x + 9, y - 15); ctx.quadraticCurveTo(x, y - 19, x - 8, y - 16); ctx.fill();
      // Bow: tall arc + string + nocked arrow.
      ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(x + 8, y - 4, 17, -Math.PI * 0.42, Math.PI * 0.42); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.2;
      const bx = x + 8 + 17 * Math.cos(Math.PI * 0.42), by = 17 * Math.sin(Math.PI * 0.42);
      ctx.beginPath(); ctx.moveTo(bx, y - 4 - by); ctx.lineTo(x + 12, y - 4); ctx.lineTo(bx, y - 4 + by); ctx.stroke();
      ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x + 26, y - 4); ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.moveTo(x + 26, y - 4); ctx.lineTo(x + 20, y - 7); ctx.lineTo(x + 20, y - 1); ctx.closePath(); ctx.fill();
      break;
    }
    case 'mage': case 'cultist': {
      cloak(ctx, x, y - 1, main, dark, 14, 25);
      head(ctx, x, y - 13);
      // Pointed hat with a bent tip.
      ctx.fillStyle = dark;
      ctx.beginPath(); ctx.ellipse(x, y - 18, 12, 3.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x - 8, y - 18); ctx.quadraticCurveTo(x - 2, y - 36, x + 9, y - 33); ctx.quadraticCurveTo(x + 4, y - 26, x + 8, y - 18); ctx.closePath(); ctx.fill();
      ctx.fillStyle = accent; ctx.fillRect(x - 8, y - 20, 16, 3);
      // Staff with a burning orb.
      ctx.strokeStyle = '#6a4c34'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x + 14, y + 20); ctx.lineTo(x + 17, y - 16); ctx.stroke();
      const glow = 0.6 + 0.4 * Math.sin(time * 5 + unit.bob);
      ctx.fillStyle = `rgba(255,140,60,${0.35 * glow})`;
      ctx.beginPath(); ctx.arc(x + 17, y - 20, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffb35c';
      ctx.beginPath(); ctx.arc(x + 17, y - 20, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff3d6';
      ctx.beginPath(); ctx.arc(x + 17, y - 20, 2.2, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'mender': {
      cloak(ctx, x, y - 2, '#e8e2d2', main, 12, 24);
      head(ctx, x, y - 14, '#f0c8a0', '#7a4a2a');
      ctx.fillStyle = main; ctx.fillRect(x - 8, y + 0, 16, 4);
      // Staff topped with a green cross.
      ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x + 13, y + 20); ctx.lineTo(x + 15, y - 18); ctx.stroke();
      ctx.fillStyle = '#3fae6a';
      ctx.fillRect(x + 12, y - 27, 6, 16); ctx.fillRect(x + 7, y - 22, 16, 6);
      ctx.fillStyle = '#fff';
      ctx.fillRect(x + 14, y - 25, 2, 12); ctx.fillRect(x + 9, y - 20, 12, 2);
      // Satchel.
      ctx.fillStyle = '#a87c4f'; ctx.fillRect(x - 16, y + 6, 9, 10);
      break;
    }
    case 'skyrider': {
      // Great wings behind the rider.
      const flap = Math.sin(time * 6 + unit.bob) * 5;
      ctx.fillStyle = '#e8e2f2';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x, y - 8);
        ctx.quadraticCurveTo(x + s * 26, y - 26 - flap, x + s * 30, y - 6 - flap);
        ctx.quadraticCurveTo(x + s * 18, y - 2, x + s * 22, y + 6);
        ctx.quadraticCurveTo(x + s * 10, y + 4, x, y + 2);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(120,110,160,0.6)'; ctx.lineWidth = 1.4; ctx.stroke();
      }
      cloak(ctx, x, y - 4, main, dark, 10, 20);
      head(ctx, x, y - 16, '#f0c8a0', '#c9a24a');
      ctx.strokeStyle = '#d8c9a8'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x + 6, y + 8); ctx.lineTo(x + 26, y - 14); ctx.stroke();
      ctx.fillStyle = '#e8ecf2';
      ctx.beginPath(); ctx.moveTo(x + 26, y - 14); ctx.lineTo(x + 33, y - 19); ctx.lineTo(x + 29, y - 10); ctx.closePath(); ctx.fill();
      break;
    }
    case 'brute': {
      cloak(ctx, x, y - 4, main, dark, 17, 26);
      head(ctx, x, y - 18, '#e0b088', '#2a2a2a');
      // Horned helm.
      ctx.fillStyle = '#5d5963';
      ctx.beginPath(); ctx.arc(x, y - 20, 8.5, Math.PI, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#d8d2c4'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - 8, y - 22); ctx.quadraticCurveTo(x - 15, y - 26, x - 14, y - 31); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 8, y - 22); ctx.quadraticCurveTo(x + 15, y - 26, x + 14, y - 31); ctx.stroke();
      // Huge maul over the shoulder.
      ctx.strokeStyle = '#6a4c34'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x + 10, y + 8); ctx.lineTo(x + 22, y - 16); ctx.stroke();
      ctx.fillStyle = '#4a464e';
      ctx.save(); ctx.translate(x + 24, y - 20); ctx.rotate(0.5);
      ctx.fillRect(-7, -9, 14, 18); ctx.restore();
      ctx.fillStyle = accent; ctx.fillRect(x - 12, y + 4, 24, 4);
      break;
    }
    case 'warden': {
      cloak(ctx, x, y - 3, main, dark, 13, 25);
      head(ctx, x, y - 16, '#e8c098', '#3a3a3a');
      // Tower shield with a gate emblem.
      ctx.fillStyle = '#8d8578';
      roundRect(ctx, x + 4, y - 16, 17, 34, 4); ctx.fill();
      ctx.strokeStyle = '#5d574c'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = main; ctx.fillRect(x + 7, y - 12, 11, 20);
      ctx.fillStyle = '#ffd98a';
      ctx.fillRect(x + 9, y - 9, 2.4, 14); ctx.fillRect(x + 13.5, y - 9, 2.4, 14);
      // Pike.
      ctx.strokeStyle = '#d8c9a8'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - 12, y + 20); ctx.lineTo(x - 14, y - 26); ctx.stroke();
      ctx.fillStyle = '#e8ecf2';
      ctx.beginPath(); ctx.moveTo(x - 14, y - 34); ctx.lineTo(x - 10, y - 24); ctx.lineTo(x - 18, y - 24); ctx.closePath(); ctx.fill();
      break;
    }
    default: {
      cloak(ctx, x, y - 2, main, dark);
      head(ctx, x, y - 14);
    }
  }
  ctx.restore();

  // Hit flash.
  if (unit.flash > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.75, unit.flash);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(cx, cy, 20, 26, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  drawHpBar(ctx, unit, cx, cy);
  if (unit.boss) {
    text(ctx, '★ BOSS', cx, cy - 40, 13, '#ffd98a', 'center', 800);
  }
}

export function drawHpBar(ctx, unit, cx, cy) {
  const w = 42, h = 6, x = cx - w / 2, y = cy + 26;
  ctx.fillStyle = 'rgba(20,14,8,0.78)';
  roundRect(ctx, x - 1, y - 1, w + 2, h + 2, 3); ctx.fill();
  const frac = Math.max(0, unit.hp / unit.maxHp);
  ctx.fillStyle = frac > 0.5 ? '#5ec95e' : frac > 0.25 ? '#e8a33d' : '#e4572e';
  if (frac > 0) { roundRect(ctx, x, y, w * frac, h, 2); ctx.fill(); }
  text(ctx, `${unit.hp}`, cx, y + h / 2 + 0.5, 10, '#fff', 'center', 800, 'Verdana, sans-serif');
}

// ---- Overlays: ranges tint the board, never hide it ---------------------

export function drawRangeTiles(ctx, tiles, kind, time) {
  const fill = kind === 'move' ? PAL.move : kind === 'atk' ? PAL.atk : PAL.heal;
  const edge = kind === 'move' ? PAL.moveEdge : kind === 'atk' ? PAL.atkEdge : 'rgba(160,255,195,0.95)';
  const pulse = 0.85 + 0.15 * Math.sin(time * 4);
  for (const t of tiles) {
    const px = OX + t.x * TILE, py = OY + t.y * TILE;
    ctx.fillStyle = fill;
    ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
    ctx.strokeStyle = edge; ctx.globalAlpha = pulse; ctx.lineWidth = 1.6;
    ctx.strokeRect(px + 2.5, py + 2.5, TILE - 5, TILE - 5);
    ctx.globalAlpha = 1;
  }
}

export function drawPath(ctx, path) {
  if (!path || path.length < 2) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,243,214,0.95)';
  ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.setLineDash([1, 9]);
  ctx.beginPath();
  path.forEach((p, i) => {
    const { cx, cy } = tileCenter(p.x, p.y);
    if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
  });
  ctx.stroke();
  ctx.setLineDash([]);
  const end = path[path.length - 1];
  const { cx, cy } = tileCenter(end.x, end.y);
  ctx.fillStyle = '#fff3d6';
  ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = PAL.ember; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.restore();
}

export function drawCursor(ctx, x, y, time, color = '#ffd98a') {
  const px = OX + x * TILE, py = OY + y * TILE;
  const inset = 3 + Math.sin(time * 5) * 1.2, len = 13;
  ctx.strokeStyle = color; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  const corners = [
    [px + inset, py + inset, 1, 1], [px + TILE - inset, py + inset, -1, 1],
    [px + inset, py + TILE - inset, 1, -1], [px + TILE - inset, py + TILE - inset, -1, -1],
  ];
  for (const [cx, cy, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * len, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + sy * len);
    ctx.stroke();
  }
}

export function drawSelectedRing(ctx, unit, time) {
  const { cx, cy } = tileCenter(unit.px, unit.py);
  const r = 24 + Math.sin(time * 4.5) * 2.5;
  ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(cx, cy + 20, r, r * 0.34, 0, 0, Math.PI * 2); ctx.stroke();
  // Bouncing chevron above the head.
  const by = cy - 42 + Math.sin(time * 5) * 3;
  ctx.fillStyle = '#ffd98a';
  ctx.beginPath();
  ctx.moveTo(cx - 9, by); ctx.lineTo(cx + 9, by); ctx.lineTo(cx, by + 11);
  ctx.closePath(); ctx.fill();
}

export function drawTargetMarker(ctx, unit, time, kind = 'atk') {
  const { cx, cy } = tileCenter(unit.px, unit.py);
  const r = 21 + Math.sin(time * 6) * 2;
  ctx.strokeStyle = kind === 'heal' ? '#7df0a8' : '#ff6a55';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy - 2, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - r - 6, cy - 2); ctx.lineTo(cx - r + 5, cy - 2);
  ctx.moveTo(cx + r - 5, cy - 2); ctx.lineTo(cx + r + 6, cy - 2);
  ctx.moveTo(cx, cy - 2 - r - 6); ctx.lineTo(cx, cy - 2 - r + 5);
  ctx.moveTo(cx, cy - 2 + r - 5); ctx.lineTo(cx, cy - 2 + r + 6);
  ctx.stroke();
}

export function drawButton(ctx, b, hover) {
  const { x, y, w, h, label, sub, disabled, primary } = b;
  ctx.save();
  if (disabled) ctx.globalAlpha = 0.45;
  roundRect(ctx, x, y, w, h, 9);
  ctx.fillStyle = primary ? '#d98f2e' : hover ? '#4c3a26' : '#3b2c1c'; ctx.fill();
  roundRect(ctx, x, y, w, h / 2, 9);
  ctx.fillStyle = 'rgba(255,243,214,0.10)'; ctx.fill();
  ctx.strokeStyle = primary ? '#ffd98a' : 'rgba(232,163,61,0.6)';
  ctx.lineWidth = 1.6; ctx.stroke();
  text(ctx, label, x + w / 2, y + h / 2 - (sub ? 9 : 0), 17,
    primary ? '#2b1c08' : PAL.parchment, 'center', 800);
  if (sub) text(ctx, sub, x + w / 2, y + h / 2 + 13, 12.5,
    primary ? '#5a3c10' : '#c9b083', 'center', 600);
  ctx.restore();
}

export function drawBanner(ctx, title, sub, color) {
  ctx.save();
  ctx.fillStyle = 'rgba(16,12,8,0.55)';
  ctx.fillRect(0, H / 2 - 86, W, 172);
  ctx.fillStyle = color; ctx.fillRect(0, H / 2 - 86, W, 3); ctx.fillRect(0, H / 2 + 83, W, 3);
  text(ctx, title, W / 2, H / 2 - 22, 54, '#fff3d6', 'center', 800);
  if (sub) text(ctx, sub, W / 2, H / 2 + 34, 21, PAL.parchment, 'center', 600);
  ctx.restore();
}

export { TERRAIN, CLASSES };
