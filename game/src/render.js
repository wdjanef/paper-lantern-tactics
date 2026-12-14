// Canvas rendering: night tower board, chibi wardens and ghosts, panels.
import { COLS, ROWS, TILE, BOARD_X, BOARD_Y, TERRAIN, CHAPTERS } from './data.js';
import { tileAt, living, inZoc, weaponFamily, weatherFor, nextWeather, corneredFor, boxedFor, brokenRanksFor, alcoveFor, executeFor, surroundedFor, giantFrame, watersideFor, flushFor, hilltopFor, wallshadowFor, shrinePreyFor, edgePreyFor, gatePreyFor, wingclipFor, loneFor, clusterFor, encircledFor, diagonalFor, crosslineFor, corridorFor, xcrossFor, knightedFor, filePreyFor, diagFileFor, ringFor, outerRingFor, doubleRingFor, fanFor, diagCorridorFor, echelonFor, camelFor, stackedFor, lastLineFor, duskBellFor, DUSK_TURN, corpseFor, graveyardFor, firesideFor, bedsideFor, bleedsideFor, watchsideFor, lucksideFor, momentsideFor, shakensideFor, pinnedsideFor, staggersideFor, sundersideFor, marksideFor, freshsideFor, starsideFor, guardsideFor, tauntsideFor, carriersideFor, rampagesideFor, grudgesideFor, chargesideFor, slowsideFor, critsideFor, bloodsideFor, reactedsideFor, whiffedsideFor, shovedsideFor, slammedsideFor, splashedsideFor, rootedsideFor, dodgedsideFor, skirmishsideFor, hustledsideFor, swappedsideFor, waitedsideFor, counteredsideFor, tapsideFor, mendedsideFor, fedsideFor, postslipsideFor, castersideFor, windedsideFor, quaffedsideFor, hilltopsideFor, bamboosideFor, bridgesideFor, shrinesideFor, coolingsideFor, stancecoolingsideFor, wallsideFor, rimsideFor, alcovesideFor, boxedsideFor, retracedsideFor, gatesideFor, corpsesideFor, graveyardsideFor, encircledsideFor, diagonalsideFor, stackedsideFor, crosslinesideFor, corridorsideFor, xcrosssideFor, knightedsideFor, filesideFor, ringsideFor, fansideFor, camelsideFor, echelonsideFor, diagcorridorsideFor, diagfilesideFor, outerringsideFor, doubleringsideFor, executesideFor, watersidesideFor, stirredsideFor, unsteadysideFor, surroundedsideFor, wingclipsideFor, corneredsideFor, chainbreaksideFor, shieldbreaksideFor, pointblanksideFor, giantsideFor, clustersideFor, spentsideFor, pincersideFor, desperationsideFor, lastlanternsideFor, combosideFor, crossfiresideFor, farshotsideFor, doublingsideFor, watchlinesideFor, rememberedsideFor, dreadsideFor, backsideFor, aimlinesideFor, highsideFor, bambooshadowFor, momentumshadowFor, fortuneshadowFor, tauntshadowFor, chargeshadowFor, shrineshadowFor, bridgeshadowFor, guardshadowFor, wardshadowFor, reinforcementTiles } from './engine.js';

export const W = 1280, H = 800;
export const tileCenter = (x, y) => [BOARD_X + x * TILE + TILE / 2, BOARD_Y + y * TILE + TILE / 2];

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
export { rr };

let particles = [], floaters = [], embers = [];
for (let i = 0; i < 70; i++) embers.push({ x: Math.random() * W, y: Math.random() * H, s: Math.random() * 2 + 0.6, v: Math.random() * 0.35 + 0.1, p: Math.random() * 6.28 });

export function burst(x, y, color, n = 16) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.28, sp = Math.random() * 2.6 + 0.6;
    particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, life: 1, color, s: Math.random() * 3 + 1.5 });
  }
}
export function floater(x, y, text, color = '#fff') {
  floaters.push({ x, y, text, color, life: 1 });
}

function drawBackground(ctx, t) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#11162e'); g.addColorStop(0.55, '#0d1226'); g.addColorStop(1, '#080b18');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // moon
  const mx = 1140, my = 92;
  const mg = ctx.createRadialGradient(mx, my, 8, mx, my, 90);
  mg.addColorStop(0, 'rgba(240,230,200,0.5)'); mg.addColorStop(1, 'rgba(240,230,200,0)');
  ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, 90, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#efe3c2'; ctx.beginPath(); ctx.arc(mx, my, 30, 0, 6.29); ctx.fill();
  ctx.fillStyle = 'rgba(190,175,140,0.5)';
  ctx.beginPath(); ctx.arc(mx - 9, my - 5, 6, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(mx + 11, my + 9, 4, 0, 6.29); ctx.fill();
  // distant pagoda silhouettes
  ctx.fillStyle = '#0a0e20';
  for (const [px, ph] of [[40, 210], [150, 150], [1090, 180], [1200, 130]]) {
    for (let i = 0; i < 4; i++) {
      const wdt = 74 - i * 13, y = H - ph + i * (ph / 4);
      ctx.beginPath();
      ctx.moveTo(px - wdt / 2 - 12, y + 16); ctx.lineTo(px, y); ctx.lineTo(px + wdt / 2 + 12, y + 16);
      ctx.lineTo(px + wdt / 2, y + 16); ctx.lineTo(px + wdt / 2, y + ph / 4);
      ctx.lineTo(px - wdt / 2, y + ph / 4); ctx.lineTo(px - wdt / 2, y + 16);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,190,90,0.75)';
    for (let i = 0; i < 4; i++) ctx.fillRect(px - 3, H - ph + i * (ph / 4) + 22, 6, 8);
    ctx.fillStyle = '#0a0e20';
  }
  // drifting embers
  for (const e of embers) {
    e.y -= e.v; e.x += Math.sin(t / 900 + e.p) * 0.3;
    if (e.y < -4) { e.y = H + 4; e.x = Math.random() * W; }
    ctx.fillStyle = 'rgba(255,180,90,' + (0.25 + 0.35 * Math.abs(Math.sin(t / 700 + e.p))) + ')';
    ctx.beginPath(); ctx.arc(e.x, e.y, e.s, 0, 6.29); ctx.fill();
  }
}

function drawTile(ctx, run, x, y, t) {
  const ch = run.map[y][x], terr = TERRAIN[ch];
  const px = BOARD_X + x * TILE, py = BOARD_Y + y * TILE;
  ctx.fillStyle = (x + y) % 2 ? terr.alt : terr.color;
  ctx.fillRect(px, py, TILE, TILE);
  // paper speckle
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  const s1 = ((x * 37 + y * 17) % 50) + 8, s2 = ((x * 13 + y * 29) % 50) + 8;
  ctx.fillRect(px + s1, py + s2, 3, 2); ctx.fillRect(px + ((s1 * 2) % 60) + 4, py + ((s2 * 3) % 60) + 4, 2, 2);
  if (ch === 'F') { // bamboo
    for (const [ox, hh] of [[16, 46], [34, 56], [52, 42]]) {
      ctx.strokeStyle = '#3f7d52'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(px + ox, py + TILE - 6); ctx.lineTo(px + ox + 3, py + TILE - 6 - hh); ctx.stroke();
      ctx.strokeStyle = '#57a06c'; ctx.lineWidth = 2;
      for (let i = 1; i < 4; i++) {
        const ly = py + TILE - 6 - hh * i / 4;
        ctx.beginPath(); ctx.moveTo(px + ox + 2, ly); ctx.lineTo(px + ox + 14, ly - 7); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(px + ox + 2, ly); ctx.lineTo(px + ox - 11, ly - 6); ctx.stroke();
      }
    }
  } else if (ch === 'W') {
    ctx.strokeStyle = 'rgba(140,200,240,0.4)'; ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const wy = py + 16 + i * 20 + Math.sin(t / 600 + x + i) * 2;
      ctx.beginPath(); ctx.moveTo(px + 8, wy);
      ctx.quadraticCurveTo(px + 26, wy - 5, px + 42, wy);
      ctx.quadraticCurveTo(px + 54, wy + 4, px + 64, wy); ctx.stroke();
    }
  } else if (ch === '#') {
    ctx.fillStyle = '#5c5c6e'; ctx.fillRect(px + 4, py + 10, TILE - 8, TILE - 16);
    ctx.fillStyle = '#6a6a7e'; ctx.fillRect(px + 4, py + 10, TILE - 8, 10);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(px + 4, py + 34); ctx.lineTo(px + TILE - 4, py + 34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px + 36, py + 10); ctx.lineTo(px + 36, py + 34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px + 20, py + 34); ctx.lineTo(px + 20, py + TILE - 6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px + 52, py + 34); ctx.lineTo(px + 52, py + TILE - 6); ctx.stroke();
  } else if (ch === 'H') {
    ctx.fillStyle = 'rgba(255,220,150,0.16)';
    ctx.beginPath(); ctx.moveTo(px + 8, py + TILE - 8); ctx.lineTo(px + TILE / 2, py + 14); ctx.lineTo(px + TILE - 8, py + TILE - 8); ctx.closePath(); ctx.fill();
    drawLantern(ctx, px + TILE / 2, py + 26, 0.8, t);
  } else if (ch === 'S') {
    ctx.fillStyle = '#7a4a3a'; ctx.fillRect(px + 22, py + 30, 28, 26);
    ctx.fillStyle = '#a83a2e';
    ctx.beginPath(); ctx.moveTo(px + 14, py + 32); ctx.lineTo(px + TILE / 2, py + 14); ctx.lineTo(px + TILE - 14, py + 32); ctx.closePath(); ctx.fill();
    drawLantern(ctx, px + TILE / 2, py + 42, 0.9, t);
  } else if (ch === 'B') {
    ctx.strokeStyle = 'rgba(60,40,20,0.6)'; ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(px + 4, py + 12 + i * 16); ctx.lineTo(px + TILE - 4, py + 12 + i * 16); ctx.stroke(); }
  } else if (ch === 'G') {
    ctx.fillStyle = '#6e4a8a'; ctx.fillRect(px + 10, py + 6, TILE - 20, TILE - 12);
    ctx.fillStyle = '#8a5fae'; ctx.fillRect(px + 10, py + 6, TILE - 20, 8);
    drawLantern(ctx, px + TILE / 2, py + 34, 1.15, t);
  }
  ctx.strokeStyle = 'rgba(10,14,30,0.55)'; ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
}

export function drawLantern(ctx, x, y, s, t) {
  const flick = 0.85 + 0.15 * Math.sin(t / 130 + x);
  const g = ctx.createRadialGradient(x, y, 2, x, y, 26 * s);
  g.addColorStop(0, 'rgba(255,200,110,' + 0.55 * flick + ')'); g.addColorStop(1, 'rgba(255,170,70,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 26 * s, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#f6c86b';
  ctx.beginPath(); ctx.ellipse(x, y, 7 * s, 9 * s, 0, 0, 6.29); ctx.fill();
  ctx.strokeStyle = 'rgba(160,90,30,0.8)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.ellipse(x, y, 4 * s, 9 * s, 0, 0, 6.29); ctx.stroke();
  ctx.fillStyle = '#8a4a1e'; ctx.fillRect(x - 4 * s, y - 11 * s, 8 * s, 3 * s);
  ctx.fillRect(x - 4 * s, y + 8 * s, 8 * s, 3 * s);
}

function drawUnit(ctx, u, t, opts = {}) {
  const [cx, cy] = tileCenter(u.x, u.y);
  const bob = Math.sin(t / 420 + u.id * 1.7) * 2;
  const baseY = cy + 24;
  // team ring
  ctx.strokeStyle = u.side === 'hero' ? 'rgba(120,220,170,0.9)' : 'rgba(240,110,110,0.9)';
  ctx.lineWidth = opts.selected ? 4 : 2.5;
  ctx.beginPath(); ctx.ellipse(cx, baseY + 4, 24, 8, 0, 0, 6.29); ctx.stroke();
  if (opts.selected) {
    ctx.strokeStyle = 'rgba(255,230,150,' + (0.6 + 0.4 * Math.sin(t / 160)) + ')';
    ctx.beginPath(); ctx.ellipse(cx, baseY + 4, 29, 10, 0, 0, 6.29); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(cx, baseY + 5, 17, 5, 0, 0, 6.29); ctx.fill();
  const ghost = u.side === 'foe';
  ctx.save();
  ctx.translate(cx, baseY + bob - (u.fly ? 8 + Math.sin(t / 300 + u.id) * 3 : 0));
  ctx.scale(u.face, 1);
  if (ghost) ctx.globalAlpha = 0.94;
  // robe
  ctx.fillStyle = u.robe;
  ctx.beginPath();
  ctx.moveTo(-13, 0); ctx.quadraticCurveTo(-11, -26, -6, -34);
  ctx.lineTo(6, -34); ctx.quadraticCurveTo(11, -26, 13, 0);
  if (ghost) { for (let i = 0; i < 4; i++) ctx.lineTo(9 - i * 6, -5 - (i % 2) * 4); }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(-2, -34, 4, 32);
  // sash
  ctx.fillStyle = u.color; ctx.fillRect(-9, -20, 18, 4);
  // head
  ctx.fillStyle = ghost ? '#e8e4da' : '#f2cfa8';
  ctx.beginPath(); ctx.arc(0, -42, 10, 0, 6.29); ctx.fill();
  // hair / hat
  if (u.kind === 'lantern') {
    ctx.fillStyle = '#c9973f'; ctx.beginPath(); ctx.arc(0, -45, 10.5, Math.PI, 0); ctx.fill();
    ctx.fillRect(-11, -46, 22, 3);
  } else if (u.kind === 'archer' || u.kind === 'moth') {
    ctx.fillStyle = u.kind === 'moth' ? '#e8d28a' : '#2e5a42';
    ctx.beginPath(); ctx.moveTo(-12, -46); ctx.lineTo(0, -58); ctx.lineTo(12, -46); ctx.closePath(); ctx.fill();
  } else if (u.kind === 'mage' || u.kind === 'keeper') {
    ctx.fillStyle = '#241a1e';
    ctx.beginPath(); ctx.arc(0, -44, 11, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    ctx.fillRect(-11, -46, 5, 26); ctx.fillRect(6, -46, 5, 26);
    ctx.fillStyle = '#c23a3a'; ctx.beginPath(); ctx.arc(0, -52, 3, 0, 6.29); ctx.fill();
  } else if (u.kind === 'monk') {
    ctx.fillStyle = '#e8e2d2'; ctx.beginPath(); ctx.arc(0, -46, 10, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = '#b8a888'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, -46, 10, Math.PI, 0); ctx.stroke();
  } else if (u.kind === 'jiangshi') {
    ctx.fillStyle = '#2b2b3a'; ctx.fillRect(-9, -56, 18, 9);
    ctx.fillStyle = '#e8d28a'; ctx.fillRect(-2, -44, 5, 15); // talisman
  } else if (u.kind === 'doll') {
    ctx.fillStyle = '#3a3a4a'; ctx.beginPath(); ctx.arc(-6, -50, 4.5, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.arc(6, -50, 4.5, 0, 6.29); ctx.fill();
  } else if (u.kind === 'brute') {
    ctx.fillStyle = '#4a2020';
    ctx.beginPath(); ctx.moveTo(-10, -48); ctx.lineTo(-14, -60); ctx.lineTo(-4, -52); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(10, -48); ctx.lineTo(14, -60); ctx.lineTo(4, -52); ctx.closePath(); ctx.fill();
  }
  // eyes
  ctx.fillStyle = ghost ? '#c23a3a' : '#26221e';
  ctx.beginPath(); ctx.arc(3.5, -42, 1.7, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(8, -42, 1.7, 0, 6.29); ctx.fill();
  // weapon
  ctx.strokeStyle = '#d8d8e2'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  if (u.weapon === 'sword') {
    ctx.beginPath(); ctx.moveTo(10, -24); ctx.lineTo(24, -40); ctx.stroke();
    ctx.strokeStyle = '#c9973f'; ctx.beginPath(); ctx.moveTo(8, -20); ctx.lineTo(13, -27); ctx.stroke();
    drawLantern(ctx, -15, -26, 0.85, t);
  } else if (u.weapon === 'bow') {
    ctx.strokeStyle = '#8a5a2e'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(13, -30, 15, -1.25, 1.25); ctx.stroke();
    ctx.strokeStyle = 'rgba(240,240,240,0.8)'; ctx.lineWidth = 1;
    const bx = 13 + 15 * Math.cos(1.25), by = 15 * Math.sin(1.25);
    ctx.beginPath(); ctx.moveTo(bx, -30 - by); ctx.lineTo(bx, -30 + by); ctx.stroke();
  } else if (u.weapon === 'staff') {
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(12, -2); ctx.lineTo(15, -52); ctx.stroke();
    ctx.fillStyle = u.color; ctx.beginPath(); ctx.arc(15, -55, 5, 0, 6.29); ctx.fill();
    const g = ctx.createRadialGradient(15, -55, 1, 15, -55, 16);
    g.addColorStop(0, 'rgba(255,220,160,0.7)'); g.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(15, -55, 16, 0, 6.29); ctx.fill();
  } else if (u.weapon === 'club') {
    ctx.strokeStyle = '#5e4630'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(11, -22); ctx.lineTo(23, -44); ctx.stroke();
  } else { // claws
    ctx.strokeStyle = '#e8e4da'; ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.moveTo(10, -26 + i * 4); ctx.lineTo(20, -30 + i * 5); ctx.stroke();
    }
  }
  ctx.restore();
  if (u.flash > 0) {
    ctx.fillStyle = 'rgba(255,80,80,' + u.flash * 0.4 + ')';
    ctx.beginPath(); ctx.arc(cx, cy - 8, 26, 0, 6.29); ctx.fill();
  }
  // HP bar + AP pips
  const bw = 46, bx = cx - bw / 2, by = baseY + 12;
  ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(bx - 1, by - 1, bw + 2, 8);
  const frac = Math.max(0, u.hp / u.maxhp);
  ctx.fillStyle = frac > 0.5 ? '#5ec46e' : frac > 0.25 ? '#e8b34b' : '#e05a4b';
  ctx.fillRect(bx, by, bw * frac, 6);
  if (u.shield > 0) { ctx.fillStyle = '#9fd0f0'; ctx.fillRect(bx, by - 4, Math.min(bw, u.shield * 3), 3); }
  ctx.fillStyle = '#fff'; ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(u.hp + '/' + u.maxhp, cx, by + 17);
  if (u.side === 'hero' && opts.showAp) {
    for (let i = 0; i < 2; i++) {
      ctx.fillStyle = i < u.ap ? '#ffd76e' : 'rgba(255,255,255,0.22)';
      ctx.beginPath(); ctx.arc(cx - 7 + i * 14, by + 24, 4, 0, 6.29); ctx.fill();
    }
  }
  if (u.burn > 0) { ctx.fillStyle = '#ff9a4b'; ctx.font = 'bold 12px system-ui'; ctx.fillText('BURN', cx + 24, cy - 34); }
  if (u.bleed > 0) { ctx.fillStyle = '#ff6e7a'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🩸 BLEED', cx - 26, cy - 34); }
  if (u.fortune) { ctx.fillStyle = '#8fe0b0'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🍀 FORTUNE', cx, cy - 52); }
  if (u.momentum) { ctx.fillStyle = '#a8e6ff'; ctx.font = 'bold 12px system-ui'; ctx.fillText('💨 MOMENTUM', cx, cy - 52); }
  if (u.shoved) { ctx.fillStyle = '#ffb08a'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🫸 SHOVED', cx, cy - 84); }
  if (u.slammed) { ctx.fillStyle = '#d8c8a8'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🧱 SLAMMED', cx, cy - 100); }
  if (u.splashed) { ctx.fillStyle = '#8ad4ff'; ctx.font = 'bold 12px system-ui'; ctx.fillText('💦 SPLASHED', cx, Math.max(cy - 116, 100)); }
  if (u.swapped) { ctx.fillStyle = '#7fe8d8'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🔀 SWAPPED', cx, Math.max(cy - 100, 100)); }
  if (u.critter) { ctx.fillStyle = '#ffb3e0'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🎇 CRITTER', cx, Math.max(cy - 132, 100)); }
  if (u.fresh) { ctx.fillStyle = '#ff9d5c'; ctx.font = 'bold 12px system-ui'; ctx.fillText('💢 FRESH', cx, Math.max(cy - 132, 100)); }
  if (u.doubleTap) { ctx.fillStyle = '#ffe28a'; ctx.font = 'bold 12px system-ui'; ctx.fillText('✌ DOUBLE-TAP', cx, Math.max(cy - 148, 100)); }
  if (u.dodged) { ctx.fillStyle = '#b8f0c8'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🍃 DODGED', cx, Math.max(cy - 164, 100)); }
  if (u.countered) { ctx.fillStyle = '#ffd8b8'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🪃 COUNTERED', cx, Math.max(cy - 340, 118)); }
  if (u.hustled) { ctx.fillStyle = '#c8e8ff'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🏃 HUSTLED', cx, Math.max(cy - 356, 118)); }
  if (u.skirmished) { ctx.fillStyle = '#d8ffc8'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🐇 SKIRMISH', cx, Math.max(cy - 372, 118)); }
  if (u.postslip) { ctx.fillStyle = '#ffe0b8'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🚪 POST-SLIP', cx, Math.max(cy - 388, 118)); }
  if ((u.rampage || 0) >= 2) { ctx.fillStyle = '#ffd76a'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🗡 RAMPAGE', cx, Math.max(cy - 132, 100)); }
  if (u.caster) { ctx.fillStyle = '#ffe9a8'; ctx.font = 'bold 12px system-ui'; ctx.fillText('✦ CASTER', cx, Math.max(cy - 148, 100)); }
  if (u.quaffed) { ctx.fillStyle = '#7fe8a8'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🧪 QUAFFED', cx, Math.max(cy - 164, 100)); }
  if (u.mended) { ctx.fillStyle = '#ffd9c4'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🩹 MENDED', cx, Math.max(cy - 180, 100)); }
  if (u.fed) { ctx.fillStyle = '#ffc4a3'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🍖 FED', cx, Math.max(cy - 196, 100)); }
  if (u.reacted) { ctx.fillStyle = '#b8ffc4'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🪤 REACTED', cx, Math.max(cy - 212, 100)); }
  if (u.rooted) { ctx.fillStyle = '#a8e08a'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🌳 ROOTED', cx, Math.max(cy - 228, 100)); }
  if (u.winded) { ctx.fillStyle = '#ffe28a'; ctx.font = 'bold 12px system-ui'; ctx.fillText('☀ WINDED', cx, Math.max(cy - 244, 100)); }
  if (u.waited) { ctx.fillStyle = '#cfd8ff'; ctx.font = 'bold 12px system-ui'; ctx.fillText('⏳ WAITED', cx, Math.max(cy - 260, 100)); }
  if (u.cd > 0 && !u.caster && u.alive && !u.carriedBy) { ctx.fillStyle = '#a8e6ff'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🧊 COOLING', cx, Math.max(cy - 276, 100)); }
  if ((u.guardCd > 0 || u.tauntCd > 0 || u.wardCd > 0) && !u.guarding && !u.taunting && !u.warding && u.alive && !u.carriedBy) { ctx.fillStyle = '#ffd8a8'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🌀 STANCE-CD', cx, Math.max(cy - 292, 118)); }
  if (u.whiffed && !u.reacted) { ctx.fillStyle = '#c4f0e8'; ctx.font = 'bold 12px system-ui'; ctx.fillText('🎐 WHIFFED', cx, Math.max(cy - 308, 118)); }
  if (u.retraced) { ctx.fillStyle = '#f0d8ff'; ctx.font = 'bold 12px system-ui'; ctx.fillText('↩ RETRACED', cx, Math.max(cy - 324, 118)); }
  if (u.overwatch) {
    ctx.fillStyle = '#8fe0ff'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('◎ WATCH', cx, cy - 68);
    ctx.strokeStyle = 'rgba(143,224,255,0.75)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy - 22, 30 + Math.sin(t / 240) * 2, 0, 6.29); ctx.stroke();
  }
  if (u.guarding) {
    ctx.fillStyle = '#ffd76e'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('🛡 GUARD', cx, cy - 68);
    ctx.strokeStyle = 'rgba(255,215,110,0.8)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(cx, cy - 22, 31, 0.35, 2.79); ctx.stroke();
  }
  if (u.shaken > 0) {
    ctx.fillStyle = '#b8c8ff'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('💧 SHAKEN', cx, cy - 52);
  }
  if (u.inspired > 0) {
    ctx.fillStyle = '#ffe9a8'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('🌟 INSPIRED', cx, cy - 52);
  }
  if (u.aiming) {
    ctx.fillStyle = '#b8ffd8'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('✛ AIMING', cx, cy - (u.shaken > 0 ? 84 : 52));
    ctx.strokeStyle = 'rgba(184,255,216,0.8)'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 38, cy - 22); ctx.lineTo(cx - 26, cy - 22);
    ctx.moveTo(cx + 26, cy - 22); ctx.lineTo(cx + 38, cy - 22);
    ctx.moveTo(cx, cy - 56); ctx.lineTo(cx, cy - 44);
    ctx.stroke();
  }
  if (u.warding) {
    ctx.fillStyle = '#9fd0f0'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('⛨ WARD', cx, cy - ((u.taunting || u.guarding) ? 84 : 68));
    ctx.strokeStyle = 'rgba(159,208,240,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy - 22, 34, 3.49, 5.93); ctx.stroke();
  }
  if (u.carrying) {
    ctx.fillStyle = '#ffe9c4'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('🛟 CARRYING', cx, cy - 84);
  }
  if (u.taunting) {
    ctx.fillStyle = '#ff9a6e'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('📣 TAUNT', cx, cy - 68);
    ctx.strokeStyle = 'rgba(255,154,110,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy - 22, 33 + Math.sin(t / 200) * 3, 0, 6.29); ctx.stroke();
  }
  if ((u.charge || 0) >= 3) {
    ctx.fillStyle = '#ffe27a'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('⚡ CHARGE', cx, cy - (u.shaken > 0 ? 84 : 52));
  }
  if (u.suppressed > 0) {
    ctx.fillStyle = '#ffb37a'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('🎯 SUPPRESSED', cx, cy - 36);
  }
  if (u.slow > 0) {
    ctx.fillStyle = '#d8c8ff'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('🦋 SLOWED', cx,
      cy - ((u.suppressed > 0 || u.marked > 0 ||
        u.grudgeId > 0 || u.comboId > 0 || u.sundered > 0) ? 132 : 36));
  }
  if (u.grudgeId > 0) {
    ctx.fillStyle = '#ff9ad5'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('👁 GRUDGE', cx,
      cy - ((u.suppressed > 0 || u.marked > 0) ? 84 : 36));
  }
  if (u.comboId > 0) {
    ctx.fillStyle = '#ffb37a'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('♨ COMBO', cx,
      cy - ((u.suppressed > 0 || u.marked > 0 || u.grudgeId > 0) ? 100 : 36));
  }
  if (u.sundered > 0) {
    ctx.fillStyle = '#ffc37a'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('🔨 SUNDERED', cx,
      cy - ((u.suppressed > 0 || u.marked > 0 ||
        u.grudgeId > 0 || u.comboId > 0) ? 116 : 36));
  }
  if (u.marked > 0) {
    ctx.fillStyle = '#ff8ad8'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('✦ MARKED', cx, cy - (u.suppressed > 0 ? 84 : 36));
    ctx.strokeStyle = 'rgba(255,138,216,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy - 48); ctx.lineTo(cx - 22, cy - 48);
    ctx.moveTo(cx + 22, cy - 48); ctx.lineTo(cx + 34, cy - 48);
    ctx.moveTo(cx - 34, cy + 4); ctx.lineTo(cx - 22, cy + 4);
    ctx.moveTo(cx + 22, cy + 4); ctx.lineTo(cx + 34, cy + 4);
    ctx.stroke();
  }
  if (opts.cornered) {
    ctx.fillStyle = '#d8c8a8'; ctx.font = 'bold 12px system-ui';
    // clamp inside the board: corner badges sit at the frame
    ctx.fillText('🧱 CORNERED', Math.max(82, Math.min(734, cx)),
      cy - (u.y === 0 ? 18 : (u.suppressed > 0 || u.marked > 0 ||
        u.grudgeId > 0 || u.comboId > 0 || u.sundered > 0) ? 132 : 36));
  }
  if (opts.boxed) {
    ctx.fillStyle = '#ffb37a'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('📦 BOXED', Math.max(76, Math.min(740, cx)),
      cy - (u.y === 0 ? 34 : 52));
  }
  if (opts.execute) {
    ctx.fillStyle = '#ff8a7a'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('⚰ EXECUTE', Math.max(72, Math.min(744, cx)),
      cy - (u.y === 0 ? 18 : (opts.cornered || u.suppressed > 0 ||
        u.marked > 0 || u.grudgeId > 0 || u.comboId > 0 ||
        u.sundered > 0) ? 148 : 36));
  }
  if (opts.surrounded) {
    ctx.fillStyle = '#8ae0ff'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('🌀 SURROUNDED', Math.max(86, Math.min(730, cx)),
      cy - (u.y === 0 ? 18 : (opts.execute || opts.cornered ||
        u.suppressed > 0 || u.marked > 0 || u.grudgeId > 0 ||
        u.comboId > 0 || u.sundered > 0) ? 164 : 36));
  }
  if (u.boss) {
    ctx.fillStyle = '#e8d8ff'; ctx.font = 'bold 11px system-ui';
    ctx.fillText('★ KEEPER ★', cx, cy - 66);
  }
}

export function drawBoard(ctx, run, ui, t) {
  drawBackground(ctx, t);
  // board frame
  ctx.fillStyle = 'rgba(16,20,42,0.9)';
  rr(ctx, BOARD_X - 10, BOARD_Y - 10, COLS * TILE + 20, ROWS * TILE + 20, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(232,179,75,0.45)'; ctx.lineWidth = 2; ctx.stroke();
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) drawTile(ctx, run, x, y, t);
  // highlights
  const hl = (x, y, fill, stroke) => {
    const px = BOARD_X + x * TILE, py = BOARD_Y + y * TILE;
    ctx.fillStyle = fill; ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.strokeRect(px + 2.5, py + 2.5, TILE - 5, TILE - 5); }
  };
  // ghost threat zone under everything else: hotter where ghosts overlap
  if (ui.threat) for (const [k, n] of ui.threat) {
    const [x, y] = k.split(',').map(Number);
    const px = BOARD_X + x * TILE, py = BOARD_Y + y * TILE;
    ctx.fillStyle = 'rgba(230,50,60,' + Math.min(0.42, 0.13 + n * 0.09) + ')';
    ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    if (n >= 2) {
      ctx.strokeStyle = 'rgba(255,90,90,0.55)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px + 6, py + TILE - 6); ctx.lineTo(px + TILE - 6, py + 6);
      ctx.stroke();
    }
  }
  // reinforcement telegraph: purple 👻 tiles name where
  // the second host arrives next turn — camp or clear out
  for (const [x, y] of reinforcementTiles(run)) {
    hl(x, y, 'rgba(170,90,255,0.38)', 'rgba(205,150,255,0.95)');
    ctx.fillStyle = '#ecd9ff'; ctx.font = 'bold 24px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('👻', BOARD_X + x * TILE + TILE / 2,
      BOARD_Y + y * TILE + 34);
    ctx.font = 'bold 10px system-ui';
    ctx.fillText('NEXT TURN', BOARD_X + x * TILE + TILE / 2,
      BOARD_Y + y * TILE + 54);
  }
  if (ui.moveTiles) for (const k of ui.moveTiles.keys()) {
    const [x, y] = k.split(',').map(Number);
    // amber chain: stepping here ends the move (enemy zone of control)
    if (ui.selected && inZoc(run, ui.selected, x, y) &&
        !(x === ui.selected.x && y === ui.selected.y)) {
      hl(x, y, 'rgba(255,190,90,0.38)', 'rgba(255,205,120,0.95)');
      ctx.fillStyle = '#ffd9a0'; ctx.font = 'bold 17px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('⛓', BOARD_X + x * TILE + TILE - 13, BOARD_Y + y * TILE + 21);
    } else {
      hl(x, y, 'rgba(110,200,255,0.30)', 'rgba(150,220,255,0.75)');
    }
  }
  if (ui.atkTiles) for (const [x, y] of ui.atkTiles) hl(x, y, 'rgba(255,90,80,0.28)', 'rgba(255,130,110,0.8)');
  // wall shadow: in range on paper, no shot reaches — grey ✕
  if (ui.blockedTiles) for (const [x, y] of ui.blockedTiles) {
    hl(x, y, 'rgba(120,125,150,0.30)', 'rgba(170,175,200,0.65)');
    ctx.fillStyle = '#d5d9ec'; ctx.font = 'bold 20px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('✕', BOARD_X + x * TILE + TILE / 2, BOARD_Y + y * TILE + TILE / 2 + 7);
  }
  if (ui.abilityTiles) for (const [x, y] of ui.abilityTiles) hl(x, y, 'rgba(255,200,90,0.32)', 'rgba(255,220,140,0.9)');
  // swap partners: teal ⇄ tiles on adjacent allies
  if (ui.swapTiles) for (const [x, y] of ui.swapTiles) {
    hl(x, y, 'rgba(80,230,210,0.34)', 'rgba(140,255,235,0.95)');
    ctx.fillStyle = '#c8fff4'; ctx.font = 'bold 20px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('⇄', BOARD_X + x * TILE + TILE / 2, BOARD_Y + y * TILE + 24);
  }
  // rescue partners: warm 🛟 tiles on adjacent allies
  if (ui.rescueTiles) for (const [x, y] of ui.rescueTiles) {
    hl(x, y, 'rgba(255,190,90,0.36)', 'rgba(255,215,140,0.95)');
    ctx.fillStyle = '#ffe9c4'; ctx.font = 'bold 20px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('🛟', BOARD_X + x * TILE + TILE / 2, BOARD_Y + y * TILE + 24);
  }
  if (ui.path) {
    ctx.strokeStyle = 'rgba(255,240,180,0.95)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ui.path.forEach(([x, y], i) => {
      const [cx, cy] = tileCenter(x, y);
      if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
  }
  if (ui.hover) hl(ui.hover[0], ui.hover[1], 'rgba(255,255,255,0.13)', 'rgba(255,255,255,0.85)');
  if (ui.cursor) hl(ui.cursor[0], ui.cursor[1], 'rgba(255,230,150,0.10)', 'rgba(255,230,150,0.9)');
  // graves: fallen bodies stay marked where they fell,
  // so the grave-side hunt is readable at a glance
  for (const u of run.heroes.concat(run.foes)) {
    if (u.alive || u.carriedBy) continue;
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = '#f2ecd8';
    ctx.font = '26px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('🪦', BOARD_X + u.x * TILE + TILE / 2,
      BOARD_Y + u.y * TILE + TILE / 2 + 8);
    ctx.globalAlpha = 1;
  }
  const units = run.heroes.concat(run.foes)
    .filter(u => u.alive && !u.carriedBy).sort((a, b) => a.y - b.y);
  for (const u of units) drawUnit(ctx, u, t, { selected: ui.selected === u, showAp: run.phase === 'hero', cornered: corneredFor(run, u), boxed: boxedFor(run, u), execute: executeFor(u), surrounded: surroundedFor(run, u) });
  // particles + floaters
  particles = particles.filter(p => p.life > 0);
  for (const p of particles) {
    p.x += p.vx; p.y += p.vy; p.vy += 0.06; p.life -= 0.03;
    ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.s, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  floaters = floaters.filter(f => f.life > 0);
  ctx.textAlign = 'center';
  for (const f of floaters) {
    f.y -= 0.8; f.life -= 0.016;
    ctx.globalAlpha = Math.min(1, f.life * 1.6);
    ctx.font = 'bold 21px system-ui';
    ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 4;
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
}

export function panel(ctx, x, y, w, h, title) {
  ctx.fillStyle = 'rgba(18,22,46,0.92)';
  rr(ctx, x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(232,179,75,0.4)'; ctx.lineWidth = 1.5; ctx.stroke();
  if (title) {
    ctx.fillStyle = '#e8b34b'; ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'left';
    ctx.fillText(title, x + 14, y + 22);
  }
}

export function button(ctx, x, y, w, h, label, opts = {}) {
  const dis = opts.disabled;
  ctx.fillStyle = dis ? 'rgba(60,64,84,0.9)' : opts.hot ? '#a83a2e' : opts.primary ? '#2e6b4a' : 'rgba(46,54,96,0.95)';
  rr(ctx, x, y, w, h, 9); ctx.fill();
  ctx.strokeStyle = dis ? 'rgba(255,255,255,0.15)' : 'rgba(255,220,150,0.55)';
  ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = dis ? '#8a8fa8' : '#fff';
  ctx.font = 'bold ' + (opts.font || 15) + 'px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 5);
  return { x, y, w, h, id: opts.id, disabled: dis };
}

export function drawTopBar(ctx, run, t) {
  ctx.fillStyle = 'rgba(12,15,34,0.92)'; ctx.fillRect(0, 0, W, 62);
  ctx.strokeStyle = 'rgba(232,179,75,0.4)'; ctx.beginPath(); ctx.moveTo(0, 62); ctx.lineTo(W, 62); ctx.stroke();
  drawLantern(ctx, 38, 30, 1.15, t);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f6e3b8'; ctx.font = 'bold 21px Georgia, serif';
  ctx.fillText('Paper Lantern Tactics', 62, 30);
  ctx.fillStyle = '#aab4d8'; ctx.font = '13px system-ui';
  ctx.fillText(CHAPTERS[run.chapter].title, 62, 50);
  ctx.textAlign = 'right';
  ctx.fillStyle = run.phase === 'hero' ? '#8fe0b0' : '#f09a8a';
  ctx.font = 'bold 19px system-ui';
  ctx.fillText((run.phase === 'hero' ? '☀ Warden Phase' : '☾ Ghost Phase') + '  ·  Turn ' + run.turn + (run.opening && run.opening[run.phase] ? '  ·  🌅 Opening ready' : '') + (run.turn >= DUSK_TURN ? '  ·  🔔 Dusk bell' : ''), W - 24, 30);
  ctx.fillStyle = '#aab4d8'; ctx.font = '13px system-ui';
  const wx = weatherFor(run), nx = nextWeather(run);
  const reinf = reinforcementTiles(run).length;
  ctx.fillText(wx.icon + ' ' + wx.name + ' (next ' + nx.icon + ' ' + nx.name + ')   ·   Ghosts left ' + living(run, 'foe').length + (reinf ? '   ·   👻 +' + reinf + ' next turn!' : '') + '   ·   Banished ' + run.kills + '   ·   Gold ' + run.gold + '   ·   Draughts ×' + run.potions, W - 24, 50);
}

// Turn order strip: heroes then ghosts by speed, current phase lit.
export function drawTurnOrder(ctx, run, x, y, w) {
  panel(ctx, x, y, w, 74, 'TURN ORDER');
  const order = run.heroes.concat(run.foes).filter(u => u.alive).sort((a, b) => b.spd - a.spd);
  const slot = Math.min(34, (w - 24) / Math.max(1, order.length));
  order.forEach((u, i) => {
    const cx = x + 22 + i * slot, cy = y + 48;
    const active = u.side === run.phase && (u.side === 'foe' || u.ap > 0);
    ctx.globalAlpha = active ? 1 : 0.38;
    ctx.fillStyle = u.robe; ctx.beginPath(); ctx.arc(cx, cy, 13, 0, 6.29); ctx.fill();
    ctx.strokeStyle = u.side === 'hero' ? '#7fe0a8' : '#f08a7a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(u.short.slice(0, 2).toUpperCase(), cx, cy + 4);
    ctx.globalAlpha = 1;
  });
}

// Greedy token wrap for the tag lines: source strings
// separate tags with double spaces. Every returned
// line fits maxW at the ctx's current font, at most
// maxLines lines come back, and tokens that do not
// fit fold into a trailing "+ N more" — a unit
// carrying every status at once can never paint past
// the panel edge, and the forecast still names each
// system that actually applies to the strike.
export function wrapTokens(ctx, text, maxW, maxLines) {
  const fit = s => ctx.measureText(s).width <= maxW;
  const tokens = String(text).split(/\s{2,}/)
    .map(s => s.trim()).filter(Boolean)
    .map(t => {
      while (t.length > 1 && !fit(t))
        t = t.slice(0, -2).trimEnd() + '…';
      return t;
    });
  const lines = [];
  let cur = [];
  for (const t of tokens) {
    if (cur.length && !fit(cur.concat(t).join('  '))) {
      lines.push(cur); cur = [t];
    } else cur.push(t);
  }
  if (cur.length) lines.push(cur);
  if (lines.length <= maxLines)
    return lines.map(arr => arr.join('  '));
  const kept = lines.slice(0, maxLines);
  let hidden = tokens.length -
    kept.reduce((n, arr) => n + arr.length, 0);
  const last = kept[maxLines - 1].slice();
  const suffix = () => '+ ' + hidden + ' more';
  while (last.length &&
      !fit(last.join('  ') + '  ' + suffix())) {
    last.pop(); hidden++;
  }
  kept[maxLines - 1] = last.concat(suffix());
  return kept.map(arr => arr.join('  '));
}

export function drawUnitCard(ctx, run, u, x, y, w) {
  panel(ctx, x, y, w, 168, u ? (u.side === 'hero' ? 'WARDEN' : 'GHOST') : 'INSPECT');
  if (!u) {
    ctx.fillStyle = '#aab4d8'; ctx.font = '14px system-ui'; ctx.textAlign = 'left';
    ctx.fillText('Click a warden to move and strike.', x + 14, y + 52);
    ctx.fillText('Blue tiles: movement. Red: attack range.', x + 14, y + 76);
    ctx.fillText('Bamboo and hills give cover; shrines heal.', x + 14, y + 100);
    ctx.fillText('Flank for +15% hit +2 dmg; strike a back for +10% +3.', x + 14, y + 124);
    return;
  }
  ctx.fillStyle = u.color; ctx.font = 'bold 19px Georgia, serif'; ctx.textAlign = 'left';
  ctx.fillText(u.name, x + 14, y + 48);
  ctx.fillStyle = '#dfe6ff'; ctx.font = '14px system-ui';
  const lines = [
    'HP ' + u.hp + '/' + u.maxhp + (u.shield ? '  shield ' + u.shield : '') + '   AP ' + '●'.repeat(u.ap) + '○'.repeat(2 - u.ap),
    'ATK ' + u.atk + '   DEF ' + u.def + '   SPD ' + u.spd + '   MOV ' + u.mov + '   Range ' + u.rng[0] + '–' + u.rng[1] +
      '   🔺 ' + ({ blade: 'Blade', bow: 'Bow', talisman: 'Talisman' }[weaponFamily(u)] || u.weapon),
    'Hit ' + u.hit + '%   Crit ' + (10 + u.critBonus) + '%' + (u.burn ? '   burn ' + u.burn : '') + (u.bleed ? '   🩸bleed' + u.bleed + ' +10/+2 taken' : '') + (u.slow ? '   🦋-1mov+10/+2 taken' : '') + (u.overwatch ? '   ◎ OVERWATCH +10/+2 taken' : '') + (u.guarding ? '   🛡 GUARD +10/+2 taken' : '') + (u.aiming ? '   ✛ AIMING +20%/crit+20' : '') + (u.fortune ? '   🍀 FORTUNE +20% +10/+2 taken' : '') + (u.momentum ? '   💨 MOMENTUM +10/+2 taken' : '') + (u.taunting ? '   📣 TAUNTING' : '') + (u.warding ? '   ⛨ WARDING' : '') + (u.shaken > 0 ? '   💧 SHAKEN -15%' : '') + (u.inspired > 0 ? '   🌟 INSPIRED +10%/+2' : '') + ((u.charge || 0) >= 3 ? '   ⚡ CHARGE +10%/+3' : ((u.charge || 0) >= 1 ? '   👣 STIRRED +10/+2 taken' : '')) + (u.suppressed > 0 ? '   🎯 SUPPRESSED -15%/-1mov' : '') +  (u.marked > 0 ? '   ✦ MARKED +10%/+2 taken' : '') + (u.staggered > 0 ? '   💫 STAGGERED -20%/-1mov' : '   poise ' + (u.poise || 0) + '/' + (u.boss ? 24 : 12)),
  ];
  ctx.fillText(lines[0], x + 14, y + 68);
  ctx.fillText(lines[1], x + 14, y + 88);
  const hitLine = lines[2];
  const terr = tileAt(run, u.x, u.y);
  const grudgeVs = u.grudgeId > 0
    ? run.heroes.concat(run.foes).find(v => v.id === u.grudgeId) : null;
  const comboVs = u.comboId > 0
    ? run.heroes.concat(run.foes).find(v => v.id === u.comboId && v.alive) : null;
  const terrLine = terr.name +
    (terr.cover ? ' (cover ' + terr.cover + '%)' : '') +
    (terr.name === 'Bamboo Grove' ? '  🌿 AMBUSH +15%/+2' : '') +
    (terr.high ? '  ⛰HIGH downhill' : '') +
    (grudgeVs ? '  👁 GRUDGE vs ' + grudgeVs.short + ' +15%/+2' : '') +
    (comboVs ? '  ♨ vs ' + comboVs.short : '') +
    (u.sundered > 0 ? '  🔨 CRACKED DEF-' + Math.min(2, u.def) + ' +10%/+2 taken' : '') +
    (corneredFor(run, u) ? '  🧱 CORNERED +10%/+2 taken' : '') +
    (boxedFor(run, u) ? '  📦BOXED +10/+2' : '') +
    (brokenRanksFor(run, u) ? '  ⚑BROKEN +10/+2' : '') +
    (alcoveFor(run, u) ? '  🕳ALCOVE +10/+2' : '') +
    (executeFor(u) ? '  ⚰ EXECUTE +10%/+3 taken' : '') +
    (surroundedFor(run, u) ? '  🌀 SURROUNDED +15%/+2 dealt' : '') +
    (giantFrame(u) ? '  🐉 GIANT +10%/+3 taken' : '') +
    (u.burn > 0 ? '  🪔 KINDLED +10%/+2 taken' : '') +
    (terr.heal ? '  ⛩dealt+10/+2' : '') +
    (u.shield > 0 ? '  🪓 SHIELDBREAK +10%/+2 taken' : '') +
    (u.aiming ? '  ⊘ SPOIL +10%/+2 taken' : '') +
    (u.taunting ? '  📣 ANSWER +10%/+2 taken' : '') +
    (u.staggered > 0 ? '  💫 PRESS +10%/+2 taken' : '') +
    (u.suppressed > 0 ? '  📌 PINNED +10%/+2 taken' : '') +
    (u.warding ? '  ⛨ WARDBREAK +10%/+2 taken' : '') +
    (u.shaken > 0 ? '  💧 RATTLED +10%/+2 taken' : '') +
    ((u.charge || 0) >= 3 ? '  ⚡ OVEREXTENDED +10%/+2 taken' : '') +
    (u.rng[0] >= 2 ? '  🏹 POINT-BLANK +10%/+2 taken' : '') +
    (u.comboId > 0 ? '  ⛓ CHAINBREAK +10/+2' : '') +
    (u.grudgeId > 0 ? '  👁+10/+2' : '') +
    (u.inspired > 0 ? '  🌟 SNUFF +10/+2 taken' : '') +
    (terr.name === 'Paper Bridge' && !u.fly
      ? '  🌉 BRIDGE ranged +10/+2 taken' : '') +
    (u.blooded ? '  🩸+10/+2' : '') +
    ((u.poise || 0) >= (u.boss ? 12 : 6) && !(u.staggered > 0)
      ? '  🫨+10/+2' : '') +
    (watersideFor(run, u) ? '  🌊 WATERSIDE +10%/+2 taken' : '') +
    (flushFor(run, u) ? '  🎋+10/+2' : '') +
    (hilltopFor(run, u) ? '  ⛰+10/+2' : '') +
    (wallshadowFor(run, u) ? '  🪨+10/+2' : '') +
    (shrinePreyFor(run, u) ? '  ⛩taken+10/+2' : '') +
    (edgePreyFor(run, u) ? '  ◧+10/+2' : '') +
    (gatePreyFor(run, u) ? '  🚪+10/+2' : '') +
    (wingclipFor(u) ? '  🪽+10/+2' : '') +
    (u.carrying ? '  🛟+10/+2 -1mov' : '') +
    (u.rng[1] >= 3 ? '  🔭FAR' : '') +
    (run.opening && run.opening[u.side] && u.side === run.phase
      ? '  🌅OPEN crit+20' : '') +
    (u.ap === 1 && u.side === run.phase && u.alive && !u.carriedBy
      ? '  🌇LAST crit+20' : '') +
    (u.ap <= 0 && u.alive && !u.carriedBy
      ? '  🪫SPENT +10/+2' : '') +
    (u.shoved && u.alive && !u.carriedBy
      ? '  🫸SHOVED +10/+2' : '') +
    (u.slammed && u.alive && !u.carriedBy
      ? '  🧱SLAM +10/+2' : '') +
    (u.splashed && u.alive && !u.carriedBy
      ? '  💦SPLASH +10/+2' : '') +
    (loneFor(run, u) ? '  🐺LONE +10/+2' : '') +
    (clusterFor(run, u) ? '  🍇CLUSTER +10/+2' : '') +
    (encircledFor(run, u) ? '  ⭕RINGED +10/+2' : '') +
    (diagonalFor(run, u) ? '  ◆DIAGONAL +10/+2' : '') +
    (crosslineFor(run, u) ? '  ✚CROSS +10/+2' : '') +
    (corridorFor(run, u) ? '  ↔CORRIDOR +10/+2' : '') +
    (xcrossFor(run, u) ? '  ╳X-CROSS +10/+2' : '') +
    (knightedFor(run, u) ? '  ♞KNIGHTED +10/+2' : '') +
    (filePreyFor(run, u) ? '  ≣FILE +10/+2' : '') +
    (diagFileFor(run, u) ? '  ⧉DIAGFILE +10/+2' : '') +
    (ringFor(run, u) ? '  ◎RING +10/+2' : '') +
    (outerRingFor(run, u) ? '  ◉OUTER +10/+2' : '') +
    (doubleRingFor(run, u) ? '  ◍DOUBLE +10/+2' : '') +
    (fanFor(run, u) ? '  🪭FAN +10/+2' : '') +
    (diagCorridorFor(run, u) ? '  ⤢DIAGCAP +10/+2' : '') +
    (echelonFor(run, u) ? '  ⧗ECHELON +10/+2' : '') +
    (camelFor(run, u) ? '  🐫CAMEL +10/+2' : '') +
    (stackedFor(run, u) ? '  🗂STACKED +10/+2' : '') +
    (lastLineFor(run, u) ? '  🕯LAST +10/+2' : '') +
    (duskBellFor(run, u) ? '  🔔DUSK +10/+2' : '') +
    (corpseFor(run, u) ? '  🪦CORPSE +10/+2' : '') +
    (graveyardFor(run, u) ? '  ⚰GRAVEYARD +10/+2' : '') +
    (firesideFor(run, u) ? '  🔥FIRESIDE +10/+2' : '') +
    (bedsideFor(run, u) ? '  🛏BEDSIDE +10/+2' : '') +
    (bleedsideFor(run, u) ? '  🩸BLEEDSIDE +10/+2' : '') +
    (watchsideFor(run, u) ? '  👁WATCHSIDE +10/+2' : '') +
    (lucksideFor(run, u) ? '  🍀LUCKSIDE +10/+2' : '') +
    (momentsideFor(run, u) ? '  💨MOMENTSIDE +10/+2' : '') +
    (shakensideFor(run, u) ? '  😨SHAKENSIDE +10/+2' : '') +
    (pinnedsideFor(run, u) ? '  🎯PINNEDSIDE +10/+2' : '') +
    (staggersideFor(run, u) ? '  💫STAGGERSIDE +10/+2' : '') +
    (sundersideFor(run, u) ? '  🔨SUNDERSIDE +10/+2' : '') +
    (marksideFor(run, u) ? '  🏷MARKSIDE +10/+2' : '') +
    (freshsideFor(run, u) ? '  💢FRESHSIDE +10/+2' : '') +
    (starsideFor(run, u) ? '  🌟STARSIDE +10/+2' : '') +
    (guardsideFor(run, u) ? '  🛡GUARDSIDE +10/+2' : '') +
    (tauntsideFor(run, u) ? '  📣TAUNTSIDE +10/+2' : '') +
    (carriersideFor(run, u) ? '  🎒CARRIERSIDE +10/+2' : '') +
    (rampagesideFor(run, u) ? '  👹RAMPAGESIDE +10/+2' : '') +
    (grudgesideFor(run, u) ? '  🧿GRUDGESIDE +10/+2' : '') +
    (chargesideFor(run, u) ? '  🏇CHARGESIDE +10/+2' : '') +
    (slowsideFor(run, u) ? '  🐌SLOWSIDE +10/+2' : '') +
    (critsideFor(run, u) ? '  🎇CRITSIDE +10/+2' : '') +
    (bloodsideFor(run, u) ? '  🗡BLOODSIDE +10/+2' : '') +
    (reactedsideFor(run, u) ? '  🪤REACTEDSIDE +10/+2' : '') +
    (whiffedsideFor(run, u) ? '  🍃WHIFFEDSIDE +10/+2' : '') +
    (shovedsideFor(run, u) ? '  🫸SHOVEDSIDE +10/+2' : '') +
    (slammedsideFor(run, u) ? '  🧱SLAMMEDSIDE +10/+2' : '') +
    (splashedsideFor(run, u) ? '  💦SPLASHEDSIDE +10/+2' : '') +
    (rootedsideFor(run, u) ? '  🌲ROOTEDSIDE +10/+2' : '') +
    (dodgedsideFor(run, u) ? '  🌀DODGEDSIDE +10/+2' : '') +
    (skirmishsideFor(run, u) ? '  🐰SKIRMISHSIDE +10/+2' : '') +
    (hustledsideFor(run, u) ? '  👟HUSTLEDSIDE +10/+2' : '') +
    (swappedsideFor(run, u) ? '  🔀SWAPPEDSIDE +10/+2' : '') +
    (waitedsideFor(run, u) ? '  💤WAITEDSIDE +10/+2' : '') +
    (counteredsideFor(run, u) ? '  ↩COUNTEREDSIDE +10/+2' : '') +
    (tapsideFor(run, u) ? '  🥁TAPSIDE +10/+2' : '') +
    (mendedsideFor(run, u) ? '  🩹MENDEDSIDE +10/+2' : '') +
    (fedsideFor(run, u) ? '  🍽FEDSIDE +10/+2' : '') +
    (postslipsideFor(run, u) ? '  🚪POSTSLIPSIDE +10/+2' : '') +
    (castersideFor(run, u) ? '  🔮CASTERSIDE +10/+2' : '') +
    (windedsideFor(run, u) ? '  🌬WINDEDSIDE +10/+2' : '') +
    (quaffedsideFor(run, u) ? '  🧪QUAFFEDSIDE +10/+2' : '') +
    (hilltopsideFor(run, u) ? '  ⛰HILLTOPSIDE +10/+2' : '') +
    (bamboosideFor(run, u) ? '  🎋BAMBOOSIDE +10/+2' : '') +
    (bridgesideFor(run, u) ? '  🌉BRIDGESIDE +10/+2' : '') +
    (shrinesideFor(run, u) ? '  ⛩SHRINESIDE +10/+2' : '') +
    (coolingsideFor(run, u) ? '  🧊COOLINGSIDE +10/+2' : '') +
    (stancecoolingsideFor(run, u) ? '  🪫STANCECOOLINGSIDE +10/+2' : '') +
    (wallsideFor(run, u) ? '  🏰WALLSIDE +10/+2' : '') +
    (rimsideFor(run, u) ? '  🧭RIMSIDE +10/+2' : '') +
    (alcovesideFor(run, u) ? '  🪺ALCOVESIDE +10/+2' : '') +
    (boxedsideFor(run, u) ? '  📦BOXEDSIDE +10/+2' : '') +
    (retracedsideFor(run, u) ? '  👣RETRACEDSIDE +10/+2' : '') +
    (gatesideFor(run, u) ? '  🏯GATESIDE +10/+2' : '') +
    (corpsesideFor(run, u) ? '  🕯CORPSESIDE +10/+2' : '') +
    (graveyardsideFor(run, u) ? '  ⚰GRAVEYARDSIDE +10/+2' : '') +
    (encircledsideFor(run, u) ? '  ⭕ENCIRCLEDSIDE +10/+2' : '') +
    (diagonalsideFor(run, u) ? '  ◥DIAGONALSIDE +10/+2' : '') +
    (stackedsideFor(run, u) ? '  🗂STACKEDSIDE +10/+2' : '') +
    (crosslinesideFor(run, u) ? '  ✚CROSSLINESIDE +10/+2' : '') +
    (corridorsideFor(run, u) ? '  ↔CORRIDORSIDE +10/+2' : '') +
    (xcrosssideFor(run, u) ? '  ╳XCROSSSIDE +10/+2' : '') +
    (knightedsideFor(run, u) ? '  ♞KNIGHTEDSIDE +10/+2' : '') +
    (filesideFor(run, u) ? '  ≣FILESIDE +10/+2' : '') +
    (ringsideFor(run, u) ? '  ◎RINGSIDE +10/+2' : '') +
    (fansideFor(run, u) ? '  🪭FANSIDE +10/+2' : '') +
    (camelsideFor(run, u) ? '  🐫CAMELSIDE +10/+2' : '') +
    (echelonsideFor(run, u) ? '  ⧗ECHELONSIDE +10/+2' : '') +
    (diagcorridorsideFor(run, u) ? '  ⤢DIAGCORRIDORSIDE +10/+2' : '') +
    (diagfilesideFor(run, u) ? '  ⧉DIAGFILESIDE +10/+2' : '') +
    (outerringsideFor(run, u) ? '  ◉OUTERRINGSIDE +10/+2' : '') +
    (doubleringsideFor(run, u) ? '  ◍DOUBLERINGSIDE +10/+2' : '') +
    (executesideFor(run, u) ? '  ⚰EXECUTESIDE +10/+2' : '') +
    (watersidesideFor(run, u) ? '  🌊WATERSIDESIDE +10/+2' : '') +
    (stirredsideFor(run, u) ? '  👣STIRREDSIDE +10/+2' : '') +
    (unsteadysideFor(run, u) ? '  🫨UNSTEADYSIDE +10/+2' : '') +
    (surroundedsideFor(run, u) ? '  🌀SURROUNDEDSIDE +10/+2' : '') +
    (wingclipsideFor(run, u) ? '  🪽WINGCLIPSIDE +10/+2' : '') +
    (corneredsideFor(run, u) ? '  🧱CORNEREDSIDE +10/+2' : '') +
    (chainbreaksideFor(run, u) ? '  ⛓CHAINBREAKSIDE +10/+2' : '') +
    (shieldbreaksideFor(run, u) ? '  🛡SHIELDBREAKSIDE +10/+2' : '') +
    (pointblanksideFor(run, u) ? '  🎯POINTBLANKSIDE +10/+2' : '') +
    (giantsideFor(run, u) ? '  🗿GIANTSIDE +10/+2' : '') +
    (clustersideFor(run, u) ? '  🧲CLUSTERSIDE +10/+2' : '') +
    (spentsideFor(run, u) ? '  🪫SPENTSIDE +10/+2' : '') +
    (pincersideFor(run, u) ? '  🗜PINCERSIDE +10/+2' : '') +
    (desperationsideFor(run, u) ? '  🩹DESPERATIONSIDE +10/+2' : '') +
    (lastlanternsideFor(run, u) ? '  🌆LASTLANTERNSIDE +10/+2' : '') +
    (combosideFor(run, u) ? '  ♨COMBOSIDE +10/+2' : '') +
    (crossfiresideFor(run, u) ? '  ⌖CROSSFIRESIDE +10/+2' : '') +
    (farshotsideFor(run, u) ? '  🔭FARSHOTSIDE +10/+2' : '') +
    (doublingsideFor(run, u) ? '  ⏩DOUBLINGSIDE +10/+2' : '') +
    (watchlinesideFor(run, u) ? '  🔦WATCHLINESIDE +10/+2' : '') +
    (rememberedsideFor(run, u) ? '  🪢REMEMBEREDSIDE +10/+2' : '') +
    (dreadsideFor(run, u) ? '  👹DREADSIDE +10/+2' : '') +
    (backsideFor(run, u) ? '  🗡BACKSIDE +10/+2' : '') +
    (aimlinesideFor(run, u) ? '  ✛AIMLINESIDE +10/+2' : '') +
    (highsideFor(run, u) ? '  🏔HIGHSIDE +10/+2' : '') +
    (bambooshadowFor(run, u) ? '  🎋BAMBOOSHADOW +10/+2' : '') +
    (momentumshadowFor(run, u) ? '  💨MOMENTUMSHADOW +10/+2' : '') +
    (fortuneshadowFor(run, u) ? '  🍀FORTUNESHADOW +10/+2' : '') +
    (tauntshadowFor(run, u) ? '  🗣TAUNTSHADOW +10/+2' : '') +
    (chargeshadowFor(run, u) ? '  🐎CHARGESHADOW +10/+2' : '') +
    (bridgeshadowFor(run, u) ? '  🌁BRIDGESHADOW +10/+2' : '') +
    (guardshadowFor(run, u) ? '  🏰GUARDSHADOW +10/+2' : '') +
    (wardshadowFor(run, u) ? '  ⛨WARDSHADOW +10/+2' : '') +
    (shrineshadowFor(run, u) ? '  🛕SHRINESHADOW +10/+2' : '') +
    (u.fresh && u.alive && !u.carriedBy
      ? '  💢FRESH +10/+2' : '') +
    (u.doubleTap && u.alive && !u.carriedBy
      ? '  ✌DOUBLE +10/+2' : '') +
    (u.dodged && u.alive && !u.carriedBy
      ? '  🍃DODGED +10/+2' : '') +
    (u.countered && u.alive && !u.carriedBy
      ? '  🪃COUNTERED +10/+2' : '') +
    (u.hustled && u.alive && !u.carriedBy
      ? '  🏃HUSTLED +10/+2' : '') +
    (u.skirmished && u.alive && !u.carriedBy
      ? '  🐇SKIRMISH +10/+2' : '') +
    (u.postslip && u.alive && !u.carriedBy
      ? '  🚪POST-SLIP +10/+2' : '') +
    ((u.rampage || 0) >= 2 && u.alive && !u.carriedBy
      ? '  🗡RAMPAGE +10/+2' : '') +
    (u.swapped && u.alive && !u.carriedBy
      ? '  🔀SWAP +10/+2' : '') +
    (u.critter && u.alive && !u.carriedBy
      ? '  🎇CRIT +10/+2' : '') +
    (u.caster && u.alive && !u.carriedBy
      ? '  ✦SIG +10/+2' : '') +
    (u.quaffed && u.alive && !u.carriedBy
      ? '  🧪DRAUGHT +10/+2' : '') +
    (u.mended && u.alive && !u.carriedBy
      ? '  🩹MENDED +10/+2' : '') +
    (u.fed && u.alive && !u.carriedBy
      ? '  🍖FED +10/+2' : '') +
    (u.reacted && u.alive && !u.carriedBy
      ? '  🪤REACTED +10/+2' : '') +
    (u.rooted && u.alive && !u.carriedBy
      ? '  🌳ROOTED +10/+2' : '') +
    (u.winded && u.alive && !u.carriedBy
      ? '  ☀WINDED +10/+2' : '') +
    (u.waited && u.alive && !u.carriedBy
      ? '  ⏳WAITED +10/+2' : '') +
    (u.cd > 0 && !u.caster && u.alive && !u.carriedBy
      ? '  🧊COOLING +10/+2' : '') +
    ((u.guardCd > 0 || u.tauntCd > 0 || u.wardCd > 0) && !u.guarding && !u.taunting && !u.warding && u.alive && !u.carriedBy
      ? '  🌀STANCE-CD +10/+2' : '') +
    (u.whiffed && !u.reacted && u.alive && !u.carriedBy
      ? '  🎐WHIFFED +10/+2' : '') +
    (u.retraced && u.alive && !u.carriedBy
      ? '  ↩RETRACED +10/+2' : '');
  ctx.fillStyle = '#c8d2f2'; ctx.font = '12px system-ui';
  wrapTokens(ctx, hitLine + '  ' + terrLine, w - 28,
    u.ability ? 3 : 4)
    .forEach((s, i) => ctx.fillText(s, x + 14, y + 108 + i * 15));
  if (u.ability) {
    ctx.fillStyle = u.cd > 0 ? '#8a8fa8' : '#ffd76e'; ctx.font = 'bold 13px system-ui';
    ctx.fillText('✦ ' + u.ability.name + (u.cd > 0 ? ' (ready in ' + u.cd + ')' : ' — ready'), x + 14, y + 160);
  }
}

export function drawForecast(ctx, run, atk, def, f, x, y, w) {
  panel(ctx, x, y, w, 150, '⚔ FORECAST');
  ctx.textAlign = 'left'; ctx.font = 'bold 16px system-ui';
  ctx.fillStyle = atk.color; ctx.fillText(atk.short, x + 14, y + 48);
  ctx.fillStyle = '#fff'; ctx.fillText('→', x + 118, y + 48);
  ctx.fillStyle = def.color; ctx.fillText(def.short, x + 142, y + 48);
  const hitText = 'Hit ' + f.hit + '%  Damage ' + f.dmg +
    (f.charge ? '  (⚡ CHARGE +3!)' : '') +
    (f.backstab ? '  (🗡 BACKSTAB +3!)' : '') + (f.flank ? '  (flank!)' : '') +
    (f.bond ? '  (🤝+10%)' : '') +
    (f.cross ? '  (⌖+10%)' : '') +
    (f.ambush ? '  (🌿 AMBUSH +15%/+2!)' : '') +
    (f.pincer ? '  (🦀+10%/+3!)' : '') +
    (f.push ? (f.push.kind === 'push' ? '  ⤢ SHOVE' :
      f.push.kind === 'slam' ? '  💥 SLAM +3' : '  🌊+6') : '') +
    (f.aim ? '  (✛ AIM +20%)' : '') +
    (f.taunt ? '  (📣 -15%)' : '') +
    (f.guard ? '  (🛡 guarded)' : '') +
    (f.shaken ? '  (💧 shaken -15%)' : '') +
    (f.suppressed ? '  (🎯 suppressed -15%)' : '') +
    (f.staggered ? '  (💫 staggered -20%)' : '') +
    (f.mark ? '  (✦ MARKED +10%/+2!)' : '') +
    (f.grudge ? '  (👁 GRUDGE +15%/+2!)' : '') +
    (f.combo ? '  (♨ COMBO +10%/+2!)' : '') +
    (f.sunder ? '  (🔨DEF-' + f.sunder + ')' : '') +
    (f.cornered ? '  (🧱+10%/+2!)' : '') +
    (f.boxed ? '  (📦+10/+2)' : '') +
    (f.brokenRanks ? '  (⚑+10/+2)' : '') +
    (f.alcove ? '  (🕳+10/+2)' : '') +
    (f.execute ? '  (⚰EXEC+10%/+3!)' : '') +
    (f.high ? '  (⛰HIGH+10%/+2!)' : '') +
    (f.surrounded ? '  (🌀SURR+15%/+2!)' : '') +
    (f.giant ? '  (🐉GIANT+10%/+3!)' : '') +
    (f.kindle ? ' (🪔+10/+2)' : '') +
    (f.shrine ? '  (⛩SHRINE+10%/+2!)' : '') +
    (f.shieldbreak ? '  (🪓BREAK+10%/+2!)' : '') +
    (f.spoil ? '  (⊘SPOIL+10%/+2!)' : '') +
    (f.answered ? '  (📣ANSWER+10%/+2!)' : '') +
    (f.pressed ? '  (💫PRESS+10%/+2!)' : '') +
    (f.pinned ? '  (📌PINNED+10%/+2!)' : '') +
    (f.slowedPrey ? ' (🦋+10/+2)' : '') +
    (f.wardbreak ? '  (⛨WARD+10%/+2!)' : '') +
    (f.rattled ? '  (💧RATTLED+10%/+2!)' : '') +
    (f.overext ? '  (⚡OVEREXT+10%/+2!)' : '') +
    (f.stirred ? '  (👣STIRRED+10%/+2!)' : '') +
    (f.spent ? '  (🪫SPENT+10%/+2!)' : '') +
    (f.shoved ? '  (🫸SHOVED+10%/+2!)' : '') +
    (f.slammed ? '  (🧱SLAM+10%/+2!)' : '') +
    (f.splashed ? '  (💦+10%/+2!)' : '') +
    (f.lone ? '  (🐺LONE+10%/+2!)' : '') +
    (f.cluster ? '  (🍇+10%/+2!)' : '') +
    (f.encircled ? '  (⭕+10%/+2!)' : '') +
    (f.diagonal ? '  (◆+10%/+2!)' : '') +
    (f.crossline ? '  (✚+10%/+2!)' : '') +
    (f.corridor ? '  (↔+10%/+2!)' : '') +
    (f.xcross ? '  (╳+10%/+2!)' : '') +
    (f.knighted ? '  (♞+10/+2)' : '') +
    (f.filePrey ? '  (≣+10%/+2!)' : '') +
    (f.diagFile ? '  (⧉+10%/+2!)' : '') +
    (f.ring ? '  (◎+10/+2)' : '') +
    (f.outerRing ? '  (◉+10/+2)' : '') +
    (f.doubleRing ? '  (◍+10/+2)' : '') +
    (f.fan ? '  (🪭+10/+2)' : '') +
    (f.diagCorridor ? '  (⤢+10/+2)' : '') +
    (f.echelon ? '  (⧗+10/+2)' : '') +
    (f.camel ? '  (🐫+10/+2)' : '') +
    (f.stacked ? ' (🗂+10/+2)' : '') +
    (f.lastLine ? ' (🕯+10/+2)' : '') +
    (f.duskBell ? ' (🔔+10/+2)' : '') +
    (f.corpse ? ' (🪦+10/+2)' : '') +
    (f.graveyard ? ' (⚰+10/+2)' : '') +
    (f.fireside ? ' (🔥+10/+2)' : '') +
    (f.bedside ? ' (🛏+10/+2)' : '') +
    (f.bleedside ? ' (🩸side+10/+2)' : '') +
    (f.watchside ? ' (👁watch+10/+2)' : '') +
    (f.luckside ? ' (🍀luckside+10/+2)' : '') +
    (f.momentside ? ' (💨momentside+10/+2)' : '') +
    (f.shakenside ? ' (😨shakenside+10/+2)' : '') +
    (f.pinnedside ? ' (🎯pinnedside+10/+2)' : '') +
    (f.staggerside ? ' (💫staggerside+10/+2)' : '') +
    (f.sunderside ? ' (🔨sunderside+10/+2)' : '') +
    (f.markside ? ' (🏷markside+10/+2)' : '') +
    (f.freshside ? ' (💢freshside+10/+2)' : '') +
    (f.starside ? ' (🌟starside+10/+2)' : '') +
    (f.guardside ? ' (🛡guardside+10/+2)' : '') +
    (f.tauntside ? ' (📣tauntside+10/+2)' : '') +
    (f.carrierside ? ' (🎒carrierside+10/+2)' : '') +
    (f.rampageside ? ' (👹rampageside+10/+2)' : '') +
    (f.grudgeside ? ' (🧿grudgeside+10/+2)' : '') +
    (f.chargeside ? ' (🏇chargeside+10/+2)' : '') +
    (f.slowside ? ' (🐌slowside+10/+2)' : '') +
    (f.critside ? ' (🎇critside+10/+2)' : '') +
    (f.bloodside ? ' (🗡bloodside+10/+2)' : '') +
    (f.reactedside ? ' (🪤reactedside+10/+2)' : '') +
    (f.whiffedside ? ' (🍃whiffedside+10/+2)' : '') +
    (f.shovedside ? ' (🫸shovedside+10/+2)' : '') +
    (f.slammedside ? ' (🧱slammedside+10/+2)' : '') +
    (f.splashedside ? ' (💦splashedside+10/+2)' : '') +
    (f.rootedside ? ' (🌲rootedside+10/+2)' : '') +
    (f.dodgedside ? ' (🌀dodgedside+10/+2)' : '') +
    (f.skirmishside ? ' (🐰skirmishside+10/+2)' : '') +
    (f.hustledside ? ' (👟hustledside+10/+2)' : '') +
    (f.swappedside ? ' (🔀swappedside+10/+2)' : '') +
    (f.waitedside ? ' (💤waitedside+10/+2)' : '') +
    (f.counteredside ? ' (↩counteredside+10/+2)' : '') +
    (f.tapside ? ' (🥁tapside+10/+2)' : '') +
    (f.mendedside ? ' (🩹mendedside+10/+2)' : '') +
    (f.fedside ? ' (🍽fedside+10/+2)' : '') +
    (f.postslipside ? ' (🚪postslipside+10/+2)' : '') +
    (f.casterside ? ' (🔮casterside+10/+2)' : '') +
    (f.windedside ? ' (🌬windedside+10/+2)' : '') +
    (f.quaffedside ? ' (🧪quaffedside+10/+2)' : '') +
    (f.hilltopside ? ' (⛰hilltopside+10/+2)' : '') +
    (f.bambooside ? ' (🎋bambooside+10/+2)' : '') +
    (f.bridgeside ? ' (🌉bridgeside+10/+2)' : '') +
    (f.shrineside ? ' (⛩shrineside+10/+2)' : '') +
    (f.coolingside ? ' (🧊coolingside+10/+2)' : '') +
    (f.stancecoolingside ? ' (🪫stancecoolingside+10/+2)' : '') +
    (f.wallside ? ' (🏰wallside+10/+2)' : '') +
    (f.rimside ? ' (🧭rimside+10/+2)' : '') +
    (f.alcoveside ? ' (🪺alcoveside+10/+2)' : '') +
    (f.boxedside ? ' (📦boxedside+10/+2)' : '') +
    (f.retracedside ? ' (👣retracedside+10/+2)' : '') +
    (f.gateside ? ' (🏯gateside+10/+2)' : '') +
    (f.corpseside ? ' (🕯corpseside+10/+2)' : '') +
    (f.graveyardside ? ' (⚰graveyardside+10/+2)' : '') +
    (f.encircledside ? ' (⭕encircledside+10/+2)' : '') +
    (f.diagonalside ? ' (◥diagonalside+10/+2)' : '') +
    (f.stackedside ? ' (🗂stackedside+10/+2)' : '') +
    (f.crosslineside ? ' (✚crosslineside+10/+2)' : '') +
    (f.corridorside ? ' (↔corridorside+10/+2)' : '') +
    (f.xcrossside ? ' (╳xcrossside+10/+2)' : '') +
    (f.knightedside ? ' (♞knightedside+10/+2)' : '') +
    (f.fileside ? ' (≣fileside+10/+2)' : '') +
    (f.ringside ? ' (◎ringside+10/+2)' : '') +
    (f.fanside ? ' (🪭fanside+10/+2)' : '') +
    (f.camelside ? ' (🐫camelside+10/+2)' : '') +
    (f.echelonside ? ' (⧗echelonside+10/+2)' : '') +
    (f.diagcorridorside ? ' (⤢diagcorridorside+10/+2)' : '') +
    (f.diagfileside ? ' (⧉diagfileside+10/+2)' : '') +
    (f.outerringside ? ' (◉outerringside+10/+2)' : '') +
    (f.doubleringside ? ' (◍doubleringside+10/+2)' : '') +
    (f.executeside ? ' (⚰executeside+10/+2)' : '') +
    (f.watersideside ? ' (🌊watersideside+10/+2)' : '') +
    (f.stirredside ? ' (👣stirredside+10/+2)' : '') +
    (f.unsteadyside ? ' (🫨unsteadyside+10/+2)' : '') +
    (f.surroundedside ? ' (🌀surroundedside+10/+2)' : '') +
    (f.wingclipside ? ' (🪽wingclipside+10/+2)' : '') +
    (f.corneredside ? ' (🧱corneredside+10/+2)' : '') +
    (f.chainbreakside ? ' (⛓chainbreakside+10/+2)' : '') +
    (f.shieldbreakside ? ' (🛡shieldbreakside+10/+2)' : '') +
    (f.pointblankside ? ' (🎯pointblankside+10/+2)' : '') +
    (f.giantside ? ' (🗿giantside+10/+2)' : '') +
    (f.clusterside ? ' (🧲clusterside+10/+2)' : '') +
    (f.spentside ? ' (🪫spentside+10/+2)' : '') +
    (f.pincerside ? ' (🗜pincerside+10/+2)' : '') +
    (f.desperationside ? ' (🩹desperationside+10/+2)' : '') +
    (f.lastlanternside ? ' (🌆lastlanternside+10/+2)' : '') +
    (f.comboside ? ' (♨comboside+10/+2)' : '') +
    (f.crossfireside ? ' (⌖crossfireside+10/+2)' : '') +
    (f.farshotside ? ' (🔭farshotside+10/+2)' : '') +
    (f.doublingside ? ' (⏩doublingside+10/+2)' : '') +
    (f.watchlineside ? ' (🔦watchlineside+10/+2)' : '') +
    (f.rememberedside ? ' (🪢rememberedside+10/+2)' : '') +
    (f.dreadside ? ' (👹dreadside+10/+2)' : '') +
    (f.backside ? ' (🗡backside+10/+2)' : '') +
    (f.aimlineside ? ' (✛aimlineside+10/+2)' : '') +
    (f.highside ? ' (🏔highside+10/+2)' : '') +
    (f.bambooshadow ? ' (🎋bambooshadow+10/+2)' : '') +
    (f.momentumshadow ? ' (💨momentumshadow+10/+2)' : '') +
    (f.fortuneshadow ? ' (🍀fortuneshadow+10/+2)' : '') +
    (f.tauntshadow ? ' (🗣tauntshadow+10/+2)' : '') +
    (f.chargeshadow ? ' (🐎chargeshadow+10/+2)' : '') +
    (f.bridgeshadow ? ' (🌁bridgeshadow+10/+2)' : '') +
    (f.guardshadow ? ' (🏰guardshadow+10/+2)' : '') +
    (f.wardshadow ? ' (⛨wardshadow+10/+2)' : '') +
    (f.shrineshadow ? ' (🛕shrineshadow+10/+2)' : '') +
    (f.fresh ? ' (💢+10/+2)' : '') +
    (f.willFresh ? ' (💢?)' : '') +
    (f.doubleTap ? ' (✌+10/+2)' : '') +
    (f.willDoubleTap ? ' (✌?)' : '') +
    (f.dodged ? ' (🍃+10/+2)' : '') +
    (f.willDodged ? ' (🍃?)' : '') +
    (f.countered ? ' (🪃+10/+2)' : '') +
    (f.willCountered ? ' (🪃?)' : '') +
    (f.hustled ? ' (🏃+10/+2)' : '') +
    (f.skirmished ? ' (🐇+10/+2)' : '') +
    (f.postslip ? ' (🚪+10/+2)' : '') +
    (f.rampage ? ' (🗡+10/+2)' : '') +
    (f.willRampage ? ' (🗡?)' : '') +
    (f.swapped ? '  (🔀+10%/+2!)' : '') +
    (f.critter ? '  (🎇CRIT+10%/+2!)' : '') +
    (f.caster ? '  (✦SIG+10%/+2!)' : '') +
    (f.quaffed ? '  (🧪+10%/+2!)' : '') +
    (f.mended ? '  (🩹+10%/+2!)' : '') +
    (f.fed ? '  (🍖+10%/+2!)' : '') +
    (f.reacted ? '  (🪤+10%/+2!)' : '') +
    (f.rooted ? '  (🌳+10%/+2!)' : '') +
    (f.winded ? '  (☀+10%/+2!)' : '') +
    (f.waited ? '  (⏳+10%/+2!)' : '') +
    (f.cooling ? '  (🧊+10%/+2!)' : '') +
    (f.stanceCool ? '  (🌀+10%/+2!)' : '') +
    (f.whiffed ? '  (🎐+10%/+2!)' : '') +
    (f.retraced ? '  (↩+10%/+2!)' : '') +
    (f.cracked ? '  (🔨CRACK+10%/+2!)' : '') +
    (f.pointBlank ? '  (🏹+10%/+2!)' : '') +
    (f.chainbreak ? '  (⛓CHAIN+10%/+2!)' : '') +
    (f.grudgefix ? '  (👁GRUDGEFIX+10%/+2!)' : '') +
    (f.inspired ? '  (🌟INSPIRED+10%/+2!)' : '') +
    (f.snuff ? '  (🌟SNUFF+10%/+2!)' : '') +
    (f.bridge ? '  (🌉BRIDGE+10%/+2!)' : '') +
    (f.blooded ? '  (🩸BLOODED+10%/+2!)' : '') +
    (f.unsteady ? '  (🫨UNSTEADY+10%/+2!)' : '') +
    (f.farshot ? '  (🔭FAR+10%/+2!)' : '') +
    (f.waterside ? '  (🌊WATER+10%/+2!)' : '') +
    (f.flush ? '  (🎋FLUSH+10%/+2!)' : '') +
    (f.hilltop ? '  (⛰CREST+10%/+2!)' : '') +
    (f.wallshadow ? '  (🪨WALL+10%/+2!)' : '') +
    (f.shrinePrey ? '  (⛩PREY+10%/+2!)' : '') +
    (f.edgePrey ? '  (◧EDGE+10%/+2!)' : '') +
    (f.gatePrey ? '  (🚪+10%/+2!)' : '') +
    (f.wingclip ? '  (🪽WINGCLIP+10%/+2!)' : '') +
    (f.bleedingPrey ? ' (🩸+10/+2)' : '') +
    (f.fortune ? '  (🍀FORTUNE+20%!)' : '') +
    (f.luckbreak ? '  (🍀LUCK+10%/+2!)' : '') +
    (f.momentum ? '  (💨MOMENTUM+10%/+2!)' : '') +
    (f.momentumBreak ? '  (💨BREAK+10%/+2!)' : '') +
    (f.carrier ? '  (🛟CARRIER+10%/+2!)' : '') +
    (f.guardbreak ? '  (🛡BREAK+10%/+2!)' : '') +
    (f.watchbreak ? '  (◎WATCH+10%/+2!)' : '') +
    (f.edge > 0 ? '  (🔺 EDGE!)' :
     f.edge < 0 ? '  (🔻OUT!)' : '') +
    (f.desperation ? '  🔥 DESPERATE!' : '') +
    (f.weather && (f.weather.hit || f.weather.dmg)
      ? '  (' + f.weather.icon + ' ' + f.weather.name + ' ' +
        (f.weather.hit > 0 ? '+' : '') + f.weather.hit + '%' +
        (f.weather.dmg ? '/+' + f.weather.dmg : '') + ')' : '');
  const critText = 'Crit ' + f.crit + '% for ' +
    (f.critDmg ?? Math.ceil(f.dmg * 1.5)) + (f.opening ? '  🌅+20' : '') + (f.lastLantern ? '  🌇+20' : '') + (f.willBleed ? ' 🩸?' : '') + (f.willCritter ? ' 🎇?' : '') + (f.willFortune ? ' 🍀?' : '') + (f.willMomentum ? ' 💨?' : '') + (f.lethal ? '  ☠LETHAL' : '') +
    (f.ward ? '  ⛨' + f.ward.short.split(' ').pop() + ' -' + f.wardShare +
      (f.wardLethal ? '☠' : '') : '') +
    (f.morale ? '   💧shakes ' + f.morale : '') +
    (f.willInspire ? '  🌟inspires ' + f.willInspire : '') +
    (f.suppress ? '  🎯pins' : '') +
    (f.willSlow ? '🦋slows' : '') +
    (f.willMark ? '✦' : '') +
    (f.willGrudge ? '👁' : '') +
    (f.willCombo && !f.combo ? '♨' : '') +
    (f.willSever ? '⛓severs' : '') +
    (f.willForget ? '👁forgets' : '') +
    (f.willSnuff ? '🌟snuffs' : '') +
    (f.willBreakLuck ? '🍀breaks' : '') +
    (f.willBreakMomentum ? '💨breaks' : '') +
    (f.willDrop ? '🛟drops' : '') +
    (f.willBreakGuard ? '🛡breaks' : '') +
    (f.willBreakWatch ? '◎breaks' : '') +
    (f.willBlood ? '🩸bloods' : '') +
    (f.willShove ? '🫸shoved?' : '') +
    (f.willSlam ? '🧱slammed?' : '') +
    (f.willSplash ? '💦splashed?' : '') +
    (f.willSunder ? ' 🔨sunder' : '') +
    (f.follow ? '   ⚔⚔ ' + f.follow.unit.short + ' ' +
      f.follow.hit + '%/' + f.follow.dmg : '') +
    (f.wind ? '   ☀+1AP' : '') +
    (f.willStagger ? '💫STAG!' : (!f.lethal && f.poiseGain
      ? ' poise' + f.poiseGain + (f.willUnsteady ? '🫨' : '') : '')) +
    (f.overflow ? '  💥OVERFLOW ' + f.overflow.dmg + '×' +
      f.overflow.units.length + (f.overflow.lethal ? '☠' : '') : '') +
    (f.drain ? '  🩸drain+' + f.drain +
      (f.drainCrit > f.drain ? '(' + f.drainCrit + 'c)' : '') : '') +
    (f.willFed ? ' 🍖?' : '') +
    (f.willReacted ? ' 🪤?' : '') +
    (f.willWhiffed ? ' 🎐?' : '') +
    (f.willRooted ? ' 🌳?' : '') +
    (f.willWinded ? ' ☀?' : '') +
    (f.thorns ? '🌵-' + f.thorns +
      (f.thornsLethal ? '☠' : '') : '');
  let counterText = '', counterColor = '#8fe0b0';
  if (f.counter) {
    counterColor = '#f0a89a';
    counterText = (f.vantage ? '⚔ VANTAGE first! ' : 'Counter: ') +
      f.counter.hit + '% for ' + f.counter.dmg +
      (f.counter.desperation ? '  (🔥 desperate!)' : '') +
      (f.counter.cross ? '  (⌖+10%)' : '') +
      (f.counter.ambush ? '  (🌿 ambush +15%/+2!)' : '') +
      (f.counter.pincer ? '  (🦀+10%/+3!)' : '') +
      (f.counter.sunder ? '  (🔨DEF-' + f.counter.sunder + ')' : '') +
      (f.counter.cornered ? '  (🧱+10%/+2!)' : '') +
      (f.counter.boxed ? '  (📦+10/+2)' : '') +
      (f.counter.brokenRanks ? '  (⚑+10/+2)' : '') +
      (f.counter.alcove ? '  (🕳+10/+2)' : '') +
      (f.counter.doubleTap ? '  (✌+10/+2)' : '') +
      (f.counter.dodged ? '  (🍃+10/+2)' : '') +
      (f.counter.countered ? '  (🪃+10/+2)' : '') +
      (f.counter.hustled ? '  (🏃+10/+2)' : '') +
      (f.counter.skirmished ? '  (🐇+10/+2)' : '') +
      (f.counter.postslip ? '  (🚪+10/+2)' : '') +
      (f.counter.execute ? '  (⚰EXEC+10%/+3!)' : '') +
      (f.counter.high ? '  (⛰HIGH+10%/+2!)' : '') +
      (f.counter.surrounded ? '  (🌀SURR+15%/+2!)' : '') +
      (f.counter.giant ? '  (🐉GIANT+10%/+3!)' : '') +
      (f.counter.kindle ? ' (🪔+10/+2)' : '') +
      (f.counter.shrine ? '  (⛩SHRINE+10%/+2!)' : '') +
      (f.counter.shieldbreak ? '  (🪓BREAK+10%/+2!)' : '') +
      (f.counter.spoil ? '  (⊘SPOIL+10%/+2!)' : '') +
      (f.counter.answered ? '  (📣ANSWER+10%/+2!)' : '') +
      (f.counter.pressed ? '  (💫PRESS+10%/+2!)' : '') +
      (f.counter.pinned ? '  (📌PINNED+10%/+2!)' : '') +
      (f.counter.slowedPrey ? ' (🦋+10/+2)' : '') +
      (f.counter.wardbreak ? '  (⛨WARD+10%/+2!)' : '') +
      (f.counter.rattled ? '  (💧RATTLED+10%/+2!)' : '') +
      (f.counter.overext ? '  (⚡OVEREXT+10%/+2!)' : '') +
      (f.counter.stirred ? '  (👣STIRRED+10%/+2!)' : '') +
      (f.counter.spent ? '  (🪫SPENT+10%/+2!)' : '') +
      (f.counter.shoved ? '  (🫸SHOVED+10%/+2!)' : '') +
      (f.counter.slammed ? '  (🧱SLAM+10%/+2!)' : '') +
      (f.counter.splashed ? '  (💦+10%/+2!)' : '') +
      (f.counter.lone ? '  (🐺LONE+10%/+2!)' : '') +
      (f.counter.cluster ? '  (🍇+10%/+2!)' : '') +
      (f.counter.encircled ? '  (⭕+10%/+2!)' : '') +
      (f.counter.diagonal ? '  (◆+10%/+2!)' : '') +
      (f.counter.crossline ? '  (✚+10%/+2!)' : '') +
      (f.counter.corridor ? '  (↔+10%/+2!)' : '') +
      (f.counter.xcross ? '  (╳+10%/+2!)' : '') +
      (f.counter.knighted ? '  (♞+10/+2)' : '') +
      (f.counter.filePrey ? '  (≣+10%/+2!)' : '') +
      (f.counter.diagFile ? '  (⧉+10%/+2!)' : '') +
      (f.counter.ring ? '  (◎+10/+2)' : '') +
      (f.counter.outerRing ? '  (◉+10/+2)' : '') +
      (f.counter.doubleRing ? '  (◍+10/+2)' : '') +
      (f.counter.fan ? '  (🪭+10/+2)' : '') +
      (f.counter.diagCorridor ? '  (⤢+10/+2)' : '') +
      (f.counter.echelon ? '  (⧗+10/+2)' : '') +
      (f.counter.camel ? '  (🐫+10/+2)' : '') +
      (f.counter.stacked ? ' (🗂+10/+2)' : '') +
      (f.counter.lastLine ? ' (🕯+10/+2)' : '') +
      (f.counter.duskBell ? ' (🔔+10/+2)' : '') +
      (f.counter.corpse ? ' (🪦+10/+2)' : '') +
      (f.counter.graveyard ? ' (⚰+10/+2)' : '') +
      (f.counter.fireside ? ' (🔥+10/+2)' : '') +
      (f.counter.bedside ? ' (🛏+10/+2)' : '') +
      (f.counter.bleedside ? ' (🩸side+10/+2)' : '') +
      (f.counter.watchside ? ' (👁watch+10/+2)' : '') +
      (f.counter.luckside ? ' (🍀luckside+10/+2)' : '') +
      (f.counter.momentside ? ' (💨momentside+10/+2)' : '') +
      (f.counter.shakenside ? ' (😨shakenside+10/+2)' : '') +
      (f.counter.pinnedside ? ' (🎯pinnedside+10/+2)' : '') +
      (f.counter.staggerside ? ' (💫staggerside+10/+2)' : '') +
      (f.counter.sunderside ? ' (🔨sunderside+10/+2)' : '') +
      (f.counter.markside ? ' (🏷markside+10/+2)' : '') +
      (f.counter.freshside ? ' (💢freshside+10/+2)' : '') +
      (f.counter.starside ? ' (🌟starside+10/+2)' : '') +
      (f.counter.guardside ? ' (🛡guardside+10/+2)' : '') +
      (f.counter.tauntside ? ' (📣tauntside+10/+2)' : '') +
      (f.counter.carrierside ? ' (🎒carrierside+10/+2)' : '') +
      (f.counter.rampageside ? ' (👹rampageside+10/+2)' : '') +
      (f.counter.grudgeside ? ' (🧿grudgeside+10/+2)' : '') +
      (f.counter.chargeside ? ' (🏇chargeside+10/+2)' : '') +
      (f.counter.slowside ? ' (🐌slowside+10/+2)' : '') +
      (f.counter.critside ? ' (🎇critside+10/+2)' : '') +
      (f.counter.bloodside ? ' (🗡bloodside+10/+2)' : '') +
      (f.counter.reactedside ? ' (🪤reactedside+10/+2)' : '') +
      (f.counter.whiffedside ? ' (🍃whiffedside+10/+2)' : '') +
      (f.counter.shovedside ? ' (🫸shovedside+10/+2)' : '') +
      (f.counter.slammedside ? ' (🧱slammedside+10/+2)' : '') +
      (f.counter.splashedside ? ' (💦splashedside+10/+2)' : '') +
      (f.counter.rootedside ? ' (🌲rootedside+10/+2)' : '') +
      (f.counter.dodgedside ? ' (🌀dodgedside+10/+2)' : '') +
      (f.counter.skirmishside ? ' (🐰skirmishside+10/+2)' : '') +
      (f.counter.hustledside ? ' (👟hustledside+10/+2)' : '') +
      (f.counter.swappedside ? ' (🔀swappedside+10/+2)' : '') +
      (f.counter.waitedside ? ' (💤waitedside+10/+2)' : '') +
      (f.counter.counteredside ? ' (↩counteredside+10/+2)' : '') +
      (f.counter.tapside ? ' (🥁tapside+10/+2)' : '') +
      (f.counter.mendedside ? ' (🩹mendedside+10/+2)' : '') +
      (f.counter.fedside ? ' (🍽fedside+10/+2)' : '') +
      (f.counter.postslipside ? ' (🚪postslipside+10/+2)' : '') +
      (f.counter.casterside ? ' (🔮casterside+10/+2)' : '') +
      (f.counter.windedside ? ' (🌬windedside+10/+2)' : '') +
      (f.counter.quaffedside ? ' (🧪quaffedside+10/+2)' : '') +
      (f.counter.hilltopside ? ' (⛰hilltopside+10/+2)' : '') +
      (f.counter.bambooside ? ' (🎋bambooside+10/+2)' : '') +
      (f.counter.bridgeside ? ' (🌉bridgeside+10/+2)' : '') +
      (f.counter.shrineside ? ' (⛩shrineside+10/+2)' : '') +
      (f.counter.coolingside ? ' (🧊coolingside+10/+2)' : '') +
      (f.counter.stancecoolingside ? ' (🪫stancecoolingside+10/+2)' : '') +
      (f.counter.wallside ? ' (🏰wallside+10/+2)' : '') +
      (f.counter.rimside ? ' (🧭rimside+10/+2)' : '') +
      (f.counter.alcoveside ? ' (🪺alcoveside+10/+2)' : '') +
      (f.counter.boxedside ? ' (📦boxedside+10/+2)' : '') +
      (f.counter.retracedside ? ' (👣retracedside+10/+2)' : '') +
      (f.counter.gateside ? ' (🏯gateside+10/+2)' : '') +
      (f.counter.corpseside ? ' (🕯corpseside+10/+2)' : '') +
      (f.counter.graveyardside ? ' (⚰graveyardside+10/+2)' : '') +
      (f.counter.encircledside ? ' (⭕encircledside+10/+2)' : '') +
      (f.counter.diagonalside ? ' (◥diagonalside+10/+2)' : '') +
      (f.counter.stackedside ? ' (🗂stackedside+10/+2)' : '') +
      (f.counter.crosslineside ? ' (✚crosslineside+10/+2)' : '') +
      (f.counter.corridorside ? ' (↔corridorside+10/+2)' : '') +
      (f.counter.xcrossside ? ' (╳xcrossside+10/+2)' : '') +
      (f.counter.knightedside ? ' (♞knightedside+10/+2)' : '') +
      (f.counter.fileside ? ' (≣fileside+10/+2)' : '') +
      (f.counter.ringside ? ' (◎ringside+10/+2)' : '') +
      (f.counter.fanside ? ' (🪭fanside+10/+2)' : '') +
      (f.counter.camelside ? ' (🐫camelside+10/+2)' : '') +
      (f.counter.echelonside ? ' (⧗echelonside+10/+2)' : '') +
      (f.counter.diagcorridorside ? ' (⤢diagcorridorside+10/+2)' : '') +
      (f.counter.diagfileside ? ' (⧉diagfileside+10/+2)' : '') +
      (f.counter.outerringside ? ' (◉outerringside+10/+2)' : '') +
      (f.counter.doubleringside ? ' (◍doubleringside+10/+2)' : '') +
      (f.counter.executeside ? ' (⚰executeside+10/+2)' : '') +
      (f.counter.watersideside ? ' (🌊watersideside+10/+2)' : '') +
      (f.counter.stirredside ? ' (👣stirredside+10/+2)' : '') +
      (f.counter.unsteadyside ? ' (🫨unsteadyside+10/+2)' : '') +
      (f.counter.surroundedside ? ' (🌀surroundedside+10/+2)' : '') +
      (f.counter.wingclipside ? ' (🪽wingclipside+10/+2)' : '') +
      (f.counter.corneredside ? ' (🧱corneredside+10/+2)' : '') +
      (f.counter.chainbreakside ? ' (⛓chainbreakside+10/+2)' : '') +
      (f.counter.shieldbreakside ? ' (🛡shieldbreakside+10/+2)' : '') +
      (f.counter.pointblankside ? ' (🎯pointblankside+10/+2)' : '') +
      (f.counter.giantside ? ' (🗿giantside+10/+2)' : '') +
      (f.counter.clusterside ? ' (🧲clusterside+10/+2)' : '') +
      (f.counter.spentside ? ' (🪫spentside+10/+2)' : '') +
      (f.counter.pincerside ? ' (🗜pincerside+10/+2)' : '') +
      (f.counter.desperationside ? ' (🩹desperationside+10/+2)' : '') +
      (f.counter.lastlanternside ? ' (🌆lastlanternside+10/+2)' : '') +
      (f.counter.comboside ? ' (♨comboside+10/+2)' : '') +
      (f.counter.crossfireside ? ' (⌖crossfireside+10/+2)' : '') +
      (f.counter.farshotside ? ' (🔭farshotside+10/+2)' : '') +
      (f.counter.doublingside ? ' (⏩doublingside+10/+2)' : '') +
      (f.counter.watchlineside ? ' (🔦watchlineside+10/+2)' : '') +
      (f.counter.rememberedside ? ' (🪢rememberedside+10/+2)' : '') +
      (f.counter.dreadside ? ' (👹dreadside+10/+2)' : '') +
      (f.counter.backside ? ' (🗡backside+10/+2)' : '') +
      (f.counter.aimlineside ? ' (✛aimlineside+10/+2)' : '') +
      (f.counter.highside ? ' (🏔highside+10/+2)' : '') +
      (f.counter.bambooshadow ? ' (🎋bambooshadow+10/+2)' : '') +
      (f.counter.momentumshadow ? ' (💨momentumshadow+10/+2)' : '') +
      (f.counter.fortuneshadow ? ' (🍀fortuneshadow+10/+2)' : '') +
      (f.counter.tauntshadow ? ' (🗣tauntshadow+10/+2)' : '') +
      (f.counter.chargeshadow ? ' (🐎chargeshadow+10/+2)' : '') +
      (f.counter.bridgeshadow ? ' (🌁bridgeshadow+10/+2)' : '') +
      (f.counter.guardshadow ? ' (🏰guardshadow+10/+2)' : '') +
      (f.counter.wardshadow ? ' (⛨wardshadow+10/+2)' : '') +
      (f.counter.shrineshadow ? ' (🛕shrineshadow+10/+2)' : '') +
      (f.counter.fresh ? ' (💢+10/+2)' : '') +
      (f.counter.rampage ? ' (🗡+10/+2)' : '') +
      (f.counter.swapped ? '  (🔀+10%/+2!)' : '') +
      (f.counter.critter ? '  (🎇CRIT+10%/+2!)' : '') +
      (f.counter.caster ? '  (✦SIG+10%/+2!)' : '') +
      (f.counter.quaffed ? '  (🧪+10%/+2!)' : '') +
      (f.counter.mended ? '  (🩹+10%/+2!)' : '') +
      (f.counter.fed ? '  (🍖+10%/+2!)' : '') +
      (f.counter.reacted ? '  (🪤+10%/+2!)' : '') +
      (f.counter.rooted ? '  (🌳+10%/+2!)' : '') +
      (f.counter.winded ? '  (☀+10%/+2!)' : '') +
      (f.counter.waited ? '  (⏳+10%/+2!)' : '') +
      (f.counter.cooling ? '  (🧊+10%/+2!)' : '') +
      (f.counter.stanceCool ? '  (🌀+10%/+2!)' : '') +
      (f.counter.whiffed ? '  (🎐+10%/+2!)' : '') +
      (f.counter.retraced ? '  (↩+10%/+2!)' : '') +
      (f.counter.cracked ? '  (🔨CRACK+10%/+2!)' : '') +
      (f.counter.pointBlank ? '  (🏹+10%/+2!)' : '') +
      (f.counter.chainbreak ? '  (⛓CHAIN+10%/+2!)' : '') +
      (f.counter.grudgefix ? '  (👁GRUDGEFIX+10%/+2!)' : '') +
      (f.counter.inspired ? '  (🌟INSPIRED+10%/+2!)' : '') +
      (f.counter.snuff ? '  (🌟SNUFF+10%/+2!)' : '') +
      (f.counter.bridge ? '  (🌉BRIDGE+10%/+2!)' : '') +
      (f.counter.blooded ? '  (🩸BLOODED+10%/+2!)' : '') +
      (f.counter.unsteady ? '  (🫨UNSTEADY+10%/+2!)' : '') +
      (f.counter.farshot ? '  (🔭FAR+10%/+2!)' : '') +
      (f.counter.waterside ? '  (🌊WATER+10%/+2!)' : '') +
      (f.counter.flush ? '  (🎋FLUSH+10%/+2!)' : '') +
      (f.counter.hilltop ? '  (⛰CREST+10%/+2!)' : '') +
      (f.counter.wallshadow ? '  (🪨WALL+10%/+2!)' : '') +
      (f.counter.shrinePrey ? '  (⛩PREY+10%/+2!)' : '') +
      (f.counter.edgePrey ? '  (◧EDGE+10%/+2!)' : '') +
      (f.counter.gatePrey ? '  (🚪+10%/+2!)' : '') +
      (f.counter.wingclip ? '  (🪽WINGCLIP+10%/+2!)' : '') +
      (f.counter.bleedingPrey ? ' (🩸+10/+2)' : '') +
      (f.counter.luckbreak ? '  (🍀LUCK+10%/+2!)' : '') +
      (f.counter.momentumBreak ? '  (💨BREAK+10%/+2!)' : '') +
      (f.counter.carrier ? '  (🛟CARRIER+10%/+2!)' : '') +
      (f.counter.guardbreak ? '  (🛡BREAK+10%/+2!)' : '') +
      (f.counter.watchbreak ? '  (◎WATCH+10%/+2!)' : '') +
      (f.counter.weather && (f.counter.weather.hit || f.counter.weather.dmg)
        ? '  (' + f.counter.weather.icon + ' ' +
          (f.counter.weather.hit > 0 ? '+' : '') + f.counter.weather.hit + '%)' : '') +
      (f.double && f.double.side === 'def'
        ? '   ⏩ IT DOUBLES ×2!' : '') +
      (f.riposte
        ? '   ↩ miss: riposte ' + f.riposte.hit + '%/' + f.riposte.dmg : '') +
      (f.double && f.double.side === 'atk'
        ? '   ⏩ then you DOUBLE ×2 ' + f.double.hit + '%/' + f.double.dmg : '');
  } else if (f.riposte) {
    counterColor = '#f0a89a';
    counterText = 'No counter — miss: ↩ riposte ' +
      f.riposte.hit + '%/' + f.riposte.dmg + '!' +
      (f.double && f.double.side === 'atk'
        ? '  ⏩×2 ' + f.double.hit + '%/' + f.double.dmg : '');
  } else {
    counterText = 'No counterattack.' +
      (f.double && f.double.side === 'atk'
        ? '   ⏩ DOUBLES ×2 ' + f.double.hit + '%/' + f.double.dmg : '');
  }
  // Wrap the three forecast lines into the panel:
  // unchanged single lines when they fit, otherwise
  // capped wrapped lines (hit/counter up to two each,
  // crit takes the rest of the five-line budget).
  const maxW = w - 28;
  ctx.font = '14px system-ui';
  const hitLines = wrapTokens(ctx, hitText, maxW, 2);
  ctx.font = '13px system-ui';
  const counterLines = wrapTokens(ctx, counterText, maxW, 2);
  const critLines = wrapTokens(ctx, critText, maxW,
    Math.max(1, 5 - hitLines.length - counterLines.length));
  ctx.textAlign = 'left';
  if (hitLines.length + critLines.length +
      counterLines.length === 3) {
    ctx.font = '14px system-ui'; ctx.fillStyle = '#dfe6ff';
    ctx.fillText(hitLines[0], x + 14, y + 76);
    ctx.font = '13px system-ui';
    ctx.fillText(critLines[0], x + 14, y + 100);
    ctx.fillStyle = counterColor;
    ctx.fillText(counterLines[0], x + 14, y + 124);
  } else {
    let ly = y + 70;
    ctx.font = '13px system-ui'; ctx.fillStyle = '#dfe6ff';
    for (const s of hitLines.concat(critLines)) {
      ctx.fillText(s, x + 14, ly); ly += 16;
    }
    ctx.fillStyle = counterColor;
    for (const s of counterLines) {
      ctx.fillText(s, x + 14, ly); ly += 16;
    }
  }
}

export function drawLog(ctx, run, x, y, w, h) {
  panel(ctx, x, y, w, h, 'CHRONICLE');
  ctx.font = '13px system-ui'; ctx.textAlign = 'left';
  const lines = run.log.slice(-7);
  lines.forEach((s, i) => {
    ctx.fillStyle = i === lines.length - 1 ? '#f6e3b8' : '#93a0c8';
    const text = s.length > 46 ? s.slice(0, 45) + '…' : s;
    ctx.fillText(text, x + 14, y + 44 + i * 19);
  });
}

export { drawBackground, drawUnit };
