// Core tactics engine: grid, movement, combat forecast, enemy AI.
import { COLS, ROWS, TERRAIN, HEROES, GHOSTS, CHAPTERS, difficultyById } from './data.js';

let seed = 20261214;
export function setSeed(s) { seed = s >>> 0; }
export function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
export function ri(a, b) { return a + Math.floor(rnd() * (b - a + 1)); }

export const key = (x, y) => x + ',' + y;
export const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const inBoard = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;

let nextId = 1;
function makeUnit(base, side, x, y, kind) {
  return {
    id: nextId++, kind, side, x, y,
    name: base.name, short: base.short || base.name,
    maxhp: base.hp, hp: base.hp, atk: base.atk, def: base.def, mov: base.mov,
    rng: base.rng.slice(), spd: base.spd, color: base.color, robe: base.robe,
    weapon: base.weapon, hit: base.hit, fly: !!base.fly, boss: !!base.boss, heavy: !!base.heavy,
    ability: base.ability || null, blurb: base.blurb || '',
    ap: 2, shield: 0, burn: 0, bleed: 0, slow: 0, cd: 0, critBonus: 0, level: 1, xp: base.xp || 0,
    overwatch: false, guarding: false, shaken: 0, inspired: 0, charge: 0, suppressed: 0, oppUsed: false, windUsed: false, blooded: false, fortune: false, momentum: false, shoved: false, slammed: false, splashed: false, swapped: false, critter: false, caster: false, quaffed: false, mended: false, fed: false, reacted: false, rooted: false, winded: false, waited: false, whiffed: false, retraced: false, fresh: false, struck: false, doubleTap: false, dodged: false, countered: false, moved: false, hustled: false, skirmished: false, postslip: false, rampage: 0,
    marked: 0, markedBy: null, markerId: 0, poise: 0, staggered: 0, aiming: false,
    taunting: false, tauntCd: 0, warding: false, wardCd: 0, guardCd: 0, grudgeId: 0, comboId: 0, sundered: 0, sunderBy: null,
    carrying: 0, carriedBy: 0,
    alive: true, acted: false, face: side === 'hero' ? 1 : -1, anim: 0, flash: 0,
  };
}

export function newRun(diffId = 'normal') {
  const diff = difficultyById(diffId);
  return {
    chapter: 0, turn: 1, phase: 'hero', potions: diff.potions, gold: 0, kills: 0,
    diff: diff.id,
    heroes: HEROES.map((h, i) => makeUnit(h, 'hero', 0, 0, h.id)),
    foes: [], map: [], log: [], over: null, reinfSpawned: false,
    opening: { hero: true, foe: true },
  };
}

export function loadChapter(run, idx) {
  const ch = CHAPTERS[idx];
  const diff = difficultyById(run.diff);
  run.chapter = idx; run.turn = 1; run.phase = 'hero'; run.over = null;
  run.reinfSpawned = false; // the second host gathers anew each chapter
  run.opening = { hero: true, foe: true }; // dawn breaks fresh
  run.map = ch.map.map(row => row.split(''));
  run.heroes.forEach((h, i) => {
    h.x = ch.heroes[i][0]; h.y = ch.heroes[i][1];
    h.ap = 2; h.shield = 0; h.burn = 0; h.bleed = 0; h.slow = 0; h.cd = 0; h.overwatch = false; h.guarding = false; h.shaken = 0; h.inspired = 0; h.charge = 0; h.suppressed = 0; h.oppUsed = false; h.windUsed = false; h.blooded = false; h.fortune = false; h.momentum = false; h.shoved = false; h.slammed = false; h.splashed = false; h.swapped = false; h.critter = false; h.caster = false; h.quaffed = false; h.mended = false; h.fed = false; h.reacted = false; h.rooted = false; h.winded = false; h.waited = false; h.whiffed = false; h.retraced = false; h.fresh = false; h.struck = false; h.doubleTap = false; h.dodged = false; h.countered = false; h.moved = false; h.hustled = false; h.skirmished = false; h.postslip = false; h.rampage = 0; h.marked = 0; h.markedBy = null; h.markerId = 0; h.poise = 0; h.staggered = 0; h.aiming = false; h.taunting = false; h.tauntCd = 0; h.warding = false; h.wardCd = 0; h.guardCd = 0; h.grudgeId = 0; h.comboId = 0; h.sundered = 0; h.sunderBy = null; h.carrying = 0; h.carriedBy = 0; h.alive = h.hp > 0;
    // rest between chapters mends a difficulty-scaled share of wounds
    if (idx > 0 && h.hp > 0) h.hp += Math.ceil((h.maxhp - h.hp) * diff.mend);
    if (h.hp <= 0) h.hp = Math.ceil(h.maxhp * diff.rise), h.alive = true; // fallen wardens rise
  });
  run.foes = ch.foes.map(([kind, x, y]) => {
    const u = makeUnit(GHOSTS[kind], 'foe', x, y, kind);
    const scale = idx; // gentle chapter scaling
    u.maxhp = Math.max(6, Math.round((u.maxhp + scale * 2) * diff.foeHp));
    u.hp = u.maxhp;
    u.atk = Math.max(3, u.atk + diff.foeAtk);
    return u;
  });
  run.log = [ch.title, ch.objective];
  return ch;
}

export function tileAt(run, x, y) {
  // a carried warden stands off the board (-9,-9):
  // her card still renders, on plain paper grass
  return inBoard(x, y) ? TERRAIN[run.map[y][x]] : TERRAIN['.'];
}
export function unitAt(run, x, y) {
  return run.heroes.concat(run.foes)
    .find(u => u.alive && !u.carriedBy && u.x === x && u.y === y) || null;
}
// A carried warden is off the board: not living for
// targeting, threat, bonds or phase flow until set down.
export function living(run, side) {
  return (side === 'hero' ? run.heroes : run.foes)
    .filter(u => u.alive && !u.carriedBy);
}

// Zone of control: a tile beside a living enemy. Ground units that
// step into it must stop there (no passing through a ghost's guard);
// flying units ignore it, and starting inside it you may still leave.
// Pure function of run state; movement, AI, threat and tests share it.
export function inZoc(run, unit, x, y) {
  if (unit.fly) return false;
  return living(run, unit.side === 'hero' ? 'foe' : 'hero')
    .some(u => Math.abs(u.x - x) + Math.abs(u.y - y) === 1);
}

// Dijkstra movement range; allies passable, enemies block, fly ignores
// terrain cost. Entering an enemy zone of control ends the move.
export function moveRange(run, unit) {
  const budget = Math.max(1, unit.mov - (unit.slow > 0 ? 1 : 0) -
    (unit.suppressed > 0 ? 1 : 0) - (unit.staggered > 0 ? 1 : 0) -
    (unit.carrying ? 1 : 0)); // pinned/staggered/carrying: tiles less
  const best = new Map([[key(unit.x, unit.y), 0]]);
  const prev = new Map();
  const queue = [[unit.x, unit.y, 0]];
  while (queue.length) {
    queue.sort((a, b) => a[2] - b[2]);
    const [x, y, c] = queue.shift();
    if (c > best.get(key(x, y))) continue;
    // pinned by a guard: a ZOC tile (other than the start) is terminal
    if ((x !== unit.x || y !== unit.y) && inZoc(run, unit, x, y)) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!inBoard(nx, ny)) continue;
      const t = tileAt(run, nx, ny);
      let cost = unit.fly ? 1 : t.cost;
      if (cost >= 99) continue;
      const occ = unitAt(run, nx, ny);
      if (occ && occ.side !== unit.side) continue;
      const nc = c + cost;
      if (nc > budget) continue;
      if (nc < (best.get(key(nx, ny)) ?? 1e9)) {
        best.set(key(nx, ny), nc); prev.set(key(nx, ny), key(x, y));
        queue.push([nx, ny, nc]);
      }
    }
  }
  // cannot stop on an occupied tile
  for (const k of [...best.keys()]) {
    const [x, y] = k.split(',').map(Number);
    const occ = unitAt(run, x, y);
    if (occ && occ !== unit) best.delete(k);
  }
  return { tiles: best, prev };
}

export function pathTo(range, unit, x, y) {
  const path = [];
  let k = key(x, y);
  while (k && k !== key(unit.x, unit.y)) {
    const [px, py] = k.split(',').map(Number);
    path.unshift([px, py]);
    k = range.prev.get(k);
  }
  return path;
}

// Line of sight: a shot travels tile-centre to tile-centre and a
// stone wall on any crossed tile stops it. Adjacent shots always
// clear; bamboo only grants cover, it never blocks. Grid traversal
// (Amanatides–Woo) visits every tile the line truly enters, so the
// answer is exact, not sampled. Pure function of run state; attack
// range, forecast counter, threat map, overwatch, AI and tests
// all share it — nobody shoots through a wall.
export function losClear(run, x0, y0, x1, y1) {
  if (Math.abs(x1 - x0) + Math.abs(y1 - y0) <= 1) return true;
  const dx = x1 - x0, dy = y1 - y0;
  const stepX = Math.sign(dx), stepY = Math.sign(dy);
  const tDeltaX = dx ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy ? Math.abs(1 / dy) : Infinity;
  let tMaxX = dx ? tDeltaX / 2 : Infinity;
  let tMaxY = dy ? tDeltaY / 2 : Infinity;
  let x = x0, y = y0;
  while (x !== x1 || y !== y1) {
    if (tMaxX < tMaxY) { x += stepX; tMaxX += tDeltaX; }
    else if (tMaxY < tMaxX) { y += stepY; tMaxY += tDeltaY; }
    else { x += stepX; y += stepY; tMaxX += tDeltaX; tMaxY += tDeltaY; }
    if (x === x1 && y === y1) break;
    if (tileAt(run, x, y).blocks) return false;
  }
  return true;
}

export function attackTiles(run, unit, fromX = unit.x, fromY = unit.y) {
  const out = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const d = Math.abs(x - fromX) + Math.abs(y - fromY);
    if (d >= unit.rng[0] && d <= unit.rng[1] && !tileAt(run, x, y).blocks &&
        losClear(run, fromX, fromY, x, y)) out.push([x, y]);
  }
  return out;
}

// Range tiles a wall shadows: in range on paper, unreachable by
// any shot. Rendered with a ✕ so the wall's shadow reads honestly.
export function blockedTiles(run, unit, fromX = unit.x, fromY = unit.y) {
  const out = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const d = Math.abs(x - fromX) + Math.abs(y - fromY);
    if (d >= unit.rng[0] && d <= unit.rng[1] && !tileAt(run, x, y).blocks &&
        !losClear(run, fromX, fromY, x, y)) out.push([x, y]);
  }
  return out;
}

export function canHit(run, unit, target) {
  const d = dist(unit, target);
  return d >= unit.rng[0] && d <= unit.rng[1] &&
    losClear(run, unit.x, unit.y, target.x, target.y);
}

// Facing: every unit watches one way (face = -1 left, +1 right),
  // set by its last move or strike. A strike landing from the side
  // the target is NOT watching is a backstab: +10% hit, +3 damage.
  // Pure function of positions + facing; forecast, resolution, AI
  // scoring and tests share it. Same-column strikes are side hits,
  // never backstabs. Counterattacks never backstab: the attacker
  // turns to face its target as it strikes, so preview stays honest.
export function isBackstab(attacker, target) {
  return attacker.x !== target.x &&
    Math.sign(target.x - attacker.x) === target.face;
}

function flanked(run, attacker, target) {
  // id, not identity: AI plans with a ghost copy of the striker,
  // and the original must never flank for its own copy
  return living(run, attacker.side).some(u =>
    u.id !== attacker.id && dist(u, target) === 1);
}

// Bond: a living ally standing beside the striker steadies the
// blow — +10% hit, no extra damage. Flanking crowds the target;
// bonding guards the attacker, so formation is a real choice:
// spread to flank, or shoulder-to-shoulder to never miss.
// Counterattacks bond the same way. Pure function of run state;
// forecast, resolution, AI scoring and tests share it.
export function bonded(run, attacker) {
  return living(run, attacker.side).some(u =>
    u.id !== attacker.id && dist(u, attacker) === 1);
}

// Shove: a melee strike that lands drives the target one tile
// straight away from the striker. Open ground: it staggers back
// (and may lose its counterattack). A wall, a body or the board
// edge behind it: SLAM, +3 damage. Black water behind it: SPLASH,
// +6 damage and it claws back to its tile. Flying moths drift over
// the blow; heavy brutes and the Keeper are anchored and never
// move. Ranged strikes, overwatch snap-shots and counterattacks
// never shove. Pure function of run state; forecast, resolution,
// AI scoring and tests share it.
export function pushOutcome(run, attacker, target, opts = {}) {
  if (opts.overwatch || opts.noPush) return null;
  if (dist(attacker, target) !== 1) return null;
  if (target.fly || target.heavy || target.boss) return null;
  const dx = Math.sign(target.x - attacker.x);
  const dy = Math.sign(target.y - attacker.y);
  const nx = target.x + dx, ny = target.y + dy;
  if (!inBoard(nx, ny)) return { kind: 'slam', extra: 3 };
  const t = tileAt(run, nx, ny);
  if (t.blocks || unitAt(run, nx, ny)) return { kind: 'slam', extra: 3 };
  if (run.map[ny][nx] === 'W') return { kind: 'splash', extra: 6 };
  return { kind: 'push', extra: 0, to: [nx, ny] };
}

// Charge: a unit that truly moved 3+ tiles in its latest move
// carries momentum into a melee strike: +10% hit, +3 damage.
// Only real movement writes charge (player move, foe move, AI
// path length); standing, teleporting into a pose, counterattacks
// and overwatch snap-shots never charge. Striking spends it, and
// it lapses when the unit's next phase begins. Pure read here;
// forecast, resolution, AI scoring and tests share it.
export function charging(attacker, target, opts = {}) {
  return !opts.overwatch && !opts.noPush && !opts.opportunity &&
    (attacker.charge || 0) >= 3 && dist(attacker, target) === 1;
}

// Mark: a landed strike (never a counterattack) paints the target
// for the striker's side until that side's next phase ends. Every
// OTHER unit of the marking side strikes the painted target at
// +10% hit and +2 damage, counterattacks included; the marker
// itself gains nothing, so focus fire is a team play, not a solo
// buff. Re-hitting an already painted target never transfers the
// mark. Pure function of run state; forecast, resolution, AI
// scoring and tests share it. Mending Verse cleanses it.
export function markedFor(attacker, target) {
  return target.marked > 0 && target.markedBy === attacker.side &&
    target.markerId !== attacker.id;
}

// Dual strike: an ally standing beside the striker who can also
// reach the target follows up with a strike of its own after the
// main blow, hit or miss, as long as the target still stands.
// The strongest such ally answers; counterattacks, overwatch
// snap-shots and piercing ability shots never call a partner.
// opts.at overrides the target tile (a shove may carry the
// target out of the partner's reach — the forecast checks the
// landing tile, so the promise stays honest). Pure function of
// run state; forecast, resolution, AI scoring and tests share it.
export function followUpFor(run, attacker, target, opts = {}) {
  if (opts.noPush || opts.overwatch || opts.pierce) return null;
  const tx = opts.at ? opts.at[0] : target.x;
  const ty = opts.at ? opts.at[1] : target.y;
  const partners = living(run, attacker.side).filter(u =>
    u.id !== attacker.id && dist(u, attacker) === 1 &&
    Math.abs(u.x - tx) + Math.abs(u.y - ty) >= u.rng[0] &&
    Math.abs(u.x - tx) + Math.abs(u.y - ty) <= u.rng[1] &&
    losClear(run, u.x, u.y, tx, ty));
  partners.sort((a, b) => b.atk - a.atk || b.hp - a.hp);
  return partners[0] || null;
}

// Single source of truth for preview AND resolution.
// Weapon triangle: Blade (sword, claw) cuts Talisman (staff,
// club), Talisman wards Bow, Bow outranges Blade. Advantage is
// +10% hit and +2 damage, disadvantage the mirror; same family
// is neutral. Pure function of the two weapons; forecast,
// counterattack, resolution and ghost AI all read this one edge,
// so matchups are a real decision on both sides.
const WEAPON_FAMILY = {
  sword: 'blade', claw: 'blade',
  bow: 'bow',
  staff: 'talisman', club: 'talisman',
};
const BEATS = { blade: 'talisman', talisman: 'bow', bow: 'blade' };
export function weaponFamily(unit) {
  return WEAPON_FAMILY[unit.weapon] || null;
}
export function weaponEdge(attacker, target) {
  const a = weaponFamily(attacker), b = weaponFamily(target);
  if (!a || !b || a === b) return 0;
  return BEATS[a] === b ? 1 : -1;
}

export function doubling(attacker, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce || opts.noDouble)
    return null;
  const diff = attacker.spd - target.spd;
  if (diff >= 4) return 'atk';
  if (diff <= -4) return 'def';
  return null;
}

// Desperation: a unit at or below 30% HP fights with its back
// to the wall — +15% hit, +2 damage, +10% crit on strikes and
// counterattacks alike. Pure read of current HP; forecast,
// resolution and ghost AI share it, so a wounded ghost is
// honestly more dangerous and finishing it matters. Healing
// above the line honestly calms the fury.
export function desperate(u) {
  return u.alive && u.hp > 0 && u.hp * 10 <= u.maxhp * 3;
}

// Vantage: a defender at or below half HP, if it can reach the
// attacker, counterattacks BEFORE the main blow lands — and a
// killing vantage blow cancels the attack outright. Only main
// strikes offer it: counterattacks, dual follow-ups, doubling
// blows, overwatch, opportunity blows and Piercing Crane never
// do, so reaction fire stays safe and finishing a wounded foe
// from outside its reach stays safe. Pure read of HP and reach;
// forecast, resolution and ghost AI share it, so a half-dead
// ghost honestly strikes first and the forecast names it.
export function vantage(run, attacker, target, opts = {}) {
  if (opts.noPush || opts.noCounter || opts.overwatch ||
      opts.opportunity || opts.pierce) return false;
  return target.alive && target.hp > 0 &&
    target.hp * 2 <= target.maxhp &&
    canHit(run, target, attacker);
}

// Second wind: a killing main strike refunds 1 AP, once per
// unit per phase — but only when the striker has already spent
// down to 1 AP, so the refresh is earned by acting first and
// finishing second, never by opening at full strength.
// Counterattacks, doubling blows, dual follow-ups, overwatch
// snap-shots, opportunity blows and Piercing Crane never
// refresh. Forecast names the promise before the blow;
// resolution grants it on any true kill, crit or slam alike,
// and ghost AI prices a lethal refresh through the same field.
export function secondWind(attacker, opts = {}) {
  return !opts.noPush && !opts.opportunity && !opts.overwatch &&
    !opts.pierce && !attacker.windUsed && attacker.ap <= 1;
}

// Stagger: landed main strikes build poise damage on the
// survivor (forecast damage + slam/splash extra). At the
// threshold (12, Keeper 24) the unit staggers: poise resets,
// and its next phase starts at 1 AP with -20% hit and -1
// movement, counterattack included. Counterattacks, dual
// follow-ups, doubling blows, overwatch and opportunity
// blows never build poise. Forecast names the build and the
// break before you commit; ghost AI prices breaking a
// warden through the same forecast. Mending Verse steadies.
export function poiseCap(u) { return u.boss ? 24 : 12; }
export function poiseGain(opts, dmg, push) {
  if (opts.noPush || opts.opportunity || opts.overwatch) return 0;
  return dmg + (push ? push.extra : 0);
}

// Weather: the tower sky turns with the round — Clear, Rain,
// Fog, Ember Wind, then clear again. Only ranged strikes feel
// it (distance 2+): rain soaks bowstrings (-15% hit) and
// douses burn at phase start; fog swallows long shots (-10%
// at distance 2, -25% at 3+); an ember wind carries shots
// (+10% hit, +1 damage). Melee never cares. The cycle is a
// pure read of the turn, so forecast, counterattack,
// resolution, ghost AI and tests all price the same sky, and
// the top bar names this round's weather and the next —
// shoot now, close in, or wait for the wind is a real choice.
export const WEATHERS = [
  { id: 'clear', name: 'Clear', icon: '☀' },
  { id: 'rain', name: 'Rain', icon: '🌧' },
  { id: 'fog', name: 'Fog', icon: '🌫' },
  { id: 'wind', name: 'Ember Wind', icon: '🌬' },
];
export function weatherFor(run) {
  return WEATHERS[((run.turn - 1) % 4 + 4) % 4];
}
export function nextWeather(run) {
  return WEATHERS[((run.turn) % 4 + 4) % 4];
}
export function weatherMod(run, attacker, target) {
  const w = weatherFor(run);
  const d = dist(attacker, target);
  let hit = 0, dmg = 0;
  if (d >= 2) {
    if (w.id === 'rain') hit = -15;
    else if (w.id === 'fog') hit = d >= 3 ? -25 : -10;
    else if (w.id === 'wind') { hit = 10; dmg = 1; }
  }
  return { ...w, hit, dmg };
}

// Aim: a unit that spent 1 AP taking aim strikes at +20%
// hit and +20% crit with its next MAIN strike — hit or miss,
// the aim is spent. Moving, swapping or taking a landed hit
// breaks concentration (a vantage counter can spoil the shot
// before it leaves); counterattacks, dual follow-ups,
// doubling blows, overwatch, opportunity blows and Piercing
// Crane neither gain nor spend it. Pure read of the flag, so
// forecast, resolution, ghost AI and tests share it — and a
// ghost facing a poor shot takes aim instead, telegraphing
// the danger: break its concentration or leave its lane.
export function aimed(attacker, opts = {}) {
  return !!attacker.aiming && !opts.noPush && !opts.overwatch &&
    !opts.opportunity && !opts.pierce;
}

// Taunt: a unit that spent 1 AP shouting (📣) draws the eye —
// enemies within 3 tiles who strike somebody ELSE suffer -15%
// hit, distracted by the challenge; striking the taunter
// itself is never penalised, so the tank honestly eats the
// blows meant for fragile allies. Reaction strikes
// (counterattacks, dual follow-ups, doubling blows, overwatch,
// opportunity blows, Piercing Crane) are reflexes and never
// distracted. The taunt lapses when the taunter's side next
// begins a phase. Pure read of run state, so forecast,
// resolution, ghost AI (which is drawn to the taunter) and
// tests share it.
export function tauntedBy(run, attacker, target, opts = {}) {
  if (opts.noPush || opts.overwatch || opts.opportunity || opts.pierce)
    return null;
  const foes = living(run, attacker.side === 'hero' ? 'foe' : 'hero');
  return foes.find(u => u.taunting && u.id !== target.id &&
    Math.abs(u.x - attacker.x) + Math.abs(u.y - attacker.y) <= 3) || null;
}

// Bodyguard (⛨ Ward, 1 AP): a unit standing ward beside an
// ally shoulders half of every MAIN strike aimed at that ally
// (the ally takes the ceiling half, the bodyguard the floor
// half, crits split the same way) — so a fragile warden
// honestly survives a blow that would have felled it, at the
// price of the protector's own blood. Reaction strikes
// (counterattacks, dual follow-ups, doubling blows, overwatch,
// opportunity blows, Piercing Crane) slip past the ward, the
// bodyguard never wards itself, and the strongest adjacent
// warding ally answers. The stance lapses when its side next
// begins a phase; moving or swapping breaks it. Pure read of
// run state, so forecast, resolution, ghost AI (which prices
// the shared damage and the stolen kill) and tests share it —
// heavy ghosts ward their wounded pack on a cooldown too.
export function bodyguardFor(run, target, opts = {}) {
  if (opts.noPush || opts.overwatch || opts.opportunity || opts.pierce)
    return null;
  const allies = living(run, target.side)
    .filter(u => u.id !== target.id && u.warding && dist(u, target) === 1)
    .sort((a, b) => b.hp - a.hp);
  return allies[0] || null;
}

// Crossfire (⌖): a ranged ally covering the target from a
// distance steadies the blow — +10% hit, no extra damage, the
// strongest covering ally named. Formation is a three-way
// choice now: beside the striker is Bond, beside the target
// is Flank, and spread out with a shooter covering the prey
// is Crossfire; the covering ally must stand apart from both
// (adjacent to either is the other two systems, never this
// one), must truly reach the target (range + line of sight),
// and must cover from distance 2+ — a melee ally looming
// nearby is not a firing lane. Counterattacks crossfire the
// same way; reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity blows, Piercing Crane) are
// reflexes and never do. Pure read of run state, so forecast,
// resolution, ghost AI (which prices its own covering bone
// archers through the same forecast) and tests share it.
export function crossfireFor(run, attacker, target, opts = {}) {
  if (opts.noPush || opts.overwatch || opts.opportunity || opts.pierce)
    return null;
  const allies = living(run, attacker.side).filter(u =>
    u.id !== attacker.id && u.rng[1] >= 2 &&
    dist(u, attacker) > 1 && dist(u, target) >= 2 &&
    canHit(run, u, target));
  allies.sort((a, b) => b.atk - a.atk || b.hp - a.hp);
  return allies[0] || null;
}

// Ambush (🌿): a strike launched from a bamboo grove bursts
// out of the leaves — +15% hit and +2 damage. The grove was
// already the best defensive tile (25% cover); now it is an
// offensive one too, so holding the bamboo is a real choice
// and a ghost lurking in it is honestly dangerous. Main
// strikes and counterattacks (vantage included, read through
// forecastCounter and settled with opts.counter) ambush;
// reaction strikes — dual follow-ups, doubling blows,
// overwatch snap-shots, opportunity blows, Piercing Crane —
// are reflexes and never do. Pure read of the attacker's
// tile, so forecast, resolution, ghost AI (which prices a
// bamboo destination through the same forecast) and tests
// share it.
export function ambushFrom(run, attacker, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return run.map[attacker.y][attacker.x] === 'F';
}

// Pincer (🦀): a melee striker whose living ally stands on
// the exact opposite tile of the target clamps it between two
// blows — +10% hit and +3 damage beyond the flank that ally
// already grants. Formation is a four-way choice now: beside
// the striker is Bond, beside the target is Flank, spread out
// covering is Crossfire, and directly across the prey is the
// Pincer — the hardest geometry to hold, and the hardest hit.
// A side ally flanks but never pincers; a ranged striker never
// pincers (no clamp from three tiles away). Main strikes and
// counterattacks (vantage included, read through
// forecastCounter and settled with opts.counter) pincer;
// reaction strikes — dual follow-ups, doubling blows,
// overwatch snap-shots, opportunity blows, Piercing Crane —
// are reflexes and never do. Pure read of positions, so
// forecast, resolution, ghost AI (which prices an opposite-
// side destination through the same forecast) and tests share
// it. id, not identity: AI plans with a ghost copy.
export function pincerFor(run, attacker, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return null;
  if (opts.noPush && !opts.counter) return null;
  if (dist(attacker, target) !== 1) return null;
  if (attacker.rng[0] > 1) return null; // no clamp from a bow
  const ox = 2 * target.x - attacker.x;
  const oy = 2 * target.y - attacker.y;
  return living(run, attacker.side).find(u =>
    u.id !== attacker.id && u.x === ox && u.y === oy) || null;
}

// Riposte (↩): a main strike that MISSES leaves the striker
// overextended — a defender who can reach it answers with a
// riposte at +15% hit and +2 damage instead of a plain
// counter. Low-hit gambles are priced honestly: the forecast
// names the riposte before you swing, and a shove that would
// carry the target out of counter range does not save a
// missed swing (no shove lands on a miss, so the defender
// still stands in reach). A vantage defender already struck
// first and never ripostes; reaction strikes — counters,
// dual follow-ups, doubling blows, overwatch, opportunity,
// Piercing Crane — never invite one. Pure gate, so forecast,
// resolution, ghost AI (which prices the miss chance) and
// tests share it.
export function riposteGate(run, attacker, target, opts = {}) {
  if (opts.noPush || opts.overwatch || opts.opportunity ||
      opts.pierce || opts.noCounter) return false;
  if (!target.alive) return false;
  if (vantage(run, attacker, target, opts)) return false;
  return canHit(run, target, attacker);
}

// Overflow (💥): a main strike that kills with damage to
// spare splashes half the excess (capped at 8) onto every
// enemy standing beside the fallen target — shield absorbs
// it, a ward never splits it, and it can fell the neighbours
// too. The excess is read honestly: slam/splash extra only
// counts when the main blow alone does not already kill
// (a corpse is never shoved). Reaction strikes — counters,
// dual follow-ups, doubling blows, overwatch, opportunity,
// Piercing Crane — never overflow, so finishing a weak foe
// beside its pack is a positioning decision: the forecast
// names the splash and how many it would fell, and ghost
// AI prices its own through the same forecast. Pure read
// of run state; forecast, resolution, AI and tests share it.
export function overflowFor(run, attacker, target, opts = {}, dmg = 0, push = null) {
  if (opts.noPush || opts.overwatch || opts.opportunity ||
      opts.pierce || opts.noCounter) return null;
  if (!target.alive) return null;
  const pool = target.hp + target.shield;
  const dealt = dmg >= pool ? dmg : dmg + (push ? push.extra : 0);
  const excess = dealt - pool;
  if (excess < 2) return null;
  const units = living(run, target.side)
    .filter(u => u.id !== target.id && dist(u, target) === 1);
  if (!units.length) return null;
  const splash = Math.min(8, Math.floor(excess / 2));
  return { dmg: splash, units,
    lethal: units.filter(u => splash >= u.hp + u.shield).length };
}

// Drain (🩸): a landed melee main strike feeds the striker
// a third of the HP the target actually loses (shield soak
// and killing overkill never count, the ward's share is not
// the target's blood, slam/splash extra is not drunk), capped
// by the striker's missing HP — a full striker is promised
// nothing. Healing out of desperation calms the fury, so a
// wounded striker chooses between feeding and fighting
// cornered. Reaction strikes — counters, dual follow-ups,
// doubling blows, overwatch, opportunity, Piercing Crane —
// and ranged strikes never drain. Pure read of run state;
// forecast, resolution, AI and tests share it.
export function drainFor(run, attacker, target, opts = {}, dmg = 0) {
  if (opts.noPush || opts.overwatch || opts.opportunity ||
      opts.pierce || opts.noCounter) return 0;
  if (!attacker.alive || !target.alive) return 0;
  if (dist(attacker, target) !== 1) return 0; // melee only
  const hpLoss = Math.min(target.hp, Math.max(0, dmg - target.shield));
  return Math.min(attacker.maxhp - attacker.hp,
    Math.floor(hpLoss / 3));
}

// Thorns (🌵): a landed melee main strike that leaves the
// defender standing pricks the striker for 3 (shield absorbs
// it, and it can fell a wounded striker). A killing blow
// pricks nobody — finish it clean, shoot it from range, or
// pay the thorns. Reaction strikes — counters, dual
// follow-ups, doubling blows, overwatch, opportunity,
// Piercing Crane — and ranged strikes never prick, so the
// price is read before committing. Pure read of run state;
// forecast, resolution, AI and tests share it.
export function thornsFor(run, attacker, target, opts = {},
    dmg = 0, push = null) {
  if (opts.noPush || opts.overwatch || opts.opportunity ||
      opts.pierce || opts.noCounter) return 0;
  if (!attacker.alive || !target.alive) return 0;
  if (dist(attacker, target) !== 1) return 0; // melee only
  const dealt = dmg + (push ? push.extra : 0);
  if (dealt >= target.hp + target.shield) return 0; // clean kill
  return 3;
}

// Grudge (👁): a survivor of a landed MAIN strike remembers
// exactly who hurt it. Its next main strike against that one
// unit answers at +15% hit and +2 damage, spent hit or miss —
// so poking a ghost you cannot finish arms its revenge, and
// the forecast names both the bonus and the remembering.
// Only the latest wound is remembered (a new landed main
// strike overwrites it); counterattacks, dual follow-ups,
// doubling blows, overwatch, opportunity blows and Piercing
// Crane neither gain, spend nor set a grudge, so reaction
// fire never starts a feud. Pure read of run state; forecast,
// resolution, ghost AI (which hunts its own grudges and
// prices arming yours) and tests share it.
export function grudgeFor(attacker, target, opts = {}) {
  if (opts.noPush || opts.overwatch || opts.opportunity ||
      opts.pierce || opts.noCounter) return false;
  return !!attacker.alive && !!target.alive &&
    attacker.grudgeId > 0 && attacker.grudgeId === target.id;
}

// Combo (♨): a landed MAIN strike that leaves the target
// standing locks the striker onto that one foe — its next
// main strike against the same unit presses at +10% hit and
// +2 damage, and landing again keeps the chain alive. Mark
// is the team's focus fire (the marker gains nothing); combo
// is personal: keep hitting the same ghost, or lose the
// thread. Any main-strike miss breaks the chain, landing on
// a different foe switches it, and a killing blow ends it
// (no chain onto a corpse). Counterattacks, dual follow-ups,
// doubling blows, overwatch, opportunity blows and Piercing
// Crane neither gain, spend, break nor set a combo, so
// reaction fire never starts or saves a chain. Pure read of
// run state; forecast, resolution, ghost AI (which presses
// its own chains and prices building one) and tests share it.
export function comboFor(attacker, target, opts = {}) {
  if (opts.noPush || opts.overwatch || opts.opportunity ||
      opts.pierce || opts.noCounter) return false;
  return !!attacker.alive && !!target.alive &&
    attacker.comboId > 0 && attacker.comboId === target.id;
}
// Sunder (🔨): a landed MAIN strike that leaves an armoured
// target (DEF 2+) standing cracks its armour — DEF -2 (floor
// 0) until the sundering side's phases pass, so every later
// blow bites deeper: the whole team's main strikes, reaction
// strikes and counterattacks alike, because broken armour is
// broken for everyone. Mark paints for the team and combo is
// personal; sunder is the order of blows against heavy
// ghosts — crack the brute or the Keeper first, then pour
// the team in, or waste full-price blows on plate. Light
// targets (DEF 0-1) have no armour worth cracking, a killing
// blow cracks nobody, re-landing refreshes without stacking,
// and reaction strikes benefit but never set or refresh it.
// Mending Verse re-forges it. Pure read of run state;
// forecast, resolution, ghost AI and tests share it.
export function sunderFor(target, opts = {}) {
  if (opts.pierce) return 0; // piercing already ignores armour
  return target.alive && target.sundered > 0
    ? Math.min(2, target.def) : 0;
}

// Cornered (🧱): a ground defender with at least two of its
// four sides walled off — stone wall, black water or the
// board edge — has nowhere to give ground, so main strikes
// and counterattacks against it land at +10% hit and
// +2 damage. Shoving a ghost into a corner (or against the
// water) now sets up the next blow, and ending your own
// move in a corner is honestly dangerous. Flying moths
// drift over walls and water and are never cornered;
// reaction strikes — dual follow-ups, doubling blows,
// overwatch snap-shots, opportunity blows, Piercing Crane —
// are reflexes and never corner. Pure read of the map, so
// forecast, resolution, ghost AI (which prices a cornered
// warden, and the sharper counter a corner destination
// invites, through the same forecast) and tests share it.
export function corneredFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.fly) return false;
  let blocked = 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = target.x + dx, ny = target.y + dy;
    if (!inBoard(nx, ny) || tileAt(run, nx, ny).cost >= 99) blocked++;
  }
  return blocked >= 2;
}
// Execute (⚰): a defender at or below a quarter of its
// health pool (HP + shield) is finished, not fought — main
// strikes and counterattacks against it land at +10% hit
// and +3 damage. Desperation makes a wounded unit more
// dangerous; execute is the answer that ends it before the
// fury matters, so healing, shielding (Shield of Dawn
// honestly lifts a warden out of the execute line),
// guarding, warding or swapping a quarter-health ally out
// of reach are real decisions. Reaction strikes — dual
// follow-ups, doubling blows, overwatch snap-shots,
// opportunity blows, Piercing Crane — are reflexes and
// never execute. Pure read of the defender's pool, so
// forecast, resolution, ghost AI (which hunts a
// quarter-health warden through the same forecast) and
// tests share it.
export function executeFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive &&
    (target.hp + target.shield) * 4 <= target.maxhp;
}
// High Ground (⛰): striking downhill from a lantern hill
// at a foe below is +10% hit and +2 damage, main strikes
// and counterattacks alike; striking uphill answers at
// -10% hit, counterattacks included. Bamboo ambush made
// the grove an offensive tile; the hill was only a
// steadier perch (+10% hit, no damage, and counters
// ignored the slope entirely) — now holding the hill
// against a ghost below, or flushing a ghost off it
// before it strikes down at you, is a real choice.
// Hill against hill is level ground and gains nothing,
// and reaction strikes — dual follow-ups, doubling
// blows, overwatch snap-shots, opportunity blows,
// Piercing Crane — are reflexes and never take the
// slope. Pure read of the two tiles, so forecast,
// resolution, ghost AI (which prices a hill destination
// and the sharper counter it invites through the same
// forecast) and tests share it.
export function highGroundFor(run, attacker, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!attacker.alive || !target.alive) return false;
  return !!tileAt(run, attacker.x, attacker.y).high &&
    !tileAt(run, target.x, target.y).high;
}
// Surrounded (🌀): a striker with two or more living
// enemies pressed against it fights like a cornered
// lantern — main strikes and counterattacks at +15% hit
// and +2 damage. Flank and pincer reward the pack that
// surrounds a foe; surrounded is the pack's price, so
// piling a second body against a ghost (or ending your
// own move between two ghosts) is a real decision, and
// shoving one presser away honestly breaks the fury.
// One adjacent enemy is just a duel and gains nothing,
// dead pressers press nobody, and reaction strikes —
// dual follow-ups, doubling blows, overwatch snap-shots,
// opportunity blows, Piercing Crane — are reflexes and
// never whirl. Pure count of adjacent living enemies
// (by id, so an AI ghost-copy never surrounds itself),
// so forecast, resolution, ghost AI (which prices a
// surrounded warden's sharper counter, and its own
// surrounded fury, through the same forecast) and tests
// share it.
export function surroundedFor(run, attacker, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!attacker.alive) return false;
  const foes = attacker.side === 'hero' ? run.foes : run.heroes;
  // a carried passenger rides off the board: her coords
  // follow the carrier but she presses nobody
  return foes.filter(u => u.alive && !u.carriedBy &&
    u.id !== attacker.id && dist(u, attacker) === 1).length >= 2;
}
// Giant-slayer (🐉): a giant frame — a heavy or boss
// unit with 30+ max HP (the Gate Brute, the Keeper) —
// is a big target: a striker who is not itself a giant
// lands main strikes and counterattacks against it at
// +10% hit and +3 damage. Heavy ghosts were only
// anchored and deep-pooled before; now felling the
// brute first with the small wardens, instead of
// trading blow for blow, is a real decision, and the
// Keeper fight rewards every warden's aim. A giant
// striking a giant gains nothing, a merely anchored
// small unit is no giant, dead giants hunt nobody,
// and reaction strikes — dual follow-ups, doubling
// blows, overwatch snap-shots, opportunity blows,
// Piercing Crane — are reflexes and never slay. Pure
// read of the two frames, so forecast, resolution,
// ghost AI (which prices the sharper counter a brute
// invites through the same forecast) and tests share it.
export function giantFrame(u) {
  return !!u.alive && !!(u.heavy || u.boss) && u.maxhp >= 30;
}
export function giantFor(attacker, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!attacker.alive) return false;
  return giantFrame(target) && !giantFrame(attacker);
}
// Kindle (🪔): a burning defender is a lit target —
// main strikes and counterattacks against it land at
// +10% hit and +2 damage. Ember Nova was only damage
// over time before; now the widow lights the pack and
// the team pours in before rain or Mending Verse douses
// it, so nova-then-focus is a real order of blows. An
// unburnt or dead target kindles nobody, reaction
// strikes — dual follow-ups, doubling blows, overwatch,
// opportunity blows, Piercing Crane — never kindle,
// and ghost AI prices a burning warden (and the sharper
// counter a burning ghost invites) through the same
// forecast. Pure read of the burn counter, so forecast,
// resolution, AI and tests share it.
export function kindleFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && target.burn > 0;
}
// Shrine Blessing (⛩): a strike launched from a wayside
// shrine is blessed — main strikes and counterattacks
// land at +10% hit and +2 damage. The shrine was only
// mending before (heal, cover, a point of defence); now
// holding it is an offensive choice too, and a ghost
// squatting on it is honestly dangerous — race it,
// shove the squatter off, or guard. Bamboo ambush made
// the grove an offensive tile and high ground made the
// hill hit harder; the shrine completes the terrain
// triangle. A striker off the shrine, or dead on it,
// blesses nobody, and reaction strikes — dual
// follow-ups, doubling blows, overwatch, opportunity
// blows, Piercing Crane — never bless. Pure read of
// the striker's tile, so forecast, resolution, ghost
// AI (which prices a shrine destination and the sharper
// counter it invites through the same forecast) and
// tests share it.
export function shrineFor(run, attacker, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!attacker.alive) return false;
  return run.map[attacker.y][attacker.x] === 'S';
}
// Shieldbreaker (🪓): a shielded defender is a cracked
// shell waiting to split — main strikes and
// counterattacks against it land at +10% hit and
// +2 damage. Shield of Dawn was pure soak before, with
// no counterplay and no order of blows; now shielding
// early invites the axe, shielding late risks the
// grave, and the pack honestly prefers the shielded
// warden it can split deeper. The shield still soaks
// more than the bonus bites, so Dawn stays worth
// casting — it is a timing decision now, not a free
// wall. An unshielded or dead target breaks nobody,
// and reaction strikes — dual follow-ups, doubling
// blows, overwatch, opportunity blows, Piercing
// Crane — never break. Pure read of the shield
// counter, so forecast, resolution, ghost AI (which
// prices splitting a shielded warden — and the sharper
// counter a shielded ghost invites — through the same
// forecast) and tests share it.
export function shieldbreakFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && target.shield > 0;
}
// Spoil (⊘): an aiming defender holds its breath in
// the open — main strikes against it land at +10% hit
// and +2 damage, and a vantage counter, which lands
// before the held shot leaves, spoils the same way.
// Aim was pure upside defended only by breaking on a
// landed hit; now the concentration itself is a
// target, so aiming inside a hunter's reach — and
// leaving an aiming ghost unspoiled — is a real
// decision. A plain counter answers after the shot
// is loosed and never spoils, reaction strikes
// (dual follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never spoil, and a
// dead or unaiming target spoils nobody. Pure read
// of the aiming flag, so forecast, resolution and
// ghost AI (which hunts an aiming warden through
// the same forecast) share it.
export function spoilFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.vantage) return false;
  return !!target.alive && !!target.aiming;
}
// Answer (📣⚔): striking the taunter itself answers the
// challenge — main strikes and counterattacks against a
// taunting defender land at +10% hit and +2 damage.
// Taunt already dragged every eye and dulled blows at
// anyone else, but answering it cost nothing extra, so
// the shout was free protection for the pack; now the
// challenger stands in the open it demanded attention
// from, and the tank pays blood for the blows it
// steals. Strike the taunter deeper, or waver at its
// pack — and a heavy ghost that bellows invites the
// answer it asked for. Reaction strikes (dual
// follow-ups, doubling blows, overwatch, opportunity,
// Piercing Crane) never answer, and a dead or silent
// target answers nobody. Pure read of the taunting
// flag, so forecast, resolution and ghost AI (which
// is drawn to a taunting warden and now prices the
// deeper answer through the same forecast) share it.
export function answerFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !!target.taunting;
}
// Press (💫⚔): a staggered defender is reeling in the
// open — main strikes and counterattacks against it
// land at +10% hit and +2 damage. Stagger already cut
// its next phase to 1 AP, -20% hit and -1 movement,
// but pressing the break cost nothing extra, so
// building poise had no follow-through decision; now
// the team that breaks a ghost pours in before it
// recovers, and a staggered warden is honestly hunted
// the same way. Reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity, Piercing
// Crane) never press, and a steady or dead target
// presses nobody. Pure read of the staggered counter,
// so forecast, resolution and ghost AI (which hunts a
// staggered warden through the same forecast) share it.
export function pressFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && target.staggered > 0;
}
// Pinned Prey (📌): a suppressed defender is pinned in
// the open with its head down — main strikes and
// counterattacks against it land at +10% hit and
// +2 damage. Suppression already cut its next phase
// to -15% hit and -1 movement, but hunting the pinned
// foe cost nothing extra, so pinning fire had no
// follow-through decision; now the archer pins and
// the team pours in before it lifts its head — and a
// pinned warden is honestly hunted the same way, so
// Mending Verse cleansing the pin, guarding, warding
// or swapping the pinned ally out are real decisions.
// Reaction strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane) never hunt
// pinned prey, and a free or dead target pins nobody.
// Pure read of the suppressed counter, so forecast,
// resolution and ghost AI (which hunts a pinned
// warden through the same forecast) share it.
export function pinnedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && target.suppressed > 0;
}
// Slowed Prey (🦋⚔): a slowed defender drags dust-
// heavy feet — main strikes and counterattacks
// against it land at +10% hit and +2 damage.
// Wingdust already stole a tile from its next phase,
// but hunting the slowed foe before it shakes the
// dust off cost nothing extra, so the moth's dust
// never chained into a pour-in; now dust first, then
// hunt the dusted — and a slowed warden is honestly
// hunted the same way, so Mending Verse cleansing
// the slow, guarding, warding or swapping the slowed
// ally out are real decisions. Reaction strikes
// (dual follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt slowed
// prey, and a swift or dead target slows nobody.
// Pure read of the slow counter, so forecast,
// resolution and ghost AI (which hunts a slowed
// warden through the same forecast) share it.
export function slowedPreyFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && target.slow > 0;
}
// Gate Prey (🚪⚔): a ground defender standing in the
// tower gate itself is silhouetted in the doorway —
// main strikes and counterattacks against it land at
// +10% hit and +2 damage, named 🚪GATE in the
// forecast. The gate tile was pure profit before
// (cover 15, defense +2, the strongest ground on the
// board, and the Keeper's own doorstep), so planting
// a brute or the Keeper in the threshold priced as
// free; the hunt buys part of that cover back, and
// shoving the gatekeeper out of the doorway, warding
// her, or refusing the threshold yourself are real
// decisions — a warden in the gate is honestly hunted
// the same way. It stacks with Cornered, because the
// doorway truly is walled on both sides with the void
// behind, and the forecast names both. Flying moths
// drift over the lintel and are never gate prey, a
// carried passenger rides through untargeted, and
// reaction strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane) never hunt
// the gate. Pure read of the defender's tile, so
// forecast, resolution and ghost AI (which hunts a
// warden in the gate through the same forecast, and
// prices the sharper counter its own gate stand
// invites) share it.
export function gatePreyFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.fly || target.carriedBy) return false;
  return run.map[target.y][target.x] === 'G';
}
// Wingclip Prey (🪽⚔): a flying defender is hunted —
// main strikes and counterattacks against it land at
// +10% hit and +2 damage, named 🪽WINGCLIP in the
// forecast. The wick moth was exempt from nearly
// every price on the board before: no terrain prey
// (it drifts over bridge, bank, bamboo, crest, wall
// shadow, shrine, rim and gate), no zone of control,
// no shove, no opportunity strike, and since
// Wingdust it also slows whoever it touches — flight
// priced as pure profit, so felling the moth first
// was already right and yet harder than it looked.
// Now the wings themselves are the target: focus the
// moth before it dusts a second warden, or ward it,
// carry it off, and keep it out of bow reach — the
// same hunt honestly applies to any flying warden.
// Reaction strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane) never
// clip wings, and a carried passenger rides
// untargeted. Pure read of the defender, so
// forecast, resolution and ghost AI (which prices
// the sharper counter its moth invites, and hunts a
// flying warden the same way) share it.
export function wingclipFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !!target.fly && !target.carriedBy;
}
// Opening Blow (🌅): the first main strike each side
// looses in its phase carries +20% crit, named 🌅 in
// the forecast crit line. Strike order inside a phase
// priced as pure sequencing before — who swung first
// changed nothing but the board — so the pack's best
// blow could wait behind a poke for free. Now the
// opening is a resource: lead with the aimed archer
// or the charged knight to spend it deep, or poke
// first to paint a mark and honestly forfeit it; a
// miss spends it too, so the sure blow and the deep
// blow argue. The ghosts hold the same dawn: their
// first striker crits sharper, so breaking the pack's
// line before its phase, guarding the likely target,
// or warding her are real decisions. Reaction strikes
// (dual follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) and counterattacks
// never carry the opening and never spend it. Pure
// read of the per-side phase flag, so forecast,
// resolution and ghost AI (which prices the crit
// uplift on its first striker through the same
// forecast) share it.
export function openingFor(run, attacker, opts = {}) {
  if (!isMainStrike(opts)) return false;
  if (!attacker.alive || attacker.carriedBy) return false;
  return !!(run.opening && run.opening[attacker.side]);
}
// Last Lantern (🌇): a main strike loosed on the
// striker's last AP crits +20%, named 🌇 in the
// forecast crit line — the closing mirror of the
// Opening Blow. The last action point priced as a
// plain leftover before: move-then-strike and
// strike-then-strike spent it at the same flat
// rate as the first, so order inside a unit's turn
// argued only about position. Now the dusk blow is
// a resource: move first and strike deep on the
// last lantern, open with a poke and close with
// the crit, or strike first and honestly forfeit
// it to reposition — and a staggered unit, down to
// a single action, looses nothing but dusk blows.
// The ghosts close the same way: a ghost that
// moved before striking honestly crits sharper, so
// guarding the likely target, warding her, or
// felling the closer first are real decisions.
// Reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing Crane)
// and counterattacks never carry the last lantern.
// Pure read of the AP counter, so forecast,
// resolution and ghost AI (which prices the crit
// uplift on its moved and closing strikers through
// the same forecast) share it.
export function lastLanternFor(attacker, opts = {}) {
  if (!isMainStrike(opts)) return false;
  if (!attacker.alive || attacker.carriedBy) return false;
  return attacker.ap === 1;
}
// Crit Bleed (🩸): a main-strike crit that leaves the
// defender standing opens a wound — bleeding for 2 at
// the start of its next two phases (shield never soaks
// it, Mending Verse staunches it), promised as
// 🩸bleed? in the forecast crit line. Crits
// priced as pure burst before, so a crit that failed
// to fell was just a deeper number; now the deep blow
// keeps working after the swing, and stacking crit
// (aim, opening, desperation) buys a wound that ticks
// through guard and shield alike — cleanse it, finish
// the striker before it crits, or bleed. The promise
// is only made when the crit itself cannot kill, so
// forecast never promises a wound on a corpse; an
// already-bleeding foe is promised nothing new and
// never refreshes. Reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity, Piercing
// Crane) and counterattacks never open wounds. Pure
// read of the defender, so forecast, resolution and
// ghost AI (which prices the expected ticks through
// the same forecast) share it.
export function bleedFor(target, opts = {}) {
  if (!isMainStrike(opts)) return false;
  return !!target.alive && !target.carriedBy && !(target.bleed > 0);
}
export function bleedingPreyFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && target.bleed > 0 && !target.carriedBy;
}
// Fortune (🍀): a main strike that misses turns the
// striker's luck — its next main strike lands at
// +20% hit, named 🍀FORTUNE in the forecast, and the
// forecast promises 🍀fortune? on any main strike
// that can still miss. A miss was pure waste before,
// so the sure blow always argued against the deep
// one and a whiffed phase was simply gone; now the
// whiff banks certainty for the next swing, so who
// swings first, who spends the banked luck on the
// deep blow, and whether a ghost that just missed
// must be finished before its fortune cashes are
// real decisions. Spent hit or miss — a fresh miss
// renews it, never stacks. Reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) and counterattacks
// neither gain nor spend it. Pure read of the flag,
// so forecast, resolution and ghost AI (which
// prices the miss-bank through the same forecast)
// share it.
export function fortuneFor(attacker, opts = {}) {
  if (!isMainStrike(opts)) return false;
  return !!attacker.alive && !attacker.carriedBy && !!attacker.fortune;
}
// Luckbreak (🍀⚔): a defender holding banked fortune
// stands marked by its own luck — main strikes and
// counterattacks against it land at +10% hit and
// +2 damage, and a landed main strike breaks the bank
// clean out of it before it can cash. Fortune was pure
// upside with no answer but waiting for the next swing,
// so a ghost that just whiffed honestly swung at +20%
// for free; now hunt the lucky foe and break its luck
// first — and a fortunate warden is hunted and broken
// the same way, so spend the bank deep, guard, ward or
// swap her out before a hunter reaches her. A
// counterattack (vantage included) takes the deeper
// blow but never breaks, reaction strikes (dual
// follow-ups, doubling blows, overwatch, opportunity,
// Piercing Crane) neither hunt nor break, a miss
// breaks nothing, and a killing blow needs no
// breaking. Pure read of the fortune flag, so
// forecast, resolution and ghost AI (which hunts a
// fortunate warden and prices breaking her luck)
// share it.
export function luckbreakFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !!target.fortune && !target.carriedBy;
}
// Momentum (💨): a landed main strike banks momentum
// — the striker's next main strike lands at +10% hit
// and +2 damage, named 💨MOMENTUM in the forecast,
// and any main strike promises 💨momentum? A hit was
// spent the moment it landed before, so strike order
// inside a phase priced each blow alone (combo only
// chained onto the same foe); now a hit anywhere
// feeds the next swing anywhere, so lead with the
// sure blow to bank momentum, then spend it deep on
// the foe that matters — and a ghost riding momentum
// honestly swings deeper, so break its chain, guard
// or ward the likely target before its phase. Spent
// hit or miss — a fresh hit renews it, a miss breaks
// the chain (and banks fortune instead), never
// stacks. Reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity, Piercing
// Crane) and counterattacks neither gain nor spend
// it. Pure read of the flag, so forecast, resolution
// and ghost AI (which prices the banked momentum)
// share it.
export function momentumFor(attacker, opts = {}) {
  if (!isMainStrike(opts)) return false;
  return !!attacker.alive && !attacker.carriedBy && !!attacker.momentum;
}
// Momentum-break (💨⚔): a defender riding banked
// momentum leans into its next swing in the open —
// main strikes and counterattacks against it land at
// +10% hit and +2 damage, and a landed main strike
// breaks the momentum clean out of it before it can
// spend deep. Momentum was pure upside with no
// answer but waiting for the next swing, so a ghost
// that just landed a blow honestly swung at +10%/+2
// for free; now hunt the riding foe and break its
// momentum first — and a riding warden is hunted and
// broken the same way, so spend it deep, guard, ward
// or swap her out before a hunter reaches her. A
// counterattack (vantage included) takes the deeper
// blow but never breaks, reaction strikes (dual
// follow-ups, doubling blows, overwatch, opportunity,
// Piercing Crane) neither hunt nor break, a miss
// breaks nothing, and a killing blow needs no
// breaking. Pure read of the momentum flag, so
// forecast, resolution and ghost AI (which hunts a
// riding warden and prices breaking her momentum)
// share it.
export function momentumBreakFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !!target.momentum && !target.carriedBy;
}
// Wardbreak (⛨⚔): a warding defender stands planted
// beside its charge with its lantern raised — main
// strikes and counterattacks against the bodyguard
// itself land at +10% hit and +2 damage. Ward already
// split blows at adjacent allies, but striking the
// protector cost nothing extra, so the post was free
// insurance; now fell the bodyguard first (deeper), or
// strike the pair apart — and a warding warden is
// honestly hunted the same way, so whose blood pays
// for the split is a real decision. Reaction strikes
// (dual follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never break the ward,
// and a dead or off-post target breaks nobody. Pure
// read of the warding flag, so forecast, resolution
// and ghost AI (which hunts a warding warden through
// the same forecast) share it.
export function wardbreakFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !!target.warding;
}
// Rattled Prey (💧⚔): a shaken defender watched an ally
// fall and its lantern hand trembles — main strikes and
// counterattacks against it land at +10% hit and
// +2 damage. Morale already dulled the shaken unit's own
// blows, but hunting it before it steadies cost nothing
// extra, so a kill never chained into the pack; now fell
// one ghost and pour into its shaken neighbours before
// their phase, and a shaken warden is honestly hunted
// the same way, so cleansing, guarding, warding or
// swapping the shaken ally out are real decisions.
// Reaction strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane) never hunt
// rattled prey, and a steady or dead target rattles
// nobody. Pure read of the shaken counter, so forecast,
// resolution and ghost AI (which hunts a shaken warden
// through the same forecast) share it.
export function rattledFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && target.shaken > 0;
}
// Overextended (⚡⚔): a defender still carrying charge
// momentum — it truly moved 3+ tiles and has not spent
// the blow yet — is caught mid-stride, lantern swung
// wide: main strikes against it land at +10% hit and
// +2 damage, and a vantage counter, which answers
// before the charging blow lands, catches it the same
// way. Charge was pure upside before (+10%/+3 for the
// charger, priced by ghost AI on its own approach);
// now ending a long run inside a hunter's reach, or
// charging a half-dead foe who answers first, pays for
// the momentum — spend it at once, stop short, or
// guard. A plain counter answers after the momentum is
// spent on the main blow and never overextends, exactly
// as it never spoils a loosed shot; reaction strikes
// (dual follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never catch a charger,
// and a short step or a dead charger overextends
// nobody. Pure read of the charge counter, so forecast,
// resolution and ghost AI (which hunts a charging
// warden through the same forecast) share it.
export function overextendedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.vantage) return false;
  if (opts.counter && !opts.vantage) return false;
  return !!target.alive && (target.charge || 0) >= 3;
}
// Stirred Prey (👣⚔): a defender still carrying
// short-step charge — it truly moved 1-2 tiles and
// has not spent the blow yet — is caught with its
// lantern still swinging: main strikes against it
// land at +10% hit and +2 damage, and a vantage
// counter, which answers before the stirred blow
// lands, catches it the same way. Only the long
// run (charge 3+) paid for momentum before, so a
// short reposition inside a hunter's reach was
// free; now every unspent step paints the mover —
// spend the blow at once, stay put, guard, or swap
// her out before a hunter reaches her. Charge 3+
// is Overextended prey instead, never both, so the
// chain reads still / stirred / overextended with
// no double count. A plain counter answers after
// the momentum is spent on the main blow and never
// catches, exactly as it never catches a charger;
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing Crane)
// never hunt, and a dead or carried mover stirs
// nobody. Pure read of the charge counter, so
// forecast, resolution and ghost AI (which hunts a
// stirred warden through the same forecast) share
// it.
export function stirredFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.vantage) return false;
  if (opts.counter && !opts.vantage) return false;
  if (!target.alive || target.carriedBy) return false;
  const c = target.charge || 0;
  return c >= 1 && c <= 2;
}
// Spent Prey (🪫⚔): a defender with no AP left —
// it has truly finished acting, lantern guttering
// — is hunted at +10% hit and +2 damage, and a
// counterattack against a spent striker lands the
// same way. The AP chain was priced at every step
// but the last: full AP opens (Opening Blow), one
// AP closes (Last Lantern), a short step stirs and
// a long run overextends, yet spending both AP
// inside a hunter's reach was free, so the second
// action never argued about where it left its
// owner standing; now keep one AP in reserve,
// guard, ward or swap her out, or finish the
// hunter first — and a ghost that acted deep is
// honestly spent on the wardens' phase, just as a
// spent warden is hunted on theirs. Reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane) never
// hunt, and a dead or carried unit is spent for
// nobody. Pure read of the AP counter, so
// forecast, resolution and ghost AI (which hunts
// a spent warden through the same forecast) share
// it.
export function spentFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return (target.ap ?? 2) <= 0;
}
// Shoved Prey (🫸⚔): a defender truly driven one
// tile back by a landed main strike stands
// off-balance until its own side acts again —
// hunted at +10% hit and +2 damage, and a
// counterattack against a shoved striker lands
// the same way. The shove only moved the body
// before: it could break a counter or set up a
// slam, yet the shoved foe then stood at the
// same flat price as everyone else, so the
// second striker never argued about pouring
// into the gap; now shove first, then hunt the
// shoved — and a shoved warden is hunted the
// same way, so guard, ward or swap her out
// before a hunter reaches her. Slam and splash
// never displace, so they never paint; heavy,
// flying and boss frames are anchored and never
// shoved at all. Reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt, and
// a dead or carried unit is shoved for nobody.
// Pure read of the shoved flag, so forecast,
// resolution and ghost AI (which hunts a shoved
// warden and prices shoving her through the same
// forecast) share it.
export function shovedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return !!target.shoved;
}
// Slammed Prey (🧱⚔): a defender truly slammed
// into a wall, unit or board edge by a landed
// main strike and left standing is winded until
// its own side acts again — hunted at +10% hit
// and +2 damage, and a counterattack against a
// slammed striker lands the same way. Shoved
// Prey painted only the driven-back body; the
// slammed foe ate the +3 crash yet then stood
// at the same flat price as everyone else, so
// backing a foe against stone never chained
// into a pour-in; now slam first, then hunt
// the slammed — and a slammed warden is hunted
// the same way, so guard, ward or swap her out
// before a hunter reaches her. Splash drives
// into water and never paints; heavy, flying
// and boss frames are anchored and never
// slammed at all. Reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt, and
// a dead or carried unit is slammed for nobody.
// Pure read of the slammed flag, so forecast,
// resolution and ghost AI (which hunts a
// slammed warden and prices slamming her
// through the same forecast) share it.
export function slammedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return !!target.slammed;
}
// Splashed Prey (💦⚔): a defender truly splashed
// against black water by a landed main strike
// and left standing is soaked and shivering
// until its own side acts again — hunted at
// +10% hit and +2 damage, and a counterattack
// against a splashed striker lands the same
// way. Shoved Prey painted the driven-back body
// and Slammed Prey the crashed one; the splashed
// foe ate the +6 drowning bite yet then stood
// at the same flat price as everyone else, so
// backing a foe against the water never chained
// into a pour-in; now splash first, then hunt
// the splashed — and a splashed warden is hunted
// the same way, so guard, ward or swap her out
// before a hunter reaches her. Heavy, flying
// and boss frames are anchored and never
// splashed at all. Reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt, and
// a dead or carried unit is splashed for nobody.
// Pure read of the splashed flag, so forecast,
// resolution and ghost AI (which hunts a
// splashed warden and prices splashing her
// through the same forecast) share it.
export function splashedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return !!target.splashed;
}
// Lone Prey (🐺⚔): a defender beyond call of its
// pack — no living ally within 2 tiles — stands
// alone in the lantern dark: main strikes and
// counterattacks against it land at +10% hit and
// +2 damage. Formation was priced only as upside
// before: bond, flank, pincer and crossfire all
// reward standing together, yet advancing alone
// beyond every ally's reach cost nothing extra,
// so the deepest runner was never argued about;
// now keep a friend within call, guard, ward or
// swap her back — and a ghost that lunges alone
// is honestly hunted the same way, while the
// pack that stays together is plain prey. A dead
// or carried ally answers no call, a carried
// defender is lone for nobody, and reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane) never
// hunt. Pure read of positions, so forecast,
// resolution and ghost AI (which hunts a lone
// warden and prices lunging alone through the
// counter it invites) share it.
export function loneFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return !living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) <= 2);
}
// Cluster Prey (🍇⚔): a defender bunched shoulder
// to shoulder — two or more living allies on the
// tiles beside it — stands grape-tight, lanterns
// tangled: main strikes and counterattacks
// against it land at +10% hit and +2 damage,
// named 🍇 in the forecast. Formation was priced
// at one end only before: lone prey hunts the
// runner beyond call, yet piling the whole pack
// onto one tile's shoulders cost nothing extra,
// so the death-ball was never argued about; now
// keep a friend within call but not two on your
// elbows — spread one tile, guard, ward or swap
// her out — and a ghost pack bunched the same
// way is honestly hunted the same way, while
// the sweet spot (one friend close, the rest
// within call) is plain prey. A dead or carried
// ally crowds nobody, a carried defender is
// cluster for nobody, and reaction strikes
// (dual follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt.
// Pure read of positions, so forecast,
// resolution and ghost AI (which hunts a
// clustered warden and prices bunching through
// the counter it invites) share it.
export function clusterFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).filter(u =>
    u.id !== target.id && dist(u, target) === 1).length >= 2;
}
// Encircled Prey (⭕⚔): a defender ringed by three
// or more living enemies on the tiles beside it
// has no side left to slip toward — main strikes
// and counterattacks against it land at +10% hit
// and +2 damage, named ⭕ in the forecast.
// Adjacency was priced every other way: lone
// punishes the isolated, cluster the bunched,
// flank and pincer reward the pack, surrounded
// arms the ringed striker's own whirl — but the
// ringed defender herself was only flanked, so
// completing the ring with a third body priced
// the same as two. Now closing the third side
// is a real decision, and a warden ringed by
// ghosts is honestly hunted the same way, so
// shove one presser off, swap her out, or break
// the ring before the pack pours in. Two
// pressers is a flank, not a ring; dead or
// carried pressers ring nobody, a dead or
// carried defender is prey for nobody, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing
// Crane) never hunt the ringed. Pure read of
// position, so forecast, resolution and ghost
// AI (which hunts a ringed warden through the
// same forecast) share it.
export function encircledFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  return foes.filter(u => u.alive && !u.carriedBy &&
    u.id !== target.id && dist(u, target) === 1).length >= 3;
}
// Diagonal Prey (◆⚔): a defender pressed on the
// corner tiles by two or more living enemies —
// diagonally beside it, where no flank, pincer,
// bond or zone of control ever counted them —
// is hunted at +10% hit and +2 damage on main
// strikes and counterattacks, named ◆ in the
// forecast. Adjacency was priced orthogonally
// every way: two beside is a flank, three beside
// is a ring, opposite is a pincer — but the
// corner pressers stood at distance two on paper
// and priced as nobody, so sliding into the
// corners around a foe bought no pressure at
// all. Now taking both corners is a real
// decision, and a warden corner-pressed by
// ghosts is honestly hunted the same way, so
// shove one presser off its corner, swap her
// out, or break the diagonal before the pack
// pours in. One corner is a shadow, not a press;
// orthogonal pressers flank and ring instead,
// never diagonal; dead or carried pressers press
// nobody, a dead or carried defender is prey for
// nobody, and reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity,
// Piercing Crane) never hunt the corner-pressed.
// Pure read of position, so forecast, resolution
// and ghost AI (which hunts a corner-pressed
// warden through the same forecast) share it.
export function diagonalFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  return foes.filter(u => u.alive && !u.carriedBy &&
    u.id !== target.id &&
    Math.abs(u.x - target.x) === 1 &&
    Math.abs(u.y - target.y) === 1).length >= 2;
}
// Crossline Prey (✚⚔): a defender caught where
// a row lane and a column lane cross — a living
// enemy two or three tiles away on its row and
// another two or three away on its column —
// stands in the crosshairs: main strikes and
// counterattacks against it land at +10% hit
// and +2 damage, named ✚ in the forecast.
// Position was priced beside and on the corners
// before: flank, ring, pincer, diagonal — but
// the lanes beyond arm's reach priced nobody, so
// sliding a second hunter onto the crossing lane
// bought no pressure at all. Now completing the
// cross is a real decision, and a warden caught
// in a ghost cross is honestly hunted the same
// way, so step off the lane, shove a lane-keeper
// aside, or swap her out before the pack fires.
// One lane is only a shadow, adjacent foes flank
// and ring instead, foes beyond three tiles keep
// no lane, dead or carried lane-keepers cross
// nobody, a dead or carried defender is prey for
// nobody, and reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity,
// Piercing Crane) never hunt the crossed. Pure
// read of position, so forecast, resolution and
// ghost AI (which hunts a crossed warden through
// the same forecast) share it.
export function crosslineFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  const lane = u => u.alive && !u.carriedBy &&
    u.id !== target.id && dist(u, target) >= 2 &&
    dist(u, target) <= 3;
  const row = foes.some(u => lane(u) && u.y === target.y);
  const col = foes.some(u => lane(u) && u.x === target.x);
  return row && col;
}
// Corridor Prey (↔⚔): a defender caught in a
// corridor — a living enemy two or three tiles
// away on each opposite side of its row, or of
// its column — has no lane left to slip down:
// main strikes and counterattacks against it
// land at +10% hit and +2 damage, named ↔ in
// the forecast. The pincer priced opposite
// bodies at arm's reach and the crossline a
// row lane crossing a column lane, but hunters
// holding both ends of one lane beyond reach
// priced nobody, so sliding a second hunter to
// the far end bought no pressure at all. Now
// closing the corridor is a real decision, and
// a warden caught between two ghost lane-ends
// is honestly hunted the same way, so step off
// the lane, shove a lane-keeper aside, or swap
// her out before the pack fires. One end is
// only a shadow, adjacent foes flank and pincer
// instead, foes beyond three tiles hold no end,
// dead or carried lane-keepers close no
// corridor, a dead or carried defender is prey
// for nobody, and reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt the
// corridor-caught. Pure read of position, so
// forecast, resolution and ghost AI (which
// hunts a corridor-caught warden through the
// same forecast) share it.
export function corridorFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  const end = u => u.alive && !u.carriedBy &&
    u.id !== target.id && dist(u, target) >= 2 &&
    dist(u, target) <= 3;
  const row = foes.some(u => end(u) && u.y === target.y &&
      u.x < target.x) &&
    foes.some(u => end(u) && u.y === target.y &&
      u.x > target.x);
  const col = foes.some(u => end(u) && u.x === target.x &&
      u.y < target.y) &&
    foes.some(u => end(u) && u.x === target.x &&
      u.y > target.y);
  return row || col;
}
// X-Cross Prey (╳⚔): a defender caught in an
// X — a living enemy two or three diagonal
// steps away on its north-west to south-east
// diagonal, and another on its north-east to
// south-west diagonal — has no diagonal left
// to slip down: main strikes and
// counterattacks against it land at +10% hit
// and +2 damage, named ╳ in the forecast. The
// crossline priced a row lane crossing a
// column lane, the corridor both ends of one
// lane, and diagonal prey two hunters pressed
// into its corner tiles, but hunters holding
// both diagonal lanes beyond reach priced
// nobody, so sliding a second hunter onto the
// far diagonal bought no pressure at all. Now
// completing the X is a real decision, and a
// warden caught in a ghost X is honestly
// hunted the same way, so step off the
// diagonal, shove a lane-keeper aside, or
// swap her out before the pack fires. One
// diagonal is only a shadow, corner-pressed
// foes diagonal-hunt instead, foes beyond
// three diagonal steps hold no lane, dead or
// carried lane-keepers complete no X, a dead
// or carried defender is prey for nobody, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing
// Crane) never hunt the X-caught. Pure read of
// position, so forecast, resolution and ghost
// AI (which hunts an X-caught warden through
// the same forecast) share it.
export function xcrossFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  const lane = u => {
    if (!u.alive || u.carriedBy || u.id === target.id) return 0;
    const dx = u.x - target.x, dy = u.y - target.y;
    if (Math.abs(dx) !== Math.abs(dy)) return 0;
    if (Math.abs(dx) < 2 || Math.abs(dx) > 3) return 0;
    return dx * dy > 0 ? 1 : 2; // 1: NW-SE, 2: NE-SW
  };
  return foes.some(u => lane(u) === 1) &&
    foes.some(u => lane(u) === 2);
}
// Knighted Prey (♞⚔): a defender pressed by
// two or more living enemies standing a
// knight's leap away — one tile across and
// two along, or two across and one along —
// is ridden down from angles no shield faces:
// main strikes and counterattacks against it
// land at +10% hit and +2 damage, named ♞ in
// the forecast. Adjacency was priced at every
// orthogonal and diagonal reading — flank,
// pincer, encircled, diagonal, crossline,
// corridor, x-cross — but hunters parked on
// the knight tiles priced nobody, so sliding
// a second hunter onto the far knight tile
// bought no pressure at all. Now completing
// the knight press is a real decision, and a
// warden pressed by ghost knights is honestly
// hunted the same way, so step off the leap,
// shove a rider aside, or swap her out before
// the pack fires. One knight is only a
// shadow, dead or carried riders press
// nobody, a dead or carried defender is prey
// for nobody, and reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt the
// knight-pressed. Pure read of position, so
// forecast, resolution and ghost AI (which
// hunts a knight-pressed warden through the
// same forecast) share it.
export function knightedFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  let riders = 0;
  for (const u of foes) {
    if (!u.alive || u.carriedBy || u.id === target.id) continue;
    const dx = Math.abs(u.x - target.x);
    const dy = Math.abs(u.y - target.y);
    if ((dx === 1 && dy === 2) || (dx === 2 && dy === 1)) riders++;
  }
  return riders >= 2;
}
// File Prey (≣⚔): a defender with two living
// enemies queued in file on one side of it —
// the same row or column, same direction, two
// and three tiles away — faces a column that
// will keep coming down that lane: main
// strikes and counterattacks against it land
// at +10% hit and +2 damage, named ≣ in the
// forecast. Lanes were priced every other
// way before: crossline a row crossing a
// column, corridor both ends of one lane,
// x-cross both diagonals, knighted the leap
// tiles — but two hunters queued behind each
// other on one side priced nobody, so sliding
// the second hunter in behind the first
// bought no pressure at all. Now closing the
// file is a real decision, and a warden with
// ghosts queued down her lane is honestly
// hunted the same way, so step off the lane,
// shove a queued hunter aside, or swap her
// out before the pack fires. One queued
// hunter is only a shadow, opposite ends are
// corridor instead, a hunter four tiles out
// keeps no file, dead or carried hunters
// queue for nobody, a dead or carried
// defender is prey for nobody, and reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane)
// never hunt the file-pressed. Pure read of
// position, so forecast, resolution and
// ghost AI (which hunts a file-pressed
// warden through the same forecast) share it.
export function filePreyFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  const queued = { east: 0, west: 0, south: 0, north: 0 };
  for (const u of foes) {
    if (!u.alive || u.carriedBy || u.id === target.id) continue;
    const dx = u.x - target.x, dy = u.y - target.y;
    if (dy === 0 && dx >= 2 && dx <= 3) queued.east++;
    else if (dy === 0 && dx <= -2 && dx >= -3) queued.west++;
    else if (dx === 0 && dy >= 2 && dy <= 3) queued.south++;
    else if (dx === 0 && dy <= -2 && dy >= -3) queued.north++;
  }
  return queued.east >= 2 || queued.west >= 2 ||
    queued.south >= 2 || queued.north >= 2;
}
// Diagonal File Prey (⧉⚔): a defender with
// two living enemies queued in file down one
// diagonal — same diagonal, same direction,
// two and three tiles away — faces a column
// that will keep coming down that slant: main
// strikes and counterattacks against it land
// at +10% hit and +2 damage, named ⧉ in the
// forecast. Slants were priced every other
// way before: diagonal the pressed corners,
// x-cross both diagonals crossed, file the
// orthogonal queue — but two hunters queued
// behind each other on one slant priced
// nobody, so sliding the second hunter in
// behind the first bought no pressure at
// all. Now closing the diagonal file is a
// real decision, and a warden with ghosts
// queued down her slant is honestly hunted
// the same way, so step off the diagonal,
// shove a queued hunter aside, or swap her
// out before the pack fires. One queued
// hunter is only a shadow, opposite ends of
// one diagonal keep no file, a hunter four
// tiles out keeps no file, dead or carried
// hunters queue for nobody, a dead or
// carried defender is prey for nobody, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing
// Crane) never hunt the slant-pressed. Pure
// read of position, so forecast, resolution
// and ghost AI (which hunts a slant-pressed
// warden through the same forecast) share it.
export function diagFileFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  const queued = { se: 0, nw: 0, ne: 0, sw: 0 };
  for (const u of foes) {
    if (!u.alive || u.carriedBy || u.id === target.id) continue;
    const dx = u.x - target.x, dy = u.y - target.y;
    if (Math.abs(dx) !== Math.abs(dy)) continue;
    const d = Math.abs(dx);
    if (d < 2 || d > 3) continue;
    if (dx > 0 && dy > 0) queued.se++;
    else if (dx < 0 && dy < 0) queued.nw++;
    else if (dx > 0 && dy < 0) queued.ne++;
    else queued.sw++;
  }
  return queued.se >= 2 || queued.nw >= 2 ||
    queued.ne >= 2 || queued.sw >= 2;
}
// Ring Prey (◎⚔): a defender with three or
// more living enemies standing on the ring
// two tiles out (Manhattan distance exactly
// two) is encircled at bowshot range: main
// strikes and counterattacks against it land
// at +10% hit and +2 damage, named ◎ in the
// forecast. The ground was priced every
// other way before: encircled three pressed
// adjacent, diagonal the pressed corners,
// crossline and corridor and file the lanes
// — but three hunters closing the ring two
// tiles out priced nobody beyond their own
// corners and lanes, so completing the ring
// bought no pressure of its own. Now closing
// the ring is a real decision, and a warden
// ringed by ghosts is honestly hunted the
// same way, so break the ring, shove a
// ring hunter in or out, or swap her clear
// before the pack fires. Two ring hunters
// are only shadows, hunters adjacent or
// three tiles out stand on no ring, dead or
// carried hunters close no ring, a dead or
// carried defender is prey for nobody, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing
// Crane) never hunt the ringed. Pure read of
// position, so forecast, resolution and ghost
// AI (which hunts a ringed warden through the
// same forecast) share it.
export function ringFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  let ring = 0;
  for (const u of foes) {
    if (!u.alive || u.carriedBy || u.id === target.id) continue;
    if (Math.abs(u.x - target.x) +
        Math.abs(u.y - target.y) === 2) ring++;
  }
  return ring >= 3;
}
// Outer Ring Prey (◉⚔): a defender with three
// or more living enemies standing on the outer
// ring three tiles out (Manhattan distance
// exactly three) is encircled at long bowshot:
// main strikes and counterattacks against it
// land at +10% hit and +2 damage, named ◉ in
// the forecast. Ring Prey priced three hunters
// closing two tiles out, but the wider ring
// one step beyond it priced nobody: three
// hunters could stand at long bowshot in every
// direction and completing that outer ring
// bought no pressure of its own. Now closing
// the outer ring is a real decision, and a
// warden outer-ringed by ghosts is honestly
// hunted the same way, so break the ring,
// shove a ring hunter in or out, or swap her
// clear before the pack fires. Two outer-ring
// hunters are only shadows, hunters two or
// four tiles out stand on no outer ring, dead
// or carried hunters close no ring, a dead or
// carried defender is prey for nobody, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing
// Crane) never hunt the outer-ringed. Pure
// read of position, so forecast, resolution
// and ghost AI (which hunts an outer-ringed
// warden through the same forecast) share it.
export function outerRingFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  let ring = 0;
  for (const u of foes) {
    if (!u.alive || u.carriedBy || u.id === target.id) continue;
    if (Math.abs(u.x - target.x) +
        Math.abs(u.y - target.y) === 3) ring++;
  }
  return ring >= 3;
}
// Double Ring Prey (◍⚔): a defender with two
// or more living enemies on the inner ring two
// tiles out AND two or more on the outer ring
// three tiles out is ringed twice over: main
// strikes and counterattacks against it land
// at +10% hit and +2 damage, named ◍ in the
// forecast. Ring Prey priced three hunters
// closing two tiles out and Outer Ring Prey
// three closing three tiles out, but two
// hunters on each ring at once priced nobody:
// neither ring alone was closed, yet every
// escape lane crossed a hunter. Now closing
// both rings is a real decision — a ranged
// hunter standing on the outer ring counts
// toward her own shot — and a warden double-
// ringed by ghosts is honestly hunted the
// same way, so break either ring, shove a
// ring hunter in or out, or swap her clear
// before the pack fires. One ring alone, or
// two-and-one, keeps no double ring, dead or
// carried hunters close no ring, a dead or
// carried defender is prey for nobody, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing
// Crane) never hunt the double-ringed. Pure
// read of position, so forecast, resolution
// and ghost AI (which hunts a double-ringed
// warden through the same forecast) share it.
export function doubleRingFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  let inner = 0, outer = 0;
  for (const u of foes) {
    if (!u.alive || u.carriedBy || u.id === target.id) continue;
    const d = Math.abs(u.x - target.x) +
      Math.abs(u.y - target.y);
    if (d === 2) inner++;
    else if (d === 3) outer++;
  }
  return inner >= 2 && outer >= 2;
}
// Fan Prey (🪭⚔): a defender with three or
// more living enemies within three tiles all
// massed on one side of it — every one west,
// or every one east, north or south, the fan
// opened toward it — is hunted at +10% hit
// and +2 damage on main strikes and
// counterattacks, named 🪭 in the forecast.
// Encirclement priced hunters on every side,
// corridor and crossline priced lanes, rings
// priced circles, but the whole pack simply
// pressing in from one flank was free: the
// fan closed and nobody paid for standing in
// front of it. Now massing on one side is a
// real decision — the striker in the fan
// counts toward her own blow — and a warden
// fanned by ghosts is honestly hunted the
// same way, so step through the fan to break
// its side, shove one hunter across, or swap
// her clear before the pack fires. Two on a
// side is only a shadow, hunters past three
// tiles fan nobody, dead or carried hunters
// open no fan, a dead or carried defender is
// prey for nobody, and reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt
// the fanned. Pure read of position, so
// forecast, resolution and ghost AI (which
// hunts a fanned warden through the same
// forecast) share it.
export function fanFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  let west = 0, east = 0, north = 0, south = 0;
  for (const u of foes) {
    if (!u.alive || u.carriedBy || u.id === target.id) continue;
    const dx = u.x - target.x, dy = u.y - target.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) continue;
    if (dx < 0) west++;
    else if (dx > 0) east++;
    if (dy < 0) north++;
    else if (dy > 0) south++;
  }
  return west >= 3 || east >= 3 || north >= 3 || south >= 3;
}
// Diagonal Corridor Prey (⤢⚔): a defender
// with living enemies holding both ends of
// one of its diagonals — one northwest and
// one southeast, or one northeast and one
// southwest, each two or three diagonal steps
// out — is hunted at +10% hit and +2 damage
// on main strikes and counterattacks, named
// ⤢ in the forecast. Corridor priced both
// ends of a straight lane, Diagonal File
// priced two hunters queued down one slant,
// X-Cross priced one hunter on each slant,
// but two hunters capping the same slant from
// opposite ends priced nobody: the diagonal
// corridor closed and standing in it was
// free. Now capping a slant is a real
// decision — a hunter at either end counts
// toward her own blow — and a warden capped
// by ghosts is honestly hunted the same way,
// so step off the slant, shove one end
// hunter aside, or swap her clear before the
// pack fires. One end alone is only a shadow,
// hunters one or four diagonal steps out cap
// nothing, dead or carried hunters hold no
// end, a dead or carried defender is prey
// for nobody, and reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt
// the capped. Pure read of position, so
// forecast, resolution and ghost AI (which
// hunts a capped warden through the same
// forecast) share it.
export function diagCorridorFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  let nw = 0, se = 0, ne = 0, sw = 0;
  for (const u of foes) {
    if (!u.alive || u.carriedBy || u.id === target.id) continue;
    const dx = u.x - target.x, dy = u.y - target.y;
    const d = Math.abs(dx);
    if (d !== Math.abs(dy) || d < 2 || d > 3) continue;
    if (dx < 0 && dy < 0) nw++;
    else if (dx > 0 && dy > 0) se++;
    else if (dx > 0 && dy < 0) ne++;
    else sw++;
  }
  return (nw >= 1 && se >= 1) || (ne >= 1 && sw >= 1);
}
// Echelon Prey (⧗⚔): a defender with living
// enemies queued in echelon down one knight
// line — one a knight's move out (two tiles
// one way, one the other) and a second exactly
// twice that offset in the same direction —
// is hunted at +10% hit and +2 damage on main
// strikes and counterattacks, named ⧗ in the
// forecast. Knighted priced two hunters on
// knight squares, File and Diagonal File
// priced hunters queued down straight and
// slanted lanes, but two hunters stepped in
// echelon down one knight line priced nobody:
// the stair closed and standing at its foot
// was free. Now stepping the stair is a real
// decision — a hunter on either step counts
// toward her own blow — and a warden stepped
// by ghosts is honestly hunted the same way,
// so step off the stair, shove one step
// hunter aside, or swap her clear before the
// pack fires. One step alone is only a shadow,
// a second hunter off the exact double offset
// steps nothing, dead or carried hunters hold
// no step, a dead or carried defender is prey
// for nobody, and reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt
// the stepped. Pure read of position, so
// forecast, resolution and ghost AI (which
// hunts a stepped warden through the same
// forecast) share it.
export function echelonFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  const steps = new Set();
  for (const u of foes) {
    if (!u.alive || u.carriedBy || u.id === target.id) continue;
    steps.add((u.x - target.x) + ',' + (u.y - target.y));
  }
  for (const key of steps) {
    const [dx, dy] = key.split(',').map(Number);
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (!((ax === 2 && ay === 1) || (ax === 1 && ay === 2))) continue;
    if (steps.has((2 * dx) + ',' + (2 * dy))) return true;
  }
  return false;
}
// Camel Prey (🐫⚔): a defender pressed by
// two or more living enemies standing a
// camel's leap away — three tiles one way
// and one the other — is hunted at +10% hit
// and +2 damage on main strikes and
// counterattacks, named 🐫 in the forecast.
// Knighted priced two hunters on knight
// squares and Echelon priced hunters stepped
// down one knight line, but hunters parked
// on the camel tiles priced nobody, so
// sliding a second hunter onto the far camel
// tile bought no pressure at all. Now
// completing the camel press is a real
// decision — a hunter on either leap counts
// toward her own blow — and a warden pressed
// by ghost camels is honestly hunted the
// same way, so step off the leap, shove a
// rider aside, or swap her clear before the
// pack fires. One camel is only a shadow,
// dead or carried riders press nobody, a
// dead or carried defender is prey for
// nobody, and reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt
// the camel-pressed. Pure read of position,
// so forecast, resolution and ghost AI
// (which hunts a camel-pressed warden
// through the same forecast) share it.
export function camelFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = target.side === 'hero' ? run.foes : run.heroes;
  let riders = 0;
  for (const u of foes) {
    if (!u.alive || u.carriedBy || u.id === target.id) continue;
    const dx = Math.abs(u.x - target.x);
    const dy = Math.abs(u.y - target.y);
    if ((dx === 3 && dy === 1) || (dx === 1 && dy === 3)) riders++;
  }
  return riders >= 2;
}
// Stacked Prey (🗂⚔): a defender carrying
// three or more distinct afflictions at
// once — burn, bleed, slow, shaken,
// suppressed, staggered, marked, sundered
// — is hunted at +10% hit and +2 damage
// on main strikes and counterattacks,
// named 🗂 in the forecast, on top of
// every single-affliction hunt it already
// suffers. Each affliction alone was
// priced (kindle, bleeding, slowed,
// rattled, pinned, press, cracked), but
// stacking them on one body bought no
// pressure of its own, so spreading
// afflictions thin priced the same as
// burying one foe under all of them. Now
// piling the third seal on is a real
// decision — nova, pin and mark the same
// ghost, then pour in — and a warden
// stacked by ghosts is honestly hunted
// the same way, so cleanse her with
// Mending Verse, guard, ward or swap her
// clear before the pack fires. Two seals
// are only a shadow, a dead or carried
// defender is prey for nobody, and
// reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity,
// Piercing Crane) never hunt the stacked.
// Pure read of affliction state, so
// forecast, resolution and ghost AI
// (which hunts a stacked warden through
// the same forecast) share it.
export function stackedFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  let seals = 0;
  if (target.burn > 0) seals++;
  if (target.bleed > 0) seals++;
  if (target.slow > 0) seals++;
  if (target.shaken > 0) seals++;
  if (target.suppressed > 0) seals++;
  if (target.staggered > 0) seals++;
  if (target.marked > 0) seals++;
  if (target.sundered > 0) seals++;
  return seals >= 3;
}
// Last-of-Line Prey (🕯⚔): the last living member
// of a side — every ally dead or carried off the
// board, nobody left to answer a call — is hunted
// at +10% hit and +2 damage on main strikes and
// counterattacks, named 🕯 in the forecast. The
// formation hunts priced where a unit stands
// (lone, cluster, fan, the rings) and the affliction
// hunts priced what it carries, but a whole side
// worn down to one lantern was free: the endgame
// focus-fire that finishes a chapter priced the
// same as any mid-game trade. Now the last ghost
// is honestly easier to finish — and a lone
// surviving warden is hunted the same way, so
// keep her guarded, warded or out of reach while
// she carries the chapter home. Two standing
// allies are only a shadow, a carried ally does
// not answer, a dead or carried defender is prey
// for nobody, and reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt the
// last. Pure read of who still stands, so
// forecast, resolution and ghost AI (which hunts
// a last warden through the same forecast) share it.
export function lastLineFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).length === 1;
}
// Dusk Bell Prey (🔔⚔): from the seventh turn of a
// chapter the tower bell tolls dusk and every
// defender on the board is hunted at +10% hit and
// +2 damage on main strikes and counterattacks,
// named 🔔 in the forecast and rung in the top
// bar. Every other hunt priced a place, a mark or
// a moment, but the clock itself was free: a
// chapter could turtle behind guard and ward
// forever and the ninth tower never darkened.
// Now dragging a chapter past the seventh bell
// is a real decision — both sides strike deeper,
// so finish the rout, or be finished by it — and
// a warden still standing at dusk is honestly
// hunted the same way, so spend the draught,
// land the nova, or close the chapter before
// the bell. Before the seventh turn nobody is
// prey to the clock, a dead or carried defender
// is prey for nobody, and reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt at
// dusk. Pure read of the turn counter, so
// forecast, resolution and ghost AI (which hunts
// a dusk warden through the same forecast) share
// it.
export const DUSK_TURN = 7;
export function duskBellFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return run.turn >= DUSK_TURN;
}
// Corpse-side Prey (🪦⚔): a defender standing
// beside a fallen body — any dead unit on the
// neighbouring tile, friend or foe, its grave
// marked 🪦 on the board — is hunted at +10% hit
// and +2 damage on main strikes and
// counterattacks, named 🪦 in the forecast. The
// formation hunts priced where a unit stands
// among the living and the affliction hunts
// priced what it carries, but the dead priced
// nothing: a killer could finish a ghost and
// camp beside the body for free, and a warden
// could hold the tile next to her fallen sister
// at plain odds. Now the grave-side is honestly
// dangerous — step off the corpse, swap her out,
// or pay the deeper answer — and a ghost
// lingering by its own dead is hunted the same
// way. A corpse two tiles off is only a shadow,
// a dead or carried defender is prey for nobody,
// and reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity,
// Piercing Crane) never hunt by the grave. Pure
// read of board positions, so forecast,
// resolution and ghost AI (which hunts a
// grave-side warden through the same forecast)
// share it.
export function corpseFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return run.heroes.concat(run.foes).some(u =>
    !u.alive && !u.carriedBy &&
    Math.abs(u.x - target.x) + Math.abs(u.y - target.y) === 1);
}
// Graveyard Prey (⚰⚔): a defender standing
// between two or more graves — dead units on two
// neighbouring tiles, friend or foe in any mix,
// each marked 🪦 on the board — is hunted at a
// further +10% hit and +2 damage on main strikes
// and counterattacks, named ⚰ in the forecast,
// on top of the grave-side hunt. Corpse-side
// priced the first grave, but the second was
// free: a killer could finish two ghosts in a
// doorway and camp between the bodies at the
// one-grave price, and the last warden could
// hold the tile between her two fallen sisters
// no deeper hunted than beside one. Now the
// graveyard itself is honestly dangerous — step
// out of the rows, swap her out, or pay the
// deeper answer — and a ghost lingering between
// its own dead is hunted the same way. One grave
// is only corpse-side, a third grave adds
// nothing more, a dead or carried defender is
// prey for nobody, and reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt in the
// graveyard. Pure read of board positions, so
// forecast, resolution and ghost AI (which hunts
// a graveyard warden through the same forecast)
// share it.
export function graveyardFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  let graves = 0;
  for (const u of run.heroes.concat(run.foes)) {
    if (!u.alive && !u.carriedBy &&
      Math.abs(u.x - target.x) + Math.abs(u.y - target.y) === 1)
      graves++;
  }
  return graves >= 2;
}
// Fireside Prey (🔥⚔): a defender standing beside
// a burning ally — sister or packmate alight on
// the next tile, lanterns flinching from the
// sparks — is hunted at +10% hit and +2 damage
// by main strikes and counterattacks, named 🔥
// in the forecast. Kindle priced the burning
// body itself, but the ally hugging the fire
// cost nothing extra, so after Ember Nova lit
// the pack the packmates could crowd their
// burning kin at plain price and the nova's
// follow-through stopped at the flames. Now the
// fireside itself is honestly dangerous — step
// off the sparks, cleanse the burning ally, swap
// her out, or pay the deeper answer — and a
// warden beside a burning sister is hunted the
// same way. A burning enemy beside her is only
// kindle's business, a burning ally two tiles
// off or on the diagonal is only a shadow, her
// own burn is kindle and never fireside, a dead
// or carried ally burns for nobody, and reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane) never
// hunt by the fire. Pure read of positions and
// burn counters, so forecast, resolution and
// ghost AI (which hunts a fireside warden
// through the same forecast) share it.
export function firesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && u.burn > 0 && dist(u, target) === 1);
}
// Bedside Prey (🛏⚔): a defender standing beside
// a badly wounded ally — sister or packmate at
// half health or less on the next tile, one hand
// on the bandage instead of the lantern — is
// hunted at +10% hit and +2 damage by main
// strikes and counterattacks, named 🛏 in the
// forecast. Fireside priced the ally hugging
// the fire, execute priced the wounded body
// itself, but the vigil-keeper at the bedside
// cost nothing extra, so a packmate could crowd
// her bleeding kin at plain price and shielding
// the wounded was always the free line. Now the
// bedside itself is honestly dangerous — heal
// her past half, swap the keeper out, step off
// the bedside, or pay the deeper answer — and a
// warden beside a wounded sister is hunted the
// same way. A wounded enemy beside her is only
// execute's business, a wounded ally two tiles
// off or on the diagonal is only a shadow, an
// ally above half health keeps no vigil, her
// own wounds are execute and desperation and
// never bedside, a dead ally is corpse-side and
// a carried one keeps no bedside, and reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane) never
// hunt at the bedside. Pure read of positions
// and health, so forecast, resolution and ghost
// AI (which hunts a bedside warden through the
// same forecast) share it.
export function bedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    u.hp * 2 <= u.maxhp && dist(u, target) === 1);
}
// Bleedside Prey (🩸⚔): a defender standing
// beside a bleeding ally — sister or packmate
// with an open crit wound on the next tile,
// both hands pressed to the cut instead of the
// lantern — is hunted at +10% hit and +2
// damage by main strikes and counterattacks,
// named 🩸side in the forecast. Fireside
// priced the ally hugging the fire and bedside
// priced the vigil over the half-dead, but the
// blood-stauncher cost nothing extra, so a
// packmate could crowd her bleeding kin at
// plain price and shielding the wounded was
// always the free line. Now the bloodside
// itself is honestly dangerous — staunch the
// wound, swap the keeper out, step off the
// bloodside, or pay the deeper answer — and a
// warden beside a bleeding sister is hunted
// the same way. A bleeding enemy beside her is
// only bleeding-prey's business, a bleeding
// ally two tiles off or on the diagonal is
// only a shadow, her own bleeding is bleeding
// prey and never bleedside, a dead ally is
// corpse-side and a carried one keeps no
// bloodside, and reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt at
// the bloodside. Pure read of positions and
// bleed counters, so forecast, resolution and
// ghost AI (which hunts a bleedside warden
// through the same forecast) share it.
export function bleedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    u.bleed > 0 && dist(u, target) === 1);
}
// Watchside Prey (👁⚔): a defender standing
// beside an ally holding a post — overwatch,
// aim or ward, eyes fixed down the lane
// instead of on the sister at her shoulder —
// is hunted at +10% hit and +2 damage by main
// strikes and counterattacks, named 👁watch
// in the forecast. Watchbreak priced the
// watcher herself, post-slip priced walking
// off the post, and the fireside / bedside /
// bleedside family priced covering a burning,
// half-dead or bleeding ally, but covering
// the post-keeper cost nothing extra, so a
// packmate could crowd her watching kin at
// plain price and the covered post was always
// the free line. Now the watchside itself is
// honestly dangerous — spread off the post,
// swap the cover out, break the stance on
// purpose, or pay the deeper answer — and a
// warden beside a watching sister is hunted
// the same way. A watching enemy beside her
// is only watchbreak's business, a post two
// tiles off or on the diagonal is only a
// shadow, guard and taunt are body stances
// that travel with their keeper and keep no
// watchside, her own post is watchbreak and
// never watchside, a dead ally keeps no post
// and a carried one holds none, and reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane)
// never hunt at the watchside. Pure read of
// positions and stance flags, so forecast,
// resolution and ghost AI (which hunts a
// watchside warden through the same forecast)
// share it.
export function watchsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    (u.overwatch || u.aiming || u.warding) &&
    dist(u, target) === 1);
}
// Luckside Prey (🍀⚔): a defender standing
// beside an ally holding banked fortune —
// clover still unspent after the miss that
// banked it, the lucky sister already lining
// up her surer swing instead of watching the
// shoulder beside her — is hunted at +10%
// hit and +2 damage by main strikes and
// counterattacks, named 🍀luckside in the
// forecast. Luckbreak priced the fortune
// holder herself and the watchside family
// priced covering a burning, half-dead,
// bleeding or post-keeping ally, but
// covering the lucky sister cost nothing
// extra, so a packmate could crowd her
// clovered kin at plain price and the covered
// bank was always the free line. Now the
// luckside itself is honestly dangerous —
// spread off the clover, spend the fortune
// first, swap the cover out, or pay the
// deeper answer — and a warden beside a lucky
// sister is hunted the same way. A lucky
// enemy beside her is only luckbreak's
// business, fortune two tiles off or on the
// diagonal is only a shadow, her own fortune
// is luckbreak and never luckside, a dead
// ally banks no luck and a carried one holds
// none, and reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity,
// Piercing Crane) never hunt at the luckside.
// Pure read of positions and the fortune flag,
// so forecast, resolution and ghost AI (which
// hunts a luckside warden through the same
// forecast) share it.
export function lucksideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.fortune && dist(u, target) === 1);
}
// Momentside Prey (💨⚔): a defender standing
// beside an ally riding momentum — banked
// speed still unspent after the hit that
// earned it, the rider already lining up her
// deeper swing instead of watching the
// shoulder beside her — is hunted at +10%
// hit and +2 damage by main strikes and
// counterattacks, named 💨momentside in the
// forecast. Momentum-break priced the rider
// herself and the luckside family priced
// covering a burning, half-dead, bleeding,
// post-keeping or fortune-holding ally, but
// covering the rider cost nothing extra, so
// a packmate could crowd her speeding kin at
// plain price and the covered bank was
// always the free line. Now the momentside
// itself is honestly dangerous — spread off
// the slipstream, spend the momentum first,
// swap the cover out, or pay the deeper
// answer — and a warden beside a riding
// sister is hunted the same way. A riding
// enemy beside her is only momentum-break's
// business, momentum two tiles off or on the
// diagonal is only a shadow, her own
// momentum is momentum-break and never
// momentside, a dead ally rides no bank and
// a carried one holds none, and reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane)
// never hunt at the momentside. Pure read of
// positions and the momentum flag, so
// forecast, resolution and ghost AI (which
// hunts a momentside warden through the same
// forecast) share it.
export function momentsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.momentum && dist(u, target) === 1);
}
// Shakenside Prey (😨⚔): a defender standing
// beside an ally shaken by a witnessed death
// — morale cracked at the sight of a fallen
// packmate, hands trembling on her weapon,
// eyes drifting back to the grave instead of
// the lane she should be watching — is hunted
// at +10% hit and +2 damage by main strikes
// and counterattacks, named 😨shakenside in
// the forecast. Rattled priced the shaken
// herself and the side family priced covering
// a burning, half-dead, bleeding, post-keeping,
// fortune-holding or momentum-riding ally, but
// covering the shaken cost nothing extra, so a
// packmate could crowd her trembling kin at
// plain price and the covered crack in morale
// was always the free line. Now the shakenside
// itself is honestly dangerous — spread off the
// trembling, steady her with inspiration first,
// swap the cover out, or pay the deeper answer
// — and a warden beside a shaken sister is
// hunted the same way. A shaken enemy beside
// her is only rattled's business, shaken two
// tiles off or on the diagonal is only a
// shadow, her own shaken is rattled and never
// shakenside, a dead ally shakes nobody and a
// carried one steadies none, and reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane)
// never hunt at the shakenside. Pure read of
// positions and the shaken counter, so
// forecast, resolution and ghost AI (which
// hunts a shakenside warden through the same
// forecast) share it.
export function shakensideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    u.shaken > 0 && dist(u, target) === 1);
}
// Pinnedside Prey (🎯⚔): a defender standing
// beside an ally pinned by ranged fire —
// head down under the volley, every bow on
// the lane already ranged on that tile — is
// hunted at +10% hit and +2 damage by main
// strikes and counterattacks, named
// 🎯pinnedside in the forecast. Pinned priced
// the suppressed herself and the side family
// priced covering a burning, half-dead,
// bleeding, post-keeping, fortune-holding,
// momentum-riding or shaken ally, but
// covering the pinned cost nothing extra, so
// a packmate could crowd the pinned kin at
// plain price inside the beaten zone and the
// covered volley was always the free line.
// Now the pinnedside itself is honestly
// dangerous — spread off the beaten zone,
// cleanse the suppression first, swap the
// cover out, or pay the deeper answer — and
// a warden beside a pinned sister is hunted
// the same way. A pinned enemy beside her is
// only pinned's business, pinned two tiles
// off or on the diagonal is only a shadow,
// her own suppression is pinned and never
// pinnedside, a dead ally pins nobody and a
// carried one steadies none, and reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane)
// never hunt at the pinnedside. Pure read of
// positions and the suppressed counter, so
// forecast, resolution and ghost AI (which
// hunts a pinnedside warden through the same
// forecast) share it.
export function pinnedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    u.suppressed > 0 && dist(u, target) === 1);
}
// Staggerside Prey (💫⚔): a defender standing
// beside an ally whose poise is broken —
// swaying on her lantern pole, one action
// left in her, every hunter already watching
// the sway — is hunted at +10% hit and +2
// damage by main strikes and counterattacks,
// named 💫staggerside in the forecast. Press
// priced the staggered herself and the side
// family priced covering a burning, half-dead,
// bleeding, post-keeping, fortune-holding,
// momentum-riding, shaken or pinned ally, but
// covering the staggered cost nothing extra,
// so a packmate could crowd the reeling kin
// at plain price and steady her for free.
// Now the staggerside itself is honestly
// dangerous — spread off the sway, cleanse
// the stagger first, swap the cover out, or
// pay the deeper answer — and a warden beside
// a staggered sister is hunted the same way.
// A staggered enemy beside her is only
// press's business, staggered two tiles off
// or on the diagonal is only a shadow, her
// own stagger is press and never
// staggerside, a dead ally sways for nobody
// and a carried one steadies none, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing
// Crane) never hunt at the staggerside. Pure
// read of positions and the staggered
// counter, so forecast, resolution and ghost
// AI (which hunts a staggerside warden
// through the same forecast) share it.
export function staggersideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    u.staggered > 0 && dist(u, target) === 1);
}
// Sunderside Prey (🔨⚔): a defender standing
// beside an ally whose armour is cracked —
// plates split open, DEF already shorn, every
// hunter on the field eyeing the gap and the
// sister crowding it — is hunted at +10% hit
// and +2 damage by main strikes and
// counterattacks, named 🔨sunderside in the
// forecast. Cracked prey priced the sundered
// herself and the side family priced covering
// a burning, half-dead, bleeding, post-
// keeping, fortune-holding, momentum-riding,
// shaken, pinned or staggered ally, but
// covering the cracked cost nothing extra, so
// a packmate could hug the split plates at
// plain price and body-block the gap for
// free. Now the sunderside itself is honestly
// dangerous — spread off the crack, cleanse
// the sunder first, swap the cover out, or
// pay the deeper answer — and a warden beside
// a cracked sister is hunted the same way. A
// sundered enemy beside her is only cracked
// prey's business, sundered two tiles off or
// on the diagonal is only a shadow, her own
// crack is cracked prey and never sunderside,
// a dead ally's plates guard nobody and a
// carried one blocks no gap, and reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane)
// never hunt at the sunderside. Pure read of
// positions and the sundered counter, so
// forecast, resolution and ghost AI (which
// hunts a sunderside warden through the same
// forecast) share it.
export function sundersideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    u.sundered > 0 && dist(u, target) === 1);
}
// Markside Prey (🏷⚔): a defender standing
// beside an ally already painted with a mark
// — the focus fire already called, every
// hunter on the field turning toward the
// paint and the sister crowding it — is
// hunted at +10% hit and +2 damage by main
// strikes and counterattacks, named
// 🏷markside in the forecast. The mark priced
// the painted herself and the side family
// priced covering a burning, half-dead,
// bleeding, post-keeping, fortune-holding,
// momentum-riding, shaken, pinned, staggered
// or cracked ally, but covering the painted
// cost nothing extra, so a packmate could
// hug the marked sister at plain price and
// body-block the called shot for free. Now
// the markside itself is honestly dangerous
// — spread off the paint, let the mark fade
// first, swap the cover out, or pay the
// deeper answer — and a warden beside a
// painted sister is hunted the same way. A
// marked enemy beside her is only the mark's
// business, marked two tiles off or on the
// diagonal is only a shadow, her own paint
// is the mark and never markside, a dead
// ally's paint calls nobody and a carried
// one blocks no shot, and reaction strikes
// (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane)
// never hunt at the markside. Pure read of
// positions and the marked counter, so
// forecast, resolution and ghost AI (which
// hunts a markside warden through the same
// forecast) share it.
export function marksideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    u.marked > 0 && dist(u, target) === 1);
}
// Freshside Prey (💢⚔): a defender standing
// beside an ally carrying a fresh wound —
// the pack already tasting blood there, every
// hunter turning toward the new cut and the
// sister crowding it — is hunted at +10% hit
// and +2 damage by main strikes and
// counterattacks, named 💢freshside in the
// forecast. The fresh wound priced the
// wounded herself and the side family priced
// covering a burning, half-dead, bleeding,
// post-keeping, fortune-holding, momentum-
// riding, shaken, pinned, staggered, cracked
// or painted ally, but covering the freshly
// cut cost nothing extra, so a packmate
// could hug the new wound at plain price and
// body-block the follow-up for free. Now the
// freshside itself is honestly dangerous —
// spread off the wound, let it close first,
// swap the cover out, or pay the deeper
// answer — and a warden beside a freshly cut
// sister is hunted the same way. A fresh
// enemy beside her is only the wound's
// business, fresh two tiles off or on the
// diagonal is only a shadow, her own cut is
// the fresh wound and never freshside, a
// dead ally's wound calls nobody and a
// carried one blocks no shot, and reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane)
// never hunt at the freshside. Pure read of
// positions and the fresh flag, so forecast,
// resolution and ghost AI (which hunts a
// freshside warden through the same
// forecast) share it.
export function freshsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    u.fresh && dist(u, target) === 1);
}
// Starside Prey (🌟⚔): a defender standing
// beside an inspired ally — a sister or
// packmate kindled by a witnessed kill, star-
// fire in her eyes and the keeper crowding
// the light — is hunted at +10% hit and +2
// damage by main strikes and counterattacks,
// named 🌟starside in the forecast. Snuff
// priced the inspired body herself and the
// side family priced covering a burning,
// half-dead, bleeding, post-keeping, fortune-
// holding, momentum-riding, shaken, pinned,
// staggered, cracked, painted or freshly cut
// ally, but covering the kindled cost nothing
// extra, so a packmate could hug the star-
// fire at plain price and body-block for the
// inspired strike for free. Now the starside
// itself is honestly dangerous — spread off
// the light, let the fire gutter first, swap
// the cover out, or pay the deeper answer —
// and a warden beside an inspired sister is
// hunted the same way. An inspired enemy
// beside her is only snuff's business,
// inspired two tiles off or on the diagonal
// is only a shadow, her own fire is snuff and
// never starside, a dead ally's fire calls
// nobody and a carried one blocks no shot,
// and reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity,
// Piercing Crane) never hunt at the starside.
// Pure read of positions and the inspired
// counter, so forecast, resolution and ghost
// AI (which hunts a starside warden through
// the same forecast) share it.
export function starsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    (u.inspired || 0) > 0 && dist(u, target) === 1);
}
// Guardside Prey (🛡⚔): a defender standing
// beside a guarding ally — a sister or
// packmate braced behind her lantern shield,
// eyes on the blow she expects and the keeper
// crowding the brace — is hunted at +10% hit
// and +2 damage by main strikes and
// counterattacks, named 🛡guardside in the
// forecast. Guardbreak priced the braced body
// herself and the side family priced covering
// a burning, half-dead, bleeding, post-keeping,
// fortune-holding, momentum-riding, shaken,
// pinned, staggered, cracked, painted, freshly
// cut or inspired ally, but covering the braced
// cost nothing extra, so a packmate could hug
// the shield at plain price and body-block for
// the riposte for free. Now the guardside
// itself is honestly dangerous — spread off
// the brace, break the guard on purpose, swap
// the cover out, or pay the deeper answer —
// and a warden beside a guarding sister is
// hunted the same way. A guarding enemy beside
// her is only guardbreak's business, guarding
// two tiles off or on the diagonal is only a
// shadow, her own brace is guardbreak and
// never guardside, a dead ally braces nobody
// and a carried one blocks no shot, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing
// Crane) never hunt at the guardside. Pure
// read of positions and the guarding flag, so
// forecast, resolution and ghost AI (which
// hunts a guardside warden through the same
// forecast) share it.
export function guardsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    u.guarding && dist(u, target) === 1);
}
// Tauntside Prey (📣⚔): a defender standing
// beside a taunting ally — a sister or
// packmate mid-shout, lantern raised, every
// eye dragged her way and the keeper crowding
// the challenge — is hunted at +10% hit and
// +2 damage by main strikes and counterattacks,
// named 📣tauntside in the forecast. Answer
// priced the shouting body herself and the
// side family priced covering a burning,
// half-dead, bleeding, post-keeping, fortune-
// holding, momentum-riding, shaken, pinned,
// staggered, cracked, painted, freshly cut,
// inspired or guarding ally, but covering the
// shouter cost nothing extra, so a packmate
// could hug the shout at plain price and ride
// the drawn eye for free. Now the tauntside
// itself is honestly dangerous — spread off
// the shout, let the challenge fade, swap the
// cover out, or pay the deeper answer — and a
// warden beside a taunting sister is hunted
// the same way. A taunting enemy beside her
// is only answer's business, taunting two
// tiles off or on the diagonal is only an
// echo, her own shout is answer and never
// tauntside, a dead ally shouts for nobody
// and a carried one draws no eye, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing
// Crane) never hunt at the tauntside. Pure
// read of positions and the taunting flag, so
// forecast, resolution and ghost AI (which
// prices a tauntside warden through the same
// forecast) share it.
export function tauntsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    u.taunting && dist(u, target) === 1);
}
// Carrierside Prey (🎒⚔): a defender standing
// beside an ally carrying a passenger — a
// sister or packmate with a wounded friend
// on her back, both hands full and the
// keeper crowding the escort — is hunted at
// +10% hit and +2 damage by main strikes and
// counterattacks, named 🎒carrierside in the
// forecast. Carrier Prey priced the carrying
// body herself and the side family priced
// covering a burning, half-dead, bleeding,
// post-keeping, fortune-holding, momentum-
// riding, shaken, pinned, staggered, cracked,
// painted, freshly cut, inspired, guarding
// or taunting ally, but escorting the carrier
// cost nothing extra, so a packmate could hug
// the rescue at plain price and screen the
// passenger for free. Now the carrierside
// itself is honestly dangerous — escort from
// two tiles off, set the passenger down, swap
// the cover out, or pay the deeper answer —
// and a warden beside a carrying sister is
// hunted the same way. A carrying enemy beside
// her is only carrier prey's business, carrying
// two tiles off or on the diagonal is only a
// shadow, her own burden is carrier prey and
// never carrierside, a dead ally carries
// nobody and a carried one escorts no one, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing
// Crane) never hunt at the carrierside. Pure
// read of positions and the carrying flag, so
// forecast, resolution and ghost AI (which
// hunts a carrierside warden through the same
// forecast) share it.
export function carriersideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    u.carrying && dist(u, target) === 1);
}
// Rampageside Prey (👹⚔): a defender standing
// beside an ally on a rampage — a sister or
// packmate who has felled two or more this
// chapter, lantern-light still in her eyes
// and the keeper crowding her shoulder — is
// hunted at +10% hit and +2 damage by main
// strikes and counterattacks, named
// 👹rampageside in the forecast. Rampage Prey
// priced the killer herself and the side
// family priced covering a burning, half-
// dead, bleeding, post-keeping, fortune-
// holding, momentum-riding, shaken, pinned,
// staggered, cracked, painted, freshly cut,
// inspired, guarding, taunting or carrying
// ally, but escorting the rampager cost
// nothing extra, so a packmate could hug the
// storm at plain price and screen the killer
// for free. Now the rampageside itself is
// honestly dangerous — escort from two tiles
// off, swap the cover out, step off her
// shoulder, or pay the deeper answer — and a
// warden beside a rampaging sister is hunted
// the same way. A rampaging enemy beside her
// is only rampage prey's business, one kill
// is only blooded, rampage two tiles off or
// on the diagonal is only a shadow, her own
// rampage is rampage prey and never
// rampageside, a dead ally rampages no more
// and a carried one escorts no one, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing
// Crane) never hunt at the rampageside. Pure
// read of positions and the chapter kill
// count, so forecast, resolution and ghost
// AI (which hunts a rampageside warden
// through the same forecast) share it.
export function rampagesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    (u.rampage || 0) >= 2 && dist(u, target) === 1);
}
// Grudgeside Prey (🧿⚔): a defender standing
// beside an ally holding a grudge — a sister
// or packmate who survived a landed strike
// and remembers exactly whose hand it was,
// eyes never leaving her quarry and the
// keeper crowding her shoulder — is hunted
// at +10% hit and +2 damage by main strikes
// and counterattacks, named 🧿grudgeside in
// the forecast. Grudgefix priced the holder
// herself and the side family priced covering
// a burning, half-dead, bleeding, post-
// keeping, fortune-holding, momentum-riding,
// shaken, pinned, staggered, cracked, painted,
// freshly cut, inspired, guarding, taunting,
// carrying or rampaging ally, but screening
// the rememberer cost nothing extra, so a
// packmate could hug the fixation at plain
// price and bodyguard the revenge for free.
// Now the grudgeside itself is honestly
// dangerous — screen from two tiles off, swap
// the cover out, step off her shoulder, or
// pay the deeper answer — and a warden beside
// a remembering sister is hunted the same
// way. A remembering enemy beside her is only
// grudgefix's business, a grudge two tiles off
// or on the diagonal is only a shadow, her
// own grudge is grudgefix and never
// grudgeside, a dead ally remembers nothing
// and a carried one screens no one, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing
// Crane) never hunt at the grudgeside. Pure
// read of positions and the grudge mark, so
// forecast, resolution and ghost AI (which
// hunts a grudgeside warden through the same
// forecast) share it.
export function grudgesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    (u.grudgeId || 0) > 0 && dist(u, target) === 1);
}
// Chargeside Prey (🏇⚔): a defender standing
// beside an ally carrying a long charge — a
// sister or packmate who truly ran three
// tiles or more and has not spent the run,
// hooves still drumming and the keeper
// crowding her shoulder — is hunted at +10%
// hit and +2 damage by main strikes and
// counterattacks, named 🏇chargeside in the
// forecast. Overextended priced the charger
// herself, Stirred her short-step sister, and
// the side family priced covering a burning,
// half-dead, bleeding, post-keeping, fortune-
// holding, momentum-riding, shaken, pinned,
// staggered, cracked, painted, freshly cut,
// inspired, guarding, taunting, carrying,
// rampaging or remembering ally, but escorting
// the gallop cost nothing extra, so a packmate
// could hug the charge at plain price and
// bodyguard the momentum for free. Now the
// chargeside itself is honestly dangerous —
// escort from two tiles off, swap the cover
// out, step off her shoulder, or pay the
// deeper answer — and a warden beside a
// charging sister is hunted the same way. A
// charging enemy beside her is only
// overextended's business, a short step of one
// or two tiles is only stirred, her own charge
// is overextended and never chargeside, a dead
// ally gallops nowhere and a carried one
// escorts no one, and reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt at
// the chargeside. Pure read of positions and
// the charge counter, so forecast, resolution
// and ghost AI (which hunts a chargeside
// warden through the same forecast) share it.
export function chargesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    (u.charge || 0) >= 3 && dist(u, target) === 1);
}
// Slowside Prey (🐌⚔): a defender standing
// beside a slowed ally — a sister or packmate
// dragging wingdust-heavy feet on the next
// tile, the keeper crowding her shoulder to
// screen the lag — is hunted at +10% hit and
// +2 damage by main strikes and counterattacks,
// named 🐌slowside in the forecast. Slowed Prey
// priced the dusted body herself, and the side
// family priced covering a burning, half-dead,
// bleeding, post-keeping, fortune-holding,
// momentum-riding, shaken, pinned, staggered,
// cracked, painted, freshly cut, inspired,
// guarding, taunting, carrying, rampaging,
// remembering or long-charging ally, but
// escorting the lag cost nothing extra, so a
// packmate could hug the slowed kin at plain
// price and bodyguard the dust for free. Now
// the slowside itself is honestly dangerous:
// escort from two tiles off, cleanse the dust
// with the verse, swap the cover out, or pay
// the deeper answer — and a warden beside a
// slowed sister is hunted the same way on the
// ghosts' phase. A slowed enemy beside her is
// only slowed prey's business, her own slow is
// slowed prey and never slowside, a dead ally
// drags no feet and a carried one screens
// nobody, and reaction strikes (dual follow-
// ups, doubling blows, overwatch, opportunity,
// Piercing Crane) never hunt at the slowside.
// Pure read of positions and the slow counter,
// so forecast, resolution and ghost AI (which
// hunts a slowside warden through the same
// forecast) share it.
export function slowsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    (u.slow || 0) > 0 && dist(u, target) === 1);
}
// Critside Prey (🎇⚔): a defender standing
// beside an ally who just landed a crit —
// a sister or packmate with her lantern still
// swung wide from the blow, the keeper
// crowding her shoulder to screen the
// follow-through — is hunted at +10% hit and
// +2 damage by main strikes and counterattacks,
// named 🎇critside in the forecast. Critter
// Prey priced the critter herself, and the
// side family priced covering a burning,
// half-dead, bleeding, post-keeping,
// fortune-holding, momentum-riding, shaken,
// pinned, staggered, cracked, painted, freshly
// cut, inspired, guarding, taunting, carrying,
// rampaging, remembering, long-charging or
// dust-heavy ally, but escorting the crit
// cost nothing extra, so a packmate could hug
// the critter at plain price and bodyguard
// the swing for free. Now the critside itself
// is honestly dangerous: escort from two
// tiles off, swap the cover out, or pay the
// deeper answer — and a warden beside a
// critting sister is hunted the same way on
// the ghosts' phase. A critting enemy beside
// her is only critter prey's business, her
// own crit is critter prey and never
// critside, a dead ally swings no lantern and
// a carried one screens nobody, and reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane)
// never hunt at the critside. Pure read of
// positions and the critter flag, so forecast,
// resolution and ghost AI (which hunts a
// critside warden through the same forecast)
// share it.
export function critsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.critter && dist(u, target) === 1);
}
// Bloodside Prey (🗡⚔): a defender standing
// beside an ally who just felled a foe with a
// main strike — a sister or packmate with
// blood still on her lantern, the keeper
// crowding her shoulder to screen the
// follow-through — is hunted at +10% hit and
// +2 damage by main strikes and counterattacks,
// named 🗡bloodside in the forecast. Blooded
// Prey priced the killer herself, rampageside
// priced escorting the two-kill rampager, and
// the side family priced covering a burning,
// half-dead, bleeding, post-keeping,
// fortune-holding, momentum-riding, shaken,
// pinned, staggered, cracked, painted, freshly
// cut, inspired, guarding, taunting, carrying,
// remembering, long-charging, dust-heavy or
// critting ally, but escorting the fresh
// killer cost nothing extra, so a packmate
// could hug her at plain price and bodyguard
// the kill for free. Now the bloodside itself
// is honestly dangerous: escort from two
// tiles off, swap the cover out, or pay the
// deeper answer — and a warden beside a
// blooded sister is hunted the same way on
// the ghosts' phase. A blooded enemy beside
// her is only blooded prey's business, her
// own kill is blooded prey and never
// bloodside, a dead ally swings no lantern and
// a carried one screens nobody, and reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane)
// never hunt at the bloodside. Pure read of
// positions and the blooded flag, so forecast,
// resolution and ghost AI (which hunts a
// bloodside warden through the same forecast)
// share it.
export function bloodsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.blooded && dist(u, target) === 1);
}
// Reactedside Prey (🪤⚔): a defender standing
// beside an ally who just landed a reaction
// strike — overwatch, opportunity, dual,
// doubling or counter, her trap sprung and
// her guard still turned toward the victim —
// is hunted at +10% hit and +2 damage by main
// strikes and counterattacks, named
// 🪤reactedside in the forecast. Reacted Prey
// priced the reactor herself and whiffed prey
// priced the reactor who missed, but escorting
// the sprung trap cost nothing extra, so a
// packmate could hug her at plain price and
// screen the follow-through for free. Now the
// reactedside itself is honestly dangerous:
// escort from two tiles off, swap the cover
// out, or pay the deeper answer — and a
// warden beside a reacted sister is hunted
// the same way on the ghosts' phase. A
// reacted enemy beside her is only reacted
// prey's business, her own reaction is reacted
// prey and never reactedside, an ally whose
// reaction whiffed is whiffed prey's business
// and never reactedside, a dead ally springs
// no trap and a carried one screens nobody,
// and reaction strikes never hunt at the
// reactedside. Pure read of positions and the
// reacted flag, so forecast, resolution and
// ghost AI share it.
export function reactedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.reacted && !u.whiffed && dist(u, target) === 1);
}
// Whiffedside Prey (🍃⚔): a defender standing
// beside an ally whose reaction strike just
// missed — overwatch, opportunity, dual,
// doubling or counter swung at empty air, her
// weapon still recovering and her eyes still
// on the one who slipped past — is hunted at
// +10% hit and +2 damage by main strikes and
// counterattacks, named 🍃whiffedside in the
// forecast. Whiffed Prey priced the misser
// herself and reactedside priced escorting a
// sprung trap, but escorting the empty swing
// cost nothing extra, so a packmate could
// hug her at plain price and cover the
// recovery for free. Now the whiffedside
// itself is honestly dangerous: escort from
// two tiles off, swap the cover out, or pay
// the deeper answer — and a warden beside a
// whiffed sister is hunted the same way on
// the ghosts' phase. A whiffed enemy beside
// her is only whiffed prey's business, her
// own whiff is whiffed prey and never
// whiffedside, an ally whose reaction landed
// is reactedside's business and never
// whiffedside, a dead ally swings at nothing
// and a carried one screens nobody, and
// reaction strikes never hunt at the
// whiffedside. Pure read of positions and the
// whiffed flag, so forecast, resolution and
// ghost AI share it.
export function whiffedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.whiffed && !u.reacted && dist(u, target) === 1);
}
// Shovedside Prey (🫸⚔): a defender standing
// beside an ally just shoved one tile back —
// lantern still swinging, feet still finding
// the tile the push gave her — is hunted at
// +10% hit and +2 damage by main strikes and
// counterattacks, named 🫸shovedside in the
// forecast. Shoved Prey priced the shoved
// body herself, but escorting the reeling
// ally cost nothing extra, so a packmate
// could hug her at plain price and screen
// the recovery for free. Now the shovedside
// itself is honestly dangerous: escort from
// two tiles off, swap the cover out, or pay
// the deeper answer — and a warden beside a
// shoved sister is hunted the same way on
// the ghosts' phase. A shoved enemy beside
// her is only shoved prey's business, her
// own shove is shoved prey and never
// shovedside, a dead ally reels for nobody
// and a carried one screens nobody, and
// reaction strikes never hunt at the
// shovedside. Pure read of positions and the
// shoved flag, so forecast, resolution and
// ghost AI share it.
export function shovedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.shoved && dist(u, target) === 1);
}
// Slammedside Prey (🧱⚔): a defender standing
// beside an ally just slammed into a wall —
// paper still ringing from the masonry, one
// hand braced on the stones — is hunted at
// +10% hit and +2 damage by main strikes and
// counterattacks, named 🧱slammedside in the
// forecast. Slammed Prey priced the slammed
// body herself, but escorting the dazed ally
// cost nothing extra, so a packmate could
// hug her at plain price and screen the
// recovery for free. Now the slammedside
// itself is honestly dangerous: escort from
// two tiles off, swap the cover out, or pay
// the deeper answer — and a warden beside a
// slammed sister is hunted the same way on
// the ghosts' phase. A slammed enemy beside
// her is only slammed prey's business, her
// own slam is slammed prey and never
// slammedside, a dead ally rings for nobody
// and a carried one screens nobody, and
// reaction strikes never hunt at the
// slammedside. Pure read of positions and the
// slammed flag, so forecast, resolution and
// ghost AI share it.
export function slammedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.slammed && dist(u, target) === 1);
}
// Splashedside Prey (💦⚔): a defender standing
// beside an ally just splashed by overflow —
// paper still dripping from the pour-in, one
// sleeve wrung out over the stones — is hunted
// at +10% hit and +2 damage by main strikes
// and counterattacks, named 💦splashedside in
// the forecast. Splashed Prey priced the
// soaked body herself, but escorting the wet
// ally cost nothing extra, so a packmate could
// hug her at plain price and screen the drying
// for free. Now the splashedside itself is
// honestly dangerous: escort from two tiles
// off, swap the cover out, or pay the deeper
// answer — and a warden beside a splashed
// sister is hunted the same way on the ghosts'
// phase. A splashed enemy beside her is only
// splashed prey's business, her own soaking is
// splashed prey and never splashedside, a dead
// ally drips for nobody and a carried one
// screens nobody, and reaction strikes never
// hunt at the splashedside. Pure read of
// positions and the splashed flag, so forecast,
// resolution and ghost AI share it.
export function splashedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.splashed && dist(u, target) === 1);
}
// Pincerside Prey (🗜⚔):
// a defender standing beside
// a sister clamped between
// two enemies on opposite
// tiles — the pincer jaws
// shut on her — is hunted
// at +10% hit and +2 damage
// by main strikes and
// counterattacks, named
// 🗜pincerside in the
// forecast. Pincer priced
// the clamp itself, and
// surroundedside priced
// escorting a sister with
// any two enemies at her
// shoulder, but the sister
// screening the truly
// clamped one paid no more
// than screening a merely
// corner-pressed one, so
// parking against the jaws
// was always the free line.
// Now the pincerside itself
// is honestly dangerous:
// screen from two tiles
// off, break one jaw first,
// or pay the deeper answer
// — and a warden beside a
// clamped packmate is
// hunted the same way on
// the ghosts' phase. A
// corner-pressed sister —
// two enemies on adjacent
// tiles, no opposite pair —
// opens nothing beyond
// surroundedside, one jaw
// alone is no clamp, a
// clamped enemy beside her
// is only pincer business,
// a clamped sister two
// tiles off or on the
// diagonal is only a
// shadow, a dead ally
// screens nobody and a
// carried one neither, and
// reaction strikes never
// hunt at the pincerside.
// Pure read of positions,
// so forecast, resolution
// and ghost AI share it.
export function pincersideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  const clamped = u => [[1, 0], [0, 1]].some(([dx, dy]) =>
    foes.some(e => e.x === u.x + dx && e.y === u.y + dy) &&
    foes.some(e => e.x === u.x - dx && e.y === u.y - dy));
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 && clamped(u));
}
// Shrineshadow Prey (🛕⚔):
// a defender standing
// beside a sister already
// pressed by an enemy
// standing on the shrine
// — incense smoke, a
// bell still swinging,
// the shrine's own
// shadow leaning over
// her — is hunted at
// +10% hit and +2
// damage by main strikes
// and counterattacks,
// named 🛕shrineshadow
// in the forecast.
// Shrine prey priced the
// sitter on the stones
// and shrineside priced
// escorting her, but the
// keeper screening the
// sister with the shrine
// foe at her elbow paid
// nothing, so parking on
// her shoulder was
// always the free line.
// Now the shrineshadow
// itself is honestly
// dangerous: pull the
// sister off the shrine
// steps, drive the
// sitter off the
// stones, swap the
// keeper away, step off
// her shoulder, or pay
// the deeper answer —
// and a warden beside a
// packmate pressed by a
// ghost on the shrine is
// hunted the same way on
// the ghosts' phase. A
// shrine foe pressing a
// far sister is only a
// distant bell, a shrine
// foe beside the keeper
// herself is shrine
// prey's own business
// and never opens the
// side, a foe beside the
// sister but off the
// stones presses nobody,
// a flying foe drifts
// over the roof and
// casts no shadow, a
// dead ally screens
// nobody and a carried
// one neither, and
// reaction strikes never
// hunt at the
// shrineshadow. Pure
// read of positions and
// the map, so forecast,
// resolution and ghost
// AI share it.
export function shrineshadowFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    foes.some(e => !e.fly && !e.carriedBy && dist(e, u) === 1 &&
      run.map[e.y][e.x] === 'S'));
}
// Wardshadow Prey (⛨⚔):
// a defender standing
// beside a sister already
// pressed by an enemy in
// ward stance — lantern
// raised, the ward's
// circle leaning over
// her — is hunted at
// +10% hit and +2
// damage by main
// strikes and
// counterattacks, named
// ⛨wardshadow in the
// forecast. Wardbreak
// priced the warding
// body herself and
// watchside priced
// escorting her, but
// the keeper screening
// the sister with the
// warding foe at her
// elbow paid nothing,
// so parking on her
// shoulder inside the
// ward's shadow was
// always the free line.
// Now the wardshadow
// itself is honestly
// dangerous: pull the
// sister out of the
// ward's reach, break
// the ward with a
// landed strike, swap
// the keeper away, step
// off her shoulder, or
// pay the deeper answer
// — and a warden beside
// a packmate pressed by
// a warding ghost is
// hunted the same way
// on the ghosts' phase.
// A warding foe
// pressing a far sister
// is only a distant
// chime of the lantern,
// a warding foe beside
// the keeper herself is
// wardbreak's own
// business and never
// opens the side, a foe
// beside the sister but
// unwarded presses
// nobody, a warding
// ally beside the
// sister is watchside's
// affair, a dead ally
// screens nobody and a
// carried one neither,
// and reaction strikes
// never hunt at the
// wardshadow. The
// stance travels, so a
// flying warding foe
// still casts the
// shadow. Pure read of
// positions and the
// warding flag, so
// forecast, resolution
// and ghost AI share it.
export function wardshadowFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy && dist(u, target) === 1 &&
    foes.some(e => e.warding && !e.carriedBy && dist(e, u) === 1));
}
// Guardshadow Prey (🏰⚔):
// a defender standing
// beside a sister already
// pressed by an enemy in
// guard stance — shield
// planted, weight set,
// the brace itself
// leaning over her — is
// hunted at +10% hit and
// +2 damage by main
// strikes and
// counterattacks, named
// 🏰guardshadow in the
// forecast. Guardbreak
// priced the braced body
// herself and guardside
// priced escorting her,
// but the keeper
// screening the sister
// with the braced foe at
// her elbow paid
// nothing, so parking on
// her shoulder inside
// the shield's shadow
// was always the free
// line. Now the
// guardshadow itself is
// honestly dangerous:
// pull the sister out of
// the brace's reach,
// break the guard with a
// landed strike, swap
// the keeper away, step
// off her shoulder, or
// pay the deeper answer
// — and a warden beside
// a packmate pressed by
// a guarding ghost is
// hunted the same way on
// the ghosts' phase. A
// braced foe pressing a
// far sister is only a
// distant creak of
// leather, a braced foe
// beside the keeper
// herself is
// guardbreak's own
// business and never
// opens the side, a foe
// beside the sister but
// unbraced presses
// nobody, a guarding
// ally beside the sister
// is guardside's affair,
// a dead ally screens
// nobody and a carried
// one neither, and
// reaction strikes never
// hunt at the
// guardshadow. The
// stance travels, so a
// flying braced foe
// still casts the
// shadow. Pure read of
// positions and the
// guarding flag, so
// forecast, resolution
// and ghost AI share it.
export function guardshadowFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy && dist(u, target) === 1 &&
    foes.some(e => e.guarding && !e.carriedBy && dist(e, u) === 1));
}
// Bridgeshadow Prey (🌁⚔):
// a defender standing
// beside a sister already
// pressed by an enemy
// holding the paper
// bridge — planks
// creaking, black water
// below, the crossing
// itself leaning over
// her — is hunted at
// +10% hit and +2
// damage by main strikes
// and counterattacks,
// named 🌁bridgeshadow
// in the forecast.
// Bridgehead priced the
// crossing body under
// ranged fire and
// bridgeside priced
// escorting her, but the
// keeper screening the
// sister with the bridge
// foe at her elbow paid
// nothing, so parking on
// her shoulder at the
// chokepoint was always
// the free line. Now the
// bridgeshadow itself is
// honestly dangerous:
// pull the sister off
// the crossing's reach,
// shove the holder off
// the planks, swap the
// keeper away, step off
// her shoulder, or pay
// the deeper answer —
// and a warden beside a
// packmate pressed by a
// ghost on the bridge is
// hunted the same way on
// the ghosts' phase. A
// bridge foe pressing a
// far sister is only a
// creak, a bridge foe
// beside the keeper
// herself is bridgehead's
// own business and never
// opens the side, a foe
// beside the sister but
// off the planks presses
// nobody, a flying foe
// drifts over the rails
// and casts no shadow, a
// dead ally screens
// nobody and a carried
// one neither, and
// reaction strikes never
// hunt at the
// bridgeshadow. Pure
// read of positions and
// the map, so forecast,
// resolution and ghost
// AI share it.
export function bridgeshadowFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    foes.some(e => !e.fly && !e.carriedBy && dist(e, u) === 1 &&
      run.map[e.y][e.x] === 'B'));
}
// Chargeshadow Prey (🐎⚔):
// a defender standing
// beside a sister already
// pressed by a fully
// charged enemy — three
// strides of momentum
// coiled at her elbow,
// the next blow already
// falling in everything
// but name — is hunted
// at +10% hit and +2
// damage by main strikes
// and counterattacks,
// named 🐎chargeshadow
// in the forecast.
// Overextended priced
// the fully charged
// striker herself,
// chargeside priced
// escorting a charged
// ally and stirredside a
// half-charged one, but
// the keeper screening
// the sister with the
// coiled foe at her
// elbow paid nothing, so
// parking on her
// shoulder was always
// the free line. Now the
// chargeshadow itself is
// honestly dangerous:
// pull the sister out of
// the coil's reach, bait
// the charge out, swap
// the keeper away, step
// off her shoulder, or
// pay the deeper answer
// — and a warden beside
// a packmate pressed by
// a fully charged ghost
// is hunted the same way
// on the ghosts' phase.
// A charged foe pressing
// a far sister is only
// a held breath, a
// charged foe beside the
// keeper herself is
// overextended's own
// business and never
// opens the side, a foe
// beside the sister at
// half charge presses
// nobody, a dead ally
// screens nobody and a
// carried one neither,
// and reaction strikes
// never hunt at the
// chargeshadow. Pure
// read of positions and
// charge, so forecast,
// resolution and ghost
// AI share it.
export function chargeshadowFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy && dist(u, target) === 1 &&
    foes.some(e => !e.carriedBy && (e.charge || 0) >= 3 &&
      dist(e, u) === 1));
}
// Tauntshadow Prey (🗣⚔):
// a defender standing
// beside a sister already
// pressed by an enemy in
// taunt stance — the
// shout still ringing at
// the sister's elbow —
// is hunted at +10% hit
// and +2 damage by main
// strikes and
// counterattacks, named
// 🗣tauntshadow in the
// forecast. Answer
// priced striking the
// shouter herself and
// tauntside priced
// escorting her, but the
// keeper screening the
// sister with the shout
// at her elbow paid
// nothing, so parking on
// her shoulder was
// always the free line.
// Now the tauntshadow
// itself is honestly
// dangerous: answer the
// shouter first, pull
// the sister off her
// elbow, swap the keeper
// away, step off her
// shoulder, or pay the
// deeper answer — and a
// warden beside a
// packmate pressed by a
// ghost in taunt stance
// is hunted the same way
// on the ghosts' phase.
// The shout never drags
// the striker who hunts
// her — that striker
// stands on the
// shouter's own side —
// so main strikes and
// counterattacks both
// hunt at the full
// +10%/+2. A shouter
// pressing a far sister
// is only an echo, a
// shouter beside the
// keeper herself is
// answer's own business
// and never opens the
// side, a foe beside
// the sister without
// the shout presses
// nobody, the sister
// shouting herself is
// tauntside, a dead ally
// screens nobody and a
// carried one neither,
// and reaction strikes
// never hunt in the
// tauntshadow. Pure read
// of positions and the
// taunting flag, so
// forecast, resolution
// and ghost AI share it.
export function tauntshadowFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    foes.some(e => !!e.taunting && !e.carriedBy && dist(e, u) === 1));
}
// Fortuneshadow Prey (🍀⚔):
// a defender standing
// beside a sister already
// pressed by an enemy
// holding banked fortune
// — the missed blow still
// owed its answer, the
// clover leaning over
// the sister — is hunted
// at +10% hit and +2
// damage by main strikes
// and counterattacks,
// named 🍀fortuneshadow
// in the forecast.
// Fortune priced the
// holder's next blow,
// luckbreak priced
// hitting her before she
// cashes it and luckside
// priced escorting her,
// but the keeper
// screening the sister
// with the holder at her
// elbow paid nothing, so
// parking on her
// shoulder was always
// the free line. Now the
// fortuneshadow itself
// is honestly dangerous:
// break the holder's
// fortune first, pull
// the sister off her
// elbow, swap the keeper
// away, step off her
// shoulder, or pay the
// deeper answer — and a
// warden beside a
// packmate pressed by a
// ghost holding fortune
// is hunted the same way
// on the ghosts' phase.
// A holder pressing a
// far sister is only a
// draught, a holder
// beside the keeper
// herself is luckbreak's
// own business and never
// opens the side, a foe
// beside the sister
// without fortune
// presses nobody, the
// sister holding fortune
// herself is luckside,
// a dead ally screens
// nobody and a carried
// one neither, and
// reaction strikes never
// hunt in the
// fortuneshadow. Pure
// read of positions and
// the fortune flag, so
// forecast, resolution
// and ghost AI share it.
export function fortuneshadowFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    foes.some(e => !!e.fortune && !e.carriedBy && dist(e, u) === 1));
}
// Momentumshadow Prey (💨⚔):
// a defender standing
// beside a sister already
// pressed by an enemy
// riding momentum — the
// banked blow still
// humming in her swing,
// the slipstream leaning
// over the sister — is
// hunted at +10% hit and
// +2 damage by main
// strikes and
// counterattacks, named
// 💨momentumshadow in
// the forecast. Momentum
// priced the rider's
// next blow, momentum-
// break priced hitting
// her before she spends
// it and momentside
// priced escorting her,
// but the keeper
// screening the sister
// with the rider at her
// elbow paid nothing, so
// parking on her
// shoulder was always
// the free line. Now the
// momentumshadow itself
// is honestly dangerous:
// break the rider's
// momentum first, pull
// the sister off her
// elbow, swap the keeper
// away, step off her
// shoulder, or pay the
// deeper answer — and a
// warden beside a
// packmate pressed by a
// ghost riding momentum
// is hunted the same way
// on the ghosts' phase.
// A rider pressing a far
// sister is only a
// draught, a rider beside
// the keeper herself is
// momentum-break's own
// business and never
// opens the side, a foe
// beside the sister
// without momentum
// presses nobody, the
// sister riding momentum
// herself is momentside,
// a dead ally screens
// nobody and a carried
// one neither, and
// reaction strikes never
// hunt in the
// momentumshadow. Pure
// read of positions and
// the momentum flag, so
// forecast, resolution
// and ghost AI share it.
export function momentumshadowFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    foes.some(e => !!e.momentum && !e.carriedBy && dist(e, u) === 1));
}
// Bambooshadow Prey (🎋⚔):
// a defender standing
// beside a sister already
// shadowed by an enemy
// lurking in the bamboo
// — stalks parted, a
// blade half-seen, the
// grove itself leaning
// over her — is hunted
// at +10% hit and +2
// damage by main strikes
// and counterattacks,
// named 🎋bambooshadow
// in the forecast.
// Ambush priced the
// striker hidden in the
// grove, flush priced
// the defender flushed
// out of it and
// bambooside priced
// escorting her, but the
// keeper screening the
// sister with the grove
// foe at her elbow paid
// nothing, so parking on
// her shoulder was
// always the free line.
// Now the bambooshadow
// itself is honestly
// dangerous: pull the
// sister out of the
// grove's reach, flush
// the lurker out, swap
// the keeper away, step
// off her shoulder, or
// pay the deeper answer
// — and a warden beside
// a packmate shadowed
// by a ghost in the
// bamboo is hunted the
// same way on the
// ghosts' phase. A grove
// foe shadowing a far
// sister is only a
// rustle, a grove foe
// beside the keeper
// herself is ambush's
// own business and never
// opens the side, a foe
// beside the sister but
// out of the bamboo
// shadows nobody, a
// flying foe drifts over
// the stalks and casts
// no shadow, a dead
// ally screens nobody
// and a carried one
// neither, and reaction
// strikes never hunt at
// the bambooshadow. Pure
// read of positions and
// the map, so forecast,
// resolution and ghost
// AI share it.
export function bambooshadowFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    foes.some(e => !e.fly && !e.carriedBy && dist(e, u) === 1 &&
      run.map[e.y][e.x] === 'F'));
}
// Highside Prey (🏔⚔):
// a defender standing
// beside a sister already
// loomed over by an enemy
// planted on a lantern
// hill — crest taken,
// silhouette against the
// sky, the slope hers —
// is hunted at +10% hit
// and +2 damage by main
// strikes and
// counterattacks, named
// 🏔highside in the
// forecast. High ground
// priced the striker on
// the crest, hilltop
// priced the crest
// holder herself and
// hilltopside priced
// escorting her, but the
// keeper screening the
// sister under the crest
// paid nothing, so
// parking on her
// shoulder was always
// the free line. Now the
// highside itself is
// honestly dangerous:
// pull the sister off
// the slope, drive the
// crest-holder down,
// swap the keeper out,
// step off her shoulder,
// or pay the deeper
// answer — and a warden
// beside a packmate
// loomed over by a ghost
// on the hill is hunted
// the same way on the
// ghosts' phase. A crest
// looming over a far
// sister is only a
// shadow, a crest beside
// the keeper herself is
// high ground's own
// business and never
// opens the side, a foe
// beside the sister but
// off the hill looms
// over nobody, a flying
// foe drifts over the
// stone and holds no
// crest, a dead ally
// screens nobody and a
// carried one neither,
// and reaction strikes
// never hunt at the
// highside. Pure read of
// positions and the map,
// so forecast,
// resolution and ghost
// AI share it.
export function highsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    foes.some(e => !e.fly && dist(e, u) === 1 &&
      run.map[e.y][e.x] === 'H'));
}
// Aimlineside Prey (✛⚔):
// a defender standing
// beside a sister already
// held in an enemy's aim
// — the foe has spent
// the breath, the line
// is drawn and the shot
// is coming — is hunted
// at +10% hit and +2
// damage by main strikes
// and counterattacks,
// named ✛aimlineside in
// the forecast. Spoil
// priced landing a blow
// on the aiming foe
// herself, watchside
// priced escorting the
// aiming ally, and
// watchlineside priced
// screening the sister
// under an overwatch
// line, but the keeper
// screening the sister
// under a held aim paid
// nothing, so parking on
// her shoulder was always
// the free line. Now the
// aimline itself is
// honestly dangerous:
// break the aim, pull
// the sister off the
// line, swap the keeper
// out, step off her
// shoulder, or pay the
// deeper answer — and a
// warden beside a
// packmate held in a
// ghost's aim is hunted
// the same way on the
// ghosts' phase. An aim
// held on a far sister
// is only a shadow, an
// aim held on the keeper
// herself is spoil's own
// business and never
// opens the side, a foe
// in range but not
// aiming draws no line,
// a dead ally screens
// nobody and a carried
// one neither, and
// reaction strikes never
// hunt at the aimline.
// Pure read of stance,
// range and sight, so
// forecast, resolution
// and ghost AI share it.
export function aimlinesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    foes.some(e => e.aiming && canHit(run, e, u)));
}
// Backside Prey (🗡⚔):
// a defender standing
// beside a sister whose
// back is already turned
// to a living enemy —
// the foe stands on the
// very tile she is not
// watching, knife already
// drawn — is hunted at
// +10% hit and +2 damage
// by main strikes and
// counterattacks, named
// 🗡backside in the
// forecast. Backstab
// priced the strike
// landing from behind her
// and dreadside priced
// screening the sister a
// giant looms over, but
// the keeper screening
// the sister who cannot
// see the knife paid
// nothing, so parking on
// her shoulder was always
// the free line. Now the
// backside itself is
// honestly dangerous:
// turn the sister to face
// the knife, pull her
// off the tile, swap the
// keeper out, step off
// her shoulder, or pay
// the deeper answer —
// and a warden beside a
// packmate whose back is
// turned is hunted the
// same way on the
// ghosts' phase. A foe
// behind a far sister is
// only a shadow, a foe
// behind the keeper
// herself is backstab's
// own business and never
// opens the side, a foe
// she is watching or
// standing beside her
// opens nothing, a dead
// ally screens nobody
// and a carried one
// neither, and reaction
// strikes never hunt at
// the backside. Pure read
// of positions and
// facing, so forecast,
// resolution and ghost AI
// share it.
export function backsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    foes.some(e => e.x === u.x - u.face && e.y === u.y));
}
// Dreadside Prey (👹⚔):
// a defender standing
// beside a sister a giant
// enemy looms over — a
// living brute or the
// Keeper himself stands
// beside her, so the
// shadow is already cast
// — is hunted at +10% hit
// and +2 damage by main
// strikes and
// counterattacks, named
// 👹dreadside in the
// forecast. Giant-slayer
// priced striking the
// giant herself and
// giantside priced
// screening a giant ally,
// but the keeper screening
// the sister under the
// giant's shadow paid
// nothing, so parking on
// her shoulder was always
// the free line. Now the
// dreadside itself is
// honestly dangerous: pull
// the sister out from
// under the brute, swap
// the keeper out, step off
// her shoulder, or pay the
// deeper answer — and a
// warden beside a packmate
// a giant looms over is
// hunted the same way on
// the ghosts' phase. A
// giant looming over a far
// sister is only a shadow,
// a giant beside the
// keeper herself is
// giant-slayer's own
// business and never opens
// the side, a merely
// anchored small enemy
// looms over nobody, a
// dead ally screens nobody
// and a carried one
// neither, and reaction
// strikes never hunt at
// the dreadside. Pure read
// of positions and the
// giant frame, so
// forecast, resolution and
// ghost AI share it.
export function dreadsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    foes.some(e => giantFrame(e) && dist(e, u) === 1));
}
// Rememberedside Prey (🪢⚔):
// a defender standing beside
// a sister an enemy
// remembers — some living
// foe holds a grudge
// against her by name, so
// the knot is already tied
// — is hunted at +10% hit
// and +2 damage by main
// strikes and
// counterattacks, named
// 🪢rememberedside in the
// forecast. Grudge priced
// the rememberer's own
// revenge, grudgefix priced
// the rememberer herself
// and grudgeside priced
// screening a remembering
// ally, but the keeper
// screening the remembered
// sister paid nothing, so
// parking on her shoulder
// was always the free line.
// Now the rememberedside
// itself is honestly
// dangerous: knock the
// grudge out of the
// rememberer first, swap
// the keeper out, step off
// her shoulder, or pay the
// deeper answer — and a
// warden beside a
// remembered packmate is
// hunted the same way on
// the ghosts' phase. A
// grudge against a far
// sister is only a shadow,
// a grudge against the
// keeper herself is
// grudge's own business
// and never stacks the
// side, a dead or carried
// rememberer remembers
// nothing, a dead ally
// screens nobody and a
// carried one neither, and
// reaction strikes never
// hunt at the
// rememberedside. Pure
// read of positions and
// the grudge mark, so
// forecast, resolution and
// ghost AI share it.
export function rememberedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    foes.some(e => (e.grudgeId || 0) === u.id));
}
// Watchlineside Prey (🔦⚔):
// a defender standing beside
// a sister an enemy
// snap-shot already covers
// — a foe on overwatch who
// can strike her where she
// stands, so the lane is
// already drawn — is hunted
// at +10% hit and +2 damage
// by main strikes and
// counterattacks, named
// 🔦watchlineside in the
// forecast. Overwatch priced
// the mover who crossed the
// lane, and watchbreak
// priced the watcher
// herself, but the keeper
// screening the sister
// already standing under
// the drawn line paid
// nothing, so parking on
// her shoulder was always
// the free line. Now the
// watchlineside itself is
// honestly dangerous: break
// the watch first, swap the
// keeper out, step off her
// shoulder, or pay the
// deeper answer — and a
// warden beside a covered
// packmate is hunted the
// same way on the ghosts'
// phase. A watcher out of
// reach is only a shadow, a
// foe merely in range but
// not watching draws no
// line, her own covered
// ground never stacks the
// side, a dead or carried
// watcher covers nothing, a
// dead ally screens nobody
// and a carried one
// neither, and reaction
// strikes never hunt at
// the watchlineside. Pure
// read of stance and reach,
// so forecast, resolution
// and ghost AI share it.
export function watchlinesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    foes.some(e => e.overwatch && canHit(run, e, u)));
}
// Doublingside Prey (⏩⚔):
// a defender standing beside
// a sister a faster foe
// already reaches — an
// enemy 4+ SPD over her
// who can strike her where
// she stands, so the second
// blow is already owed —
// is hunted at +10% hit and
// +2 damage by main
// strikes and
// counterattacks, named
// ⏩doublingside in the
// forecast. Doubling priced
// the speed gap itself, but
// the keeper screening the
// sister already standing
// under the faster blade
// paid nothing, so parking
// on her shoulder was
// always the free line.
// Now the doublingside
// itself is honestly
// dangerous: break the
// faster foe's reach first,
// swap the keeper out, step
// off her shoulder, or pay
// the deeper answer — and a
// warden beside an outsped
// packmate is hunted the
// same way on the ghosts'
// phase. A foe only 3 SPD
// over her opens no side, a
// faster foe out of reach
// is only a shadow, her own
// doubling ground never
// stacks the side, a dead
// or carried faster foe
// reaches nothing, a dead
// ally screens nobody and a
// carried one neither, and
// reaction strikes never
// hunt at the
// doublingside. Pure read
// of speed and reach, so
// forecast, resolution and
// ghost AI share it.
export function doublingsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const foes = living(run, target.side === 'hero' ? 'foe' : 'hero');
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    foes.some(e => e.spd - u.spd >= 4 && canHit(run, e, u)));
}
// Farshotside Prey (🔭⚔):
// a defender standing beside
// a sister an enemy bow
// already covers at full
// draw — a ranged foe who
// can shoot her from three
// or more tiles away — is
// hunted at +10% hit and
// +2 damage by main
// strikes and
// counterattacks, named
// 🔭farshotside in the
// forecast. Farshot priced
// the long shot itself, and
// crossfireside priced the
// sister under two lanes,
// but the keeper screening
// the one already standing
// under a single drawn bow
// paid nothing, so parking
// on her shoulder at the
// edge of reach was always
// the free line. Now the
// farshotside itself is
// honestly dangerous: close
// inside the draw first,
// swap the keeper out, step
// off her shoulder, or pay
// the deeper answer — and a
// warden beside a full-draw
// packmate is hunted the
// same way on the ghosts'
// phase. A bow covering her
// from two tiles opens no
// side, a drawn bow on a
// sister farther off is
// only a shadow, her own
// full-draw ground never
// stacks the side, a dead
// or carried bow covers
// nothing, a dead ally
// screens nobody and a
// carried one neither, and
// reaction strikes never
// hunt at the farshotside.
// Pure read of range and
// sight lines, so forecast,
// resolution and ghost AI
// share it.
export function farshotsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const bows = living(run, target.side === 'hero' ? 'foe' : 'hero')
    .filter(e => e.rng[1] >= 3);
  if (!bows.length) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    bows.some(e => dist(e, u) >= 3 && canHit(run, e, u)));
}
// Crossfireside Prey (⌖⚔):
// a defender standing beside
// a sister two enemy firing
// lanes already cover — two
// ranged foes who can both
// shoot her where she
// stands — is hunted at
// +10% hit and +2 damage
// by main strikes and
// counterattacks, named
// ⌖crossfireside in the
// forecast. Crossfire
// priced the attacker's
// own covering shooter
// pinning the target's eye,
// but the sister screening
// the one already standing
// in the lanes paid
// nothing, so parking on
// her shoulder inside the
// beaten zone was always
// the free line. Now the
// crossfireside itself is
// honestly dangerous: break
// a lane first, swap the
// keeper out, step off her
// shoulder, or pay the
// deeper answer — and a
// warden beside a lane-
// covered packmate is
// hunted the same way on
// the ghosts' phase. One
// lane alone opens no
// side, lanes on a sister
// farther off are only a
// shadow, her own covered
// ground never stacks the
// side, a dead or carried
// shooter covers nothing, a
// dead ally screens nobody
// and a carried one
// neither, and reaction
// strikes never hunt at
// the crossfireside. Pure
// read of range and sight
// lines, so forecast,
// resolution and ghost AI
// share it.
export function crossfiresideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const shooters = living(run, target.side === 'hero' ? 'foe' : 'hero')
    .filter(e => e.rng[1] >= 2);
  if (shooters.length < 2) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    shooters.filter(e => dist(e, u) >= 2 && canHit(run, e, u)).length >= 2);
}
// Comboside Prey (♨⚔):
// a defender standing beside
// a sister an enemy has
// combo-locked — the chain
// already threaded through
// her — is hunted at +10%
// hit and +2 damage by
// main strikes and
// counterattacks, named
// ♨comboside in the
// forecast. Combo priced
// the chaser pressing her
// one locked foe again and
// chainbreakside priced
// escorting the chaser
// herself, but the sister
// screening the chased one
// paid nothing, so parking
// on the locked sister's
// shoulder was always the
// free line. Now the
// comboside itself is
// honestly dangerous: sever
// the chain first, swap
// the keeper out, step off
// her shoulder, or pay the
// deeper answer — and a
// warden beside a chased
// packmate is hunted the
// same way on the ghosts'
// phase. A sister nobody
// has locked opens no
// side, a lock on a sister
// farther off is only a
// shadow, her own chased
// thread never stacks the
// side, a dead or carried
// chaser threads nothing, a
// dead ally screens nobody
// and a carried one
// neither, and reaction
// strikes never hunt at
// the comboside. Pure read
// of comboId, so forecast,
// resolution and ghost AI
// share it.
export function combosideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const chasers = living(run, target.side === 'hero' ? 'foe' : 'hero')
    .filter(e => (e.comboId || 0) > 0);
  if (!chasers.length) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    chasers.some(e => e.comboId === u.id));
}
// Lastlanternside Prey (🌆⚔):
// a defender standing beside
// a sister down to her last
// action point — one point
// left and the dusk coming
// on — is hunted at +10%
// hit and +2 damage by
// main strikes and
// counterattacks, named
// 🌆lastlanternside in the
// forecast. Last Lantern
// priced the striker
// spending her final point,
// waitedside priced
// escorting the sister who
// never moved and
// spentside the one with
// nothing left, but the
// sister screening the one
// holding her last point
// paid nothing, so parking
// beside the half-spent
// was always the free line.
// Now the lastlanternside
// itself is honestly
// dangerous: spend her
// point and take the
// spentside price instead,
// swap the keeper out, step
// off her shoulder, or pay
// the deeper answer — and a
// warden beside a
// last-point packmate is
// hunted the same way on
// the ghosts' phase. A
// sister with two points
// still in hand opens no
// side, a spent one is
// spentside's business, an
// idle one waitedside's, a
// last-point enemy beside
// her is only last
// lantern's business, a
// last-point sister two
// tiles off or on the
// diagonal is only a
// shadow, her own last
// point never stacks the
// side, a dead ally
// screens nobody and a
// carried one neither, and
// reaction strikes never
// hunt at the
// lastlanternside. Pure
// read of ap, so forecast,
// resolution and ghost AI
// share it.
export function lastlanternsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && u.ap === 1);
}
// Desperationside Prey (🩹⚔):
// a defender standing beside
// a desperate sister — hp
// at or below 30%, back to
// the wall and swinging
// wild — is hunted at +10%
// hit and +2 damage by
// main strikes and
// counterattacks, named
// 🩹desperationside in the
// forecast, stacking on
// bedside. Desperation
// priced the wounded
// striker herself, bedside
// priced escorting a
// half-health sister and
// executeside escorting a
// dying one, but the sister
// screening the desperate
// one paid only the bedside
// price, so crowding the
// fury was always the free
// line. Now the
// desperationside itself is
// honestly dangerous: heal
// her past three-tenths,
// swap the keeper out, step
// off her shoulder, or pay
// the deeper answer — and a
// warden beside a desperate
// packmate is hunted the
// same way on the ghosts'
// phase. A half-health
// sister keeps only the
// bedside vigil, a dying
// one adds executeside on
// top, a desperate enemy
// beside her is only
// desperation's business, a
// desperate sister two
// tiles off or on the
// diagonal is only a
// shadow, her own
// desperation never stacks
// the side, a dead ally
// screens nobody and a
// carried one neither, and
// reaction strikes never
// hunt at the
// desperationside. Pure
// read of hp, so forecast,
// resolution and ghost AI
// share it.
export function desperationsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && desperate(u));
}
// Spentside Prey (🪫⚔):
// a defender standing beside
// a spent sister — both AP
// gone, lantern guttering,
// nothing left to answer
// with — is hunted at +10%
// hit and +2 damage by
// main strikes and
// counterattacks, named
// 🪫spentside in the
// forecast. Spent hunted
// the exhausted herself,
// and waitedside priced
// escorting the sister who
// never acted, but the
// sister screening the
// truly spent one from the
// next tile paid nothing
// for the empty lantern
// beside her, so parking
// a fresh body against the
// guttered one was always
// the free line. Now the
// spentside itself is
// honestly dangerous:
// screen from two tiles
// off, swap the spent
// sister back first, or
// pay the deeper answer —
// and a warden beside a
// spent packmate is hunted
// the same way on the
// ghosts' phase. Her own
// spent is spent prey and
// never spentside (the
// guttered lantern and its
// edge never stack on one
// body), a spent enemy
// beside her is only
// spent's business, a
// sister with an AP still
// in hand opens nothing, a
// spent sister two tiles
// off or on the diagonal
// is only a shadow, a dead
// ally screens nobody and a
// carried one neither, and
// reaction strikes never
// hunt at the spentside.
// Pure read of the ally's
// AP counter, so forecast,
// resolution and ghost AI
// share it.
export function spentsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (spentFor(target)) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && spentFor(u));
}
// Clusterside Prey (🧲⚔):
// a defender standing beside
// a clustered sister — two
// packmates pressed tile to
// tile around her, elbows
// and lanterns knocking —
// is hunted at +10% hit and
// +2 damage by main strikes
// and counterattacks, named
// 🧲clusterside in the
// forecast. Cluster hunted
// the clustered herself,
// and lone priced the
// opposite extreme, but the
// sister screening the
// huddle from the next tile
// paid nothing for the
// crowd beside her, so
// tucking a third body
// against the pair was
// always the free line.
// Now the clusterside
// itself is honestly
// dangerous: screen from
// two tiles off, let the
// huddle break up first,
// or pay the deeper answer
// — and a warden beside a
// clustered packmate is
// hunted the same way on
// the ghosts' phase. Her
// own cluster is cluster
// prey and never
// clusterside (the huddle
// and its edge never stack
// on one body), a
// clustered enemy beside
// her is only cluster's
// business, a sister with
// a single neighbour opens
// nothing, a clustered
// sister two tiles off or
// on the diagonal is only
// a shadow, a dead ally
// screens nobody and a
// carried one neither, and
// reaction strikes never
// hunt at the clusterside.
// Pure read of the ally's
// neighbours, so forecast,
// resolution and ghost AI
// share it.
export function clustersideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (clusterFor(run, target)) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && clusterFor(run, u));
}
// Giantside Prey (🗿⚔):
// a defender standing beside
// a giant sister — a gate
// brute or the Keeper
// himself, all frame and
// shadow, her club knocking
// against the next tile — is
// hunted at +10% hit and +2
// damage by main strikes
// and counterattacks, named
// 🗿giantside in the
// forecast. Giant-slayer
// hunted the giant herself,
// and every mark had its
// side priced, but the
// sister screening the
// brute from the next tile
// paid nothing for the
// mountain beside her, so
// body-blocking for the
// Keeper was always the
// free line. Now the
// giantside itself is
// honestly dangerous: screen
// from two tiles off, let
// the giant lumber clear
// first, or pay the deeper
// answer — and a warden
// beside a giant packmate
// is hunted the same way on
// the ghosts' phase. Her
// own giant frame is
// giant-slayer prey and
// never giantside (the
// mountain and the hunt
// never stack on one body),
// a giant enemy beside her
// is only giant-slayer's
// business, a small ally
// beside her opens nothing,
// a giant sister two tiles
// off or on the diagonal is
// only a shadow, a dead
// ally screens nobody and a
// carried one neither, and
// reaction strikes never
// hunt at the giantside.
// Pure read of the ally's
// frame, so forecast,
// resolution and ghost AI
// share it.
export function giantsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (giantFrame(target)) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && giantFrame(u));
}
// Pointblankside Prey (🎯⚔):
// a defender standing beside
// a bow-sister — an archer
// whose string is useless at
// arm's length, her quiver
// knocking against the next
// tile — is hunted at +10%
// hit and +2 damage by main
// strikes and
// counterattacks, named
// 🎯pointblankside in the
// forecast. Point-blank prey
// hunted the cornered bow
// herself, and every mark
// had its side priced, but
// the sister screening the
// archer from the next tile
// paid nothing for the bow
// beside her, so body-
// blocking for the paper
// archer was always the
// free line. Now the
// pointblankside itself is
// honestly dangerous: screen
// from two tiles off, let
// the archer step back
// first, or pay the deeper
// answer — and a ghost
// beside a bow-packmate is
// hunted the same way on
// the wardens' phase. Her
// own bow is point-blank
// prey and never
// pointblankside (the bow
// and the hunt never stack
// on one body), a bow-enemy
// beside her is only
// point-blank's business, a
// melee ally beside her
// opens nothing, a
// bow-sister two tiles off
// or on the diagonal is
// only a shadow, a dead
// ally screens nobody and a
// carried one neither, and
// reaction strikes never
// hunt at the
// pointblankside. Pure read
// of the ally's range, so
// forecast, resolution and
// ghost AI share it.
export function pointblanksideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (target.rng[0] >= 2) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && u.rng[0] >= 2);
}
// Shieldbreakside Prey (🛡⚔):
// a defender standing beside
// a shielded ally — a sister
// bright behind her lantern
// shell, dawn-light pooled
// on the tile next door — is
// hunted at +10% hit and +2
// damage by main strikes and
// counterattacks, named
// 🛡shieldbreakside in the
// forecast. Every other
// mark had its side priced:
// fireside, bleedside,
// slowside and the rest all
// hunted the sister screening
// a marked ally, and
// shieldbreak hunted the
// shielded sister herself —
// but the sister screening
// her from the next tile
// paid nothing for the shell
// beside her, so standing
// shoulder to shoulder with
// the shielded warden was
// always the free line. Now
// the shieldbreakside itself
// is honestly dangerous:
// screen from two tiles off,
// let the shell lapse first,
// or pay the deeper answer —
// and a ghost beside a
// shielded packmate is
// hunted the same way on
// the wardens' phase. Her
// own shell is shieldbreak
// and never shieldbreakside
// (the shell and the hunt
// never stack on one body),
// a shielded enemy beside
// her is only shieldbreak's
// business, striking the
// escort never cracks the
// ally's shell, a shielded
// ally two tiles off or on
// the diagonal is only a
// shadow, a dead ally
// screens nobody and a
// carried one neither, and
// reaction strikes never
// hunt at the
// shieldbreakside. Pure read
// of the ally's shield, so
// forecast, resolution and
// ghost AI share it.
export function shieldbreaksideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (shieldbreakFor(target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && shieldbreakFor(u, {}));
}
// Chainbreakside Prey (⛓⚔): a
// defender standing beside a
// combo-locked ally — a
// sister chained onto her
// one prey, lantern swung
// toward the next pressed
// blow — is hunted at +10%
// hit and +2 damage by main
// strikes and counterattacks,
// named ⛓chainbreakside in
// the forecast. The chain
// was priced on the chained
// sister herself: chainbreak
// hunted her and a landed
// main strike severed her
// lock outright — but the
// sister screening her from
// the next tile paid nothing
// for the fixation beside
// her, so body-blocking a
// combo-locked ally was
// always the free line. Now
// the chainbreakside itself
// is honestly dangerous:
// screen from two tiles off,
// break her chain first, or
// pay the deeper answer —
// and a warden beside a
// chained sister is hunted
// the same way on the
// ghosts' phase. Her own
// chain is chainbreak and
// never chainbreakside (the
// lock and the hunt never
// stack on one body), a
// chained enemy beside her
// is only chainbreak's
// business, striking the
// escort never severs the
// ally's chain, a chained
// ally two tiles off or on
// the diagonal is only a
// shadow, a dead ally
// screens nobody and a
// carried one neither, and
// reaction strikes never
// hunt at the chainbreakside.
// Pure read of the ally's
// combo lock, so forecast,
// resolution and ghost AI
// share it.
export function chainbreaksideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (chainbreakFor(target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && chainbreakFor(u, {}));
}
// Corneredside Prey (🧱⚔): a
// defender standing beside a
// cornered ally — a sister
// with black water or stone
// at her back and her side,
// nowhere left to give
// ground — is hunted at +10%
// hit and +2 damage by main
// strikes and counterattacks,
// named 🧱corneredside in
// the forecast. The corner
// was priced on the trapped
// sister herself: cornered
// hunted her wherever the
// walls closed in, and the
// alcove and boxed hunts
// priced her escort when the
// last sides sealed — but
// while one side still stood
// open, the sister screening
// her from that open tile
// paid nothing for the trap
// beside her, so body-
// blocking a cornered ally
// was always the free line.
// Now the corneredside itself
// is honestly dangerous:
// screen from two tiles off,
// pull her out of the corner
// first, or pay the deeper
// answer — and a warden
// beside a cornered sister
// is hunted the same way on
// the ghosts' phase. Her own
// corner is cornered and
// never corneredside (the
// trap and the hunt never
// stack on one body), a
// cornered enemy beside her
// is only cornered's
// business, an ally with one
// side walled is only
// waterside or wallshadow, a
// flying ally drifts over
// the corner and opens no
// side, a cornered ally two
// tiles off or on the
// diagonal is only a shadow,
// a dead ally screens nobody
// and a carried one neither,
// and reaction strikes never
// hunt at the corneredside.
// Pure read of the ally's
// corner, so forecast,
// resolution and ghost AI
// share it.
export function corneredsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (corneredFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && corneredFor(run, u, {}));
}
// Wingclipside Prey (🪽⚔): a
// defender standing beside a
// flying ally — a moth on the
// wing at her shoulder, wings
// beating over the lantern
// light — is hunted at +10% hit
// and +2 damage by main strikes
// and counterattacks, named
// 🪽wingclipside in the
// forecast. The wing was priced
// on the flyer herself:
// wingclip hunted the moth
// wherever she hovered, and
// wingdust slowed the warden
// her dust settled on — but the
// grounded sister screening the
// moth from the tile beside her
// paid nothing extra, so
// body-blocking under a flying
// ally was always the free
// line. Now the wingclipside
// itself is honestly dangerous:
// screen from two tiles off,
// let the moth drift on, or pay
// the deeper answer — and a
// warden beside a flying sister
// is hunted the same way on the
// ghosts' phase. Her own wings
// are wingclip and never
// wingclipside (the clip and
// the hunt never stack on one
// body), a flying enemy beside
// her is only wingclip's
// business, a grounded ally
// opens no side, a flying ally
// two tiles off or on the
// diagonal is only a shadow, a
// dead ally screens nobody and
// a carried one neither, and
// reaction strikes never hunt
// at the wingclipside. Pure
// read of the ally's wings, so
// forecast, resolution and
// ghost AI share it.
export function wingclipsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (wingclipFor(target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && wingclipFor(u, {}));
}
// Surroundedside Prey (🌀⚔): a
// defender standing beside an
// ally pressed by two or more
// living enemies on the tiles
// beside her — a sister who is
// surrounded herself, lantern
// ready to whirl — is hunted at
// +10% hit and +2 damage by main
// strikes and counterattacks,
// named 🌀surroundedside in the
// forecast. Adjacency pressure
// was priced at both ends:
// surrounded sharpened the
// pressed sister's own answer,
// and Encircledside priced the
// escort beside a sister ringed
// by three — but the warden at
// the shoulder of a sister
// pressed by exactly two, close
// enough to share her whirl,
// paid nothing extra, so
// body-blocking beside a
// twice-pressed sister was
// always the free line. Now the
// surroundedside itself is
// honestly dangerous: drive one
// presser off, escort from two
// tiles off, or pay the deeper
// answer — and a warden beside
// a sister ghosts have pressed
// is hunted the same way on the
// ghosts' phase. Her own press
// is surrounded and never
// surroundedside (the whirl and
// the hunt never stack on one
// body), a surrounded enemy
// beside her is only
// surrounded's business, one
// presser opens no side and a
// third presser is encircledside
// stacking honestly on top, a
// surrounded ally two tiles off
// or on the diagonal is only a
// shadow, a dead ally screens
// nobody and a carried one
// neither, and reaction strikes
// never hunt at the
// surroundedside. Pure read of
// the ally's pressers, so
// forecast, resolution and ghost
// AI share it.
export function surroundedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (surroundedFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && surroundedFor(run, u, {}));
}
// Unsteadyside Prey (🫨⚔): a
// defender standing beside an ally
// swaying past half poise — a
// sister who is unsteady prey
// herself, lantern arm trembling
// but her stance not yet broken —
// is hunted at +10% hit and +2
// damage by main strikes and
// counterattacks, named
// 🫨unsteadyside in the forecast.
// The poise chain was priced at
// both ends on the body itself:
// past half is unsteady, broken
// is staggered, and Staggerside
// priced the escort beside the
// broken sister — but the warden
// at the shoulder of a swaying
// sister, screening her while she
// could still be steadied, paid
// nothing extra, so body-blocking
// beside a sister one blow from
// the break was always the free
// line. Now the unsteadyside
// itself is honestly dangerous:
// steady her below half, escort
// from two tiles off, or pay the
// deeper answer — and a warden
// beside a sister ghosts have
// swayed is hunted the same way
// on the ghosts' phase. Her own
// sway is unsteady and never
// unsteadyside (the hunts never
// stack on one body), an unsteady
// enemy beside her is only
// unsteady's business, a sister
// below half poise opens no side
// and a broken one is
// staggerside's, an unsteady ally
// two tiles off or on the
// diagonal is only a shadow, a
// dead ally screens nobody and a
// carried one neither, and
// reaction strikes never hunt at
// the unsteadyside. Pure read of
// the ally's poise, so forecast,
// resolution and ghost AI share
// it.
export function unsteadysideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (unsteadyFor(target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && unsteadyFor(u, {}));
}
// Stirredside Prey (👣⚔): a
// defender standing beside an ally
// still carrying a short step — a
// sister who is stirred prey
// herself, lantern still swinging
// from a charge of one or two —
// is hunted at +10% hit and +2
// damage by main strikes and
// counterattacks, named
// 👣stirredside in the forecast.
// The charge chain was priced at
// every length on the body
// itself: still is rooted prey,
// one or two steps is stirred,
// three or more is overextended,
// and Chargeside priced the
// escort beside the full gallop —
// but the warden at the shoulder
// of a half-stepped sister,
// screening the short step with
// still feet of her own, paid
// nothing extra, so body-blocking
// beside a sister caught mid-step
// was always the free line. Now
// the stirredside itself is
// honestly dangerous: let her
// settle or finish the gallop,
// escort from two tiles off, or
// pay the deeper answer — and a
// warden beside a sister ghosts
// have stirred is hunted the same
// way on the ghosts' phase. Her
// own short step is stirred and
// never stirredside (the hunts
// never stack on one body), a
// stirred enemy beside her is
// only stirred's business, a
// sister at a standstill or at
// the full gallop opens no
// stirredside (the gallop is
// chargeside's), a stirred ally
// two tiles off or on the
// diagonal is only a shadow, a
// dead ally screens nobody and a
// carried one neither, and
// reaction strikes never hunt at
// the stirredside. Pure read of
// the ally's charge, so forecast,
// resolution and ghost AI share
// it.
export function stirredsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (stirredFor(target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && stirredFor(u, {}));
}
// Watersideside Prey (🌊⚔): a
// defender standing beside an ally
// on the bank — a sister who is
// waterside prey herself, ground
// footing by black water, neither
// cornered nor on the planks — is
// hunted at +10% hit and +2
// damage by main strikes and
// counterattacks, named
// 🌊watersideside in the
// forecast. Waterside priced the
// sister slipping on the bank
// herself, but the warden at her
// shoulder, screening the bank
// road with dry footing of her
// own, paid nothing extra, so
// body-blocking the shore beside
// a bank-bound sister was always
// the free line. Now the
// watersideside itself is
// honestly dangerous: pull her
// off the bank, escort from two
// tiles off, or pay the deeper
// answer — and a warden beside a
// sister ghosts have shoved to
// the water's edge is hunted the
// same way on the ghosts' phase.
// Her own bank is waterside and
// never watersideside (the hunts
// never stack on one body), a
// bank-bound enemy beside her is
// only waterside's business, a
// sister on the planks or
// cornered against the water is
// bridgehead or cornered prey
// and opens no side, a flying
// sister drifts over the bank and
// screens nobody, a bank ally
// two tiles off or on the
// diagonal is only a shadow, a
// dead ally screens nobody and a
// carried one neither, and
// reaction strikes never hunt at
// the watersideside. Pure read of
// the ally's footing, so
// forecast, resolution and ghost
// AI share it.
export function watersidesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (watersideFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && watersideFor(run, u, {}));
}
// Executeside Prey (⚰⚔): a
// defender standing beside an ally
// on the execute line — hp plus
// shield at a quarter of her max
// or less — is hunted at +10% hit
// and +2 damage by main strikes
// and counterattacks, named
// ⚰executeside in the forecast, on
// top of bedside. Execute priced
// the dying sister herself and
// bedside priced escorting the
// half-wounded, but the warden at
// the shoulder of the nearly dead
// paid bedside's price and no
// more, so screening a sister one
// blow from the coffin was always
// the free line. Now the
// executeside itself is honestly
// dangerous: heal her off the
// line, shield her over it —
// dawn's shield honestly lifts her
// out — escort from two tiles
// off, or pay the deeper answer —
// and a warden beside a sister
// ghosts have brought to the line
// is hunted the same way on the
// ghosts' phase. Her own execute
// line is execute and never
// executeside (the hunts never
// stack on one body), a dying
// enemy beside her is only
// execute's business, a sister
// merely half-wounded is bedside
// alone, a dying ally two tiles
// off or on the diagonal is only
// a shadow, a dead ally is past
// executing and a carried one
// screens nobody, and reaction
// strikes never hunt at the
// executeside. Pure read of the
// ally's pool, so forecast,
// resolution and ghost AI share it.
export function executesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (executeFor(target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && executeFor(u, {}));
}
// Doubleringside Prey (◍⚔): a
// defender standing beside an ally
// ringed twice over — two or more
// living enemies on the inner ring
// two tiles out from her and two
// or more on the outer ring three
// tiles out — is hunted at +10%
// hit and +2 damage by main
// strikes and counterattacks,
// named ◍doubleringside in the
// forecast. Double Ring Prey
// priced the double-ringed sister
// herself, but the warden at her
// shoulder, inside both rings
// entirely, paid nothing for the
// escort, so screening a double-
// ringed sister was always the
// free line. Now the
// doubleringside itself is
// honestly dangerous: step a ring
// hunter off either ring, shove
// one in or out, escort from two
// tiles off, or pay the deeper
// answer — and a warden beside a
// sister ringed twice over by
// ghosts is hunted the same way
// on the ghosts' phase. Her own
// double ring is double ring prey
// and never doubleringside (the
// hunts never stack on one body),
// a double-ringed enemy beside her
// is only double ring prey's
// business, one ring alone rings
// nobody twice, a double-ringed
// ally two tiles off or on the
// diagonal is only a shadow, a
// dead ally is ringed by nobody
// and a carried one screens
// nobody, and reaction strikes
// never hunt at the
// doubleringside. Pure read of
// positions, so forecast,
// resolution and ghost AI share it.
export function doubleringsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (doubleRingFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && doubleRingFor(run, u, {}));
}
// Outerringside Prey (◉⚔): a
// defender standing beside an ally
// with three or more living
// enemies on the outer ring three
// tiles out from her is hunted at
// +10% hit and +2 damage by main
// strikes and counterattacks,
// named ◉outerringside in the
// forecast. Outer Ring Prey priced
// the ringed sister herself, but
// the warden at her shoulder,
// inside the ring entirely, paid
// nothing for the escort, so
// screening an outer-ringed sister
// was always the free line. Now
// the outerringside itself is
// honestly dangerous: step a ring
// hunter off the ring, shove one
// aside, escort from two tiles
// off, or pay the deeper answer —
// and a warden beside a sister
// ringed by ghosts three tiles out
// is hunted the same way on the
// ghosts' phase. Her own outer
// ring is outer ring prey and
// never outerringside (the hunts
// never stack on one body), an
// outer-ringed enemy beside her is
// only outer ring prey's business,
// two ring hunters alone ring
// nobody, an outer-ringed ally two
// tiles off or on the diagonal is
// only a shadow, a dead ally is
// ringed by nobody and a carried
// one screens nobody, and reaction
// strikes never hunt at the
// outerringside. Pure read of
// positions, so forecast,
// resolution and ghost AI share it.
export function outerringsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (outerRingFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && outerRingFor(run, u, {}));
}
// Diagfileside Prey (⧉⚔): a
// defender standing beside an ally
// with two living enemies queued in
// file down one of her diagonals —
// same diagonal, same direction,
// two and three tiles out — is
// hunted at +10% hit and +2 damage
// by main strikes and
// counterattacks, named
// ⧉diagfileside in the forecast.
// Diagonal File Prey priced the
// slant-pressed sister herself, but
// the warden at her shoulder, off
// the slant entirely, paid nothing
// for the escort, so screening a
// slant-pressed sister was always
// the free line. Now the
// diagfileside itself is honestly
// dangerous: step a queued hunter
// off the slant, shove one aside,
// escort from two tiles off, or pay
// the deeper answer — and a warden
// beside a sister with ghosts
// queued down her slant is hunted
// the same way on the ghosts'
// phase. Her own queued slant is
// diagonal file prey and never
// diagfileside (the hunts never
// stack on one body), a
// slant-pressed enemy beside her is
// only diagonal file prey's
// business, one queued hunter alone
// presses nobody, a slant-pressed
// ally two tiles off or on the
// diagonal is only a shadow, a dead
// ally is pressed by nobody and a
// carried one screens nobody, and
// reaction strikes never hunt at
// the diagfileside. Pure read of
// positions, so forecast,
// resolution and ghost AI share it.
export function diagfilesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (diagFileFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && diagFileFor(run, u, {}));
}
// Diagcorridorside Prey (⤢⚔): a
// defender standing beside an ally
// capped at both ends of one of
// her diagonals — living enemies
// northwest and southeast, or
// northeast and southwest, each two
// or three diagonal steps out — is
// hunted at +10% hit and +2 damage
// by main strikes and
// counterattacks, named
// ⤢diagcorridorside in the
// forecast. Diagonal Corridor Prey
// priced the capped sister herself,
// but the warden at her shoulder,
// off the slant entirely, paid
// nothing for the escort, so
// screening a capped sister was
// always the free line. Now the
// diagcorridorside itself is
// honestly dangerous: step a hunter
// off either end of the slant,
// shove one aside, escort from two
// tiles off, or pay the deeper
// answer — and a warden beside a
// sister capped by ghost hunters is
// hunted the same way on the
// ghosts' phase. Her own capped
// slant is diag corridor prey and
// never diagcorridorside (the hunts
// never stack on one body), a
// capped enemy beside her is only
// diag corridor prey's business, one
// end alone caps nothing, a capped
// ally two tiles off or on the
// diagonal is only a shadow, a dead
// ally is capped by nobody and a
// carried one screens nobody, and
// reaction strikes never hunt at
// the diagcorridorside. Pure read of
// positions, so forecast,
// resolution and ghost AI share it.
export function diagcorridorsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (diagCorridorFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && diagCorridorFor(run, u, {}));
}
// Echelonside Prey (⧗⚔): a defender
// standing beside an ally stepped
// by an echelon stair — one living
// enemy a knight's move out and a
// second exactly twice that offset
// in the same direction — is hunted
// at +10% hit and +2 damage by
// main strikes and counterattacks,
// named ⧗echelonside in the
// forecast. Echelon Prey priced
// the stepped sister herself, but
// the warden at her shoulder, off
// the stair entirely, paid nothing
// for the escort, so screening a
// stepped sister was always the
// free line. Now the echelonside
// itself is honestly dangerous:
// step a hunter off either stair
// tile, shove one aside, escort
// from two tiles off, or pay the
// deeper answer — and a warden
// beside a sister stepped by ghost
// hunters is hunted the same way
// on the ghosts' phase. Her own
// stair is echelon prey and never
// echelonside (the hunts never
// stack on one body), a stepped
// enemy beside her is only echelon
// prey's business, one step alone
// opens no stair at all, a stepped
// ally two tiles off or on the
// diagonal is only a shadow, a
// dead ally is stepped by nobody
// and a carried one screens
// nobody, and reaction strikes
// never hunt at the echelonside.
// Pure read of positions, so
// forecast, resolution and ghost
// AI share it.
export function echelonsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (echelonFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && echelonFor(run, u, {}));
}
// Camelside Prey (🐫⚔): a defender
// standing beside an ally pressed
// by two or more living enemies a
// camel's leap away — three tiles
// one way and one the other — is
// hunted at +10% hit and +2 damage
// by main strikes and
// counterattacks, named
// 🐫camelside in the forecast.
// Camel Prey priced the pressed
// sister herself, but the warden
// at her shoulder, inside the
// leap's dead ground, paid nothing
// for the escort, so screening a
// camel-pressed sister was always
// the free line. Now the camelside
// itself is honestly dangerous:
// step a rider off the leap, shove
// one aside, escort from two tiles
// off, or pay the deeper answer —
// and a warden beside a sister
// pressed by ghost camels is
// hunted the same way on the
// ghosts' phase. Her own camel is
// camel prey and never camelside
// (the hunts never stack on one
// body), a camel-pressed enemy
// beside her is only camel prey's
// business, one rider opens no
// press at all, a pressed ally two
// tiles off or on the diagonal is
// only a shadow, a dead ally is
// pressed by nobody and a carried
// one screens nobody, and reaction
// strikes never hunt at the
// camelside. Pure read of
// positions, so forecast,
// resolution and ghost AI share it.
export function camelsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (camelFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && camelFor(run, u, {}));
}
// Fanside Prey (🪭⚔): a defender
// standing beside an ally with
// three or more living enemies
// massed within three tiles on
// one side of her — the fan
// opened toward her — is hunted
// at +10% hit and +2 damage by
// main strikes and
// counterattacks, named
// 🪭fanside in the forecast. Fan
// Prey priced the fanned sister
// herself, but the warden at her
// shoulder, on the quiet side of
// the fan, paid nothing for the
// escort, so screening a fanned
// sister was always the free
// line. Now the fanside itself
// is honestly dangerous: step
// through the fan to break its
// side, shove one hunter across,
// escort from two tiles off, or
// pay the deeper answer — and a
// warden beside a sister fanned
// by ghosts is hunted the same
// way on the ghosts' phase. Her
// own fan is fan prey and never
// fanside (the hunts never stack
// on one body), a fanned enemy
// beside her is only fan prey's
// business, two hunters on a side
// open no fan at all, a fanned
// ally two tiles off or on the
// diagonal is only a shadow, a
// dead ally fans nobody and a
// carried one screens nobody,
// and reaction strikes never
// hunt at the fanside. Pure read
// of positions, so forecast,
// resolution and ghost AI share
// it.
export function fansideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (fanFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && fanFor(run, u, {}));
}
// Ringside Prey (◎⚔): a defender
// standing beside an ally ringed
// by three or more living enemies
// standing exactly two tiles out
// from her is hunted at +10% hit
// and +2 damage by main strikes
// and counterattacks, named
// ◎ringside in the forecast. Ring
// Prey priced the ringed sister
// herself, but the warden standing
// at her shoulder, inside the
// closing ring, paid nothing for
// the escort, so screening a
// ringed sister was always the
// free line. Now the ringside
// itself is honestly dangerous:
// break the ring by shoving a
// ring hunter in or out, move the
// ringed sister clear, escort from
// two tiles off, or pay the
// deeper answer — and a warden
// beside a sister ringed by ghosts
// is hunted the same way on the
// ghosts' phase. Her own ring is
// ring prey and never ringside
// (the hunts never stack on one
// body), a ringed enemy beside her
// is only ring prey's business,
// two ring hunters alone close no
// ring at all, a ringed ally two
// tiles off or on the diagonal is
// only a shadow, a dead ally rings
// nobody and a carried one screens
// nobody, and reaction strikes
// never hunt at the ringside.
// Pure read of positions, so
// forecast, resolution and ghost AI
// share it.
export function ringsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (ringFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && ringFor(run, u, {}));
}
// Fileside Prey (≣⚔): a defender
// standing beside an ally with two
// living enemies queued in file on
// one side of her — the same row
// or column, same direction, two
// and three tiles away — is hunted
// at +10% hit and +2 damage by
// main strikes and counterattacks,
// named ≣fileside in the
// forecast. File Prey priced the
// queued sister herself, but the
// warden standing at her shoulder,
// at the head of the same column,
// paid nothing for the escort, so
// screening a file-pressed sister
// was always the free line. Now
// the fileside itself is honestly
// dangerous: break the file by
// moving the queued sister off the
// lane, shove a queued hunter
// aside, escort from two tiles
// off, or pay the deeper answer —
// and a warden beside a sister
// queued by ghosts is hunted the
// same way on the ghosts' phase.
// Her own file is file prey and
// never fileside (the hunts never
// stack on one body), a queued
// enemy beside her is only file
// prey's business, one queued
// hunter alone is no file at all,
// a queued ally two tiles off or
// on the diagonal is only a
// shadow, a dead ally queues
// nobody and a carried one screens
// nobody, and reaction strikes
// never hunt at the fileside.
// Pure read of positions, so
// forecast, resolution and ghost AI
// share it.
export function filesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (filePreyFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && filePreyFor(run, u, {}));
}
// Knightedside Prey (♞⚔): a
// defender standing beside an ally
// pressed by two knight-step riders
// — living enemies a knight's leap
// away from the sister she
// screens, one long and one short
// step in either order — is hunted
// at +10% hit and +2 damage by
// main strikes and counterattacks,
// named ♞knightedside in the
// forecast. Knighted Prey priced
// the pressed sister herself, but
// the warden standing at her
// shoulder, inside the same
// riders' reach, paid nothing for
// the escort, so screening a
// knight-pressed sister was always
// the free line. Now the
// knightedside itself is honestly
// dangerous: break the press by
// moving the pressed sister off
// the riders' leaps, swap her out,
// escort from two tiles off, or
// pay the deeper answer — and a
// warden beside a sister pressed
// by ghosts is hunted the same way
// on the ghosts' phase. Her own
// press is knighted prey and never
// knightedside (the hunts never
// stack on one body), a pressed
// enemy beside her is only
// knighted prey's business, one
// rider alone is no press at all,
// a pressed ally two tiles off or
// on the diagonal is only a
// shadow, a dead ally presses
// nobody and a carried one screens
// nobody, and reaction strikes
// never hunt at the knightedside.
// Pure read of positions, so
// forecast, resolution and ghost AI
// share it.
export function knightedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (knightedFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && knightedFor(run, u, {}));
}
// Xcrossside Prey (╳⚔): a defender
// standing beside an ally caught in
// an X — a living enemy two or three
// diagonal steps away on her
// north-west to south-east diagonal,
// and another on her north-east to
// south-west diagonal, both lanes
// held against the sister she
// screens — is hunted at +10% hit
// and +2 damage by main strikes and
// counterattacks, named
// ╳xcrossside in the forecast.
// X-Cross Prey priced the caught
// sister herself, but the warden
// standing at her shoulder, inside
// the same crossed lanes, paid
// nothing for the escort, so
// screening an X-caught sister was
// always the free line. Now the
// xcrossside itself is honestly
// dangerous: break one lane by
// moving the caught sister off her
// diagonals, swap her out, escort
// from two tiles off, or pay the
// deeper answer — and a warden
// beside a sister X-caught by
// ghosts is hunted the same way on
// the ghosts' phase. Her own X is
// x-cross prey and never xcrossside
// (the hunts never stack on one
// body), an X-caught enemy beside
// her is only x-cross prey's
// business, one diagonal alone is
// no X at all, a caught ally two
// tiles off or on the diagonal is
// only a shadow, a dead ally holds
// no lane and a carried one screens
// nobody, and reaction strikes
// never hunt at the xcrossside.
// Pure read of positions, so
// forecast, resolution and ghost AI
// share it.
export function xcrosssideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (xcrossFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && xcrossFor(run, u, {}));
}
// Corridorside Prey (↔⚔): a defender
// standing beside an ally caught in
// a corridor — a living enemy two or
// three tiles down her row on each
// side, or the same down her column,
// both ends of the lane held against
// the sister she screens — is hunted
// at +10% hit and +2 damage by main
// strikes and counterattacks, named
// ↔corridorside in the forecast.
// Corridor Prey priced the caught
// sister herself, but the warden
// standing at her shoulder, inside
// the same held lane, paid nothing
// for the escort, so screening a
// corridor-caught sister was always
// the free line. Now the corridorside
// itself is honestly dangerous: open
// one end by moving the caught
// sister off her row or column, swap
// her out, escort from two tiles
// off, or pay the deeper answer —
// and a warden beside a sister
// corridor-caught by ghosts is
// hunted the same way on the ghosts'
// phase. Her own corridor is
// corridor prey and never
// corridorside (the hunts never
// stack on one body), a
// corridor-caught enemy beside her
// is only corridor prey's business,
// one end alone is no corridor at
// all, a caught ally two tiles off
// or on the diagonal is only a
// shadow, a dead ally holds no lane
// and a carried one screens nobody,
// and reaction strikes never hunt at
// the corridorside. Pure read of
// positions, so forecast, resolution
// and ghost AI share it.
export function corridorsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (corridorFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && corridorFor(run, u, {}));
}
// Crosslineside Prey (✚⚔): a defender
// standing beside an ally pinned in
// a crossline — a living enemy two
// or three tiles down her row and
// another down her column, both
// lanes sighted on the sister she
// screens — is hunted at +10% hit
// and +2 damage by main strikes and
// counterattacks, named
// ✚crosslineside in the forecast.
// Crossline Prey priced the pinned
// sister herself, but the warden
// standing at her shoulder, inside
// the crossing of those same lanes,
// paid nothing for the escort, so
// screening a crosslined sister was
// always the free line. Now the
// crosslineside itself is honestly
// dangerous: break one lane by
// moving the pinned sister off her
// row or column, swap her out,
// escort from two tiles off, or pay
// the deeper answer — and a warden
// beside a sister pinned by ghosts
// is hunted the same way on the
// ghosts' phase. Her own crossline
// is crossline prey and never
// crosslineside (the hunts never
// stack on one body), a crosslined
// enemy beside her is only
// crossline prey's business, one
// lane alone is no cross at all, a
// crosslined ally two tiles off or
// on the diagonal is only a shadow,
// a dead ally pins nobody and a
// carried one screens nobody, and
// reaction strikes never hunt at
// the crosslineside. Pure read of
// positions, so forecast, resolution
// and ghost AI share it.
export function crosslinesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (crosslineFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && crosslineFor(run, u, {}));
}
// Stackedside Prey (🗂⚔): a defender
// standing beside an ally carrying
// three or more distinct afflictions
// at once — burn, bleed, slow, shaken,
// suppressed, staggered, marked,
// sundered, seals piled on the sister
// she screens, lantern held over a
// body already coming apart — is
// hunted at +10% hit and +2 damage by
// main strikes and counterattacks,
// named 🗂stackedside in the forecast,
// on top of the three single-seal
// sides (fireside, bleedside,
// slowside and their kin) her escort
// already pays. Stacked Prey priced
// the buried sister herself, and each
// single seal priced its own escort,
// but the pile itself asked nothing of
// the warden standing beside it, so
// she could screen a three-sealed
// sister at the single-seal price.
// Now the stackedside itself is
// honestly dangerous: cleanse one seal
// off her with Mending Verse, swap the
// buried sister out, escort from two
// tiles off, or pay the deeper answer
// — and a warden beside a sister
// buried by ghosts is hunted the same
// way on the ghosts' phase. Her own
// three seals are stacked prey and
// never stackedside (the hunts never
// stack on one body), a three-sealed
// enemy beside her is only stacked
// prey's business, a three-sealed ally
// two tiles off or on the diagonal is
// only a shadow, two seals are no pile
// at all, a dead ally carries no seals
// and a carried one screens nobody,
// and reaction strikes never hunt at
// the stackedside. Pure read of
// affliction state and positions, so
// forecast, resolution and ghost AI
// share it.
export function stackedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (stackedFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && stackedFor(run, u, {}));
}
// Diagonalside Prey (◥⚔): a defender
// standing beside an ally pressed on
// two or more diagonal corners —
// claws at every corner of her tile
// while the escort holds the straight
// side, lantern swinging between the
// corner pressers — is hunted at +10%
// hit and +2 damage by main strikes
// and counterattacks, named
// ◥diagonalside in the forecast.
// Diagonal Prey priced the
// corner-pressed sister herself, and
// the knight-leap pressers priced
// their own geometry, but the escort
// standing straight beside her paid
// nothing for the corners closing
// around her, so she could screen the
// whole corner-press at the
// knighted price. Now the
// diagonalside itself is honestly
// dangerous: break one corner presser
// off, swap the pressed sister out,
// escort from two tiles off, or pay
// the deeper answer — and a warden
// beside a sister corner-pressed by
// ghosts is hunted the same way on
// the ghosts' phase. Her own corner
// press is diagonal prey and never
// diagonalside (the hunts never stack
// on one body), a corner-pressed
// enemy beside her is only diagonal
// prey's business, a corner-pressed
// ally two tiles off or on the
// diagonal is only a shadow, one
// corner presser is no press at all,
// a dead ally is pressed by nobody
// and a carried one screens nobody,
// and reaction strikes never hunt at
// the diagonalside. Pure read of
// board positions, so forecast,
// resolution and ghost AI share it.
export function diagonalsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (diagonalFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && diagonalFor(run, u, {}));
}
// Encircledside Prey (⭕⚔): a defender
// standing beside an ally ringed by
// three or more living enemies —
// pressed on every side but the one
// she guards, lantern swinging at a
// wall of claws — is hunted at +10%
// hit and +2 damage by main strikes
// and counterattacks, named
// ⭕encircledside in the forecast.
// Encircled Prey priced the ringed
// sister herself, and the diagonal
// pressers priced the corners, but
// the escort holding the last open
// tile beside her paid nothing for
// the ring closing around her, so
// she could screen the whole siege
// at the corner-press price. Now the
// encircledside itself is honestly
// dangerous: break one presser off
// the ring, swap the ringed sister
// out, escort from two tiles off, or
// pay the deeper answer — and a
// warden beside a sister ringed by
// ghosts is hunted the same way on
// the ghosts' phase. Her own ring is
// encircled prey and never
// encircledside (the hunts never
// stack on one body), a ringed enemy
// beside her is only encircled prey's
// business, a ringed ally two tiles
// off or on the diagonal is only a
// shadow, two pressers is a flank not
// a ring, a dead ally is ringed by
// nobody and a carried one screens
// nobody, and reaction strikes never
// hunt at the encircledside. Pure
// read of board positions, so
// forecast, resolution and ghost AI
// share it.
export function encircledsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  if (encircledFor(run, target, {})) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    dist(u, target) === 1 && encircledFor(run, u, {}));
}
// Graveyardside Prey (⚰🕯⚔): a defender
// standing beside an ally who keeps
// vigil between two graves — a fallen
// sister on either hand, lantern
// guttering over both — is hunted at
// +10% hit and +2 damage by main
// strikes and counterattacks, named
// ⚰graveyardside in the forecast, on
// top of the corpseside hunt.
// Graveyard Prey priced the mourner
// between the graves herself and
// Corpseside priced her escort at the
// one-grave rate, but the second grave
// cost the escort nothing extra, so
// she could screen the whole double
// vigil at the single-grave price. Now
// the graveyardside itself is honestly
// dangerous: escort from two tiles
// off, lead the mourner out of the
// rows, swap the escort out, or pay
// the deeper answer — and a warden
// beside a sister keeping double vigil
// is hunted the same way on the
// ghosts' phase. Her own stand among
// the graves is corpse and graveyard
// prey and never graveyardside (the
// hunts never stack on one body), a
// mourning enemy beside her is only
// graveyard prey's business, a mourner
// two tiles off or on the diagonal is
// only a shadow, a third grave adds
// nothing more, a flying ally drifts
// over the rows and keeps no vigil, a
// dead ally mourns nobody and a
// carried one screens nobody, and
// reaction strikes never hunt at the
// graveyardside. Pure read of board
// positions, so forecast, resolution
// and ghost AI share it.
export function graveyardsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const all = run.heroes.concat(run.foes);
  const gravesBy = u => all.filter(c =>
    !c.alive && !c.carriedBy && dist(c, u) === 1).length;
  if (gravesBy(target) > 0) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy && !u.fly &&
    dist(u, target) === 1 && gravesBy(u) >= 2);
}
// Corpseside Prey (🕯⚔): a defender
// standing beside an ally who keeps
// vigil by a corpse — head bowed over
// the grave, lantern guttering — is
// hunted at +10% hit and +2 damage by
// main strikes and counterattacks,
// named 🕯corpseside in the forecast.
// Corpse Prey priced the mourner
// herself and Graveyard Prey priced
// her between two graves, but standing
// beside her cost nothing extra, so
// the escort could screen the whole
// vigil at plain price. Now the
// corpseside itself is honestly
// dangerous: escort from two tiles
// off, lead the mourner away from the
// grave, swap the escort out, or pay
// the deeper answer — and a warden
// beside a sister keeping vigil is
// hunted the same way on the ghosts'
// phase. Her own grave-side stand is
// corpse prey and never corpseside
// (the two never stack), a mourning
// enemy beside her is only corpse
// prey's business, a mourner two tiles
// off or on the diagonal is only a
// shadow, a flying ally drifts over
// the grave and keeps no vigil, a dead
// ally mourns nobody and a carried one
// screens nobody, and reaction strikes
// never hunt at the corpseside. Pure
// read of board positions, so
// forecast, resolution and ghost AI
// share it.
export function corpsesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const all = run.heroes.concat(run.foes);
  const byGrave = u => all.some(c =>
    !c.alive && !c.carriedBy && dist(c, u) === 1);
  if (byGrave(target)) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy && !u.fly &&
    dist(u, target) === 1 && byGrave(u));
}
// Gateside Prey (🏯⚔): a defender
// standing beside an ally holding the
// tower gate itself — silhouetted in
// the doorway, every bow on the field
// already drawn her way — is hunted at
// +10% hit and +2 damage by main strikes
// and counterattacks, named
// 🏯gateside in the forecast. Gate Prey
// priced the gatekeeper herself, but
// standing beside her cost nothing
// extra, so the escort could screen the
// whole doorway at plain price. Now the
// gateside itself is honestly
// dangerous: escort from two tiles off,
// yield the gate, swap the escort out,
// or pay the deeper answer — and a
// warden beside a sister in the gate is
// hunted the same way on the ghosts'
// phase. A gate-holding enemy beside
// her is only gate prey's business, her
// own gate stand is gate prey and never
// gateside, a gate ally two tiles off
// or on the diagonal is only a shadow,
// a flying ally drifts over the lintel
// and holds no gate, a dead ally holds
// nothing and a carried one screens
// nobody, and reaction strikes never
// hunt at the gateside. Pure read of
// position and the map, so forecast,
// resolution and ghost AI share it.
export function gatesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy && !u.fly &&
    run.map[u.y][u.x] === 'G' && dist(u, target) === 1);
}
// Retracedside Prey (👣⚔): a defender
// standing beside an ally who undid her
// move since her side last acted —
// doubled back to where she started,
// footprints crossing her own, hesitation
// written on the ground — is hunted at
// +10% hit and +2 damage by main strikes
// and counterattacks, named
// 👣retracedside in the forecast.
// Retraced Prey priced the doubter
// herself, but standing beside her cost
// nothing extra, so the escort could
// screen the whole second thought at
// plain price. Now the retracedside
// itself is honestly dangerous: escort
// from two tiles off, let the move
// stand, swap the escort out, or pay the
// deeper answer — and a warden beside a
// sister who doubled back is hunted the
// same way on the ghosts' phase. A
// retraced enemy beside her is only
// retraced prey's business, her own
// doubled-back trail is retraced prey
// and never retracedside, a retraced
// ally two tiles off or on the diagonal
// is only a shadow, a dead ally doubles
// back nowhere and a carried one screens
// nobody, and reaction strikes never
// hunt at the retracedside. Pure read of
// position and the retraced mark, so
// forecast, resolution and ghost AI
// share it.
export function retracedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.retraced && dist(u, target) === 1);
}
// Boxedside Prey (📦⚔): a defender standing
// beside an ally sealed on all four sides
// by edge, wall, water or body — no tile
// left to step to — is hunted at +10% hit
// and +2 damage by main strikes and
// counterattacks, named 📦boxedside in
// the forecast. Boxed Prey priced the
// sealed sister herself, and Alcoveside
// priced escorting a sister pocketed on
// three sides with one mouth left, but
// standing beside a sister with no way
// out at all cost nothing extra, so the
// escort — herself one of the four
// sealing bodies — could screen the
// whole box at plain price. Now the
// boxedside itself is honestly dangerous:
// escort from two tiles off, open one
// side of her box, swap the escort out,
// or pay the deeper answer — and the
// ghosts hunt a warden beside her sealed
// sister the same way on their phase. A
// sealed enemy beside her is only boxed
// prey's business, her own box is boxed
// prey and never boxedside, a pocketed
// ally with one mouth left is alcoveside
// and never boxedside, a flying ally
// hovers over the box and is never
// sealed, a sealed ally two tiles off or
// on the diagonal is only a shadow, a
// dead ally seals nowhere and a carried
// one screens nobody, and reaction
// strikes never hunt at the boxedside.
// Pure read of positions, so forecast,
// resolution and ghost AI share it.
export function boxedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    boxedFor(run, u));
}
// Alcoveside Prey (🪺⚔): a defender standing
// beside an ally pocketed in an alcove —
// three of her four sides closed by edge,
// wall, water or body, one mouth left —
// is hunted at +10% hit and +2 damage by
// main strikes and counterattacks, named
// 🪺alcoveside in the forecast. Alcove
// Prey priced the pocketed sister
// herself, and the side family priced
// escorting an ally on hill, bamboo,
// bridge, shrine, wall and rim, but
// standing at the pocket mouth beside a
// sister with one way out cost nothing
// extra, so the escort could screen her
// whole pocket at plain price. Now the
// alcoveside itself is honestly
// dangerous: escort from two tiles off,
// pull her out of the pocket, swap the
// escort out, or pay the deeper answer —
// and the ghosts hunt a warden beside
// her pocketed sister the same way on
// their phase. A pocketed enemy beside
// her is only alcove prey's business,
// her own pocket is alcove prey and
// never alcoveside, a boxed ally with
// all four sides sealed is boxed prey's
// business and never alcoveside, a
// flying ally hovers over the pocket and
// is never pocketed, a pocketed ally two
// tiles off or on the diagonal is only a
// shadow, a dead ally pockets nowhere
// and a carried one screens nobody, and
// reaction strikes never hunt at the
// alcoveside. Pure read of positions, so
// forecast, resolution and ghost AI
// share it.
export function alcovesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && dist(u, target) === 1 &&
    alcoveFor(run, u));
}
// Rimside Prey (🧭⚔): a defender standing
// beside an ally on the board's rim —
// her back to the drop, the void pinning
// one side of her — is hunted at +10% hit
// and +2 damage by main strikes and
// counterattacks, named 🧭rimside in the
// forecast. Edge Prey priced the rim-
// stander herself, and Hilltopside,
// Bambooside, Bridgeside, Shrineside and
// Wallside priced escorting an ally on
// hill, bamboo, bridge, shrine and wall,
// but walking the rim beside a sister
// with her heels over the edge cost
// nothing extra, so the escort could
// screen her whole rim-walk at plain
// price. Now the rimside itself is
// honestly dangerous: escort from two
// tiles in, pull her off the rim, swap
// the escort out, or pay the deeper
// answer — and the ghosts hunt a warden
// beside her rim-standing sister the same
// way on their phase. A rim-standing
// enemy beside her is only edge prey's
// business, her own heels over the drop
// are edge prey and never rimside, a
// flying ally drifts over the rim and
// stands on nothing, an ally on the rim
// two tiles off or on the diagonal is
// only a shadow, a dead ally stands
// nowhere and a carried one screens
// nobody, and reaction strikes never hunt
// at the rimside. Pure read of positions,
// so forecast, resolution and ghost AI
// share it.
export function rimsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy && !u.fly &&
    dist(u, target) === 1 &&
    (u.x === 0 || u.y === 0 ||
     u.x === COLS - 1 || u.y === ROWS - 1));
}
// Wallside Prey (🏰⚔): a defender standing
// beside an ally hugging a stone wall —
// her shoulder to the cold blocks, the
// stones pinning one side of her — is
// hunted at +10% hit and +2 damage by main
// strikes and counterattacks, named
// 🏰wallside in the forecast. Wallshadow
// priced the wall-hugger herself, and
// Hilltopside, Bambooside, Bridgeside and
// Shrineside priced escorting an ally on
// hill, bamboo, bridge and shrine, but
// walking the wall beside a sister pressed
// to the stones cost nothing extra, so the
// escort could screen her whole wall-hug
// at plain price. Now the wallside itself
// is honestly dangerous: escort from two
// tiles off, peel her off the stones, swap
// the escort out, or pay the deeper answer
// — and the ghosts hunt a warden beside
// her wall-hugging sister the same way on
// their phase. A wall-hugging enemy beside
// her is only wallshadow's business, her
// own shoulder to the stone is wallshadow
// and never wallside, a flying ally drifts
// over the wall and hugs nothing, an ally
// hugging the wall two tiles off or on the
// diagonal is only a shadow, a dead ally
// hugs no wall and a carried one screens
// nobody, and reaction strikes never hunt
// at the wallside. Pure read of positions
// and the map, so forecast, resolution and
// ghost AI share it.
export function wallsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy && !u.fly &&
    dist(u, target) === 1 &&
    [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
      const nx = u.x + dx, ny = u.y + dy;
      return inBoard(nx, ny) && run.map[ny][nx] === '#';
    }));
}
// Stancecoolingside Prey (🪫⚔): a defender
// standing beside an ally whose stance is
// still cooling down — the brace spent, the
// shout hoarse, the ward dim, none of the
// three ready to raise again — is hunted at
// +10% hit and +2 damage by main strikes and
// counterattacks, named 🪫stancecoolingside
// in the forecast. Stance-Cooling Prey priced
// the stance-cooling warden herself, and
// Guardside, Tauntside and Watchside priced
// escorting her while a stance still stood,
// but hugging her through the spent phases
// after it lapsed cost nothing extra, so a
// sister could screen the whole rekindling
// at plain price. Now the stancecoolingside
// itself is honestly dangerous: escort from
// two tiles off, swap the spent sister back,
// or pay the deeper answer — and the ghosts
// hunt a warden beside her stance-cooling
// sister the same way on their phase. A
// stance-cooling enemy beside her is only
// stance-cooling prey's business, her own
// spent brace is stance-cooling prey and
// never stancecoolingside, an ally with a
// stance still standing is guardside,
// tauntside or watchside and never
// stancecoolingside — the escorts never
// stack — a dead ally cools nowhere and a
// carried one screens nobody, and reaction
// strikes never hunt at the
// stancecoolingside. Pure read of positions
// and stance cooldowns, so forecast,
// resolution and ghost AI share it.
export function stancecoolingsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    (u.guardCd > 0 || u.tauntCd > 0 || u.wardCd > 0) &&
    !u.guarding && !u.taunting && !u.warding &&
    dist(u, target) === 1);
}
// Coolingside Prey (🧊⚔): a defender
// standing beside an ally whose signature
// is still cooling down — the dim sigil
// guttering at her shoulder, the lantern
// not yet rekindled — is hunted at +10%
// hit and +2 damage by main strikes and
// counterattacks, named 🧊coolingside in
// the forecast. Cooling Prey priced the
// cooling warden herself, and Casterside
// priced escorting her on the cast phase,
// but hugging her through the cooling
// phases after cost nothing extra, so a
// sister could screen the whole rekindling
// at plain price. Now the coolingside
// itself is honestly dangerous: escort
// from two tiles off, swap the cooling
// sister back, or pay the deeper answer —
// and the ghosts hunt a warden beside her
// cooling sister the same way on their
// phase. A cooling enemy beside her is
// only cooling prey's business, her own
// dim sigil is cooling prey and never
// coolingside, an ally on the cast phase
// is casterside and never coolingside —
// the two escorts never stack — a dead
// ally cools nowhere and a carried one
// screens nobody, and reaction strikes
// never hunt at the coolingside. Pure
// read of positions and cooldowns, so
// forecast, resolution and ghost AI
// share it.
export function coolingsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    u.cd > 0 && !u.caster && dist(u, target) === 1);
}
// Shrineside Prey (⛩⚔): a defender
// standing beside an ally kneeling at the
// wayside shrine — incense smoke curling
// at her shoulder, the little bell still
// ringing — is hunted at +10% hit and
// +2 damage by main strikes and
// counterattacks, named ⛩shrineside in
// the forecast. Shrine Prey priced the
// shrine-sitter herself, but escorting her
// while the shrine mends her cost nothing
// extra, so a sister could hug the
// shrine's edge at plain price and screen
// the whole mending for free. Now the
// shrineside itself is honestly dangerous:
// escort from two tiles off, call the
// sitter back, or pay the deeper answer —
// and the ghosts hunt a warden beside her
// shrine-kneeling sister the same way on
// their phase. An enemy at the shrine
// beside her is only shrine prey's
// business, her own shrine stones are
// shrine prey and never shrineside, a
// flying ally drifts over the roof and
// kneels nowhere, a dead ally kneels
// nowhere and a carried one screens
// nobody, and reaction strikes never hunt
// at the shrineside. Pure read of
// positions and the map, so forecast,
// resolution and ghost AI share it.
export function shrinesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy && !u.fly &&
    run.map[u.y][u.x] === 'S' && dist(u, target) === 1);
}
// Bridgeside Prey (🌉⚔): a defender
// standing beside an ally crossing the
// paper bridge — planks creaking at her
// shoulder, the whole span swaying with
// every step — is hunted at +10% hit and
// +2 damage by main strikes and
// counterattacks, named 🌉bridgeside in
// the forecast. Bridgehead priced the
// bridge-crosser herself, and only at
// range, but escorting her at the bridge
// end cost nothing extra, so a sister
// could hug the planks' edge at plain
// price and screen the whole crossing for
// free. Now the bridgeside itself is
// honestly dangerous: escort from two
// tiles off, call the crosser back, or pay
// the deeper answer — and the ghosts hunt
// a warden beside her bridge-crossing
// sister the same way on their phase. An
// enemy on the bridge beside her is only
// bridgehead's business, her own planks
// are bridgehead and never bridgeside, a
// flying ally drifts over the span and
// crosses nowhere, a dead ally crosses
// nothing and a carried one screens
// nobody, and reaction strikes never hunt
// at the bridgeside. Pure read of
// positions and the map, so forecast,
// resolution and ghost AI share it.
export function bridgesideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy && !u.fly &&
    run.map[u.y][u.x] === 'B' && dist(u, target) === 1);
}
// Bambooside Prey (🎋⚔): a defender
// standing beside an ally hidden in the
// bamboo grove — stalks rustling at her
// shoulder, leaves giving her away — is
// hunted at +10% hit and +2 damage by main
// strikes and counterattacks, named
// 🎋bambooside in the forecast. Flush Prey
// priced the grove-hider herself, but
// escorting her cost nothing extra, so a
// sister could hug the thicket's edge at
// plain price and screen the whole grove
// for free. Now the bambooside itself is
// honestly dangerous: escort from two tiles
// off, draw the hider out, or pay the
// deeper answer — and the ghosts hunt a
// warden beside her grove-hidden sister the
// same way on their phase. An enemy in the
// bamboo beside her is only flush prey's
// business, her own grove is flush and
// never bambooside, a flying ally drifts
// over the stalks and hides nowhere, a dead
// ally hides nothing and a carried one
// screens nobody, and reaction strikes
// never hunt at the bambooside. Pure read
// of positions and the map, so forecast,
// resolution and ghost AI share it.
export function bamboosideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy && !u.fly &&
    run.map[u.y][u.x] === 'F' && dist(u, target) === 1);
}
// Hilltopside Prey (⛰⚔): a defender
// standing beside an ally who holds a
// lantern hill — crest taken, silhouette
// planted against the sky — is hunted at
// +10% hit and +2 damage by main strikes
// and counterattacks, named ⛰hilltopside
// in the forecast. Hilltop Prey priced the
// crest-holder herself, but escorting her
// cost nothing extra, so a sister could
// hug the hill's foot at plain price and
// screen the whole crest for free. Now the
// hilltopside itself is honestly dangerous:
// escort from two tiles off, swap the
// screen out, or pay the deeper answer —
// and the ghosts hunt a warden beside her
// crest-holding sister the same way on
// their phase. An enemy on the hill beside
// her is only hilltop prey's business, her
// own crest is hilltop and never
// hilltopside, a flying ally drifts over
// the stone and holds no crest, a dead ally
// holds nothing and a carried one screens
// nobody, and reaction strikes never hunt
// at the hilltopside. Pure read of
// positions and the map, so forecast,
// resolution and ghost AI share it.
export function hilltopsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy && !u.fly &&
    run.map[u.y][u.x] === 'H' && dist(u, target) === 1);
}
// Quaffedside Prey (🧪⚔): a defender
// standing beside an ally who just quaffed
// a draught — flask still raised, throat
// still working, one hand off the lantern —
// is hunted at +10% hit and +2 damage by
// main strikes and counterattacks, named
// 🧪quaffedside in the forecast. Draught
// Prey priced the drinker herself, but
// escorting her cost nothing extra, so a
// sister could hug the gulping ally at
// plain price and screen the whole swallow
// for free. Now the quaffedside itself is
// honestly dangerous: escort from two tiles
// off, swap the screen out, or pay the
// deeper answer — and the ghosts hunt a
// warden beside her drinking sister the
// same way on their phase. A drinking enemy
// beside her is only draught prey's
// business, her own draught is quaffed and
// never quaffedside, a dead ally drinks no
// more and a carried one screens nobody,
// and reaction strikes never hunt at the
// quaffedside. Pure read of positions and
// the quaffed flag, so forecast, resolution
// and ghost AI share it.
export function quaffedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.quaffed && dist(u, target) === 1);
}
// Windedside Prey (🌬⚔): a defender
// standing beside an ally who just caught
// her second wind over a kill — breath
// still ragged, lantern swinging low — is
// hunted at +10% hit and +2 damage by
// main strikes and counterattacks, named
// 🌬windedside in the forecast. Winded
// Prey priced the breather herself, but
// escorting her cost nothing extra, so a
// sister could hug the panting ally at
// plain price and screen the whole
// recovery for free. Now the windedside
// itself is honestly dangerous: escort
// from two tiles off, swap the screen
// out, or pay the deeper answer — and the
// ghosts hunt a warden beside her winded
// sister the same way on their phase. A
// winded enemy beside her is only winded
// prey's business, her own wind is winded
// and never windedside, a dead ally
// breathes no more and a carried one
// screens nobody, and reaction strikes
// never hunt at the windedside. Pure read
// of positions and the winded flag, so
// forecast, resolution and ghost AI
// share it.
export function windedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.winded && dist(u, target) === 1);
}
// Casterside Prey (🔮⚔): a defender
// standing beside an ally who just worked
// her signature — the sigil still flared
// over her shoulder — is hunted at +10%
// hit and +2 damage by main strikes and
// counterattacks, named 🔮casterside in
// the forecast. Signature Prey priced the
// caster herself, but escorting her cost
// nothing extra, so a sister could hug
// the freshly cast ally at plain price
// and screen the whole working for free.
// Now the casterside itself is honestly
// dangerous: escort from two tiles off,
// swap the screen out, or pay the deeper
// answer — and the ghosts hunt a warden
// beside her cast sister the same way on
// their phase. A cast enemy beside her is
// only signature prey's business, her own
// cast is caster and never casterside, a
// dead ally works no signature and a
// carried one screens nobody, and
// reaction strikes never hunt at the
// casterside. Pure read of positions and
// the caster flag, so forecast,
// resolution and ghost AI share it.
export function castersideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.caster && dist(u, target) === 1);
}
// Postslipside Prey (🚪⚔): a defender
// standing beside an ally who just
// abandoned her post — the empty watch
// still swinging behind her — is hunted
// at +10% hit and +2 damage by main
// strikes and counterattacks, named
// 🚪postslipside in the forecast.
// Post-slip Prey priced the slipper
// herself, but escorting her cost nothing
// extra, so a packmate could hug the
// freshly slipped ally at plain price and
// screen the whole retreat for free. Now
// the postslipside itself is honestly
// dangerous: escort from two tiles off,
// swap the screen out, or pay the deeper
// answer — and a warden beside a slipped
// sister is hunted the same way on the
// ghosts' phase. A slipped enemy beside
// her is only post-slip's business, her
// own slip is postslip and never
// postslipside, a dead ally slips for
// nobody and a carried one screens
// nobody, and reaction strikes never hunt
// at the postslipside. Pure read of
// positions and the postslip flag, so
// forecast, resolution and ghost AI
// share it.
export function postslipsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.postslip && dist(u, target) === 1);
}
// Fedside Prey (🍽⚔): a defender standing
// beside an ally who just fed by drain —
// mouth still wet, stolen warmth not yet
// settled — is hunted at +10% hit and +2
// damage by main strikes and
// counterattacks, named 🍽fedside in the
// forecast. Fed Prey priced the feeder
// herself, but escorting her cost nothing
// extra, so a packmate could hug the
// freshly fed ally at plain price and
// screen the whole feast for free. Now the
// fedside itself is honestly dangerous:
// escort from two tiles off, swap the
// screen out, or pay the deeper answer —
// and a warden beside a fed sister is
// hunted the same way on the ghosts'
// phase. A fed enemy beside her is only
// fed prey's business, her own meal is fed
// and never fedside, a dead ally feeds for
// nobody and a carried one screens nobody,
// and reaction strikes never hunt at the
// fedside. Pure read of positions and the
// fed flag, so forecast, resolution and
// ghost AI share it.
export function fedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.fed && dist(u, target) === 1);
}
// Mendedside Prey (🩹⚔): a defender standing
// beside an ally just mended by verse or
// shrine dawn — bandage still bright, linen
// not yet settled — is hunted at +10% hit
// and +2 damage by main strikes and
// counterattacks, named 🩹mendedside in the
// forecast. Mended Prey priced the healed
// body herself, but escorting her cost
// nothing extra, so a packmate could hug
// the freshly bandaged ally at plain price
// and screen the whole recovery for free.
// Now the mendedside itself is honestly
// dangerous: escort from two tiles off,
// swap the screen out, or pay the deeper
// answer — and a warden beside a mended
// sister is hunted the same way on the
// ghosts' phase. A mended enemy beside her
// is only mended prey's business, her own
// bandage is mended and never mendedside, a
// dead ally heals for nobody and a carried
// one screens nobody, and reaction strikes
// never hunt at the mendedside. Pure read
// of positions and the mended flag, so
// forecast, resolution and ghost AI share
// it.
export function mendedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.mended && dist(u, target) === 1);
}
// Tapside Prey (🥁⚔): a defender standing
// beside an ally who loosed a second main
// strike in the same phase — rhythm read,
// lantern still swinging on the beat — is
// hunted at +10% hit and +2 damage by main
// strikes and counterattacks, named
// 🥁tapside in the forecast. Double-Tap
// priced the second swinger herself, but
// escorting her cost nothing extra, so a
// packmate could hug the drummer at plain
// price and screen the whole rhythm for
// free. Now the tapside itself is honestly
// dangerous: escort from two tiles off,
// swap the screen out, or pay the deeper
// answer — and a warden beside a tapping
// sister is hunted the same way on the
// ghosts' phase. A tapping enemy beside
// her is only double-tap's business, her
// own second swing is double-tap and never
// tapside, a dead ally beats for nobody
// and a carried one screens nobody, and
// reaction strikes never hunt at the
// tapside. Pure read of positions and the
// doubleTap flag, so forecast, resolution
// and ghost AI share it.
export function tapsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.doubleTap && dist(u, target) === 1);
}
// Counteredside Prey (↩⚔): a defender
// standing beside an ally who just ate a
// counterattack — blade still ringing from
// the answer, feet driven back a half-step
// — is hunted at +10% hit and +2 damage by
// main strikes and counterattacks, named
// ↩counteredside in the forecast. Countered
// Prey priced the answered striker herself,
// but escorting her cost nothing extra, so
// a packmate could hug the reeling ally at
// plain price and screen the whole recovery
// for free. Now the counteredside itself is
// honestly dangerous: escort from two tiles
// off, swap the screen out, or pay the
// deeper answer — and a warden beside a
// countered sister is hunted the same way
// on the ghosts' phase. A countered enemy
// beside her is only countered prey's
// business, her own answer eaten is
// countered prey and never counteredside, a
// dead ally rings for nobody and a carried
// one screens nobody, and reaction strikes
// never hunt at the counteredside. Pure
// read of positions and the countered flag,
// so forecast, resolution and ghost AI
// share it.
export function counteredsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.countered && dist(u, target) === 1);
}
// Waitedside Prey (💤⚔): a defender
// standing beside an ally who idled her
// last phase with action unspent — lantern
// lowered, guard down, half asleep on her
// feet — is hunted at +10% hit and +2
// damage by main strikes and
// counterattacks, named 💤waitedside in
// the forecast. Waited Prey priced the
// idler herself, but escorting her cost
// nothing extra, so a packmate could hug
// the drowsy ally at plain price and
// screen the whole nap for free. Now the
// waitedside itself is honestly dangerous:
// escort from two tiles off, wake the
// screen out, or pay the deeper answer —
// and a warden beside a drowsy sister is
// hunted the same way on the ghosts'
// phase. A waited enemy beside her is only
// waited prey's business, her own idle is
// waited prey and never waitedside, a dead
// ally naps for nobody and a carried one
// screens nobody, and reaction strikes
// never hunt at the waitedside. Pure read
// of positions and the waited flag, so
// forecast, resolution and ghost AI share
// it.
export function waitedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.waited && dist(u, target) === 1);
}
// Swappedside Prey (🔀⚔): a defender
// standing beside an ally who just traded
// places — feet still finding the new
// tile, landing spot read by the whole
// field — is hunted at +10% hit and +2
// damage by main strikes and
// counterattacks, named 🔀swappedside in
// the forecast. Swapped Prey priced the
// swapper herself, but escorting her cost
// nothing extra, so a packmate could hug
// the shuffled ally at plain price and
// screen the whole exchange for free. Now
// the swappedside itself is honestly
// dangerous: escort from two tiles off,
// swap the screen out, or pay the deeper
// answer — and a warden beside a shuffled
// sister is hunted the same way on the
// ghosts' phase. A swapped enemy beside
// her is only swapped prey's business, her
// own shuffle is swapped prey and never
// swappedside, a dead ally shuffles for
// nobody and a carried one screens nobody,
// and reaction strikes never hunt at the
// swappedside. Pure read of positions and
// the swapped flag, so forecast,
// resolution and ghost AI share it.
export function swappedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.swapped && dist(u, target) === 1);
}
// Hustledside Prey (👟⚔): a defender
// standing beside an ally who spent both
// actions on movement — still breathing
// hard from the double march, route fully
// read — is hunted at +10% hit and +2
// damage by main strikes and
// counterattacks, named 👟hustledside in
// the forecast. Hustled Prey priced the
// hustler herself, but escorting her cost
// nothing extra, so a packmate could hug
// the runner at plain price and screen the
// whole march for free. Now the
// hustledside itself is honestly dangerous:
// escort from two tiles off, swap the
// screen out, or pay the deeper answer —
// and a warden beside a hustling sister is
// hunted the same way on the ghosts'
// phase. A hustled enemy beside her is
// only hustled prey's business, her own
// double march is hustled prey and never
// hustledside, a dead ally marches for
// nobody and a carried one screens nobody,
// and reaction strikes never hunt at the
// hustledside. Pure read of positions and
// the hustled flag, so forecast,
// resolution and ghost AI share it.
export function hustledsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.hustled && dist(u, target) === 1);
}
// Skirmishside Prey (🐰⚔): a defender
// standing beside an ally who struck and
// then slipped away — her back still turned
// to the pack, lantern bobbing down the
// retreat — is hunted at +10% hit and +2
// damage by main strikes and
// counterattacks, named 🐰skirmishside in
// the forecast. Skirmish Prey priced the
// hit-and-runner herself, but covering her
// retreat cost nothing extra, so a packmate
// could hug the runner at plain price and
// screen the whole withdrawal for free. Now
// the skirmishside itself is honestly
// dangerous: cover from two tiles off, swap
// the screen out, or pay the deeper answer
// — and a warden beside a retreating sister
// is hunted the same way on the ghosts'
// phase. A skirmished enemy beside her is
// only skirmish prey's business, her own
// retreat is skirmish prey and never
// skirmishside, a dead ally retreats for
// nobody and a carried one screens nobody,
// and reaction strikes never hunt at the
// skirmishside. Pure read of positions and
// the skirmished flag, so forecast,
// resolution and ghost AI share it.
export function skirmishsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.skirmished && dist(u, target) === 1);
}
// Dodgedside Prey (🌀⚔): a defender standing
// beside an ally who slipped a main strike —
// weight still thrown past her planted foot,
// lantern swinging wide of the blow — is
// hunted at +10% hit and +2 damage by main
// strikes and counterattacks, named
// 🌀dodgedside in the forecast. Dodged Prey
// priced the dodger herself, but escorting
// the slipped ally cost nothing extra, so a
// packmate could hug her at plain price and
// screen the footwork for free. Now the
// dodgedside itself is honestly dangerous:
// escort from two tiles off, swap the cover
// out, or pay the deeper answer — and a
// warden beside a slipped sister is hunted
// the same way on the ghosts' phase. A
// dodged enemy beside her is only dodged
// prey's business, her own slip is dodged
// prey and never dodgedside, a dead ally
// slips for nobody and a carried one screens
// nobody, and reaction strikes never hunt at
// the dodgedside. Pure read of positions and
// the dodged flag, so forecast, resolution
// and ghost AI share it.
export function dodgedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.dodged && dist(u, target) === 1);
}
// Rootedside Prey (🌲⚔): a defender standing
// beside an ally who struck from stillness —
// roots still showing where she planted her
// feet and loosed the blow — is hunted at
// +10% hit and +2 damage by main strikes and
// counterattacks, named 🌲rootedside in the
// forecast. Rooted Prey priced the planted
// body herself, but escorting the rooted ally
// cost nothing extra, so a packmate could hug
// her at plain price and screen the stillness
// for free. Now the rootedside itself is
// honestly dangerous: escort from two tiles
// off, swap the cover out, or pay the deeper
// answer — and a warden beside a rooted
// sister is hunted the same way on the ghosts'
// phase. A rooted enemy beside her is only
// rooted prey's business, her own planting is
// rooted prey and never rootedside, a dead
// ally roots for nobody and a carried one
// screens nobody, and reaction strikes never
// hunt at the rootedside. Pure read of
// positions and the rooted flag, so forecast,
// resolution and ghost AI share it.
export function rootedsideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  return living(run, target.side).some(u =>
    u.id !== target.id && !u.carriedBy &&
    !!u.rooted && dist(u, target) === 1);
}
// Rooted Prey (🌳⚔): a striker who loosed a main
// strike from stillness — no step taken this phase,
// charge still zero — stands planted where it
// struck, roots showing: main strikes and
// counterattacks against it land at +10% hit and
// +2 damage, named 🌳 in the forecast, until its
// own side acts again. The movement chain was
// priced at every step but the first: a short step
// stirs, a long run overextends and pays momentum,
// yet planting both feet and striking from the
// same tile every phase was free, so where a
// striker stood was never argued about; now step
// before you strike, strike from safety, guard,
// ward or swap her out before the pack answers —
// and a ghost that strikes from stillness is
// honestly hunted the same way. Hit or miss the
// planted blow paints (the forecast promises 🌳?),
// a strike loosed after any true step paints
// nobody, and reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity, Piercing
// Crane) neither paint nor hunt the rooted. Pure
// read of the rooted flag, so forecast, resolution
// and ghost AI (which hunts a rooted warden and
// prices planting itself) share it.
export function rootedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.rooted;
}
// Winded Prey (☀⚔): a striker who just caught a
// second wind — spent down to 1 AP, felled a foe
// with a main strike and banked the refunded action
// — stands breath-caught in the open, lantern
// raised over the body: main strikes and
// counterattacks against it land at +10% hit and
// +2 damage, named ☀ in the forecast, until its
// own side acts again. The refresh was pure profit
// before (blooded prey already prices the kill
// itself, but the extra action it bought was
// free), so finishing a foe inside the pack's
// reach and spending the refunded AP on the spot
// priced no answer; now finish from safety, spend
// the wind stepping out, guard, ward or swap her
// back — the extra action still pays, but the
// breath that caught it is honestly hunted. Only
// a wind truly granted paints (opening at full AP,
// a wind already spent this phase and a non-lethal
// blow paint nobody, and the forecast promises ☀?
// only on a lethal blow that would truly refresh),
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing Crane)
// neither paint nor hunt the winded, and a dead or
// carried defender is prey for nobody. Pure read
// of the winded flag, so forecast, resolution and
// ghost AI (which hunts a winded warden and prices
// catching its own wind) share it.
export function windedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.winded;
}
// Waited Prey (⏳⚔): a unit that ends its phase
// with action still unspent and no stance set —
// neither moved to purpose, struck, nor watched,
// guarded, aimed, taunted or warded — stands idle
// in the open, lantern lowered: main strikes and
// counterattacks against it land at +10% hit and
// +2 damage, named ⏳ in the forecast, until its
// own side acts again. The AP chain was priced at
// every other link (full AP opens, 1 AP is the
// last lantern, 0 AP is spent prey) yet leaving
// action simply idle was free, so a warden could
// loiter in the pack's reach and argue nothing;
// now spend the action, set a stance, step out,
// guard, ward or swap her back before the ghosts
// answer — and a ghost that idles the same way is
// honestly hunted the same way. A set stance is
// purposeful waiting and paints nobody (the break
// systems already hunt the watcher, the braced,
// the aiming, the taunting and the warding), a
// carried passenger idles for nobody, reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane) never
// hunt the waited, and a dead defender is prey
// for nobody. Painted in startPhase as the other
// side takes over (never on the opening hero
// phase, when the host has not acted yet), pure
// read of the waited flag after that, so forecast,
// resolution and ghost AI share it.
export function waitedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.waited;
}
// Cooling Prey (🧊⚔): a unit whose signature
// ability is still cooling down — the sigil spent,
// the lantern dim while it rekindles — is hunted
// at +10% hit and +2 damage by main strikes and
// counterattacks, named 🧊 in the forecast, until
// the ability is ready again. Signature Prey
// priced only the phase of the cast itself; the
// phases after were free, so a warden could loose
// Ember Nova and then loiter in the pack's reach
// while it cooled. Now the cast chains: caster
// prey on the answering phase, cooling prey on
// every phase after until ready — the two never
// stack, the cast phase is the caster's alone —
// so time the signature, step out, guard, ward
// or swap her back while it rekindles. Reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane) never
// hunt the cooling, a carried passenger cools
// for nobody, and a dead defender is prey for
// nobody. Pure read of the cooldown counter, so
// forecast, resolution and ghost AI share it;
// ghost AI hunts a cooling warden through the
// same forecast.
export function coolingFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy &&
    target.cd > 0 && !target.caster;
}
// Stance-Cooling Prey (🌀⚔): a unit whose guard,
// taunt or ward stance has lapsed but whose stance
// cooldown still runs — the brace spent, the shout
// hoarse, the ward dim — is hunted at +10% hit and
// +2 damage by main strikes and counterattacks,
// named 🌀 in the forecast, until the stance is
// ready again. Cooling Prey priced only the
// signature cooldown; the three stance cooldowns
// were free, so a warden could brace, let the
// guard lapse and loiter in the pack's reach while
// it rekindled. Now the stance chains: guardbreak
// / answer / wardbreak on the answering phase,
// stance-cooling prey on the phase after until
// ready — while any stance still stands the gate
// stays shut, so the two never stack — so time
// the stance, step out, or swap her back while it
// rekindles. Reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity, Piercing
// Crane) never hunt the stance-cooling, a carried
// passenger cools for nobody, and a dead defender
// is prey for nobody. Pure read of the stance
// cooldown counters, so forecast, resolution and
// ghost AI share it; ghost AI hunts a
// stance-cooling warden through the same forecast.
export function stanceCoolFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy &&
    (target.guardCd > 0 || target.tauntCd > 0 ||
     target.wardCd > 0) &&
    !target.guarding && !target.taunting && !target.warding;
}
// Whiffed Prey (🎐⚔): a striker whose reaction
// blow missed since its side last acted — an
// overwatch snap-shot, an opportunity blow, a dual
// follow-up, a doubling blow or a counterattack
// that found only air — stands over-swung, lantern
// swung past the mark: main strikes and
// counterattacks against it land at +10% hit and
// +2 damage, named 🎐 in the forecast, until its
// own side acts again. Reaction Prey priced only
// the landed snap-shot; the whiffed one was free,
// so baiting a watcher and walking past its empty
// swing priced no answer. Now the reaction chains
// both ways: landed paints reacted, missed paints
// whiffed — the first outcome owns the mark and
// the two never stack — so spring the trap from
// safety, guard, ward or swap her out before the
// pack answers, and a ghost that whiffs its
// parting blow is hunted the same way. Only a
// missed reaction paints (a main-strike miss banks
// fortune instead, Piercing Crane is the caster's
// own risk), reaction strikes themselves never
// hunt the whiffed, and a dead or carried
// defender is prey for nobody. Pure read of the
// whiffed flag, so forecast, resolution and ghost
// AI (which hunts a whiffed warden through the
// same forecast) share it.
export function whiffedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy &&
    !!target.whiffed && !target.reacted;
}
// Retraced Prey (↩⚔): a warden who undid her move
// since her side last acted — retraced her steps,
// lantern trail doubled back over itself — stands
// on ground the pack has already read: main
// strikes and counterattacks against her land at
// +10% hit and +2 damage, named ↩ in the
// forecast, until her own side acts again. Undo
// was a free scout: step in, read the threat
// range, step back, and nobody paid for the
// look. Now the retrace itself is the tell, so
// undo from safety, guard, ward or swap her out
// before the ghosts answer. Only undoing a move
// paints (a committed action seals undo and
// paints nobody new), reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt the
// retraced, and a dead or carried defender is
// prey for nobody. Pure read of the retraced
// flag, so forecast, resolution and ghost AI
// (which hunts a retraced warden through the
// same forecast) share it.
export function retracedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy &&
    !!target.retraced;
}
// Swapped Prey (🔀⚔): trading places was a free
// rescue — pull a wounded warden out of the line,
// step a striker into range, and nobody paid for
// the shuffle. Now both wardens who swapped are
// still finding their footing until their next
// phase begins: main strikes and counterattacks
// against a swapped defender land at +10% hit
// and +2 damage, named 🔀 in the forecast. Swap
// still saves her — the hunter must still reach
// the new tile — but swapping inside a hunter's
// reach, or swapping the fresh striker straight
// into a counter, is a real decision, and ghost
// AI hunts the swapped warden through the same
// forecast. Only wardens swap, so in play the
// mark is theirs; the gate itself is symmetric.
// Reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing Crane)
// never hunt. Pure read of the mark, so forecast,
// resolution and AI share it.
export function swappedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.swapped;
}
// Critter Prey (🎇⚔): a defender who landed a
// main-strike crit since its side last acted still
// stands with its lantern swung wide from the deep
// blow — main strikes and counterattacks against
// it land at +10% hit and +2 damage, named 🎇 in
// the forecast, until its own side acts again.
// Crits were pure profit before (burst, bleed,
// overflow, drain), and stacking crit — aim,
// opening, last lantern, desperation — priced no
// answer; now the critter is honestly hunted, so
// crit from safety, guard, ward or swap her out
// before the pack answers, and a ghost that crits
// a warden is hunted the same way on the wardens'
// phase. Only a main-strike crit paints (the
// forecast promises 🎇? on the crit line): a plain
// hit, a miss and reaction crits (counters, dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) paint nobody, a
// killing crit paints too, and reaction strikes
// never hunt the critter either. Pure read of the
// critter flag, so forecast, resolution and ghost
// AI (which hunts a critter warden and prices
// becoming one itself) share it.
export function critterFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.critter;
}
// Fresh Wound Prey (💢⚔): a defender cut by a main
// strike since its side last acted still flinches
// from the fresh wound — main strikes and
// counterattacks against it land at +10% hit and
// +2 damage, named 💢 in the forecast, until its
// own side acts again. A landed main strike priced
// only its own damage before, so focus fire on the
// just-cut body cost the pack nothing extra and
// the second lantern answered at plain odds; now
// the fresh wound is honestly hunted, so guard,
// ward or swap her out before the pack piles on,
// and a ghost cut by a warden is hunted the same
// way on the wardens' phase. Only a landed main
// strike paints (the forecast promises 💢? while
// the cut would land fresh): a miss, a killing
// blow and reaction hits (counters, dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) paint nobody, and
// reaction strikes never hunt the fresh wound
// either. Pure read of the fresh flag, so
// forecast, resolution and ghost AI (which piles
// onto a fresh warden and prices cutting one)
// share it.
export function freshFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.fresh;
}
// Double-Tap Prey (✌⚔): a striker who looses a
// second main strike in the same phase has shown
// the whole pack its rhythm — main strikes and
// counterattacks against it land at +10% hit and
// +2 damage, named ✌ in the forecast, until its
// own side acts again. Two action points priced
// two blows at plain odds before, so the same
// lantern swinging twice cost nothing extra and
// splitting strikes across the host was never
// the safer line; now the second swing paints
// the swinger, so split the blows, guard, ward
// or swap her out before the pack answers, and a
// ghost that taps twice is hunted the same way
// on the wardens' phase. Only the second main
// strike paints, hit or miss (the forecast
// promises ✌? on it): the first strike, reaction
// blows (counters, dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing Crane)
// and stance or skill actions paint nobody, and
// reaction strikes never hunt the double-tap
// either. Pure read of the doubleTap flag, so
// forecast, resolution and ghost AI (which hunts
// a double-tap warden and prices tapping twice
// itself) share it.
export function doubleTapFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.doubleTap;
}
// Dodged Prey (🍃⚔): a defender who slips a main
// strike — the blow misses outright — has shown
// the whole pack its footwork, so main strikes
// and counterattacks against it land at +10% hit
// and +2 damage, named 🍃 in the forecast, until
// its own side acts again. Fresh Wound priced the
// landed blow and Fortune banked the striker's
// miss, but the body that stepped aside fought
// the rest of the phase at plain odds, so a lucky
// dodge was pure profit and nobody guarded the
// dodger. Now the slip paints: guard, ward or
// swap her out before the pack answers, and a
// ghost that dodges is hunted the same way on
// the wardens' phase. Only a missed main strike
// paints (the forecast promises 🍃? whenever a
// miss is possible): a landed blow paints Fresh
// instead, reaction misses paint nobody, and
// reaction strikes never hunt the dodger either.
// Pure read of the dodged flag, so forecast,
// resolution and ghost AI (which hunts a dodged
// warden and prices the paint a miss would leave)
// share it.
export function dodgedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.dodged;
}
// Countered Prey (🪃⚔): a striker who eats the
// defender's counterattack — the answer lands —
// has shown the whole pack its opening, so main
// strikes and counterattacks against it land at
// +10% hit and +2 damage, named 🪃 in the
// forecast, until its own side acts again. Fresh
// Wound priced the landed blow, Dodged priced
// the slip, Critter priced the crit and Blooded
// priced the kill, but the striker who traded
// into the answer fought the rest of the phase
// at plain odds, so eating a counter was priced
// once and nobody guarded the trader. Now the
// answer paints: kill outright, strike from
// beyond counter reach, or guard, ward or swap
// her out before the pack answers, and a ghost
// that eats a counter is hunted the same way on
// the wardens' phase. Only a landed counterattack
// paints (the forecast promises 🪃? whenever an
// answer can land): a counter that misses, a
// killing blow that draws no answer, and every
// other reaction blow paint nobody, and reaction
// strikes never hunt the countered either. Pure
// read of the countered flag, so forecast,
// resolution and ghost AI (which hunts a
// countered warden and prices the paint its own
// trade would leave) share it.
export function counteredFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.countered;
}
// Hustled Prey (🏃⚔): a warden who spends both
// action points moving — a second move in the
// same phase — has shown the whole pack her
// route, so main strikes and counterattacks
// against her land at +10% hit and +2 damage,
// named 🏃 in the forecast, until her own side
// acts again. Stirred priced the short step,
// Overextended priced the long charge and Spent
// priced the empty lantern, but dashing twice
// to escape or seize ground cost nothing extra,
// so the double move was always the free line.
// Now the second leg paints: move once and
// strike, guard, ward or swap instead, or spend
// the dash knowing the pack answers deeper, and
// a ghost painted hustled is hunted the same way
// on the wardens' phase. Only the second move
// paints (undoing it unpaints, though Retraced
// still marks the doubled-back trail): one move,
// strikes and stance actions paint nobody, and
// reaction strikes never hunt the hustled
// either. Pure read of the hustled flag, so
// forecast, resolution and ghost AI (which hunts
// a hustled warden through the same forecast)
// share it.
export function hustledFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.hustled;
}
// Skirmish Prey (🐇⚔): a warden who strikes and
// then spends her last action point moving away
// has shown the whole pack her back, so main
// strikes and counterattacks against her land
// at +10% hit and +2 damage, named 🐇 in the
// forecast, until her own side acts again. The
// action-point pairs were priced one by one —
// Double-Tap for strike-and-strike, Hustled for
// move-and-move — but hit-and-run cost nothing
// extra, so striking then slipping away was
// always the free line. Now the retreat paints:
// stay and guard, ward or strike again instead,
// or spend the slip knowing the pack answers
// deeper, and a ghost painted skirmished is
// hunted the same way on the wardens' phase.
// Only moving after a main strike paints
// (undoing the slip unpaints, though Retraced
// still marks the doubled-back trail): moving
// first and striking — the honest advance —
// paints nobody, and reaction strikes never
// hunt the skirmished either. Pure read of the
// skirmished flag, so forecast, resolution and
// ghost AI (which hunts a skirmished warden
// through the same forecast) share it.
export function skirmishedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.skirmished;
}
// Post-slip Prey (🚪⚔): aim, ward and overwatch are
// post stances — a lantern planted, a shot held, a
// ward kept — and moving abandons the post. The
// slipper is hunted at +10% hit and +2 damage by
// main strikes and counterattacks, named 🚪 in the
// forecast, until her own side acts again. The
// action-point pairs were priced one by one, but
// setting a post and then walking off it cost
// nothing beyond the dropped stance, so the post
// was always a free feint. Now leaving paints:
// hold the post through the enemy phase, or slip
// knowing the pack answers deeper, and a ghost
// painted postslip is hunted the same way on the
// wardens' phase. Guard and taunt are body stances
// and travel with her — only the three posts paint
// (undoing the slip unpaints, though Retraced still
// marks the trail), and reaction strikes never hunt
// the slipper either. Pure read of the postslip
// flag, so forecast, resolution and ghost AI (which
// hunts a postslip warden through the same forecast)
// share it.
export function postslipFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.postslip;
}
// Rampage Prey (🗡⚔): a defender who has felled two
// or more foes this chapter carries the rampage
// openly — main strikes and counterattacks against
// it land at +10% hit and +2 damage, named 🗡 in
// the forecast, for the rest of the chapter.
// Blooded priced the kill made this phase and
// winded priced the refresh it bought, but the
// second lantern a killer snuffed priced nothing,
// so a warden could rout half the pack and stand
// at plain odds, and a ghost that ate two wardens
// was answered no deeper than a fresh doll. Now
// the rampage is honestly hunted — guard, ward or
// swap her out, or finish the rampaging ghost
// first. One kill is only blooded, the count
// resets each chapter, a dead or carried defender
// is prey for nobody, and reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt the
// rampage. Pure read of the chapter kill count, so
// forecast, resolution and ghost AI (which hunts a
// rampaging warden and prices becoming one) share
// it.
export function rampageFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy &&
    (target.rampage || 0) >= 2;
}
// Boxed Prey (📦⚔): a ground defender whose four
// orthogonal neighbours are all closed — board
// edge, stone wall, black water, or a living body
// on every side — has no tile left to step to, so
// main strikes and counterattacks against it land
// at +10% hit and +2 damage, named 📦 in the
// forecast. Cornered priced two walled sides and
// encircled three pressing bodies, but the last
// open side was free: a ghost penned in a corner
// by two wardens, or ringed by four bodies in the
// open, stood at cornered odds with nowhere to
// run. Now the sealed box is honestly hunted —
// open a side, swap her out, or shove a body
// aside before the blow lands; it stacks with
// cornered. Flying moths drift over the ring and
// are never boxed, a dead or carried defender is
// prey for nobody, and reaction strikes (dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt the
// box. Pure read of the board, so forecast,
// resolution and ghost AI (which hunts a boxed
// warden through the same forecast) share it.
export function boxedFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.fly || target.carriedBy) return false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = target.x + dx, ny = target.y + dy;
    if (inBoard(nx, ny) && tileAt(run, nx, ny).cost < 99 &&
        !unitAt(run, nx, ny)) return false;
  }
  return true;
}
// Broken Ranks Prey (⚑⚔): a defender whose side
// has lost at least half the host that took the
// field — standing bodies no more than half the
// roster — is hunted at +10% hit and +2 damage
// on main strikes and counterattacks, named ⚑
// in the forecast. Last-of-Line priced the final
// lantern standing alone, but a broken host at
// half strength still fought at plain odds: two
// wardens left of four, or three ghosts left of
// six, carried no mark for the rout closing in.
// Now the broken ranks are honestly hunted —
// guard the remnant, swap her out, or finish the
// broken pack before it rallies; it stacks with
// Last-of-Line when one lantern remains. A carried
// ally does not stand in the ranks, reinforcements
// swell the roster once they take the field, a
// dead or carried defender is prey for nobody,
// and reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing Crane)
// never hunt the rout. Pure read of the roster,
// so forecast, resolution and ghost AI (which
// hunts a broken warden through the same
// forecast) share it.
export function brokenRanksFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.carriedBy) return false;
  const roster = target.side === 'hero' ? run.heroes : run.foes;
  return living(run, target.side).length * 2 <= roster.length;
}
// Alcove Prey (🕳⚔): a ground defender with
// exactly three of its four sides closed — board
// edge, stone wall, black water or a standing
// body — and one mouth left open is hunted at
// +10% hit and +2 damage on main strikes and
// counterattacks, named 🕳 in the forecast.
// Cornered priced two terrain sides, Boxed priced
// all four sides sealed, but the three-sided
// alcove between them fought at plain odds: one
// step of retreat left, and every hunter already
// knows which tile it is. Now the alcove is
// honestly hunted — step out of the pocket, open
// a second side, swap her out, or seal the fourth
// side and take Boxed instead (the two never
// stack: exactly three sides is the alcove, four
// is the box). Flying moths drift over the pocket
// walls, a dead or carried defender is prey for
// nobody, and reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity, Piercing
// Crane) never hunt the pocket. Pure read of the
// board, so forecast, resolution and ghost AI
// (which hunts an alcoved warden through the same
// forecast) share it.
export function alcoveFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.fly || target.carriedBy) return false;
  let closed = 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = target.x + dx, ny = target.y + dy;
    if (!inBoard(nx, ny) || tileAt(run, nx, ny).cost >= 99 ||
        unitAt(run, nx, ny)) closed++;
  }
  return closed === 3;
}
// Signature Prey (✦⚔): a defender who unleashed a
// signature ability since its side last acted still
// stands sigil-wide, lantern flared from the deep
// working — main strikes and counterattacks against
// it land at +10% hit and +2 damage, named ✦ in the
// forecast, until its own side acts again. Signature
// abilities were pure profit before (a shield raised,
// a piercing shot, a nova, a mending verse), and
// casting from inside the pack's reach priced no
// answer, so where the caster stood was never argued
// about; now cast from safety, guard, ward or swap
// her out before the ghosts answer. Only wardens
// carry signature abilities, so in play the mark is
// theirs; the gate itself is symmetric, a dead or
// carried defender is prey for nobody, and reaction
// strikes (dual follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt the caster
// either. Pure read of the caster flag, so forecast,
// resolution and ghost AI (which hunts a caster
// warden through the same forecast) share it.
export function casterFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.caster;
}
// Draught Prey (🧪⚔): a defender who drank a healing
// draught since its side last acted still stands
// flask-raised, head back, lantern lowered — main
// strikes and counterattacks against it land at
// +10% hit and +2 damage, named 🧪 in the forecast,
// until its own side acts again. The draught was
// pure profit before (+14 HP for 1 AP), and drinking
// inside the pack's reach priced no answer, so where
// the drinker stood was never argued about; now
// drink behind the line, guard, ward or swap her
// out before the ghosts answer — the draught still
// mends more than the hunt bites, but the throat
// that drank is honestly hunted for it. Only
// wardens carry draughts, so in play the mark is
// theirs; the gate itself is symmetric, a dead or
// carried defender is prey for nobody, and reaction
// strikes (dual follow-ups, doubling blows,
// overwatch, opportunity, Piercing Crane) never
// hunt the drinker either. Pure read of the quaffed
// flag, so forecast, resolution and ghost AI (which
// hunts a quaffed warden through the same forecast)
// share it.
export function quaffedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.quaffed;
}
// Mended Prey (🩹⚔): a defender healed by Mending
// Verse since its side last acted — or truly
// mended by a wayside shrine at the dawn of its
// own phase — stands bandage-bright, lantern
// lowered over fresh linen: main strikes and
// counterattacks against it land at +10% hit and
// +2 damage, named 🩹 in the forecast, until its
// own side acts again. Healing was pure profit
// before: the verse mended 12 and cleansed, the
// shrine mended 4 at dawn, and neither priced
// where the mended body stood, so healing inside
// the pack's reach was never argued about; now
// mend behind the line, guard, ward or swap her
// out before the ghosts answer — the mending
// still out-heals the hunt, but the body that was
// just put back together is honestly hunted for
// it. A draught is the drinker's own risk
// (Draught Prey) and drain is feeding, neither
// paints mended; a shrine that mends nothing (a
// full body kneeling) paints nobody. The gate is
// symmetric: a ghost that dawns on a shrine is
// mended and hunted the same way, a dead or
// carried defender is prey for nobody, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing Crane)
// never hunt the mended either. Pure read of the
// mended flag, so forecast, resolution and ghost
// AI (which hunts a mended warden through the
// same forecast) share it.
export function mendedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.mended;
}
// Fed Prey (🍖⚔): a striker who truly fed by
// drain since its side last acted stands
// mouth-wet, lantern lowered over the meal:
// main strikes and counterattacks against it
// land at +10% hit and +2 damage, named 🍖 in
// the forecast, until its own side acts again.
// Every other healing already priced its ground
// — the draught paints the drinker, the verse
// and the shrine paint the mended — but feeding
// was pure profit: a wounded striker drank a
// third of the blow back inside the pack's
// reach and nobody answered the meal. Now feed
// where the pack cannot reach, guard, ward or
// swap her out before the ghosts answer — the
// drink still out-heals the hunt, but the mouth
// that fed is honestly hunted for it. Only a
// drain that truly mends paints (a full striker
// drinks nothing and paints nobody), the
// forecast promises 🍖? whenever the blow
// would drink, reaction strikes never drain and
// never hunt the fed either, and a dead or
// carried defender is prey for nobody. Pure
// read of the fed flag, so forecast, resolution
// and ghost AI (which hunts a fed warden and
// prices feeding itself through the same
// forecast) share it.
export function fedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy && !!target.fed;
}
// Reaction Prey (🪤⚔): a striker whose reaction
// blow landed since its side last acted — an
// overwatch snap-shot, an opportunity blow, a dual
// follow-up, a doubling blow or a counterattack —
// stands trap-sprung, lantern swung toward the
// shot it already took: main strikes and
// counterattacks against it land at +10% hit and
// +2 damage, named 🪤 in the forecast, until its
// own side acts again. Reaction fire was pure
// profit before (blooded prey even notes reaction
// kills leave no mark), so parking a watcher in
// the pack's reach priced no answer; now spring
// the trap from safety, guard, ward or swap her
// out before the ghosts answer — the snap-shot
// still lands, but the hand that sprang is
// honestly hunted for it. Only a landed reaction
// paints (a whiffed snap-shot paints nobody, a
// main strike never paints, Piercing Crane is the
// caster's own risk), reaction strikes themselves
// never hunt the reacted, and a dead or carried
// defender is prey for nobody. Pure read of the
// reacted flag, so forecast, resolution and ghost
// AI (which hunts a reacted warden through the
// same forecast) share it.
export function reactedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !target.carriedBy &&
    !!target.reacted && !target.whiffed;
}
// Cracked Prey (🔨⚔): a sundered defender's armour
// hangs in plates — main strikes and counterattacks
// against it land at +10% hit and +2 damage, on top of
// the DEF -2 every blow already enjoys. Sunder already
// made later blows bite deeper, but hunting the cracked
// foe before the plates are re-forged cost nothing
// extra, so cracking the brute never chained into a
// pour-in; now crack first, then hunt the crack — and
// a cracked warden is honestly hunted the same way, so
// Mending Verse re-forging, guarding, warding or
// swapping the cracked ally out are real decisions.
// Reaction strikes — dual follow-ups, doubling blows,
// overwatch snap-shots, opportunity blows, Piercing
// Crane (which ignores armour outright) — keep the
// DEF -2 but never hunt cracked prey. Pure read of the
// sundered counter, so forecast, resolution and ghost
// AI (which hunts a cracked warden through the same
// forecast) share it.
export function crackedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && (target.sundered || 0) > 0;
}
// Point-Blank Prey (🏹⚔): an archer whose bow cannot
// loose at arm's length (minimum range 2+) is cornered
// prey in melee — main strikes and counterattacks
// against it from the adjacent tile land at +10% hit
// and +2 damage, named 🏹 in the forecast. The bow
// already could not answer an adjacent striker, but
// closing in cost nothing extra beyond the walk, so
// rushing the Bone Archer and trading shots with it
// priced the same; now corner the bow and strike
// deeper while it cannot reply — and a cornered Paper
// Archer is honestly hunted the same way, so keeping
// her distance, swapping her out, warding her or
// screening her with a body are real decisions. A
// staff that can strike adjacent (Widow, moth, Keeper)
// is never point-blank prey. Reaction strikes — dual
// follow-ups, doubling blows, overwatch snap-shots,
// opportunity blows, Piercing Crane — never hunt
// point-blank prey. Pure read of range and distance,
// so forecast, resolution and ghost AI (which corners
// the Paper Archer through the same forecast) share it.
export function pointBlankFor(attacker, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && target.rng[0] >= 2 &&
    dist(attacker, target) === 1;
}
// Chainbreak (⛓⚔): a combo-locked defender is fixated
// on its one prey, lantern swung toward the next pressed
// blow — main strikes and counterattacks against it land
// at +10% hit and +2 damage, named ⛓ in the forecast,
// and a landed main strike severs the chain outright
// (the forecast promises ⛓severs before you commit).
// Combo already rewarded pressing the same foe and only
// a miss or a kill ended it, so a chained ghost honestly
// pressed your warden again next phase with no answer
// but the grave; now hunt the chained foe, land the
// blow, and break its thread before it presses — and a
// chained warden is hunted and severed the same way, so
// pressing a chain inside a hunter's reach is a real
// decision. A counterattack (vantage included) takes
// the deeper blow but never severs: vantage answers
// before the main blow and must not steal its combo
// bonus out from under the forecast. Reaction strikes
// — dual follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane — neither hunt nor sever,
// a miss severs nothing, and a killing blow needs no
// severing. Pure read of the combo lock, so forecast,
// resolution and ghost AI (which hunts a chained warden
// and prices severing her chain) share it.
export function chainbreakFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && (target.comboId || 0) > 0;
}

// Grudgefix (👁⚔): a defender holding a grudge is fixated
// on the one foe it remembers, lantern eye never leaving
// that wound — main strikes and counterattacks against it
// land at +10% hit and +2 damage, and a landed main strike
// knocks the grudge clean out of it: it forgets, and the
// forgetting blow teaches no new grudge. Grudge already
// armed its revenge with no answer but the grave or
// spending it; now hunt the remembering foe and erase the
// feud before it answers — and a remembering warden is
// hunted and made to forget the same way, so poking a
// ghost and standing in a hunter's reach is a real
// decision. A counterattack (vantage included) takes the
// deeper blow but never erases, reaction strikes (dual
// follow-ups, doubling blows, overwatch, opportunity,
// Piercing Crane) neither hunt nor erase, a miss erases
// nothing, and a killing blow needs no forgetting. Pure
// read of the grudge, so forecast, resolution and ghost
// AI (which hunts a remembering warden and prices making
// her forget) share it.
export function grudgefixFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && (target.grudgeId || 0) > 0;
}
// Inspired (🌟): morale cuts both ways. A main-strike kill
// inspires every ally of the killer who witnessed the fall
// (within 3 tiles of the fallen, the killer excluded) —
// +10% hit and +2 damage on strikes and counterattacks
// alike until their side's phases pass, the exact mirror
// of shaken. Shaken only ever punished a fall; now felling
// a foe inside your pack's sight honestly chains into the
// pack, and a ghost that fells a warden before its pack
// inspires the pack the same way — so where a kill lands
// is a real decision, not just that it lands. Inspiration
// steadies shaken hands, and watching an ally fall douses
// inspiration: the two never stack. Reaction kills (a
// counter, an overwatch snap-shot) inspire nobody, the
// forecast names how many a lethal blow would inspire
// before you commit, and ghost AI prices inspiring its
// pack through the same forecast. Pure reads of the
// inspired counter and the witness ring, so forecast,
// resolution and AI share them.
export function inspiredFor(attacker) {
  return !!attacker.alive && (attacker.inspired || 0) > 0;
}
export function inspireWitnesses(run, attacker, target) {
  return living(run, attacker.side)
    .filter(u => u.id !== attacker.id && dist(u, target) <= 3);
}

// Snuff (🌟⚔): an inspired defender burns bright in the
// open, lantern raised by the fall it witnessed — main
// strikes and counterattacks against it land at +10% hit
// and +2 damage, and a landed main strike snuffs the
// inspiration clean out of it. Inspired was pure upside
// with no answer but waiting for it to fade, so a pack
// that witnessed a kill honestly poured in at +10%/+2;
// now hunt the burning foe and put its light out before
// it spends the fire — and an inspired warden is hunted
// and snuffed the same way, so felling a ghost before
// your pack inside a hunter's reach is a real decision.
// A counterattack (vantage included) takes the deeper
// blow but never snuffs, reaction strikes (dual
// follow-ups, doubling blows, overwatch, opportunity,
// Piercing Crane) neither hunt nor snuff, a miss snuffs
// nothing, and a killing blow needs no snuffing. Pure
// read of the inspired counter, so forecast, resolution
// and ghost AI (which hunts an inspired warden and
// prices snuffing her light) share it.
export function snuffFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && (target.inspired || 0) > 0;
}
// Bridgehead (🌉): a ground defender standing on the
// Paper Bridge has nowhere to dodge — the planks are
// narrow, the rails are paper, and black water waits on
// both sides, so ranged main strikes and counterattacks
// (distance 2+) against it land at +10% hit and
// +2 damage, named 🌉 in the forecast. The bridge was
// only a crossing before, priced the same as grass; now
// crossing under a bone archer's eye, ending a move on
// the planks, or shoving a foe out onto them is a real
// decision — and a warden crossing is honestly hunted
// the same way, so cross in one move, guard, ward, or
// fell the shooter first. Melee on the planks gains
// nothing (both fighters share the narrow ground),
// flying moths drift above the rails and are never
// exposed, a defender off the bridge is plain prey,
// and reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing Crane) never
// hunt the bridge. Pure read of the defender's tile
// and the distance, so forecast, resolution and ghost
// AI (which shoots a crossing warden through the same
// forecast) share it.
export function bridgeFor(run, attacker, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.fly) return false;
  if (dist(attacker, target) < 2) return false;
  return run.map[target.y][target.x] === 'B';
}
// Blooded Prey (🩸⚔): a defender who felled a foe with a
// main strike this phase stands over the body with its
// lantern swung wide — main strikes and counterattacks
// against it land at +10% hit and +2 damage, named 🩸
// in the forecast, until its own side acts again and
// the blood cools. The finishing blow was pure profit
// before (second wind, inspiration, overflow); now
// where the killer ends its turn is a real decision —
// fell from safety, swap the blooded warden back, ward
// her, or accept the pack's answer — and a ghost that
// fells a warden is honestly hunted the same way on
// the wardens' phase. Only a main-strike kill bloods:
// reaction kills (counters, dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing Crane) leave
// no mark, and reaction strikes never hunt the blooded
// either. Pure read of the blooded flag, so forecast,
// resolution and ghost AI (which hunts a blooded warden
// and prices becoming blooded itself) share it.
export function bloodedFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !!target.blooded;
}
// Unsteady Prey (🫨⚔): a defender whose poise is at
// least half broken (6 of 12, the Keeper 12 of 24) but
// not yet staggered sways on its lantern pole — main
// strikes and counterattacks against it land at +10%
// hit and +2 damage, named 🫨 in the forecast. Stagger
// only paid off at the break (Press) and poise below
// it was bookkeeping, so the first heavy blow never
// chained; now crack a ghost past half poise and the
// team pours in before Mending Verse steadies it —
// and an unsteady warden is honestly hunted the same
// way, so guarding, warding or swapping the swaying
// ally out are real decisions. A staggered defender
// is Press prey instead, never both, and reaction
// strikes (dual follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt the unsteady.
// Pure read of poise, so forecast, resolution and
// ghost AI (which hunts an unsteady warden and prices
// pushing her past half poise) share it.
export function unsteadyFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !(target.staggered > 0) &&
    (target.poise || 0) >= Math.ceil(poiseCap(target) / 2);
}
// Farshot (🔭): a main strike or counterattack loosed
// from distance 3+ — the very edge of a bow's reach,
// full draw, the whole flight to gather — lands at
// +10% hit and +2 damage, named 🔭 in the forecast.
// Distance 2 and 3 priced the same before, so archers
// crowded as close as their minimum range allowed and
// the last tile of reach was dead ground; now stepping
// back to full draw is a real decision, closing inside
// it denies the bonus, and in fog (which dulls a
// distance-3 shot by 25%) the farshot partly buys the
// line back. A counterattack answers at full draw the
// same way, so shooting a bone archer from her own
// edge invites the deeper reply. Reaction strikes —
// dual follow-ups, doubling blows, overwatch
// snap-shots, opportunity blows, Piercing Crane —
// never farshoot. Pure read of distance, so forecast,
// resolution and ghost AI (which steps back to full
// draw through the same forecast) share it.
export function farshotFor(attacker, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && dist(attacker, target) >= 3;
}
// Waterside Prey (🌊⚔): a ground defender standing
// beside black water fights with the drowned dark at
// its back — main strikes and counterattacks against
// it land at +10% hit and +2 damage, named 🌊 in the
// forecast. The water only mattered for the shove
// before (splash +6, cornered at two blocked sides),
// so ending a move on the bank priced the same as
// grass; now hugging the water, shoving a foe onto
// the bank for the next blow, or stepping inland
// before the pack answers is a real decision — and
// a warden on the bank is honestly hunted the same
// way. A cornered defender is Cornered prey instead,
// never both, a defender on the Paper Bridge is
// Bridgehead prey instead (the planks already price
// the exposure), flying moths drift over the water
// and are never waterside prey, and reaction strikes
// (dual follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt the bank.
// Pure read of the defender's neighbouring tiles, so
// forecast, resolution and ghost AI (which hunts a
// warden on the bank through the same forecast)
// share it.
export function watersideFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.fly) return false;
  if (corneredFor(run, target, opts)) return false;
  if (run.map[target.y][target.x] === 'B') return false;
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
    const nx = target.x + dx, ny = target.y + dy;
    return inBoard(nx, ny) && run.map[ny][nx] === 'W';
  });
}
// Flush Prey (🎋⚔): a ground defender hiding in a
// bamboo grove rustles every stalk it touches — main
// strikes and counterattacks against it land at +10%
// hit and +2 damage, named 🎋 in the forecast. The
// grove was pure shelter before (cover 25, def +1,
// and Ambush for whoever struck out of it), so
// ending a move in the bamboo priced as the safest
// tile on the board; the hunt buys back part of the
// cover, never all of it, so hiding still pays —
// but shoving a foe into the grove for the next
// blow, flushing the archer out of her thicket, or
// stepping onto grass before the pack answers is a
// real decision, and a warden in the bamboo is
// honestly flushed the same way. Flying moths drift
// over the stalks and are never flush prey, and
// reaction strikes (dual follow-ups, doubling
// blows, overwatch, opportunity, Piercing Crane)
// never flush the grove. Pure read of the defender's
// tile, so forecast, resolution and ghost AI (which
// flushes a warden in the bamboo through the same
// forecast) share it.
export function flushFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.fly) return false;
  return run.map[target.y][target.x] === 'F';
}
// Hilltop Prey (⛰⚔): a ground defender standing on a
// lantern hill is silhouetted against the tower light
// for the whole field — main strikes and
// counterattacks against it land at +10% hit and
// +2 damage, named ⛰ in the forecast. The hill was
// pure profit before (cover 10, def +1, uphill -10%
// for whoever struck up at it, and High Ground for
// whoever struck down from it), so ending a move on
// the crest priced as the best tile on the board;
// the hunt buys the uphill penalty back and then
// some, so cresting to shoot and stepping down
// before the pack answers, shoving a foe up onto
// the crest for the next blow, or guarding the
// silhouetted ally are real decisions — and a
// warden on the crest is honestly hunted the same
// way. Flying moths drift above the lanterns and
// are never hilltop prey, and reaction strikes
// (dual follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt the
// crest. Pure read of the defender's tile, so
// forecast, resolution and ghost AI (which hunts a
// warden on the crest through the same forecast)
// share it.
export function hilltopFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.fly) return false;
  return run.map[target.y][target.x] === 'H';
}
// Wallshadow Prey (🪨⚔): a ground defender standing
// beside a stone wall fights in its shadow with the
// stone at one shoulder — main strikes and
// counterattacks against it land at +10% hit and
// +2 damage, named 🪨 in the forecast. Cornered
// already priced two blocked sides and Waterside one
// bank, but a single wall side priced the same as
// open grass, so hugging the wall for its sight-line
// shadow, shoving a foe against the stone for the
// next blow, or stepping out of the shadow before
// the pack answers is a real decision — and a warden
// beside the wall is honestly hunted the same way.
// A cornered defender is Cornered prey instead,
// never both, flying moths drift over the stone and
// are never wallshadow prey, and reaction strikes
// (dual follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt the
// shadow. Pure read of the defender's neighbours,
// so forecast, resolution and ghost AI (which hunts
// a warden beside the wall through the same
// forecast) share it.
export function wallshadowFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.fly) return false;
  if (corneredFor(run, target, opts)) return false;
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
    const nx = target.x + dx, ny = target.y + dy;
    return inBoard(nx, ny) && run.map[ny][nx] === '#';
  });
}
// Shrine Prey (⛩⚔): a ground defender standing on a
// wayside shrine kneels in the open before the whole
// field — main strikes and counterattacks against it
// land at +10% hit and +2 damage, named ⛩ in the
// forecast. The shrine was pure profit before (heal 4,
// cover 10, def +1, and Shrine Blessing for whoever
// struck from it), so squatting on it priced as the
// safest tile on the board; the hunt buys the cover
// back, never the mending, so racing for the shrine,
// shoving a foe onto it for the next blow, or stepping
// off before the pack answers is a real decision — and
// a warden on the shrine is honestly hunted the same
// way. Flying moths drift above the lanterns and are
// never shrine prey, and reaction strikes (dual
// follow-ups, doubling blows, overwatch, opportunity,
// Piercing Crane) never hunt the shrine. Pure read of
// the defender's tile, so forecast, resolution and
// ghost AI (which hunts a warden on the shrine
// through the same forecast) share it.
export function shrinePreyFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.fly) return false;
  return run.map[target.y][target.x] === 'S';
}
// Edge Prey (◧⚔): a ground defender standing on the
// board's rim has the void at its back — main strikes
// and counterattacks against it land at +10% hit and
// +2 damage, named ◧ in the forecast. Cornered priced
// two blocked sides, Waterside one bank and Wallshadow
// one stone, but a single rim side priced as safe as
// open grass, so hugging the edge to dodge flanks was
// free; now the rim itself is hunted, and stepping one
// tile inward, shoving a foe onto the rim for the next
// blow, or guarding the rim-walker is a real decision
// — and a warden on the rim is honestly hunted the
// same way. A cornered defender is cornered prey and
// never double-counted, flying moths drift over the
// rim and are never edge prey, and reaction strikes
// (dual follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never hunt the rim.
// Pure read of the defender's tile, so forecast,
// resolution and ghost AI (which hunts a warden on
// the rim through the same forecast) share it.
export function edgePreyFor(run, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (!target.alive || target.fly) return false;
  if (corneredFor(run, target, opts)) return false;
  return target.x === 0 || target.y === 0 ||
    target.x === COLS - 1 || target.y === ROWS - 1;
}
// Carrier Prey (🛟⚔): a defender shouldering an ally
// fights one-handed with a body on its back — main
// strikes and counterattacks against it land at +10%
// hit and +2 damage, and a landed main strike knocks
// the passenger clean off its shoulder onto a free
// adjacent tile, promised as 🛟drops before you commit.
// Rescue only ever cost the carrier -1 movement, so
// lifting a ringed ally out priced as pure profit and
// the carrier was honestly just the only target left;
// now haul her through a hunter's reach and the blow
// that finds you puts her back on the board in the
// pack — set her down behind the line first, guard,
// ward, or accept the drop. A ringed carrier with no
// free adjacent tile keeps its passenger (the forecast
// promises no drop it cannot make), a counterattack
// (vantage included) takes the deeper blow but never
// knocks her loose, reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity, Piercing
// Crane) neither hunt nor drop, a miss drops nothing,
// and a killing blow drops her by the fallen-carrier
// rule instead. Pure read of the carrying flag, so
// forecast, resolution and ghost AI (which hunts a
// carrying warden and prices knocking her passenger
// loose) share it.
export function carrierFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !!target.carrying;
}
// Guardbreak (🛡⚔): a braced defender is planted
// behind its lantern shield — main strikes and
// counterattacks against it land at +10% hit and +2
// damage, and a landed main strike breaks the guard
// clean off, promised as 🛡breaks before you commit.
// Guard was pure profit before (-20% hit, -2 damage
// taken, and a +10%/+2 riposte), so bracing in the
// pack's face priced as free; the hunt buys half the
// shield back (net -10% hit, even damage) and the
// first landed blow ends the stance for every blow
// after — brace where one hunter cannot reach, ward
// the braced ally, or accept the break. A counterattack
// (vantage included) takes the deeper blow but never
// breaks the guard, reaction strikes (dual follow-ups,
// doubling blows, overwatch, opportunity, Piercing
// Crane) neither hunt nor break, a miss breaks nothing,
// and a killing blow needs no breaking. Heavy ghosts
// brace too when wounded, so the stance is honestly
// hunted on both sides. Pure read of the guarding
// flag, so forecast, resolution and ghost AI (which
// hunts a braced warden and prices breaking her guard)
// share it.
export function guardbreakFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !!target.guarding;
}
// Watchbreak (◎⚔): a defender on overwatch is
// planted behind its drawn bow, eyes down one lane —
// main strikes and counterattacks against it land at
// +10% hit and +2 damage, and a landed main strike
// breaks the watch clean off, promised as ◎breaks
// before you commit. Overwatch was pure profit before
// (a free snap shot at whoever moved first, and only
// wardens ever set it), so watching in a hunter's
// reach priced as free; now ranged ghosts with no
// shot watch the lane too, and the watcher itself is
// the open target — watch where no hunter can reach,
// break the enemy watch before you move through it,
// or accept the deeper blow. A counterattack (vantage
// included) takes the deeper blow but never breaks
// the watch, reaction strikes (dual follow-ups,
// doubling blows, overwatch snap shots, opportunity,
// Piercing Crane) neither hunt nor break, a miss
// breaks nothing, and a killing blow needs no
// breaking. Pure read of the overwatch flag, so
// forecast, resolution and ghost AI (which hunts a
// watching warden and prices breaking her watch)
// share it.
export function watchbreakFor(target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  return !!target.alive && !!target.overwatch;
}
// Wingdust (🦋): a flying striker's landed main
// strike shakes wick-dust over the survivor —
// slowed, -1 movement for its next phase, promised
// as 🦋slows before it commits. The slow field, the
// movement budget and Mending Verse's cleanse were
// wired long ago but nothing ever applied them, and
// the Wick Moth was only fast; now the moth is a
// debuffer with a reason to be felled first, and a
// dusted warden's short move is a real cost to plan
// around. Reaction strikes (counters, dual
// follow-ups, doubling blows, overwatch,
// opportunity, Piercing Crane) never dust, a
// killing blow dusts nobody, and an already-slowed
// foe is promised nothing new. Pure gate, so
// forecast, resolution and ghost AI (which prices
// the stolen tile through the same forecast) share
// it.
export function wingdustFor(attacker, target, opts = {}) {
  if (opts.overwatch || opts.opportunity || opts.pierce) return false;
  if (opts.noPush && !opts.counter) return false;
  if (opts.counter) return false; // answers never dust
  return !!attacker.fly && !!target.alive && !(target.slow > 0);
}
function isMainStrike(opts = {}) {
  return !opts.noPush && !opts.overwatch && !opts.opportunity &&
    !opts.pierce && !opts.noCounter;
}

export function forecast(run, attacker, target, opts = {}) {
  const tTile = tileAt(run, target.x, target.y);
  const aTile = tileAt(run, attacker.x, attacker.y);
  let hit = attacker.hit;
  if (!opts.pierce) hit -= tTile.cover;
  const high = highGroundFor(run, attacker, target, opts);
  if (high) hit += 10; // striking down the lantern slope
  if (tTile.high && !aTile.high) hit -= 10; // uphill is harder
  const flank = flanked(run, attacker, target);
  if (flank) hit += 15;
  const bond = bonded(run, attacker);
  if (bond) hit += 10; // an ally at your shoulder steadies the blow
  const cross = crossfireFor(run, attacker, target, opts);
  if (cross) hit += 10; // a covering shooter pins the target's eye
  const ambush = ambushFrom(run, attacker, opts);
  if (ambush) hit += 15; // bursting out of the bamboo leaves
  const pincer = pincerFor(run, attacker, target, opts);
  if (pincer) hit += 10; // clamped between two blows, nowhere to turn
  const backstab = isBackstab(attacker, target);
  if (backstab) hit += 10;
  if (opts.overwatch) hit -= 15; // snap shot at a moving ghost
  if (opts.opportunity) hit -= 15; // parting blow at a retreating foe
  const guard = !!target.guarding;
  if (guard) hit -= 20; // braced behind the lantern shield
  const shaken = attacker.shaken > 0;
  if (shaken) hit -= 15; // hands tremble after watching an ally fall
  const suppressed = attacker.suppressed > 0;
  if (suppressed) hit -= 15; // pinned by ranged fire, head down
  const staggered = attacker.staggered > 0;
  if (staggered) hit -= 20; // reeling: strikes waver
  const charge = charging(attacker, target, opts);
  if (charge) hit += 10; // momentum of a long approach
  const mark = markedFor(attacker, target);
  if (mark) hit += 10; // painted for the marking side's focus fire
  const edge = weaponEdge(attacker, target);
  hit += edge * 10; // weapon triangle: advantage steadies the blow
  const desperation = desperate(attacker);
  if (desperation) hit += 15; // back to the wall, nothing to lose
  const weather = weatherMod(run, attacker, target);
  hit += weather.hit; // rain/fog/wind move ranged shots only
  const aim = aimed(attacker, opts);
  if (aim) hit += 20; // a held breath, a folded arrow, a sure line
  const taunt = tauntedBy(run, attacker, target, opts);
  if (taunt) hit -= 15; // eyes dragged to the shouting taunter
  const grudge = grudgeFor(attacker, target, opts);
  if (grudge) hit += 15; // it remembers exactly who hurt it
  const combo = comboFor(attacker, target, opts);
  if (combo) hit += 10; // locked onto the same foe, pressing
  const cornered = corneredFor(run, target, opts);
  if (cornered) hit += 10; // nowhere to give ground
  const execute = executeFor(target, opts);
  if (execute) hit += 10; // a quarter-health foe is finished, not fought
  const surrounded = surroundedFor(run, attacker, opts);
  if (surrounded) hit += 15; // two pressers, one whirling lantern
  const giant = giantFor(attacker, target, opts);
  if (giant) hit += 10; // a giant frame is hard to miss
  const kindle = kindleFor(target, opts);
  if (kindle) hit += 10; // a burning foe is a lit target
  const shrine = shrineFor(run, attacker, opts);
  if (shrine) hit += 10; // the shrine steadies the blessed blow
  const shieldbreak = shieldbreakFor(target, opts);
  if (shieldbreak) hit += 10; // the axe finds the cracked shell
  const spoil = spoilFor(target, opts);
  if (spoil) hit += 10; // the held breath is an open target
  const answered = answerFor(target, opts);
  if (answered) hit += 10; // the challenger stands in the open
  const pressed = pressFor(target, opts);
  if (pressed) hit += 10; // the reeling foe cannot slip the blow
  const pinned = pinnedFor(target, opts);
  if (pinned) hit += 10; // the pinned foe cannot lift its head
  const wardbreak = wardbreakFor(target, opts);
  if (wardbreak) hit += 10; // the bodyguard stands planted in the open
  const rattled = rattledFor(target, opts);
  if (rattled) hit += 10; // trembling hands cannot slip the blow
  const overext = overextendedFor(target, opts);
  if (overext) hit += 10; // caught mid-stride, lantern swung wide
  const stirred = stirredFor(target, opts);
  if (stirred) hit += 10; // caught with lantern still swinging
  const spent = spentFor(target, opts);
  if (spent) hit += 10; // no action left to slip the blow
  const shoved = shovedFor(target, opts);
  if (shoved) hit += 10; // still reeling from the shove
  const slammed = slammedFor(target, opts);
  if (slammed) hit += 10; // still winded from the crash
  const splashed = splashedFor(target, opts);
  if (splashed) hit += 10; // still shivering from the splash
  const lone = loneFor(run, target, opts);
  if (lone) hit += 10; // no friend within call to slip behind
  const cluster = clusterFor(run, target, opts);
  if (cluster) hit += 10; // too many elbows to slip between
  const encircled = encircledFor(run, target, opts);
  if (encircled) hit += 10; // ringed on three sides, nowhere to slip
  const diagonal = diagonalFor(run, target, opts);
  if (diagonal) hit += 10; // corner-pressed, the corners close in
  const crossline = crosslineFor(run, target, opts);
  if (crossline) hit += 10; // in the crosshairs, both lanes fire
  const corridor = corridorFor(run, target, opts);
  if (corridor) hit += 10; // both lane-ends held, nowhere to slip
  const xcross = xcrossFor(run, target, opts);
  if (xcross) hit += 10; // both diagonals held, nowhere to slip
  const knighted = knightedFor(run, target, opts);
  if (knighted) hit += 10; // riders on the knight tiles, no facing saves it
  const filePrey = filePreyFor(run, target, opts);
  if (filePrey) hit += 10; // a column queued down one lane, no slipping it
  const diagFile = diagFileFor(run, target, opts);
  if (diagFile) hit += 10; // a column queued down one slant, no slipping it
  const ring = ringFor(run, target, opts);
  if (ring) hit += 10; // a ring closed two tiles out, no slipping it
  const outerRing = outerRingFor(run, target, opts);
  if (outerRing) hit += 10; // an outer ring closed three tiles out, no slipping it
  const doubleRing = doubleRingFor(run, target, opts);
  if (doubleRing) hit += 10; // both rings closed at once, no slipping either
  const fan = fanFor(run, target, opts);
  if (fan) hit += 10; // the whole fan opened on one side, no slipping it
  const diagCorridor = diagCorridorFor(run, target, opts);
  if (diagCorridor) hit += 10; // both ends of the slant capped, no slipping it
  const echelon = echelonFor(run, target, opts);
  if (echelon) hit += 10; // the stair stepped down one knight line, no slipping it
  const camel = camelFor(run, target, opts);
  if (camel) hit += 10; // the camel press closed from the far leap, no slipping it
  const stacked = stackedFor(run, target, opts);
  if (stacked) hit += 10; // three seals on one body, no slipping the pile
  const lastLine = lastLineFor(run, target, opts);
  if (lastLine) hit += 10; // the last lantern of the line, no one left to answer
  const duskBell = duskBellFor(run, target, opts);
  if (duskBell) hit += 10; // the seventh bell has tolled, nowhere to hide
  const corpse = corpseFor(run, target, opts);
  if (corpse) hit += 10; // beside the grave, the lantern gutters
  const graveyard = graveyardFor(run, target, opts);
  if (graveyard) hit += 10; // between two graves, it gutters twice
  const fireside = firesideFor(run, target, opts);
  if (fireside) hit += 10; // beside the fire, the lantern flinches
  const bedside = bedsideFor(run, target, opts);
  if (bedside) hit += 10; // at the bedside, one hand is busy
  const bleedside = bleedsideFor(run, target, opts);
  if (bleedside) hit += 10; // at the bloodside, both hands are busy
  const watchside = watchsideFor(run, target, opts);
  if (watchside) hit += 10; // at the watchside, the keeper's eyes are elsewhere
  const luckside = lucksideFor(run, target, opts);
  if (luckside) hit += 10; // at the luckside, the clover draws every eye
  const momentside = momentsideFor(run, target, opts);
  if (momentside) hit += 10; // at the momentside, the slipstream pulls her guard
  const shakenside = shakensideFor(run, target, opts);
  if (shakenside) hit += 10; // at the shakenside, the trembling draws every eye
  const pinnedside = pinnedsideFor(run, target, opts);
  if (pinnedside) hit += 10; // at the pinnedside, the volley already knows the tile
  const staggerside = staggersideFor(run, target, opts);
  if (staggerside) hit += 10; // at the staggerside, the sway draws every eye
  const sunderside = sundersideFor(run, target, opts);
  if (sunderside) hit += 10; // at the sunderside, the gap draws every eye
  const markside = marksideFor(run, target, opts);
  if (markside) hit += 10; // at the markside, the paint draws every eye
  const freshside = freshsideFor(run, target, opts);
  if (freshside) hit += 10; // at the freshside, the cut draws every eye
  const starside = starsideFor(run, target, opts);
  if (starside) hit += 10; // at the starside, the light draws every eye
  const guardside = guardsideFor(run, target, opts);
  if (guardside) hit += 10; // at the guardside, the brace draws every eye
  const tauntside = tauntsideFor(run, target, opts);
  if (tauntside) hit += 10; // at the tauntside, the shout draws every eye
  const carrierside = carriersideFor(run, target, opts);
  if (carrierside) hit += 10; // at the carrierside, the escort draws every eye
  const rampageside = rampagesideFor(run, target, opts);
  if (rampageside) hit += 10; // at the rampageside, the storm draws every eye
  const grudgeside = grudgesideFor(run, target, opts);
  if (grudgeside) hit += 10; // at the grudgeside, the memory draws every eye
  const chargeside = chargesideFor(run, target, opts);
  if (chargeside) hit += 10; // at the chargeside, the gallop draws every eye
  const slowside = slowsideFor(run, target, opts);
  if (slowside) hit += 10; // at the slowside, the lag draws every eye
  const critside = critsideFor(run, target, opts);
  if (critside) hit += 10; // at the critside, the wide swing draws every eye
  const bloodside = bloodsideFor(run, target, opts);
  if (bloodside) hit += 10; // at the bloodside, the fresh kill draws every eye
  const reactedside = reactedsideFor(run, target, opts);
  if (reactedside) hit += 10; // at the reactedside, the sprung trap draws every eye
  const whiffedside = whiffedsideFor(run, target, opts);
  if (whiffedside) hit += 10; // at the whiffedside, the empty swing draws every eye
  const shovedside = shovedsideFor(run, target, opts);
  if (shovedside) hit += 10; // at the shovedside, the reeling ally draws every eye
  const slammedside = slammedsideFor(run, target, opts);
  if (slammedside) hit += 10; // at the slammedside, the dazed ally draws every eye
  const splashedside = splashedsideFor(run, target, opts);
  if (splashedside) hit += 10; // at the splashedside, the dripping ally draws every eye
  const rootedside = rootedsideFor(run, target, opts);
  if (rootedside) hit += 10; // at the rootedside, the planted ally draws every eye
  const dodgedside = dodgedsideFor(run, target, opts);
  if (dodgedside) hit += 10; // at the dodgedside, the slipped ally draws every eye
  const skirmishside = skirmishsideFor(run, target, opts);
  if (skirmishside) hit += 10; // at the skirmishside, the retreating ally draws every eye
  const hustledside = hustledsideFor(run, target, opts);
  if (hustledside) hit += 10; // at the hustledside, the breathless ally draws every eye
  const swappedside = swappedsideFor(run, target, opts);
  if (swappedside) hit += 10; // at the swappedside, the shuffled ally draws every eye
  const waitedside = waitedsideFor(run, target, opts);
  if (waitedside) hit += 10; // at the waitedside, the drowsy ally draws every eye
  const counteredside = counteredsideFor(run, target, opts);
  if (counteredside) hit += 10; // at the counteredside, the ringing ally draws every eye
  const tapside = tapsideFor(run, target, opts);
  if (tapside) hit += 10; // at the tapside, the drumming ally draws every eye
  const mendedside = mendedsideFor(run, target, opts);
  if (mendedside) hit += 10; // at the mendedside, the bright bandage draws every eye
  const fedside = fedsideFor(run, target, opts);
  if (fedside) hit += 10; // at the fedside, the wet mouth draws every eye
  const postslipside = postslipsideFor(run, target, opts);
  if (postslipside) hit += 10; // at the postslipside, the empty post draws every eye
  const casterside = castersideFor(run, target, opts);
  if (casterside) hit += 10; // at the casterside, the flared sigil draws every eye
  const windedside = windedsideFor(run, target, opts);
  if (windedside) hit += 10; // at the windedside, the ragged breath draws every eye
  const quaffedside = quaffedsideFor(run, target, opts);
  if (quaffedside) hit += 10; // at the quaffedside, the raised flask draws every eye
  const hilltopside = hilltopsideFor(run, target, opts);
  if (hilltopside) hit += 10; // at the hilltopside, the crest silhouette draws every eye
  const bambooside = bamboosideFor(run, target, opts);
  if (bambooside) hit += 10; // at the bambooside, the rustling stalks draw every eye
  const bridgeside = bridgesideFor(run, target, opts);
  if (bridgeside) hit += 10; // at the bridgeside, the creaking planks draw every eye
  const shrineside = shrinesideFor(run, target, opts);
  if (shrineside) hit += 10; // at the shrineside, the incense smoke draws every eye
  const coolingside = coolingsideFor(run, target, opts);
  if (coolingside) hit += 10; // at the coolingside, the dim sigil draws every eye
  const stancecoolingside = stancecoolingsideFor(run, target, opts);
  if (stancecoolingside) hit += 10; // at the stancecoolingside, the spent brace draws every eye
  const wallside = wallsideFor(run, target, opts);
  if (wallside) hit += 10; // at the wallside, the cold stones draw every eye
  const rimside = rimsideFor(run, target, opts);
  if (rimside) hit += 10; // at the rimside, the drop draws every eye
  const alcoveside = alcovesideFor(run, target, opts);
  if (alcoveside) hit += 10; // at the alcoveside, the pocket mouth draws every eye
  const boxedside = boxedsideFor(run, target, opts);
  if (boxedside) hit += 10; // at the boxedside, the sealed box draws every eye
  const retracedside = retracedsideFor(run, target, opts);
  if (retracedside) hit += 10; // at the retracedside, the doubled-back trail draws every eye
  const gateside = gatesideFor(run, target, opts);
  if (gateside) hit += 10; // at the gateside, the doorway draws every eye
  const corpseside = corpsesideFor(run, target, opts);
  if (corpseside) hit += 10; // at the corpseside, the vigil draws every eye
  const graveyardside = graveyardsideFor(run, target, opts);
  if (graveyardside) hit += 10; // at the graveyardside, both graves draw every eye
  const encircledside = encircledsideFor(run, target, opts);
  if (encircledside) hit += 10; // at the encircledside, the ring draws every eye
  const diagonalside = diagonalsideFor(run, target, opts);
  if (diagonalside) hit += 10; // at the diagonalside, the corners draw every eye
  const stackedside = stackedsideFor(run, target, opts);
  if (stackedside) hit += 10; // at the stackedside, the pile draws every eye
  const crosslineside = crosslinesideFor(run, target, opts);
  if (crosslineside) hit += 10; // at the crosslineside, both lanes draw every eye
  const corridorside = corridorsideFor(run, target, opts);
  if (corridorside) hit += 10; // at the corridorside, both ends draw every eye
  const xcrossside = xcrosssideFor(run, target, opts);
  if (xcrossside) hit += 10; // at the xcrossside, both diagonals draw every eye
  const knightedside = knightedsideFor(run, target, opts);
  if (knightedside) hit += 10; // at the knightedside, both riders draw every eye
  const fileside = filesideFor(run, target, opts);
  if (fileside) hit += 10; // at the fileside, the whole column draws every eye
  const ringside = ringsideFor(run, target, opts);
  if (ringside) hit += 10; // at the ringside, the closing ring draws every eye
  const fanside = fansideFor(run, target, opts);
  if (fanside) hit += 10; // at the fanside, the opened fan draws every eye
  const camelside = camelsideFor(run, target, opts);
  if (camelside) hit += 10; // at the camelside, the waiting riders draw every eye
  const echelonside = echelonsideFor(run, target, opts);
  if (echelonside) hit += 10; // at the echelonside, the stair hunters draw every eye
  const diagcorridorside = diagcorridorsideFor(run, target, opts);
  if (diagcorridorside) hit += 10; // at the diagcorridorside, the end hunters draw every eye
  const diagfileside = diagfilesideFor(run, target, opts);
  if (diagfileside) hit += 10; // at the diagfileside, the queued hunters draw every eye
  const outerringside = outerringsideFor(run, target, opts);
  if (outerringside) hit += 10; // at the outerringside, the ring hunters draw every eye
  const doubleringside = doubleringsideFor(run, target, opts);
  if (doubleringside) hit += 10; // at the doubleringside, both rings draw every eye
  const executeside = executesideFor(run, target, opts);
  if (executeside) hit += 10; // at the executeside, the coffin draws every eye
  const watersideside = watersidesideFor(run, target, opts);
  if (watersideside) hit += 10; // at the watersideside, the bank road is watched
  const stirredside = stirredsideFor(run, target, opts);
  if (stirredside) hit += 10; // at the stirredside, the short step draws every eye
  const unsteadyside = unsteadysideFor(run, target, opts);
  if (unsteadyside) hit += 10; // at the unsteadyside, the swaying sister draws every eye
  const surroundedside = surroundedsideFor(run, target, opts);
  if (surroundedside) hit += 10; // at the surroundedside, the pressed sister draws every eye
  const wingclipside = wingclipsideFor(run, target, opts);
  if (wingclipside) hit += 10; // at the wingclipside, the beating wings draw every eye
  const corneredside = corneredsideFor(run, target, opts);
  if (corneredside) hit += 10; // at the corneredside, the trapped sister draws every eye
  const chainbreakside = chainbreaksideFor(run, target, opts);
  if (chainbreakside) hit += 10; // at the chainbreakside, the chained sister draws every eye
  const shieldbreakside = shieldbreaksideFor(run, target, opts);
  if (shieldbreakside) hit += 10; // at the shieldbreakside, the bright shell draws every eye
  const pointblankside = pointblanksideFor(run, target, opts);
  if (pointblankside) hit += 10; // at the pointblankside, the useless string draws every eye
  const giantside = giantsideFor(run, target, opts);
  if (giantside) hit += 10; // at the giantside, the mountain's shadow draws every eye
  const clusterside = clustersideFor(run, target, opts);
  if (clusterside) hit += 10; // at the clusterside, the huddle draws every eye
  const spentside = spentsideFor(run, target, opts);
  if (spentside) hit += 10; // at the spentside, the guttered lantern draws every eye
  const pincerside = pincersideFor(run, target, opts);
  if (pincerside) hit += 10; // at the pincerside, the shut jaws draw every eye
  const desperationside = desperationsideFor(run, target, opts);
  if (desperationside) hit += 10; // at the desperationside, the fury draws every eye
  const lastlanternside = lastlanternsideFor(run, target, opts);
  if (lastlanternside) hit += 10; // at the lastlanternside, the dusk draws every eye
  const comboside = combosideFor(run, target, opts);
  if (comboside) hit += 10; // at the comboside, the chain draws every eye
  const crossfireside = crossfiresideFor(run, target, opts);
  if (crossfireside) hit += 10; // at the crossfireside, the lanes draw every eye
  const farshotside = farshotsideFor(run, target, opts);
  if (farshotside) hit += 10; // at the farshotside, the drawn bow draws every eye
  const doublingside = doublingsideFor(run, target, opts);
  if (doublingside) hit += 10; // at the doublingside, the faster blade draws every eye
  const watchlineside = watchlinesideFor(run, target, opts);
  if (watchlineside) hit += 10; // at the watchlineside, the drawn lane draws every eye
  const rememberedside = rememberedsideFor(run, target, opts);
  if (rememberedside) hit += 10; // at the rememberedside, the tied knot draws every eye
  const dreadside = dreadsideFor(run, target, opts);
  if (dreadside) hit += 10; // at the dreadside, the giant's shadow draws every eye
  const backside = backsideFor(run, target, opts);
  if (backside) hit += 10; // at the backside, the unseen knife draws every eye
  const aimlineside = aimlinesideFor(run, target, opts);
  if (aimlineside) hit += 10; // at the aimlineside, the held breath draws every eye
  const highside = highsideFor(run, target, opts);
  if (highside) hit += 10; // at the highside, the crest shadow draws every eye
  const bambooshadow = bambooshadowFor(run, target, opts);
  if (bambooshadow) hit += 10; // at the bambooshadow, the parted stalks draw every eye
  const momentumshadow = momentumshadowFor(run, target, opts);
  if (momentumshadow) hit += 10; // in the momentumshadow, the slipstream draws every eye
  const fortuneshadow = fortuneshadowFor(run, target, opts);
  if (fortuneshadow) hit += 10; // in the fortuneshadow, the clover draws every eye
  const tauntshadow = tauntshadowFor(run, target, opts);
  if (tauntshadow) hit += 10; // in the tauntshadow, the shout draws every eye
  const chargeshadow = chargeshadowFor(run, target, opts);
  if (chargeshadow) hit += 10; // at the chargeshadow, the coiled stride draws every eye
  const bridgeshadow = bridgeshadowFor(run, target, opts);
  if (bridgeshadow) hit += 10; // at the bridgeshadow, the creaking planks draw every eye
  const guardshadow = guardshadowFor(run, target, opts);
  if (guardshadow) hit += 10; // at the guardshadow, the planted shield draws every eye
  const wardshadow = wardshadowFor(run, target, opts);
  if (wardshadow) hit += 10; // at the wardshadow, the raised lantern draws every eye
  const shrineshadow = shrineshadowFor(run, target, opts);
  if (shrineshadow) hit += 10; // at the shrineshadow, the swinging bell draws every eye
  const fresh = freshFor(target, opts);
  if (fresh) hit += 10; // still flinching from the fresh cut
  const rampage = rampageFor(target, opts);
  if (rampage) hit += 10; // the rampage is answered openly
  const boxed = boxedFor(run, target, opts);
  if (boxed) hit += 10; // no tile left to step to
  const brokenRanks = brokenRanksFor(run, target, opts);
  if (brokenRanks) hit += 10; // the rout is closing in
  const alcove = alcoveFor(run, target, opts);
  if (alcove) hit += 10; // one mouth left, and it is watched
  const doubleTap = doubleTapFor(target, opts);
  if (doubleTap) hit += 10; // the rhythm is read
  const dodged = dodgedFor(target, opts);
  if (dodged) hit += 10; // the footwork is read
  const countered = counteredFor(target, opts);
  if (countered) hit += 10; // the opening is read
  const hustled = hustledFor(target, opts);
  if (hustled) hit += 10; // the route is read
  const skirmished = skirmishedFor(target, opts);
  if (skirmished) hit += 10; // the back is read
  const postslip = postslipFor(target, opts);
  if (postslip) hit += 10; // the empty post is read
  const swapped = swappedFor(target, opts);
  if (swapped) hit += 10; // still finding her footing after the swap
  const critter = critterFor(target, opts);
  if (critter) hit += 10; // lantern still swung wide from the crit
  const caster = casterFor(target, opts);
  if (caster) hit += 10; // sigil still flared from the working
  const quaffed = quaffedFor(target, opts);
  if (quaffed) hit += 10; // flask still raised, head still back
  const mended = mendedFor(target, opts);
  if (mended) hit += 10; // bandage still bright over fresh linen
  const fed = fedFor(target, opts);
  if (fed) hit += 10; // mouth still wet from the meal
  const reacted = reactedFor(target, opts);
  if (reacted) hit += 10; // trap still sprung, lantern still swung
  const rooted = rootedFor(target, opts);
  if (rooted) hit += 10; // roots still showing where it struck
  const winded = windedFor(target, opts);
  if (winded) hit += 10; // breath still caught over the body
  const waited = waitedFor(target, opts);
  if (waited) hit += 10; // idle lantern, lowered guard
  const cooling = coolingFor(target, opts);
  if (cooling) hit += 10; // dim sigil, easy to find
  const stanceCool = stanceCoolFor(target, opts);
  if (stanceCool) hit += 10; // spent brace, easy to find
  const whiffed = whiffedFor(target, opts);
  if (whiffed) hit += 10; // over-swung, easy to find
  const retraced = retracedFor(target, opts);
  if (retraced) hit += 10; // doubled-back trail, easy to find
  const cracked = crackedFor(target, opts);
  if (cracked) hit += 10; // the blow finds the crack in the plates
  const pointBlank = pointBlankFor(attacker, target, opts);
  if (pointBlank) hit += 10; // the cornered bow cannot slip away
  const chainbreak = chainbreakFor(target, opts);
  if (chainbreak) hit += 10; // the fixated foe cannot slip the blow
  const grudgefix = grudgefixFor(target, opts);
  if (grudgefix) hit += 10; // the remembering foe cannot slip the blow
  const inspired = inspiredFor(attacker);
  if (inspired) hit += 10; // the witnessed fall steadies the blow
  const snuff = snuffFor(target, opts);
  if (snuff) hit += 10; // the burning foe cannot slip the blow
  const bridge = bridgeFor(run, attacker, target, opts);
  if (bridge) hit += 10; // nowhere to dodge on the planks
  const blooded = bloodedFor(target, opts);
  if (blooded) hit += 10; // the killer stands over the body
  const unsteady = unsteadyFor(target, opts);
  if (unsteady) hit += 10; // swaying past half poise, easy to find
  const farshot = farshotFor(attacker, target, opts);
  if (farshot) hit += 10; // full draw at the edge of reach
  const waterside = watersideFor(run, target, opts);
  if (waterside) hit += 10; // the bank gives no footing to slip away
  const flush = flushFor(run, target, opts);
  if (flush) hit += 10; // rustling stalks betray the hiding foe
  const hilltop = hilltopFor(run, target, opts);
  if (hilltop) hit += 10; // the crest silhouettes its holder
  const wallshadow = wallshadowFor(run, target, opts);
  if (wallshadow) hit += 10; // the stone pins one shoulder
  const shrinePrey = shrinePreyFor(run, target, opts);
  if (shrinePrey) hit += 10; // the kneeling foe is easy to find
  const edgePrey = edgePreyFor(run, target, opts);
  if (edgePrey) hit += 10; // the rim gives nowhere to step back
  const carrier = carrierFor(target, opts);
  if (carrier) hit += 10; // one-handed under a passenger
  const guardbreak = guardbreakFor(target, opts);
  if (guardbreak) hit += 10; // planted behind the shield, easy to find
  const watchbreak = watchbreakFor(target, opts);
  if (watchbreak) hit += 10; // eyes down one lane, easy to find
  const slowedPrey = slowedPreyFor(target, opts);
  if (slowedPrey) hit += 10; // dust-heavy feet cannot slip the blow
  const gatePrey = gatePreyFor(run, target, opts);
  if (gatePrey) hit += 10; // silhouetted in the doorway
  const wingclip = wingclipFor(target, opts);
  if (wingclip) hit += 10; // the wings are the target
  const bleedingPrey = bleedingPreyFor(target, opts);
  if (bleedingPrey) hit += 10; // the open wound cannot slip the blow
  const luckbreak = luckbreakFor(target, opts);
  if (luckbreak) hit += 10; // banked luck marks its holder
  const momentumBreak = momentumBreakFor(target, opts);
  if (momentumBreak) hit += 10; // banked momentum marks its rider
  const opening = openingFor(run, attacker, opts);
  const lastLantern = lastLanternFor(attacker, opts);
  const fortune = fortuneFor(attacker, opts);
  if (fortune) hit += 20; // banked luck cannot slip twice
  const momentum = momentumFor(attacker, opts);
  if (momentum) hit += 10; // the last hit feeds this swing
  if (opts.riposte) hit += 15; // answering an overextended miss
  hit = Math.max(30, Math.min(100, hit));
  const sunder = sunderFor(target, opts);
  let dmg = attacker.atk + (opts.bonus || 0);
  if (!opts.pierce) dmg -= target.def - sunder + tTile.def;
  if (flank) dmg += 2;
  if (backstab) dmg += 3;
  if (charge) dmg += 3;
  if (mark) dmg += 2;
  if (ambush) dmg += 2; // the ambush blow lands before the guard rises
  if (pincer) dmg += 3; // the clamp bites deeper than a flank
  dmg += edge * 2; // ...and bites deeper, or glances off
  if (desperation) dmg += 2; // desperate blows land heavier
  if (grudge) dmg += 2; // the remembered wound answers deeper
  if (combo) dmg += 2; // the pressed blow lands heavier
  if (cornered) dmg += 2; // the cornered blow lands heavier
  if (execute) dmg += 3; // the finishing blow lands deepest
  if (high) dmg += 2; // gravity rides the downhill blow
  if (surrounded) dmg += 2; // the whirl lands heavier
  if (giant) dmg += 3; // and the slaying blow bites deep
  if (kindle) dmg += 2; // the kindled blow fans the flames
  if (shrine) dmg += 2; // and the blessing lands heavier
  if (shieldbreak) dmg += 2; // and splits the shell deeper
  if (spoil) dmg += 2; // and the spoiled blow lands deeper
  if (answered) dmg += 2; // and the answer lands deeper
  if (pressed) dmg += 2; // and the pressing blow lands deeper
  if (pinned) dmg += 2; // and the pinned prey is struck deeper
  if (wardbreak) dmg += 2; // and the ward post is struck deeper
  if (rattled) dmg += 2; // and the rattled prey is struck deeper
  if (overext) dmg += 2; // and the charger is struck deeper
  if (stirred) dmg += 2; // and the stirred prey is struck deeper
  if (spent) dmg += 2; // and the spent prey is struck deeper
  if (shoved) dmg += 2; // and the shoved prey is struck deeper
  if (slammed) dmg += 2; // and the slammed prey is struck deeper
  if (splashed) dmg += 2; // and the splashed prey is struck deeper
  if (lone) dmg += 2; // and the lone prey is struck deeper
  if (cluster) dmg += 2; // and the bunched prey is struck deeper
  if (encircled) dmg += 2; // and the ringed prey is struck deeper
  if (diagonal) dmg += 2; // and the corner-pressed prey is struck deeper
  if (crossline) dmg += 2; // and the crossed prey is struck deeper
  if (corridor) dmg += 2; // and the corridor prey is struck deeper
  if (xcross) dmg += 2; // and the X-caught prey is struck deeper
  if (knighted) dmg += 2; // and the knight-pressed prey is struck deeper
  if (filePrey) dmg += 2; // and the file-pressed prey is struck deeper
  if (diagFile) dmg += 2; // and the slant-pressed prey is struck deeper
  if (ring) dmg += 2; // and the ringed prey is struck deeper
  if (outerRing) dmg += 2; // and the outer-ringed prey is struck deeper
  if (doubleRing) dmg += 2; // and the double-ringed prey is struck deeper
  if (fan) dmg += 2; // and the fanned prey is struck deeper
  if (diagCorridor) dmg += 2; // and the capped prey is struck deeper
  if (echelon) dmg += 2; // and the stepped prey is struck deeper
  if (camel) dmg += 2; // and the camel-pressed prey is struck deeper
  if (stacked) dmg += 2; // and the stacked prey is struck deeper
  if (lastLine) dmg += 2; // and the last of the line is struck deeper
  if (duskBell) dmg += 2; // and the dusk prey is struck deeper
  if (corpse) dmg += 2; // and the grave-side prey is struck deeper
  if (graveyard) dmg += 2; // and the graveyard prey deeper still
  if (fireside) dmg += 2; // and the fireside prey is struck deeper
  if (bedside) dmg += 2; // and the bedside prey is struck deeper
  if (bleedside) dmg += 2; // and the bleedside prey is struck deeper
  if (watchside) dmg += 2; // and the watchside prey is struck deeper
  if (luckside) dmg += 2; // and the luckside prey is struck deeper
  if (momentside) dmg += 2; // and the momentside prey is struck deeper
  if (shakenside) dmg += 2; // and the shakenside prey is struck deeper
  if (pinnedside) dmg += 2; // and the pinnedside prey is struck deeper
  if (staggerside) dmg += 2; // and the staggerside prey is struck deeper
  if (sunderside) dmg += 2; // and the sunderside prey is struck deeper
  if (markside) dmg += 2; // and the markside prey is struck deeper
  if (freshside) dmg += 2; // and the freshside prey is struck deeper
  if (starside) dmg += 2; // and the starside prey is struck deeper
  if (guardside) dmg += 2; // and the guardside prey is struck deeper
  if (tauntside) dmg += 2; // and the tauntside prey is struck deeper
  if (carrierside) dmg += 2; // and the carrierside prey is struck deeper
  if (rampageside) dmg += 2; // and the rampageside prey is struck deeper
  if (grudgeside) dmg += 2; // and the grudgeside prey is struck deeper
  if (chargeside) dmg += 2; // and the chargeside prey is struck deeper
  if (slowside) dmg += 2; // and the slowside prey is struck deeper
  if (critside) dmg += 2; // and the critside prey is struck deeper
  if (bloodside) dmg += 2; // and the bloodside prey is struck deeper
  if (reactedside) dmg += 2; // and the reactedside prey is struck deeper
  if (whiffedside) dmg += 2; // and the whiffedside prey is struck deeper
  if (shovedside) dmg += 2; // and the shovedside prey is struck deeper
  if (slammedside) dmg += 2; // and the slammedside prey is struck deeper
  if (splashedside) dmg += 2; // and the splashedside prey is struck deeper
  if (rootedside) dmg += 2; // and the rootedside prey is struck deeper
  if (dodgedside) dmg += 2; // and the dodgedside prey is struck deeper
  if (skirmishside) dmg += 2; // and the skirmishside prey is struck deeper
  if (hustledside) dmg += 2; // and the hustledside prey is struck deeper
  if (swappedside) dmg += 2; // and the swappedside prey is struck deeper
  if (waitedside) dmg += 2; // and the waitedside prey is struck deeper
  if (counteredside) dmg += 2; // and the counteredside prey is struck deeper
  if (tapside) dmg += 2; // and the tapside prey is struck deeper
  if (mendedside) dmg += 2; // and the mendedside prey is struck deeper
  if (fedside) dmg += 2; // and the fedside prey is struck deeper
  if (postslipside) dmg += 2; // and the postslipside prey is struck deeper
  if (casterside) dmg += 2; // and the casterside prey is struck deeper
  if (windedside) dmg += 2; // and the windedside prey is struck deeper
  if (quaffedside) dmg += 2; // and the quaffedside prey is struck deeper
  if (hilltopside) dmg += 2; // and the hilltopside prey is struck deeper
  if (bambooside) dmg += 2; // and the bambooside prey is struck deeper
  if (bridgeside) dmg += 2; // and the bridgeside prey is struck deeper
  if (shrineside) dmg += 2; // and the shrineside prey is struck deeper
  if (coolingside) dmg += 2; // and the coolingside prey is struck deeper
  if (stancecoolingside) dmg += 2; // and the stancecoolingside prey is struck deeper
  if (wallside) dmg += 2; // and the wallside prey is struck deeper
  if (rimside) dmg += 2; // and the rimside prey is struck deeper
  if (alcoveside) dmg += 2; // and the alcoveside prey is struck deeper
  if (boxedside) dmg += 2; // and the boxedside prey is struck deeper
  if (retracedside) dmg += 2; // and the retracedside prey is struck deeper
  if (gateside) dmg += 2; // and the gateside prey is struck deeper
  if (corpseside) dmg += 2; // and the corpseside prey is struck deeper
  if (graveyardside) dmg += 2; // and the graveyardside prey is struck deeper
  if (encircledside) dmg += 2; // and the encircledside prey is struck deeper
  if (diagonalside) dmg += 2; // and the diagonalside prey is struck deeper
  if (stackedside) dmg += 2; // and the stackedside prey is struck deeper
  if (crosslineside) dmg += 2; // and the crosslineside prey is struck deeper
  if (corridorside) dmg += 2; // and the corridorside prey is struck deeper
  if (xcrossside) dmg += 2; // and the xcrossside prey is struck deeper
  if (knightedside) dmg += 2; // and the knightedside prey is struck deeper
  if (fileside) dmg += 2; // and the fileside prey is struck deeper
  if (ringside) dmg += 2; // and the ringside prey is struck deeper
  if (fanside) dmg += 2; // and the fanside prey is struck deeper
  if (camelside) dmg += 2; // and the camelside prey is struck deeper
  if (echelonside) dmg += 2; // and the echelonside prey is struck deeper
  if (diagcorridorside) dmg += 2; // and the diagcorridorside prey is struck deeper
  if (diagfileside) dmg += 2; // and the diagfileside prey is struck deeper
  if (outerringside) dmg += 2; // and the outerringside prey is struck deeper
  if (doubleringside) dmg += 2; // and the doubleringside prey is struck deeper
  if (executeside) dmg += 2; // and the executeside prey is struck deeper
  if (watersideside) dmg += 2; // and the watersideside prey is struck deeper
  if (stirredside) dmg += 2; // and the stirredside prey is struck deeper
  if (unsteadyside) dmg += 2; // and the unsteadyside prey is struck deeper
  if (surroundedside) dmg += 2; // and the surroundedside prey is struck deeper
  if (wingclipside) dmg += 2; // and the wingclipside prey is struck deeper
  if (corneredside) dmg += 2; // and the corneredside prey is struck deeper
  if (chainbreakside) dmg += 2; // and the chainbreakside prey is struck deeper
  if (shieldbreakside) dmg += 2; // and the shieldbreakside prey is struck deeper
  if (pointblankside) dmg += 2; // and the pointblankside prey is struck deeper
  if (giantside) dmg += 2; // and the giantside prey is struck deeper
  if (clusterside) dmg += 2; // and the clusterside prey is struck deeper
  if (spentside) dmg += 2; // and the spentside prey is struck deeper
  if (pincerside) dmg += 2; // and the pincerside prey is struck deeper
  if (desperationside) dmg += 2; // and the desperationside prey is struck deeper
  if (lastlanternside) dmg += 2; // and the lastlanternside prey is struck deeper
  if (comboside) dmg += 2; // and the comboside prey is struck deeper
  if (crossfireside) dmg += 2; // and the crossfireside prey is struck deeper
  if (farshotside) dmg += 2; // and the farshotside prey is struck deeper
  if (doublingside) dmg += 2; // and the doublingside prey is struck deeper
  if (watchlineside) dmg += 2; // and the watchlineside prey is struck deeper
  if (rememberedside) dmg += 2; // and the rememberedside prey is struck deeper
  if (dreadside) dmg += 2; // and the dreadside prey is struck deeper
  if (backside) dmg += 2; // and the backside prey is struck deeper
  if (aimlineside) dmg += 2; // and the aimlineside prey is struck deeper
  if (highside) dmg += 2; // and the highside prey is struck deeper
  if (bambooshadow) dmg += 2; // and the bambooshadow prey is struck deeper
  if (momentumshadow) dmg += 2; // and the momentumshadow prey is struck deeper
  if (fortuneshadow) dmg += 2; // and the fortuneshadow prey is struck deeper
  if (tauntshadow) dmg += 2; // and the tauntshadow prey is struck deeper
  if (chargeshadow) dmg += 2; // and the chargeshadow prey is struck deeper
  if (bridgeshadow) dmg += 2; // and the bridgeshadow prey is struck deeper
  if (guardshadow) dmg += 2; // and the guardshadow prey is struck deeper
  if (wardshadow) dmg += 2; // and the wardshadow prey is struck deeper
  if (shrineshadow) dmg += 2; // and the shrineshadow prey is struck deeper
  if (fresh) dmg += 2; // and the fresh wound is struck deeper
  if (rampage) dmg += 2; // and the rampage is struck deeper
  if (boxed) dmg += 2; // and the sealed box is struck deeper
  if (brokenRanks) dmg += 2; // and the broken ranks are struck deeper
  if (alcove) dmg += 2; // and the pocket is struck deeper
  if (doubleTap) dmg += 2; // and the second swinger is struck deeper
  if (dodged) dmg += 2; // and the dodger is struck deeper
  if (countered) dmg += 2; // and the countered is struck deeper
  if (hustled) dmg += 2; // and the hustled is struck deeper
  if (skirmished) dmg += 2; // and the skirmished is struck deeper
  if (postslip) dmg += 2; // and the slipper is struck deeper
  if (swapped) dmg += 2; // and the swapped prey is struck deeper
  if (critter) dmg += 2; // and the critter prey is struck deeper
  if (caster) dmg += 2; // and the caster prey is struck deeper
  if (quaffed) dmg += 2; // and the drinker is struck deeper
  if (mended) dmg += 2; // and the mended body is struck deeper
  if (fed) dmg += 2; // and the fed body is struck deeper
  if (reacted) dmg += 2; // and the sprung trap is struck deeper
  if (rooted) dmg += 2; // and the rooted prey is struck deeper
  if (winded) dmg += 2; // and the winded prey is struck deeper
  if (waited) dmg += 2; // and the waited prey is struck deeper
  if (cooling) dmg += 2; // and the cooling prey is struck deeper
  if (stanceCool) dmg += 2; // and the stance-cooling prey is struck deeper
  if (whiffed) dmg += 2; // and the whiffed prey is struck deeper
  if (retraced) dmg += 2; // and the retraced prey is struck deeper
  if (cracked) dmg += 2; // and the cracked prey is struck deeper
  if (pointBlank) dmg += 2; // and the cornered archer is struck deeper
  if (chainbreak) dmg += 2; // and the chained foe is struck deeper
  if (grudgefix) dmg += 2; // and the remembering foe is struck deeper
  if (inspired) dmg += 2; // and the inspired blow lands heavier
  if (snuff) dmg += 2; // and the snuffing blow lands deeper
  if (bridge) dmg += 2; // and the bridge shot lands deeper
  if (blooded) dmg += 2; // and the blooded prey is struck deeper
  if (unsteady) dmg += 2; // and the unsteady prey is struck deeper
  if (farshot) dmg += 2; // and the farshot lands deeper
  if (waterside) dmg += 2; // and the waterside prey is struck deeper
  if (flush) dmg += 2; // and the flushed prey is struck deeper
  if (hilltop) dmg += 2; // and the silhouetted prey is struck deeper
  if (wallshadow) dmg += 2; // and the wallshadow prey is struck deeper
  if (shrinePrey) dmg += 2; // and the shrine prey is struck deeper
  if (edgePrey) dmg += 2; // and the edge prey is struck deeper
  if (carrier) dmg += 2; // and the carrier is struck deeper
  if (guardbreak) dmg += 2; // and the braced foe is struck deeper
  if (watchbreak) dmg += 2; // and the watching foe is struck deeper
  if (slowedPrey) dmg += 2; // and the slowed prey is struck deeper
  if (gatePrey) dmg += 2; // and the gate prey is struck deeper
  if (wingclip) dmg += 2; // and the clipped wing tears deeper
  if (bleedingPrey) dmg += 2; // and the bleeding prey is struck deeper
  if (luckbreak) dmg += 2; // and the lucky prey is struck deeper
  if (momentumBreak) dmg += 2; // and the riding prey is struck deeper
  if (momentum) dmg += 2; // and the riding blow lands deeper
  if (opts.riposte) dmg += 2; // the riposte bites the open guard
  dmg += weather.dmg; // an ember wind carries the shot deeper
  if (guard) dmg -= 2;
  dmg = Math.max(1, dmg);
  // bodyguard: the ally takes the ceiling half, the ward the
  // floor half; lethal and poise read the ally's share only
  const ward = bodyguardFor(run, target, opts);
  const wardShare = ward ? Math.floor(dmg / 2) : 0;
  const critDmg = ward
    ? Math.ceil(Math.ceil(dmg * 1.5) / 2) : Math.ceil(dmg * 1.5);
  if (ward) dmg = Math.ceil(dmg / 2);
  const wardLethal = !!ward && wardShare >= ward.hp + ward.shield;
  const crit = 10 + (attacker.critBonus || 0) + (desperation ? 10 : 0) +
    (aim ? 20 : 0) + (opening ? 20 : 0) +
    (lastLantern ? 20 : 0); // dawn and dusk blows crit sharper
  const push = pushOutcome(run, attacker, target, opts);
  // a clean shove can carry the target out of its own counter range
  const counterFrom = push && push.kind === 'push'
    ? { ...target, x: push.to[0], y: push.to[1] } : target;
  // vantage: a half-dead defender who can reach the attacker
  // counters before the main blow (and before any shove), so
  // its counter is read from where it stands now
  const vant = vantage(run, attacker, target, opts);
  const counter = vant
    ? forecastCounter(run, target, attacker, { vantage: true })
    : target.alive && canHit(run, counterFrom, attacker)
      ? forecastCounter(run, target, attacker) : null;
  const lethal = dmg + (push ? push.extra : 0) >= target.hp + target.shield;
  const wind = secondWind(attacker, opts);
  const morale = lethal ? living(run, target.side)
    .filter(u => u !== target && !u.boss && dist(u, target) <= 3).length : 0;
  // Suppression: a ranged hit that leaves the target standing pins
  // it for its next phase (-15% hit, -1 movement), counterattack
  // included. Melee, counterattacks and the Keeper never suppress.
  // Pure read here; forecast, resolution, AI and tests share it.
  const suppress = !opts.noPush && !opts.opportunity && !target.boss && !lethal &&
    dist(attacker, target) >= 2;
  // a vantage counter lands before the pin, so it is never dulled
  if (suppress && counter && !vant) counter.hit = Math.max(30, counter.hit - 15);
  // a landed non-counter strike paints an unpainted target
  const willMark = !opts.noPush && !opts.opportunity && !lethal &&
    !(target.marked > 0 && target.markedBy === attacker.side);
  // a landed main strike that leaves the target standing
  // teaches it a grudge against the striker (latest wound wins)
  // a landed main strike on a remembering foe knocks the
  // grudge out and teaches no new one in its place
  const willForget = isMainStrike(opts) && grudgefix && !lethal;
  // a lethal main strike inspires the killer's witnessing
  // allies; reaction kills inspire nobody
  const willInspire = lethal && isMainStrike(opts)
    ? inspireWitnesses(run, attacker, target).length : 0;
  // a landed main strike snuffs the defender's inspiration;
  // counters take the bonus but never snuff
  const willSnuff = isMainStrike(opts) && snuff && !lethal;
  // a landed main strike knocks the passenger off the
  // carrier's shoulder — promised only when a free
  // adjacent tile truly waits where the carrier will
  // stand after any shove; counters never drop her
  const dropFrom = push && push.kind === 'push'
    ? push.to : [target.x, target.y];
  const willDrop = isMainStrike(opts) && carrier && !lethal &&
    !!freeTileNear(run, dropFrom[0], dropFrom[1], true);
  // a landed main strike breaks the defender's guard
  // clean off; counters take the bonus but never break
  const willBreakGuard = isMainStrike(opts) && guardbreak && !lethal;
  // a landed main strike breaks the defender's watch
  // clean off; counters take the bonus but never break
  const willBreakWatch = isMainStrike(opts) && watchbreak && !lethal;
  // a landed main strike from a flying striker dusts
  // the survivor slowed (-1 movement next phase);
  // reaction strikes and killing blows dust nobody
  const willSlow = isMainStrike(opts) && !lethal &&
    wingdustFor(attacker, target, opts);
  // a main-strike crit opens a bleeding wound on the
  // survivor — promised only when the crit blow itself
  // (slam included) cannot kill, so the forecast never
  // promises a wound on a corpse
  // a main strike that can still miss banks fortune
  // for the striker's next main strike; a sure blow
  // (100%) and a bank already held promise nothing
  const willFortune = isMainStrike(opts) && !fortune && hit < 100;
  // a landed main strike breaks the defender's banked
  // fortune clean out; counters take the bonus but
  // never break, and a killing blow needs no breaking
  const willBreakLuck = isMainStrike(opts) && luckbreak && !lethal;
  // a landed main strike breaks the defender's banked
  // momentum clean out; counters take the bonus but
  // never break, and a killing blow needs no breaking
  const willBreakMomentum = isMainStrike(opts) && momentumBreak && !lethal;
  // a landed main strike banks momentum for the next
  // swing; already riding, a hit only renews it, so
  // the forecast promises nothing new
  const willMomentum = isMainStrike(opts) && !momentum;
  const willBleed = bleedFor(target, opts) && !lethal &&
    critDmg + (push ? push.extra : 0) < target.hp + target.shield;
  // a lethal main strike bloods the killer: hunted at
  // +10%/+2 until its own side acts again; already
  // blooded, or a reaction kill, promises nothing new
  const willBlood = lethal && isMainStrike(opts) && !attacker.blooded;
  // a main-strike crit paints the striker critter
  // prey until its own side acts again, kill or
  // not; already a critter, or a reaction crit,
  // promises nothing new
  const willCritter = isMainStrike(opts) && !attacker.critter;
  // a landed main strike paints the survivor fresh
  // prey until its own side acts again; a killing
  // blow, an already-fresh body, or a reaction hit
  // promises nothing new
  const willFresh = isMainStrike(opts) && !lethal && !target.fresh;
  // a second main strike this phase paints the
  // striker double-tap prey until its own side
  // acts again, hit or miss; the first strike, an
  // already-painted striker, or a reaction blow
  // promises nothing new
  const willDoubleTap = isMainStrike(opts) &&
    !!attacker.struck && !attacker.doubleTap;
  // a main strike that misses paints the dodger
  // dodged prey until its own side acts again;
  // a certain hit, an already-painted dodger, or
  // a reaction blow promises nothing new
  const willDodged = isMainStrike(opts) &&
    hit < 100 && !target.dodged;
  // a lethal main strike that would be the
  // striker's second kill this chapter paints it
  // rampage prey for the rest of the chapter; the
  // first kill, an already-rampaging striker, or a
  // reaction kill promises nothing new here
  const willRampage = lethal && isMainStrike(opts) &&
    (attacker.rampage || 0) === 1;
  // a landed main strike that truly drives the
  // survivor one tile back paints it shoved prey
  // until its own side acts; slam and splash
  // displace nobody, a killing blow paints no
  // corpse, and already shoved promises nothing new
  const willShove = isMainStrike(opts) && !lethal &&
    !!push && push.kind === 'push' && !target.shoved;
  // a landed main strike that truly slams the
  // survivor into stone, flesh or rim paints it
  // slammed prey until its own side acts; splash
  // never paints, a killing crash paints no
  // corpse (even on the crit line), and already
  // slammed promises nothing new
  const willSlam = isMainStrike(opts) && !lethal &&
    !!push && push.kind === 'slam' && !target.slammed &&
    critDmg + push.extra < target.hp + target.shield;
  // a landed main strike that truly splashes the
  // survivor against black water paints it
  // splashed prey until its own side acts; a
  // killing splash paints no corpse (even on the
  // crit line), and already splashed promises
  // nothing new
  const willSplash = isMainStrike(opts) && !lethal &&
    !!push && push.kind === 'splash' && !target.splashed &&
    critDmg + push.extra < target.hp + target.shield;
  const willGrudge = !opts.noPush && !opts.overwatch &&
    !opts.opportunity && !opts.pierce && !opts.noCounter && !lethal &&
    !grudgefix;
  // a landed main strike that leaves the target standing
  // locks (or keeps) the striker's combo onto that foe
  const willCombo = isMainStrike(opts) && !lethal;
  // a landed main strike severs the defender's combo
  // chain; counters take the bonus but never sever
  const willSever = isMainStrike(opts) && chainbreak && !lethal;
  // a landed main strike on a standing armoured target
  // cracks its armour for the blows that follow
  const willSunder = isMainStrike(opts) && !lethal &&
    target.def >= 2 && !(target.sundered > 0);
  // dual strike: the partner beside the striker answers after
  // the main blow (hit or miss) if the target still stands and
  // still stands in reach after any shove
  let follow = null;
  if (!opts.noFollow && !opts.opportunity && !lethal) {
    const at = push && push.kind === 'push' ? push.to : null;
    const partner = followUpFor(run, attacker, target, { ...opts, at });
    if (partner) {
      const pf = forecast(run, partner,
        at ? { ...target, x: at[0], y: at[1] } : target,
        { noPush: true, noFollow: true });
      follow = { unit: partner, hit: pf.hit, dmg: pf.dmg };
    }
  }
  // doubling: the faster side (4+ SPD) strikes again after the
  // counter; a lethal first blow or a shove out of reach cancels
  // it, and the second blow never carries charge momentum
  let double = null;
  const dblSide = lethal ? null : doubling(attacker, target, opts);
  if (dblSide === 'atk' && canHit(run, attacker, counterFrom)) {
    const sf = forecast(run, { ...attacker, charge: 0 }, counterFrom,
      { noPush: true, noFollow: true, noDouble: true });
    double = { side: 'atk', hit: sf.hit, dmg: sf.dmg };
  } else if (dblSide === 'def' && counter) {
    double = { side: 'def', hit: counter.hit, dmg: counter.dmg };
  }
  // riposte: read from where the defender stands now — a
  // miss lands no shove, so push-out-of-range never cancels it;
  // suppression only pins on a hit, so it never dulls it either
  const riposte = riposteGate(run, attacker, target, opts)
    ? forecastCounter(run, target, attacker, { riposte: true })
    : null;
  // countered prey: an answer that lands paints
  // the striker countered until its own side acts
  // again — promised here, painted in strike when
  // the counter settles; a killing blow that draws
  // no answer, an answer that cannot land, an
  // already-painted striker, a reaction blow and a
  // carried striker promise nothing new
  const willCountered = isMainStrike(opts) && !lethal &&
    !attacker.countered && !!attacker.alive &&
    !attacker.carriedBy &&
    ((!!counter && counter.hit > 0) ||
     (!!riposte && riposte.hit > 0));
  // overflow: half the killing excess splashes the pack
  // beside the target; a crit splashes deeper, named apart
  const overflow = overflowFor(run, attacker, target, opts, dmg, push);
  const oc = overflowFor(run, attacker, target, opts, critDmg, push);
  const overflowCrit = oc ? oc.dmg : 0;
  // drain: a crit drinks deeper, named apart like overflow
  const drain = drainFor(run, attacker, target, opts, dmg);
  const drainCrit = drainFor(run, attacker, target, opts, critDmg);
  // fed prey: a blow that would truly drink paints
  // the striker fed — promised here, painted in
  // resolution, priced by the ghost AI; already
  // fed, a full striker and reaction blows (which
  // never drain) promise nothing
  const willFed = (drain > 0 || drainCrit > 0) &&
    !attacker.fed && !!attacker.alive && !attacker.carriedBy;
  // reaction prey: a landed reaction blow paints
  // the striker reacted — promised here, painted in
  // strike; a main strike, Piercing Crane, an
  // already-reacted striker and a carried striker
  // promise nothing
  const willReacted = !isMainStrike(opts) && !opts.pierce &&
    !attacker.reacted && !attacker.whiffed &&
    !!attacker.alive && !attacker.carriedBy;
  // whiffed prey: a missed reaction blow paints
  // the striker whiffed — promised here, painted
  // in strike on the miss; a main strike (whose
  // miss banks fortune), Piercing Crane, an
  // already-whiffed or already-reacted striker and
  // a carried striker promise nothing
  const willWhiffed = !isMainStrike(opts) && !opts.pierce &&
    !attacker.whiffed && !attacker.reacted &&
    !!attacker.alive && !attacker.carriedBy;
  // rooted prey: a main strike loosed from stillness
  // (charge zero, no step taken) plants the striker
  // rooted — promised here, painted in strike hit or
  // miss; any true step, a reaction blow, Piercing
  // Crane, an already-rooted striker and a carried
  // striker promise nothing new
  const willRooted = isMainStrike(opts) &&
    (attacker.charge || 0) === 0 && !attacker.rooted &&
    !!attacker.alive && !attacker.carriedBy;
  // winded prey: a lethal main strike that would
  // truly refresh (spent to 1 AP, wind unspent)
  // paints the striker winded — promised here,
  // painted in strike when the wind is granted;
  // a non-lethal blow, a full-AP opener, an
  // already-winded striker and a carried striker
  // promise nothing new
  const willWinded = wind && lethal && !attacker.winded &&
    !!attacker.alive && !attacker.carriedBy;
  // thorns: priced on the plain blow; a crit that kills
  // pricks nobody, and the forecast says if they would fell
  const thorns = thornsFor(run, attacker, target, opts, dmg, push);
  const thornsLethal = thorns > 0 &&
    thorns >= attacker.hp + attacker.shield;
  const gain = poiseGain(opts, dmg, push);
  const willStagger = !lethal && gain > 0 &&
    (target.poise || 0) + gain >= poiseCap(target);
  // a landed main strike that pushes poise past half
  // (without breaking it) leaves the defender unsteady
  // prey for the blows that follow; already unsteady,
  // a full break, or a reaction blow promises nothing
  const willUnsteady = isMainStrike(opts) && !lethal &&
    !unsteady && !willStagger && gain > 0 &&
    (target.poise || 0) + gain >= Math.ceil(poiseCap(target) / 2);
  return { hit, dmg, crit, critDmg, flank, bond, backstab, guard, shaken, suppressed, staggered, charge, mark, willMark, morale, push, counter, lethal, suppress, follow, edge, double, desperation, wind, poiseGain: gain, willStagger, weather, vantage: vant, aim, taunt, ward, wardShare, wardLethal, cross, ambush, pincer, riposte, overflow, overflowCrit, drain, drainCrit, thorns, thornsLethal, grudge, willGrudge, combo, willCombo, sunder, willSunder, cornered, execute, high, surrounded, giant, kindle, shrine, shieldbreak, spoil, answered, pressed, pinned, wardbreak, rattled, overext, stirred, spent, cracked, pointBlank, chainbreak, willSever, grudgefix, willForget, inspired, willInspire, snuff, willSnuff, bridge, blooded, willBlood, unsteady, willUnsteady, farshot, waterside, flush, hilltop, wallshadow, shrinePrey, edgePrey, carrier, willDrop, guardbreak, willBreakGuard, watchbreak, willBreakWatch, willSlow, slowedPrey, gatePrey, wingclip, opening, willBleed, bleedingPrey, fortune, willFortune, luckbreak, willBreakLuck, momentum, willMomentum, momentumBreak, willBreakMomentum, lastLantern, shoved, willShove, slammed, willSlam, splashed, willSplash, lone, cluster, encircled, diagonal, crossline, corridor, xcross, knighted, filePrey, diagFile, ring, outerRing, doubleRing, fan, diagCorridor, echelon, camel, stacked, lastLine, duskBell, corpse, graveyard, fireside, bedside, bleedside, watchside, luckside, momentside, shakenside, pinnedside, staggerside, sunderside, markside, freshside, starside, guardside, tauntside, carrierside, rampageside, grudgeside, chargeside, slowside, critside, bloodside, reactedside, whiffedside, shovedside, slammedside, splashedside, rootedside, dodgedside, skirmishside, hustledside, swappedside, waitedside, counteredside, tapside, mendedside, fedside, postslipside, casterside, windedside, quaffedside, hilltopside, bambooside, bridgeside, shrineside, coolingside, stancecoolingside, wallside, rimside, alcoveside, boxedside, retracedside, gateside, corpseside, graveyardside, encircledside, diagonalside, stackedside, crosslineside, corridorside, xcrossside, knightedside, fileside, ringside, fanside, camelside, echelonside, diagcorridorside, diagfileside, outerringside, doubleringside, executeside, watersideside, stirredside, unsteadyside, surroundedside, wingclipside, corneredside, chainbreakside, shieldbreakside, pointblankside, giantside, clusterside, spentside, pincerside, desperationside, lastlanternside, comboside, crossfireside, farshotside, doublingside, watchlineside, rememberedside, dreadside, backside, aimlineside, highside, bambooshadow, momentumshadow, fortuneshadow, tauntshadow, chargeshadow, shrineshadow, bridgeshadow, guardshadow, wardshadow, fresh, willFresh, rampage, willRampage, boxed, brokenRanks, alcove, doubleTap, willDoubleTap, dodged, willDodged, countered, willCountered, hustled, skirmished, postslip, swapped, critter, willCritter, caster, quaffed, mended, fed, willFed, reacted, willReacted, rooted, willRooted, winded, willWinded, waited, cooling, stanceCool, whiffed, willWhiffed, retraced };
}
function forecastCounter(run, attacker, target, opts = {}) {
  const tTile = tileAt(run, target.x, target.y);
  const aTile = tileAt(run, attacker.x, attacker.y);
  let hit = attacker.hit - tTile.cover;
  const high = highGroundFor(run, attacker, target, { counter: true });
  if (high) hit += 10; // the hill answers downhill too
  if (tTile.high && !aTile.high) hit -= 10; // uphill riposte
  if (bonded(run, attacker)) hit += 10; // shoulder-to-shoulder riposte
  const cross = crossfireFor(run, attacker, target);
  if (cross) hit += 10; // a covering ally steadies the riposte
  const ambush = ambushFrom(run, attacker, { counter: true });
  if (ambush) hit += 15; // the grove itself answers the blow
  const pincer = pincerFor(run, attacker, target, { counter: true });
  if (pincer) hit += 10; // the clamp answers back too
  const sunder = sunderFor(target);
  const cornered = corneredFor(run, target, { counter: true });
  if (cornered) hit += 10; // the corner answers back too
  const execute = executeFor(target, { counter: true });
  if (execute) hit += 10; // the finisher answers back too
  const surrounded = surroundedFor(run, attacker, { counter: true });
  if (surrounded) hit += 15; // the whirl answers back too
  const giant = giantFor(attacker, target, { counter: true });
  if (giant) hit += 10; // the small answer finds the giant
  const kindle = kindleFor(target, { counter: true });
  if (kindle) hit += 10; // the lit target answers lit
  const shrine = shrineFor(run, attacker, { counter: true });
  if (shrine) hit += 10; // the shrine answers blessed too
  const shieldbreak = shieldbreakFor(target, { counter: true });
  if (shieldbreak) hit += 10; // the shell answers cracked too
  const spoil = spoilFor(target,
    { counter: true, vantage: !!opts.vantage, noPush: true });
  if (spoil) hit += 10; // vantage spoils the held shot first
  const answered = answerFor(target, { counter: true });
  if (answered) hit += 10; // the challenge answers back too
  const pressed = pressFor(target, { counter: true });
  if (pressed) hit += 10; // the reeling striker is pressed back
  const pinned = pinnedFor(target, { counter: true });
  if (pinned) hit += 10; // the pinned striker is hunted back
  const wardbreak = wardbreakFor(target, { counter: true });
  if (wardbreak) hit += 10; // the warding striker is broken back
  const rattled = rattledFor(target, { counter: true });
  if (rattled) hit += 10; // the shaken striker is hunted back
  const overext = overextendedFor(target,
    { counter: true, vantage: !!opts.vantage, noPush: true });
  if (overext) hit += 10; // vantage catches the charger mid-stride
  const stirred = stirredFor(target,
    { counter: true, vantage: !!opts.vantage, noPush: true });
  if (stirred) hit += 10; // vantage catches the short step too
  const spent = spentFor(target, { counter: true });
  if (spent) hit += 10; // the spent striker cannot slip the answer
  const shoved = shovedFor(target, { counter: true });
  if (shoved) hit += 10; // the shoved striker cannot slip the answer
  const slammed = slammedFor(target, { counter: true });
  if (slammed) hit += 10; // the slammed striker cannot slip the answer
  const splashed = splashedFor(target, { counter: true });
  if (splashed) hit += 10; // the splashed striker cannot slip the answer
  const lone = loneFor(run, target, { counter: true });
  if (lone) hit += 10; // the lone striker cannot slip the answer
  const cluster = clusterFor(run, target, { counter: true });
  if (cluster) hit += 10; // the bunched striker cannot slip the answer
  const encircled = encircledFor(run, target, { counter: true });
  if (encircled) hit += 10; // the ringed striker cannot slip the answer
  const diagonal = diagonalFor(run, target, { counter: true });
  if (diagonal) hit += 10; // the corner-pressed striker cannot slip it
  const crossline = crosslineFor(run, target, { counter: true });
  if (crossline) hit += 10; // the crossed striker cannot slip it
  const corridor = corridorFor(run, target, { counter: true });
  if (corridor) hit += 10; // the corridor striker cannot slip it
  const xcross = xcrossFor(run, target, { counter: true });
  if (xcross) hit += 10; // the X-caught striker cannot slip it
  const knighted = knightedFor(run, target, { counter: true });
  if (knighted) hit += 10; // the knight-pressed striker cannot slip it
  const filePrey = filePreyFor(run, target, { counter: true });
  if (filePrey) hit += 10; // the file-pressed striker cannot slip it
  const diagFile = diagFileFor(run, target, { counter: true });
  if (diagFile) hit += 10; // the slant-pressed striker cannot slip it
  const ring = ringFor(run, target, { counter: true });
  if (ring) hit += 10; // the ringed striker cannot slip it
  const outerRing = outerRingFor(run, target, { counter: true });
  if (outerRing) hit += 10; // the outer-ringed striker cannot slip it
  const doubleRing = doubleRingFor(run, target, { counter: true });
  if (doubleRing) hit += 10; // the double-ringed striker cannot slip either
  const fan = fanFor(run, target, { counter: true });
  if (fan) hit += 10; // the fanned striker cannot slip the fan
  const diagCorridor = diagCorridorFor(run, target, { counter: true });
  if (diagCorridor) hit += 10; // the capped striker cannot slip the slant
  const echelon = echelonFor(run, target, { counter: true });
  if (echelon) hit += 10; // the stepped striker cannot slip the stair
  const camel = camelFor(run, target, { counter: true });
  if (camel) hit += 10; // the camel-pressed striker cannot slip the leap
  const stacked = stackedFor(run, target, { counter: true });
  if (stacked) hit += 10; // the stacked striker cannot slip the pile
  const lastLine = lastLineFor(run, target, { counter: true });
  if (lastLine) hit += 10; // the last striker cannot slip the answer
  const duskBell = duskBellFor(run, target, { counter: true });
  if (duskBell) hit += 10; // the dusk striker cannot slip the answer
  const corpse = corpseFor(run, target, { counter: true });
  if (corpse) hit += 10; // the grave-side striker cannot slip the answer
  const graveyard = graveyardFor(run, target, { counter: true });
  if (graveyard) hit += 10; // nor can the graveyard striker
  const fireside = firesideFor(run, target, { counter: true });
  if (fireside) hit += 10; // nor can the fireside striker
  const bedside = bedsideFor(run, target, { counter: true });
  if (bedside) hit += 10; // nor can the bedside striker
  const bleedside = bleedsideFor(run, target, { counter: true });
  if (bleedside) hit += 10; // nor can the bleedside striker
  const watchside = watchsideFor(run, target, { counter: true });
  if (watchside) hit += 10; // nor can the watchside striker
  const luckside = lucksideFor(run, target, { counter: true });
  if (luckside) hit += 10; // nor can the luckside striker
  const momentside = momentsideFor(run, target, { counter: true });
  if (momentside) hit += 10; // nor can the momentside striker
  const shakenside = shakensideFor(run, target, { counter: true });
  if (shakenside) hit += 10; // nor can the shakenside striker
  const pinnedside = pinnedsideFor(run, target, { counter: true });
  if (pinnedside) hit += 10; // nor can the pinnedside striker
  const staggerside = staggersideFor(run, target, { counter: true });
  if (staggerside) hit += 10; // nor can the staggerside striker
  const sunderside = sundersideFor(run, target, { counter: true });
  if (sunderside) hit += 10; // nor can the sunderside striker
  const markside = marksideFor(run, target, { counter: true });
  if (markside) hit += 10; // nor can the markside striker
  const freshside = freshsideFor(run, target, { counter: true });
  if (freshside) hit += 10; // nor can the freshside striker
  const starside = starsideFor(run, target, { counter: true });
  if (starside) hit += 10; // nor can the starside striker
  const guardside = guardsideFor(run, target, { counter: true });
  if (guardside) hit += 10; // nor can the guardside striker
  const tauntside = tauntsideFor(run, target, { counter: true });
  if (tauntside) hit += 10; // nor can the tauntside striker
  const carrierside = carriersideFor(run, target, { counter: true });
  if (carrierside) hit += 10; // nor can the carrierside striker
  const rampageside = rampagesideFor(run, target, { counter: true });
  if (rampageside) hit += 10; // nor can the rampageside striker
  const grudgeside = grudgesideFor(run, target, { counter: true });
  if (grudgeside) hit += 10; // nor can the grudgeside striker
  const chargeside = chargesideFor(run, target, { counter: true });
  if (chargeside) hit += 10; // nor can the chargeside striker
  const slowside = slowsideFor(run, target, { counter: true });
  if (slowside) hit += 10; // nor can the slowside striker
  const critside = critsideFor(run, target, { counter: true });
  if (critside) hit += 10; // nor can the critside striker
  const bloodside = bloodsideFor(run, target, { counter: true });
  if (bloodside) hit += 10; // nor can the bloodside striker
  const reactedside = reactedsideFor(run, target, { counter: true });
  if (reactedside) hit += 10; // nor can the reactedside striker
  const whiffedside = whiffedsideFor(run, target, { counter: true });
  if (whiffedside) hit += 10; // nor can the whiffedside striker
  const shovedside = shovedsideFor(run, target, { counter: true });
  if (shovedside) hit += 10; // nor can the shovedside striker
  const slammedside = slammedsideFor(run, target, { counter: true });
  if (slammedside) hit += 10; // nor can the slammedside striker
  const splashedside = splashedsideFor(run, target, { counter: true });
  if (splashedside) hit += 10; // nor can the splashedside striker
  const rootedside = rootedsideFor(run, target, { counter: true });
  if (rootedside) hit += 10; // nor can the rootedside striker
  const dodgedside = dodgedsideFor(run, target, { counter: true });
  if (dodgedside) hit += 10; // nor can the dodgedside striker
  const skirmishside = skirmishsideFor(run, target, { counter: true });
  if (skirmishside) hit += 10; // nor can the skirmishside striker
  const hustledside = hustledsideFor(run, target, { counter: true });
  if (hustledside) hit += 10; // nor can the hustledside striker
  const swappedside = swappedsideFor(run, target, { counter: true });
  if (swappedside) hit += 10; // nor can the swappedside striker
  const waitedside = waitedsideFor(run, target, { counter: true });
  if (waitedside) hit += 10; // nor can the waitedside striker
  const counteredside = counteredsideFor(run, target, { counter: true });
  if (counteredside) hit += 10; // nor can the counteredside striker
  const tapside = tapsideFor(run, target, { counter: true });
  if (tapside) hit += 10; // nor can the tapside striker
  const mendedside = mendedsideFor(run, target, { counter: true });
  if (mendedside) hit += 10; // nor can the mendedside striker
  const fedside = fedsideFor(run, target, { counter: true });
  if (fedside) hit += 10; // nor can the fedside striker
  const postslipside = postslipsideFor(run, target, { counter: true });
  if (postslipside) hit += 10; // nor can the postslipside striker
  const casterside = castersideFor(run, target, { counter: true });
  if (casterside) hit += 10; // nor can the casterside striker
  const windedside = windedsideFor(run, target, { counter: true });
  if (windedside) hit += 10; // nor can the windedside striker
  const quaffedside = quaffedsideFor(run, target, { counter: true });
  if (quaffedside) hit += 10; // nor can the quaffedside striker
  const hilltopside = hilltopsideFor(run, target, { counter: true });
  if (hilltopside) hit += 10; // nor can the hilltopside striker
  const bambooside = bamboosideFor(run, target, { counter: true });
  if (bambooside) hit += 10; // nor can the bambooside striker
  const bridgeside = bridgesideFor(run, target, { counter: true });
  if (bridgeside) hit += 10; // nor can the bridgeside striker
  const shrineside = shrinesideFor(run, target, { counter: true });
  if (shrineside) hit += 10; // nor can the shrineside striker
  const coolingside = coolingsideFor(run, target, { counter: true });
  if (coolingside) hit += 10; // nor can the coolingside striker
  const stancecoolingside = stancecoolingsideFor(run, target, { counter: true });
  if (stancecoolingside) hit += 10; // nor can the stancecoolingside striker
  const wallside = wallsideFor(run, target, { counter: true });
  if (wallside) hit += 10; // nor can the wallside striker
  const rimside = rimsideFor(run, target, { counter: true });
  if (rimside) hit += 10; // nor can the rimside striker
  const alcoveside = alcovesideFor(run, target, { counter: true });
  if (alcoveside) hit += 10; // nor can the alcoveside striker
  const boxedside = boxedsideFor(run, target, { counter: true });
  if (boxedside) hit += 10; // nor can the boxedside striker
  const retracedside = retracedsideFor(run, target, { counter: true });
  if (retracedside) hit += 10; // nor can the retracedside striker
  const gateside = gatesideFor(run, target, { counter: true });
  if (gateside) hit += 10; // nor can the gateside striker
  const corpseside = corpsesideFor(run, target, { counter: true });
  if (corpseside) hit += 10; // nor can the corpseside striker
  const graveyardside = graveyardsideFor(run, target, { counter: true });
  if (graveyardside) hit += 10; // nor can the graveyardside striker
  const encircledside = encircledsideFor(run, target, { counter: true });
  if (encircledside) hit += 10; // nor can the encircledside striker
  const diagonalside = diagonalsideFor(run, target, { counter: true });
  if (diagonalside) hit += 10; // nor can the diagonalside striker
  const stackedside = stackedsideFor(run, target, { counter: true });
  if (stackedside) hit += 10; // nor can the stackedside striker
  const crosslineside = crosslinesideFor(run, target, { counter: true });
  if (crosslineside) hit += 10; // nor can the crosslineside striker
  const corridorside = corridorsideFor(run, target, { counter: true });
  if (corridorside) hit += 10; // nor can the corridorside striker
  const xcrossside = xcrosssideFor(run, target, { counter: true });
  if (xcrossside) hit += 10; // nor can the xcrossside striker
  const knightedside = knightedsideFor(run, target, { counter: true });
  if (knightedside) hit += 10; // nor can the knightedside striker
  const fileside = filesideFor(run, target, { counter: true });
  if (fileside) hit += 10; // nor can the fileside striker
  const ringside = ringsideFor(run, target, { counter: true });
  if (ringside) hit += 10; // nor can the ringside striker
  const fanside = fansideFor(run, target, { counter: true });
  if (fanside) hit += 10; // nor can the fanside striker
  const camelside = camelsideFor(run, target, { counter: true });
  if (camelside) hit += 10; // nor can the camelside striker
  const echelonside = echelonsideFor(run, target, { counter: true });
  if (echelonside) hit += 10; // nor can the echelonside striker
  const diagcorridorside = diagcorridorsideFor(run, target, { counter: true });
  if (diagcorridorside) hit += 10; // nor can the diagcorridorside striker
  const diagfileside = diagfilesideFor(run, target, { counter: true });
  if (diagfileside) hit += 10; // nor can the diagfileside striker
  const outerringside = outerringsideFor(run, target, { counter: true });
  if (outerringside) hit += 10; // nor can the outerringside striker
  const doubleringside = doubleringsideFor(run, target, { counter: true });
  if (doubleringside) hit += 10; // nor can the doubleringside striker
  const executeside = executesideFor(run, target, { counter: true });
  if (executeside) hit += 10; // nor can the executeside striker
  const watersideside = watersidesideFor(run, target, { counter: true });
  if (watersideside) hit += 10; // nor can the watersideside striker
  const stirredside = stirredsideFor(run, target, { counter: true });
  if (stirredside) hit += 10; // nor can the stirredside striker
  const unsteadyside = unsteadysideFor(run, target, { counter: true });
  if (unsteadyside) hit += 10; // nor can the unsteadyside striker
  const surroundedside = surroundedsideFor(run, target, { counter: true });
  if (surroundedside) hit += 10; // nor can the surroundedside striker
  const wingclipside = wingclipsideFor(run, target, { counter: true });
  if (wingclipside) hit += 10; // nor can the wingclipside striker
  const corneredside = corneredsideFor(run, target, { counter: true });
  if (corneredside) hit += 10; // nor can the corneredside striker
  const chainbreakside = chainbreaksideFor(run, target, { counter: true });
  if (chainbreakside) hit += 10; // nor can the chainbreakside striker
  const shieldbreakside = shieldbreaksideFor(run, target, { counter: true });
  if (shieldbreakside) hit += 10; // nor can the shieldbreakside striker
  const pointblankside = pointblanksideFor(run, target, { counter: true });
  if (pointblankside) hit += 10; // nor can the pointblankside striker
  const giantside = giantsideFor(run, target, { counter: true });
  if (giantside) hit += 10; // nor can the giantside striker
  const clusterside = clustersideFor(run, target, { counter: true });
  if (clusterside) hit += 10; // nor can the clusterside striker
  const spentside = spentsideFor(run, target, { counter: true });
  if (spentside) hit += 10; // nor can the spentside striker
  const pincerside = pincersideFor(run, target, { counter: true });
  if (pincerside) hit += 10; // nor can the pincerside striker
  const desperationside = desperationsideFor(run, target, { counter: true });
  if (desperationside) hit += 10; // nor can the desperationside striker
  const lastlanternside = lastlanternsideFor(run, target, { counter: true });
  if (lastlanternside) hit += 10; // nor can the lastlanternside striker
  const comboside = combosideFor(run, target, { counter: true });
  if (comboside) hit += 10; // nor can the comboside striker
  const crossfireside = crossfiresideFor(run, target, { counter: true });
  if (crossfireside) hit += 10; // nor can the crossfireside striker
  const farshotside = farshotsideFor(run, target, { counter: true });
  if (farshotside) hit += 10; // nor can the farshotside striker
  const doublingside = doublingsideFor(run, target, { counter: true });
  if (doublingside) hit += 10; // nor can the doublingside striker
  const watchlineside = watchlinesideFor(run, target, { counter: true });
  if (watchlineside) hit += 10; // nor can the watchlineside striker
  const rememberedside = rememberedsideFor(run, target, { counter: true });
  if (rememberedside) hit += 10; // nor can the rememberedside striker
  const dreadside = dreadsideFor(run, target, { counter: true });
  if (dreadside) hit += 10; // nor can the dreadside striker
  const backside = backsideFor(run, target, { counter: true });
  if (backside) hit += 10; // nor can the backside striker
  const aimlineside = aimlinesideFor(run, target, { counter: true });
  if (aimlineside) hit += 10; // nor can the aimlineside striker
  const highside = highsideFor(run, target, { counter: true });
  if (highside) hit += 10; // nor can the highside striker
  const bambooshadow = bambooshadowFor(run, target, { counter: true });
  if (bambooshadow) hit += 10; // nor can the bambooshadow striker
  const momentumshadow = momentumshadowFor(run, target, { counter: true });
  if (momentumshadow) hit += 10; // nor can the momentumshadow striker
  const fortuneshadow = fortuneshadowFor(run, target, { counter: true });
  if (fortuneshadow) hit += 10; // nor can the fortuneshadow striker
  const tauntshadow = tauntshadowFor(run, target, { counter: true });
  if (tauntshadow) hit += 10; // nor can the tauntshadow striker
  const chargeshadow = chargeshadowFor(run, target, { counter: true });
  if (chargeshadow) hit += 10; // nor can the chargeshadow striker
  const bridgeshadow = bridgeshadowFor(run, target, { counter: true });
  if (bridgeshadow) hit += 10; // nor can the bridgeshadow striker
  const guardshadow = guardshadowFor(run, target, { counter: true });
  if (guardshadow) hit += 10; // nor can the guardshadow striker
  const wardshadow = wardshadowFor(run, target, { counter: true });
  if (wardshadow) hit += 10; // nor can the wardshadow striker
  const shrineshadow = shrineshadowFor(run, target, { counter: true });
  if (shrineshadow) hit += 10; // nor can the shrineshadow striker
  const fresh = freshFor(target, { counter: true });
  if (fresh) hit += 10; // nor can the fresh-cut striker
  const rampage = rampageFor(target, { counter: true });
  if (rampage) hit += 10; // nor can the rampaging striker
  const boxed = boxedFor(run, target, { counter: true });
  if (boxed) hit += 10; // nor can the boxed striker step away
  const brokenRanks = brokenRanksFor(run, target, { counter: true });
  if (brokenRanks) hit += 10; // nor can the broken striker slip the answer
  const alcove = alcoveFor(run, target, { counter: true });
  if (alcove) hit += 10; // nor can the pocketed striker slip the answer
  const doubleTap = doubleTapFor(target, { counter: true });
  if (doubleTap) hit += 10; // nor can the double-tap striker slip the answer
  const dodged = dodgedFor(target, { counter: true });
  if (dodged) hit += 10; // nor can the dodger slip the answer twice
  const countered = counteredFor(target, { counter: true });
  if (countered) hit += 10; // nor can the countered slip the next answer
  const hustled = hustledFor(target, { counter: true });
  if (hustled) hit += 10; // nor can the hustled outrun the answer
  const skirmished = skirmishedFor(target, { counter: true });
  if (skirmished) hit += 10; // nor can the skirmished slip the answer
  const postslip = postslipFor(target, { counter: true });
  if (postslip) hit += 10; // nor can the slipper slip the answer
  const swapped = swappedFor(target, { counter: true });
  if (swapped) hit += 10; // the swapped striker cannot slip the answer
  const critter = critterFor(target, { counter: true });
  if (critter) hit += 10; // the critter striker cannot slip the answer
  const caster = casterFor(target, { counter: true });
  if (caster) hit += 10; // the caster striker cannot slip the answer
  const quaffed = quaffedFor(target, { counter: true });
  if (quaffed) hit += 10; // the drinker cannot slip the answer
  const mended = mendedFor(target, { counter: true });
  if (mended) hit += 10; // the mended striker cannot slip the answer
  const fed = fedFor(target, { counter: true });
  if (fed) hit += 10; // the fed striker cannot slip the answer
  const reacted = reactedFor(target, { counter: true });
  if (reacted) hit += 10; // the sprung striker cannot slip the answer
  const rooted = rootedFor(target, { counter: true });
  if (rooted) hit += 10; // the rooted striker cannot slip the answer
  const winded = windedFor(target, { counter: true });
  if (winded) hit += 10; // the winded striker cannot slip the answer
  const waited = waitedFor(target, { counter: true });
  if (waited) hit += 10; // the waited striker cannot slip the answer
  const cooling = coolingFor(target, { counter: true });
  if (cooling) hit += 10; // the cooling striker cannot slip the answer
  const stanceCool = stanceCoolFor(target, { counter: true });
  if (stanceCool) hit += 10; // the stance-cooling striker cannot slip it
  const whiffed = whiffedFor(target, { counter: true });
  if (whiffed) hit += 10; // the whiffed striker cannot slip it
  const retraced = retracedFor(target, { counter: true });
  if (retraced) hit += 10; // the retraced striker cannot slip it
  const cracked = crackedFor(target, { counter: true });
  if (cracked) hit += 10; // the crack answers back too
  const pointBlank = pointBlankFor(attacker, target, { counter: true });
  if (pointBlank) hit += 10; // the cornered bow answers deeper too
  const chainbreak = chainbreakFor(target, { counter: true });
  if (chainbreak) hit += 10; // the chained striker answers deeper too
  const grudgefix = grudgefixFor(target, { counter: true });
  if (grudgefix) hit += 10; // the remembering striker answers deeper too
  const inspired = inspiredFor(attacker);
  if (inspired) hit += 10; // the inspired striker answers surer too
  const snuff = snuffFor(target, { counter: true });
  if (snuff) hit += 10; // the burning striker is hunted back
  const bridge = bridgeFor(run, attacker, target, { counter: true });
  if (bridge) hit += 10; // the crossing striker is shot back
  const blooded = bloodedFor(target, { counter: true });
  if (blooded) hit += 10; // the blooded striker is hunted back
  const unsteady = unsteadyFor(target, { counter: true });
  if (unsteady) hit += 10; // the unsteady striker is hunted back
  const farshot = farshotFor(attacker, target, { counter: true });
  if (farshot) hit += 10; // the full-draw answer flies surer
  const waterside = watersideFor(run, target, { counter: true });
  if (waterside) hit += 10; // the bank answers hunted too
  const flush = flushFor(run, target, { counter: true });
  if (flush) hit += 10; // the grove answers flushed too
  const hilltop = hilltopFor(run, target, { counter: true });
  if (hilltop) hit += 10; // the crest answers silhouetted too
  const wallshadow = wallshadowFor(run, target, { counter: true });
  if (wallshadow) hit += 10; // the shadow answers hunted too
  const shrinePrey = shrinePreyFor(run, target, { counter: true });
  if (shrinePrey) hit += 10; // the shrine answers hunted too
  const edgePrey = edgePreyFor(run, target, { counter: true });
  if (edgePrey) hit += 10; // the rim answers hunted too
  const carrier = carrierFor(target, { counter: true });
  if (carrier) hit += 10; // the laden striker is hunted back
  const guardbreak = guardbreakFor(target, { counter: true });
  if (guardbreak) hit += 10; // the braced striker is hunted back
  const watchbreak = watchbreakFor(target, { counter: true });
  if (watchbreak) hit += 10; // the watching striker is hunted back
  const slowedPrey = slowedPreyFor(target, { counter: true });
  if (slowedPrey) hit += 10; // the slowed striker is hunted back
  const gatePrey = gatePreyFor(run, target, { counter: true });
  if (gatePrey) hit += 10; // the gate striker is hunted back
  const wingclip = wingclipFor(target, { counter: true });
  if (wingclip) hit += 10; // the flying striker is clipped back
  const bleedingPrey = bleedingPreyFor(target, { counter: true });
  if (bleedingPrey) hit += 10; // the bleeding striker is hunted back
  const luckbreak = luckbreakFor(target, { counter: true });
  if (luckbreak) hit += 10; // the lucky striker is hunted back
  const momentumBreak = momentumBreakFor(target, { counter: true });
  if (momentumBreak) hit += 10; // the riding striker is hunted back
  let dmg = attacker.atk - (target.def - sunder) - tTile.def;
  if (ambush) dmg += 2;
  if (pincer) dmg += 3;
  if (cornered) dmg += 2;
  if (execute) dmg += 3;
  if (high) dmg += 2; // gravity answers back
  if (surrounded) dmg += 2; // the whirl answers heavier
  if (giant) dmg += 3; // and bites the giant deep
  if (kindle) dmg += 2; // and fans the flames back
  if (shrine) dmg += 2; // and the blessing answers heavier
  if (shieldbreak) dmg += 2; // and splits back deeper
  if (spoil) dmg += 2; // and the spoiling answer lands deeper
  if (answered) dmg += 2; // and the answered challenge lands deeper
  if (pressed) dmg += 2; // and the pressing answer lands deeper
  if (pinned) dmg += 2; // and the pinned answer lands deeper
  if (wardbreak) dmg += 2; // and the wardbreaking answer lands deeper
  if (rattled) dmg += 2; // and the rattled answer lands deeper
  if (overext) dmg += 2; // and the vantage answer lands deeper
  if (stirred) dmg += 2; // and the stirred answer lands deeper
  if (spent) dmg += 2; // and the spent answer lands deeper
  if (shoved) dmg += 2; // and the shoved answer lands deeper
  if (slammed) dmg += 2; // and the slammed answer lands deeper
  if (splashed) dmg += 2; // and the splashed answer lands deeper
  if (lone) dmg += 2; // and the lone answer lands deeper
  if (cluster) dmg += 2; // and the bunched answer lands deeper
  if (encircled) dmg += 2; // and the ringed answer lands deeper
  if (diagonal) dmg += 2; // and the corner answer lands deeper
  if (crossline) dmg += 2; // and the crossed answer lands deeper
  if (corridor) dmg += 2; // and the corridor answer lands deeper
  if (xcross) dmg += 2; // and the X-caught answer lands deeper
  if (knighted) dmg += 2; // and the knight-pressed answer lands deeper
  if (filePrey) dmg += 2; // and the file-pressed answer lands deeper
  if (diagFile) dmg += 2; // and the slant-pressed answer lands deeper
  if (ring) dmg += 2; // and the ringed answer lands deeper
  if (outerRing) dmg += 2; // and the outer-ringed answer lands deeper
  if (doubleRing) dmg += 2; // and the double-ringed answer lands deeper
  if (fan) dmg += 2; // and the fanned answer lands deeper
  if (diagCorridor) dmg += 2; // and the capped answer lands deeper
  if (echelon) dmg += 2; // and the stepped answer lands deeper
  if (camel) dmg += 2; // and the camel-pressed answer lands deeper
  if (stacked) dmg += 2; // and the stacked answer lands deeper
  if (lastLine) dmg += 2; // and the last answer lands deeper
  if (duskBell) dmg += 2; // and the dusk answer lands deeper
  if (corpse) dmg += 2; // and the grave-side answer lands deeper
  if (graveyard) dmg += 2; // and the graveyard answer deeper still
  if (fireside) dmg += 2; // and the fireside answer lands deeper
  if (bedside) dmg += 2; // and the bedside answer lands deeper
  if (bleedside) dmg += 2; // and the bleedside answer lands deeper
  if (watchside) dmg += 2; // and the watchside answer lands deeper
  if (luckside) dmg += 2; // and the luckside answer lands deeper
  if (momentside) dmg += 2; // and the momentside answer lands deeper
  if (shakenside) dmg += 2; // and the shakenside answer lands deeper
  if (pinnedside) dmg += 2; // and the pinnedside answer lands deeper
  if (staggerside) dmg += 2; // and the staggerside answer lands deeper
  if (sunderside) dmg += 2; // and the sunderside answer lands deeper
  if (markside) dmg += 2; // and the markside answer lands deeper
  if (freshside) dmg += 2; // and the freshside answer lands deeper
  if (starside) dmg += 2; // and the starside answer lands deeper
  if (guardside) dmg += 2; // and the guardside answer lands deeper
  if (tauntside) dmg += 2; // and the tauntside answer lands deeper
  if (carrierside) dmg += 2; // and the carrierside answer lands deeper
  if (rampageside) dmg += 2; // and the rampageside answer lands deeper
  if (grudgeside) dmg += 2; // and the grudgeside answer lands deeper
  if (chargeside) dmg += 2; // and the chargeside answer lands deeper
  if (slowside) dmg += 2; // and the slowside answer lands deeper
  if (critside) dmg += 2; // and the critside answer lands deeper
  if (bloodside) dmg += 2; // and the bloodside answer lands deeper
  if (reactedside) dmg += 2; // and the reactedside answer lands deeper
  if (whiffedside) dmg += 2; // and the whiffedside answer lands deeper
  if (shovedside) dmg += 2; // and the shovedside answer lands deeper
  if (slammedside) dmg += 2; // and the slammedside answer lands deeper
  if (splashedside) dmg += 2; // and the splashedside answer lands deeper
  if (rootedside) dmg += 2; // and the rootedside answer lands deeper
  if (dodgedside) dmg += 2; // and the dodgedside answer lands deeper
  if (skirmishside) dmg += 2; // and the skirmishside answer lands deeper
  if (hustledside) dmg += 2; // and the hustledside answer lands deeper
  if (swappedside) dmg += 2; // and the swappedside answer lands deeper
  if (waitedside) dmg += 2; // and the waitedside answer lands deeper
  if (counteredside) dmg += 2; // and the counteredside answer lands deeper
  if (tapside) dmg += 2; // and the tapside answer lands deeper
  if (mendedside) dmg += 2; // and the mendedside answer lands deeper
  if (fedside) dmg += 2; // and the fedside answer lands deeper
  if (postslipside) dmg += 2; // and the postslipside answer lands deeper
  if (casterside) dmg += 2; // and the casterside answer lands deeper
  if (windedside) dmg += 2; // and the windedside answer lands deeper
  if (quaffedside) dmg += 2; // and the quaffedside answer lands deeper
  if (hilltopside) dmg += 2; // and the hilltopside answer lands deeper
  if (bambooside) dmg += 2; // and the bambooside answer lands deeper
  if (bridgeside) dmg += 2; // and the bridgeside answer lands deeper
  if (shrineside) dmg += 2; // and the shrineside answer lands deeper
  if (coolingside) dmg += 2; // and the coolingside answer lands deeper
  if (stancecoolingside) dmg += 2; // and the stancecoolingside answer lands deeper
  if (wallside) dmg += 2; // and the wallside answer lands deeper
  if (rimside) dmg += 2; // and the rimside answer lands deeper
  if (alcoveside) dmg += 2; // and the alcoveside answer lands deeper
  if (boxedside) dmg += 2; // and the boxedside answer lands deeper
  if (retracedside) dmg += 2; // and the retracedside answer lands deeper
  if (gateside) dmg += 2; // and the gateside answer lands deeper
  if (corpseside) dmg += 2; // and the corpseside answer lands deeper
  if (graveyardside) dmg += 2; // and the graveyardside answer lands deeper
  if (encircledside) dmg += 2; // and the encircledside answer lands deeper
  if (diagonalside) dmg += 2; // and the diagonalside answer lands deeper
  if (stackedside) dmg += 2; // and the stackedside answer lands deeper
  if (crosslineside) dmg += 2; // and the crosslineside answer lands deeper
  if (corridorside) dmg += 2; // and the corridorside answer lands deeper
  if (xcrossside) dmg += 2; // and the xcrossside answer lands deeper
  if (knightedside) dmg += 2; // and the knightedside answer lands deeper
  if (fileside) dmg += 2; // and the fileside answer lands deeper
  if (ringside) dmg += 2; // and the ringside answer lands deeper
  if (fanside) dmg += 2; // and the fanside answer lands deeper
  if (camelside) dmg += 2; // and the camelside answer lands deeper
  if (echelonside) dmg += 2; // and the echelonside answer lands deeper
  if (diagcorridorside) dmg += 2; // and the diagcorridorside answer lands deeper
  if (diagfileside) dmg += 2; // and the diagfileside answer lands deeper
  if (outerringside) dmg += 2; // and the outerringside answer lands deeper
  if (doubleringside) dmg += 2; // and the doubleringside answer lands deeper
  if (executeside) dmg += 2; // and the executeside answer lands deeper
  if (watersideside) dmg += 2; // and the watersideside answer lands deeper
  if (stirredside) dmg += 2; // and the stirredside answer lands deeper
  if (unsteadyside) dmg += 2; // and the unsteadyside answer lands deeper
  if (surroundedside) dmg += 2; // and the surroundedside answer lands deeper
  if (wingclipside) dmg += 2; // and the wingclipside answer lands deeper
  if (corneredside) dmg += 2; // and the corneredside answer lands deeper
  if (chainbreakside) dmg += 2; // and the chainbreakside answer lands deeper
  if (shieldbreakside) dmg += 2; // and the shieldbreakside answer lands deeper
  if (pointblankside) dmg += 2; // and the pointblankside answer lands deeper
  if (giantside) dmg += 2; // and the giantside answer lands deeper
  if (clusterside) dmg += 2; // and the clusterside answer lands deeper
  if (spentside) dmg += 2; // and the spentside answer lands deeper
  if (pincerside) dmg += 2; // and the pincerside answer lands deeper
  if (desperationside) dmg += 2; // and the desperationside answer lands deeper
  if (lastlanternside) dmg += 2; // and the lastlanternside answer lands deeper
  if (comboside) dmg += 2; // and the comboside answer lands deeper
  if (crossfireside) dmg += 2; // and the crossfireside answer lands deeper
  if (farshotside) dmg += 2; // and the farshotside answer lands deeper
  if (doublingside) dmg += 2; // and the doublingside answer lands deeper
  if (watchlineside) dmg += 2; // and the watchlineside answer lands deeper
  if (rememberedside) dmg += 2; // and the rememberedside answer lands deeper
  if (dreadside) dmg += 2; // and the dreadside answer lands deeper
  if (backside) dmg += 2; // and the backside answer lands deeper
  if (aimlineside) dmg += 2; // and the aimlineside answer lands deeper
  if (highside) dmg += 2; // and the highside answer lands deeper
  if (bambooshadow) dmg += 2; // and the bambooshadow answer lands deeper
  if (momentumshadow) dmg += 2; // and the momentumshadow answer lands deeper
  if (fortuneshadow) dmg += 2; // and the fortuneshadow answer lands deeper
  if (tauntshadow) dmg += 2; // and the tauntshadow answer lands deeper
  if (chargeshadow) dmg += 2; // and the chargeshadow answer lands deeper
  if (bridgeshadow) dmg += 2; // and the bridgeshadow answer lands deeper
  if (guardshadow) dmg += 2; // and the guardshadow answer lands deeper
  if (wardshadow) dmg += 2; // and the wardshadow answer lands deeper
  if (shrineshadow) dmg += 2; // and the shrineshadow answer lands deeper
  if (fresh) dmg += 2; // and the answer reopens the fresh cut
  if (rampage) dmg += 2; // and the answer cuts the rampage deeper
  if (boxed) dmg += 2; // and the answer seals the box deeper
  if (brokenRanks) dmg += 2; // and the answer routs the ranks deeper
  if (alcove) dmg += 2; // and the answer seals the pocket deeper
  if (doubleTap) dmg += 2; // and the answer lands on the rhythm deeper
  if (dodged) dmg += 2; // and the answer lands on the footwork deeper
  if (countered) dmg += 2; // and the answer lands on the opening deeper
  if (hustled) dmg += 2; // and the answer lands on the route deeper
  if (skirmished) dmg += 2; // and the answer lands on the back deeper
  if (postslip) dmg += 2; // and the answer lands on the slipper deeper
  if (swapped) dmg += 2; // and the swapped answer lands deeper
  if (critter) dmg += 2; // and the critter answer lands deeper
  if (caster) dmg += 2; // and the caster answer lands deeper
  if (quaffed) dmg += 2; // and the answer finds the throat deeper
  if (mended) dmg += 2; // and the answer finds the linen deeper
  if (fed) dmg += 2; // and the answer finds the meal deeper
  if (reacted) dmg += 2; // and the answer finds the trap deeper
  if (rooted) dmg += 2; // and the rooted answer lands deeper
  if (winded) dmg += 2; // and the winded answer lands deeper
  if (waited) dmg += 2; // and the waited answer lands deeper
  if (cooling) dmg += 2; // and the cooling answer lands deeper
  if (stanceCool) dmg += 2; // and the stance-cooling answer lands deeper
  if (whiffed) dmg += 2; // and the whiffed answer lands deeper
  if (retraced) dmg += 2; // and the retraced answer lands deeper
  if (cracked) dmg += 2; // and the cracked answer lands deeper
  if (pointBlank) dmg += 2; // and the point-blank answer lands deeper
  if (chainbreak) dmg += 2; // and the chainbreaking answer lands deeper
  if (grudgefix) dmg += 2; // and the grudgefixing answer lands deeper
  if (inspired) dmg += 2; // and the inspired answer lands heavier
  if (snuff) dmg += 2; // and the snuffing answer lands deeper
  if (bridge) dmg += 2; // and the bridge answer lands deeper
  if (blooded) dmg += 2; // and the blooded answer lands deeper
  if (unsteady) dmg += 2; // and the unsteady answer lands deeper
  if (farshot) dmg += 2; // and the farshot answer lands deeper
  if (waterside) dmg += 2; // and the waterside answer lands deeper
  if (flush) dmg += 2; // and the flushed answer lands deeper
  if (hilltop) dmg += 2; // and the silhouetted answer lands deeper
  if (wallshadow) dmg += 2; // and the wallshadow answer lands deeper
  if (shrinePrey) dmg += 2; // and the shrine answer lands deeper
  if (edgePrey) dmg += 2; // and the edge answer lands deeper
  if (carrier) dmg += 2; // and the carrier answer lands deeper
  if (guardbreak) dmg += 2; // and the guardbreaking answer lands deeper
  if (watchbreak) dmg += 2; // and the watchbreaking answer lands deeper
  if (slowedPrey) dmg += 2; // and the slowed answer lands deeper
  if (gatePrey) dmg += 2; // and the gate answer lands deeper
  if (wingclip) dmg += 2; // and the clipped answer lands deeper
  if (bleedingPrey) dmg += 2; // and the bleeding answer lands deeper
  if (luckbreak) dmg += 2; // and the luckbreaking answer lands deeper
  if (momentumBreak) dmg += 2; // and the momentum-breaking answer lands deeper
  if (attacker.guarding) { hit += 10; dmg += 2; } // riposte from the guard
  if (attacker.shaken > 0) hit -= 15; // trembling hands counter poorly
  if (attacker.suppressed > 0) hit -= 15; // pinned heads counter poorly
  if (attacker.staggered > 0) hit -= 20; // reeling riposte wavers
  if (markedFor(attacker, target)) { hit += 10; dmg += 2; } // painted prey
  const edge = weaponEdge(attacker, target);
  hit += edge * 10; dmg += edge * 2; // the triangle answers back
  const desperation = desperate(attacker);
  if (desperation) { hit += 15; dmg += 2; } // cornered riposte
  const weather = weatherMod(run, attacker, target);
  hit += weather.hit; dmg += weather.dmg; // the sky answers back too
  if (opts.riposte) { hit += 15; dmg += 2; } // overextended miss
  return { hit: Math.max(30, Math.min(100, hit)), dmg: Math.max(1, dmg), edge, desperation, weather, cross, ambush, pincer, riposte: !!opts.riposte, sunder, cornered, execute, high, surrounded, giant, kindle, shrine, shieldbreak, spoil, answered, pressed, pinned, wardbreak, rattled, overext, stirred, spent, cracked, pointBlank, chainbreak, grudgefix, inspired, snuff, bridge, blooded, unsteady, farshot, waterside, flush, hilltop, wallshadow, shrinePrey, edgePrey, carrier, guardbreak, watchbreak, slowedPrey, gatePrey, wingclip, bleedingPrey, luckbreak, momentumBreak, shoved, slammed, splashed, lone, cluster, encircled, diagonal, crossline, corridor, xcross, knighted, filePrey, diagFile, ring, outerRing, doubleRing, fan, diagCorridor, echelon, camel, stacked, lastLine, duskBell, corpse, graveyard, fireside, bedside, bleedside, watchside, luckside, momentside, shakenside, pinnedside, staggerside, sunderside, markside, freshside, starside, guardside, tauntside, carrierside, rampageside, grudgeside, chargeside, slowside, critside, bloodside, reactedside, whiffedside, shovedside, slammedside, splashedside, rootedside, dodgedside, skirmishside, hustledside, swappedside, waitedside, counteredside, tapside, mendedside, fedside, postslipside, casterside, windedside, quaffedside, hilltopside, bambooside, bridgeside, shrineside, coolingside, stancecoolingside, wallside, rimside, alcoveside, boxedside, retracedside, gateside, corpseside, graveyardside, encircledside, diagonalside, stackedside, crosslineside, corridorside, xcrossside, knightedside, fileside, ringside, fanside, camelside, echelonside, diagcorridorside, diagfileside, outerringside, doubleringside, executeside, watersideside, stirredside, unsteadyside, surroundedside, wingclipside, corneredside, chainbreakside, shieldbreakside, pointblankside, giantside, clusterside, spentside, pincerside, desperationside, lastlanternside, comboside, crossfireside, farshotside, doublingside, watchlineside, rememberedside, dreadside, backside, aimlineside, highside, bambooshadow, momentumshadow, fortuneshadow, tauntshadow, chargeshadow, shrineshadow, bridgeshadow, guardshadow, wardshadow, fresh, rampage, boxed, brokenRanks, alcove, doubleTap, dodged, countered, hustled, skirmished, postslip, swapped, critter, caster, quaffed, mended, fed, reacted, rooted, winded, waited, cooling, stanceCool, whiffed, retraced };
}

// Morale: a fall shakes every ally within 3 tiles for its next
// phase (-15% hit). Refreshing never stacks; the Keeper never
// shakes. One gate for strikes, ember nova and burn deaths;
// forecast, AI and tests read the same shaken flag.
export function shakeAllies(run, fallen, events = []) {
  const hit = living(run, fallen.side)
    .filter(u => u !== fallen && !u.boss && dist(u, fallen) <= 3);
  for (const u of hit) {
    u.shaken = 2; u.inspired = 0; // the fall douses inspiration
    events.push({ type: 'shaken', unit: u, text: '💧 SHAKEN' });
  }
  if (hit.length) run.log.push('💧 ' + hit.map(u => u.short).join(', ') +
    ' shaken (-15% hit) by the fall of ' + fallen.short + '.');
  return hit;
}

// Resolve one strike. Returns event list for animation/log.
export function strike(run, attacker, target, opts = {}) {
  const f = forecast(run, attacker, target, opts);
  if (f.opening && run.opening) run.opening[attacker.side] = false; // dawn spent
  if (f.fortune) attacker.fortune = false; // banked luck spent, hit or miss
  if (f.momentum) attacker.momentum = false; // momentum spent, hit or miss
  attacker.charge = 0; // momentum is spent on the strike, hit or miss
  if (f.aim) attacker.aiming = false; // the held shot is loosed
  if (f.grudge) attacker.grudgeId = 0; // revenge spent, hit or miss
  if (isMainStrike(opts)) attacker.struck = true; // the swing is counted
  const events = [];
  attacker.face = target.x >= attacker.x ? 1 : -1;
  if (rnd() * 100 >= f.hit) {
    // a main-strike miss breaks the combo chain; a reaction
    // miss neither breaks nor saves it
    if (isMainStrike(opts)) attacker.comboId = 0;
    // the whiff banks fortune for the next main strike
    let fortuneNow = false;
    if (isMainStrike(opts) && attacker.alive && !attacker.carriedBy) {
      attacker.fortune = true; fortuneNow = true;
      events.push({ type: 'fortune', unit: attacker, text: '🍀 FORTUNE' });
      run.log.push('🍀 ' + attacker.short +
        "'s luck turns: next strike +20% hit.");
    }
    // rooted prey: the planted blow paints hit or
    // miss — the whiff still shows the roots
    let rootedNow = false;
    if (f.willRooted && attacker.alive && !attacker.carriedBy) {
      attacker.rooted = true; rootedNow = true;
      events.push({ type: 'rooted', unit: attacker, text: '🌳 ROOTED' });
      run.log.push('🌳 ' + attacker.short +
        ' strikes from stillness — rooted, hunted +10%/+2 until its next phase.');
    }
    // whiffed prey: a missed reaction blow paints
    // the striker whiffed exactly as forecast —
    // hunted at +10%/+2 until its own side acts
    // again; whiffing again only refreshes
    let whiffedNow = false;
    if (f.willWhiffed && attacker.alive && !attacker.carriedBy) {
      attacker.whiffed = true; whiffedNow = true;
      events.push({ type: 'whiffed', unit: attacker,
        text: '🎐 WHIFFED' });
      run.log.push('🎐 ' + attacker.short +
        ' over-swings at empty air — hunted +10%/+2 until its next phase.');
    }
    // double-tap prey: the second swing paints
    // hit or miss — the whiff still shows the rhythm
    let doubleTapNow = false;
    if (f.willDoubleTap && attacker.alive && !attacker.carriedBy) {
      attacker.doubleTap = true; doubleTapNow = true;
      events.push({ type: 'doubleTap', unit: attacker, text: '✌ DOUBLE-TAP' });
      run.log.push('✌ ' + attacker.short +
        ' swings twice in one phase — hunted +10%/+2 until its next phase.');
    }
    // dodged prey: slipping the main strike paints
    // the dodger exactly as forecast — hunted at
    // +10%/+2 until its own side acts again; a
    // reaction miss paints nobody
    let dodgedNow = false;
    if (f.willDodged && target.alive && !target.carriedBy) {
      target.dodged = true; dodgedNow = true;
      events.push({ type: 'dodged', unit: target, text: '🍃 DODGED' });
      run.log.push('🍃 ' + target.short +
        ' slips the blow — hunted +10%/+2 until its next phase.');
    }
    events.push({ type: 'miss', unit: target, text: 'MISS' });
    return { events, hit: false, killed: false, aimed: f.aim, wardShare: 0, overflow: null, drain: 0, thorns: 0, thornsKilled: false, grudge: f.grudge, grudgeSet: false, combo: f.combo, comboSet: false, sunder: f.sunder, sunderedNow: false, chainbreak: f.chainbreak, severedNow: false, grudgefix: f.grudgefix, forgotNow: false, inspired: f.inspired, inspiredNow: [], snuff: f.snuff, snuffedNow: false, blooded: f.blooded, bloodedNow: false, unsteady: f.unsteady, farshot: f.farshot, waterside: f.waterside, flush: f.flush, hilltop: f.hilltop, wallshadow: f.wallshadow, shrinePrey: f.shrinePrey, edgePrey: f.edgePrey, carrier: f.carrier, droppedNow: null, guardbreak: f.guardbreak, brokenGuardNow: false, watchbreak: f.watchbreak, brokenWatchNow: false, willSlow: f.willSlow, slowedNow: false, slowedPrey: f.slowedPrey, gatePrey: f.gatePrey, wingclip: f.wingclip, opening: f.opening, willBleed: f.willBleed, bleedingNow: false, bleedingPrey: f.bleedingPrey, fortune: f.fortune, willFortune: f.willFortune, fortuneNow, luckbreak: f.luckbreak, willBreakLuck: f.willBreakLuck, brokeLuckNow: false, momentum: f.momentum, willMomentum: f.willMomentum, momentumNow: false, momentumBreak: f.momentumBreak, willBreakMomentum: f.willBreakMomentum, brokeMomentumNow: false, lastLantern: f.lastLantern, stirred: f.stirred, spent: f.spent, shoved: f.shoved, shovedNow: false, willShove: f.willShove, slammed: f.slammed, slammedNow: false, willSlam: f.willSlam, splashed: f.splashed, splashedNow: false, willSplash: f.willSplash, lone: f.lone, cluster: f.cluster, encircled: f.encircled, encircledNow: false, diagonal: f.diagonal, diagonalNow: false, crossline: f.crossline, crosslineNow: false, corridor: f.corridor, corridorNow: false, xcross: f.xcross, xcrossNow: false, knighted: f.knighted, knightedNow: false, filePrey: f.filePrey, filePreyNow: false, diagFile: f.diagFile, diagFileNow: false, ring: f.ring, ringNow: false, outerRing: f.outerRing, outerRingNow: false, doubleRing: f.doubleRing, doubleRingNow: false, fan: f.fan, fanNow: false, diagCorridor: f.diagCorridor, diagCorridorNow: false, echelon: f.echelon, echelonNow: false, camel: f.camel, camelNow: false, stacked: f.stacked, stackedNow: false, lastLine: f.lastLine, lastLineNow: false, duskBell: f.duskBell, duskBellNow: false, corpse: f.corpse, corpseNow: false, graveyard: f.graveyard, graveyardNow: false, fireside: f.fireside, firesideNow: false, bedside: f.bedside, bedsideNow: false, bleedside: f.bleedside, bleedsideNow: false, watchside: f.watchside, watchsideNow: false, luckside: f.luckside, lucksideNow: false, momentside: f.momentside, momentsideNow: false, shakenside: f.shakenside, shakensideNow: false, pinnedside: f.pinnedside, pinnedsideNow: false, staggerside: f.staggerside, staggersideNow: false, sunderside: f.sunderside, sundersideNow: false, markside: f.markside, marksideNow: false, freshside: f.freshside, freshsideNow: false, starside: f.starside, starsideNow: false, guardside: f.guardside, guardsideNow: false, tauntside: f.tauntside, tauntsideNow: false, carrierside: f.carrierside, carriersideNow: false, rampageside: f.rampageside, rampagesideNow: false, grudgeside: f.grudgeside, grudgesideNow: false, chargeside: f.chargeside, chargesideNow: false, slowside: f.slowside, slowsideNow: false, critside: f.critside, critsideNow: false, bloodside: f.bloodside, bloodsideNow: false, reactedside: f.reactedside, reactedsideNow: false, whiffedside: f.whiffedside, whiffedsideNow: false, shovedside: f.shovedside, shovedsideNow: false, slammedside: f.slammedside, slammedsideNow: false, splashedside: f.splashedside, splashedsideNow: false, rootedside: f.rootedside, rootedsideNow: false, dodgedside: f.dodgedside, dodgedsideNow: false, skirmishside: f.skirmishside, skirmishsideNow: false, hustledside: f.hustledside, hustledsideNow: false, swappedside: f.swappedside, swappedsideNow: false, waitedside: f.waitedside, waitedsideNow: false, counteredside: f.counteredside, counteredsideNow: false, tapside: f.tapside, tapsideNow: false, mendedside: f.mendedside, mendedsideNow: false, fedside: f.fedside, fedsideNow: false, postslipside: f.postslipside, postslipsideNow: false, casterside: f.casterside, castersideNow: false, windedside: f.windedside, windedsideNow: false, quaffedside: f.quaffedside, quaffedsideNow: false, hilltopside: f.hilltopside, hilltopsideNow: false, bambooside: f.bambooside, bamboosideNow: false, bridgeside: f.bridgeside, bridgesideNow: false, shrineside: f.shrineside, shrinesideNow: false, coolingside: f.coolingside, coolingsideNow: false, stancecoolingside: f.stancecoolingside, stancecoolingsideNow: false, wallside: f.wallside, wallsideNow: false, rimside: f.rimside, rimsideNow: false, alcoveside: f.alcoveside, alcovesideNow: false, boxedside: f.boxedside, boxedsideNow: false, retracedside: f.retracedside, retracedsideNow: false, gateside: f.gateside, gatesideNow: false, corpseside: f.corpseside, corpsesideNow: false, graveyardside: f.graveyardside, graveyardsideNow: false, encircledside: f.encircledside, encircledsideNow: false, diagonalside: f.diagonalside, diagonalsideNow: false, stackedside: f.stackedside, stackedsideNow: false, crosslineside: f.crosslineside, crosslinesideNow: false, corridorside: f.corridorside, corridorsideNow: false, xcrossside: f.xcrossside, xcrosssideNow: false, knightedside: f.knightedside, knightedsideNow: false, fileside: f.fileside, filesideNow: false, ringside: f.ringside, ringsideNow: false, fanside: f.fanside, fansideNow: false, camelside: f.camelside, camelsideNow: false, echelonside: f.echelonside, echelonsideNow: false, diagcorridorside: f.diagcorridorside, diagcorridorsideNow: false, diagfileside: f.diagfileside, diagfilesideNow: false, outerringside: f.outerringside, outerringsideNow: false, doubleringside: f.doubleringside, doubleringsideNow: false, executeside: f.executeside, executesideNow: false, watersideside: f.watersideside, watersidesideNow: false, stirredside: f.stirredside, stirredsideNow: false, unsteadyside: f.unsteadyside, unsteadysideNow: false, surroundedside: f.surroundedside, surroundedsideNow: false, wingclipside: f.wingclipside, wingclipsideNow: false, corneredside: f.corneredside, corneredsideNow: false, chainbreakside: f.chainbreakside, chainbreaksideNow: false, shieldbreakside: f.shieldbreakside, shieldbreaksideNow: false, pointblankside: f.pointblankside, pointblanksideNow: false, giantside: f.giantside, giantsideNow: false, clusterside: f.clusterside, clustersideNow: false, spentside: f.spentside, spentsideNow: false, pincerside: f.pincerside, pincersideNow: false, desperationside: f.desperationside, desperationsideNow: false, lastlanternside: f.lastlanternside, lastlanternsideNow: false, comboside: f.comboside, combosideNow: false, crossfireside: f.crossfireside, crossfiresideNow: false, farshotside: f.farshotside, farshotsideNow: false, doublingside: f.doublingside, doublingsideNow: false, watchlineside: f.watchlineside, watchlinesideNow: false, rememberedside: f.rememberedside, rememberedsideNow: false, dreadside: f.dreadside, dreadsideNow: false, backside: f.backside, backsideNow: false, aimlineside: f.aimlineside, aimlinesideNow: false, highside: f.highside, highsideNow: false, bambooshadow: f.bambooshadow, bambooshadowNow: false, momentumshadow: f.momentumshadow, momentumshadowNow: false, fortuneshadow: f.fortuneshadow, fortuneshadowNow: false, tauntshadow: f.tauntshadow, tauntshadowNow: false, chargeshadow: f.chargeshadow, chargeshadowNow: false, shrineshadow: f.shrineshadow, bridgeshadow: f.bridgeshadow, bridgeshadowNow: false, guardshadow: f.guardshadow, guardshadowNow: false, wardshadow: f.wardshadow, wardshadowNow: false, shrineshadowNow: false, fresh: f.fresh, freshNow: false, willFresh: f.willFresh, rampage: f.rampage, rampageNow: false, willRampage: f.willRampage, boxed: f.boxed, brokenRanks: f.brokenRanks, alcove: f.alcove, doubleTap: f.doubleTap, doubleTapNow, willDoubleTap: f.willDoubleTap, dodged: f.dodged, dodgedNow, willDodged: f.willDodged, countered: f.countered, counteredNow: false, willCountered: f.willCountered, hustled: f.hustled, skirmished: f.skirmished, postslip: f.postslip, swapped: f.swapped, critter: f.critter, critterNow: false, willCritter: f.willCritter, caster: f.caster, quaffed: f.quaffed, mended: f.mended, fed: f.fed, willFed: f.willFed, fedNow: false, reacted: f.reacted, willReacted: f.willReacted, reactedNow: false, rooted: f.rooted, willRooted: f.willRooted, rootedNow, winded: f.winded, willWinded: f.willWinded, windedNow: false, waited: f.waited, waitedNow: false, cooling: f.cooling, coolingNow: false, stanceCool: f.stanceCool, stanceCoolNow: false, whiffed: f.whiffed, willWhiffed: f.willWhiffed, whiffedNow, retraced: f.retraced, retracedNow: false };
  }
  const poolBefore = target.hp + target.shield;
  const crit = rnd() * 100 < f.crit;
  // crits split like the base blow: forecast named both halves
  const totalDmg = crit
    ? Math.ceil((f.dmg + f.wardShare) * 1.5) : f.dmg + f.wardShare;
  let dmg = crit ? f.critDmg : f.dmg;
  const shareDmg = totalDmg - dmg;
  const absorbed = Math.min(target.shield, dmg);
  target.shield -= absorbed; dmg -= absorbed;
  target.hp -= dmg; target.flash = 1;
  events.push({ type: crit ? 'crit' : 'hit', unit: target, text: (crit ? 'CRIT ' : '') + '-' + (dmg + absorbed) });
  let killed = false;
  const die = () => {
    target.hp = 0; target.alive = false; killed = true;
    events.push({ type: 'die', unit: target, text: target.side === 'foe' ? 'BANISHED' : 'FALLEN' });
    if (target.side === 'foe') { run.kills++; run.gold += ri(6, 14); }
    shakeAllies(run, target, events);
  };
  if (target.hp <= 0) die();
  // a landed hit breaks the target's concentration: aim spoiled
  let aimBroken = false;
  if (!killed && target.aiming) {
    target.aiming = false; aimBroken = true;
    events.push({ type: 'aimBroken', unit: target, text: '✛ AIM BROKEN' });
    run.log.push('✛ ' + target.short + "'s aim is broken by the blow!");
  }
  if (killed) target.aiming = false;
  // chainbreak: a landed main strike severs the
  // defender's combo chain exactly as forecast; a crit
  // or slam that kills needs no severing, and counters
  // (vantage included) never sever
  let severedNow = false;
  if (!killed && f.willSever && target.comboId > 0) {
    target.comboId = 0; severedNow = true;
    events.push({ type: 'severed', unit: target, text: '⛓ CHAIN SEVERED' });
    run.log.push('⛓ ' + attacker.short + ' severs ' +
      target.short + "'s combo chain!");
  }
  // grudgefix: a landed main strike knocks the grudge
  // clean out of the defender exactly as forecast, and
  // teaches no new one; a crit or slam that kills needs
  // no forgetting, and counters never erase
  let forgotNow = false;
  if (!killed && f.willForget && target.grudgeId > 0) {
    target.grudgeId = 0; forgotNow = true;
    events.push({ type: 'forgot', unit: target, text: '👁 FORGOTTEN' });
    run.log.push('👁 ' + attacker.short + ' knocks the grudge out of ' +
      target.short + ': it forgets!');
  }
  // snuff: a landed main strike puts the defender's
  // inspiration out exactly as forecast; a crit or slam
  // that kills needs no snuffing, and counters never snuff
  let snuffedNow = false;
  if (!killed && f.willSnuff && target.inspired > 0) {
    target.inspired = 0; snuffedNow = true;
    events.push({ type: 'snuffed', unit: target, text: '🌟 SNUFFED' });
    run.log.push('🌟 ' + attacker.short + ' snuffs ' +
      target.short + "'s inspiration!");
  }
  // luckbreak: a landed main strike breaks the
  // defender's banked fortune exactly as forecast; a
  // crit or slam that kills needs no breaking, and
  // counters never break
  let brokeLuckNow = false;
  if (!killed && f.willBreakLuck && target.fortune) {
    target.fortune = false; brokeLuckNow = true;
    events.push({ type: 'luckbroken', unit: target, text: '🍀 LUCK BROKEN' });
    run.log.push('🍀 ' + attacker.short + ' breaks ' +
      target.short + "'s banked fortune!");
  }
  // momentum-break: a landed main strike breaks the
  // defender's banked momentum exactly as forecast; a
  // crit or slam that kills needs no breaking, and
  // counters never break
  let brokeMomentumNow = false;
  if (!killed && f.willBreakMomentum && target.momentum) {
    target.momentum = false; brokeMomentumNow = true;
    events.push({ type: 'momentumbroken', unit: target, text: '💨 MOMENTUM BROKEN' });
    run.log.push('💨 ' + attacker.short + ' breaks ' +
      target.short + "'s banked momentum!");
  }
  // inspired: a main-strike kill lifts every witnessing
  // ally exactly as forecast, steadying shaken hands;
  // reaction kills inspire nobody
  let inspiredNow = [];
  if (killed && isMainStrike(opts)) {
    inspiredNow = inspireWitnesses(run, attacker, target);
    for (const u of inspiredNow) {
      u.inspired = 2; u.shaken = 0;
      events.push({ type: 'inspired', unit: u, text: '🌟 INSPIRED' });
    }
    if (inspiredNow.length) run.log.push('🌟 ' +
      inspiredNow.map(u => u.short).join(', ') +
      ' inspired (+10% hit, +2 damage) by the fall of ' +
      target.short + '.');
  }
  // the bodyguard shoulders its half, shield first; a ward
  // that falls to the share shakes its line like any fall
  let wardKilled = false;
  if (f.ward && shareDmg > 0 && f.ward.alive) {
    const wAbs = Math.min(f.ward.shield, shareDmg);
    f.ward.shield -= wAbs;
    f.ward.hp -= shareDmg - wAbs; f.ward.flash = 1;
    events.push({ type: 'ward', unit: f.ward,
      text: '⛨ WARD -' + shareDmg });
    run.log.push('⛨ ' + f.ward.short + ' shoulders ' + shareDmg +
      ' of the blow meant for ' + target.short + '.');
    if (f.ward.hp <= 0) {
      f.ward.hp = 0; f.ward.alive = false; wardKilled = true;
      f.ward.warding = false; f.ward.aiming = false;
      events.push({ type: 'die', unit: f.ward,
        text: f.ward.side === 'foe' ? 'BANISHED' : 'FALLEN' });
      if (f.ward.side === 'foe') { run.kills++; run.gold += ri(6, 14); }
      shakeAllies(run, f.ward, events);
    } else if (f.ward.aiming) {
      f.ward.aiming = false; // a landed share spoils concentration
      events.push({ type: 'aimBroken', unit: f.ward, text: '✛ AIM BROKEN' });
      run.log.push('✛ ' + f.ward.short + "'s aim is broken by the blow!");
    }
  }
  // drain: the striker drinks exactly what the forecast
  // promised (a crit drinks the deeper named amount),
  // capped again by missing HP so it can never overheal
  let drainAmt = 0;
  let fedNow = false;
  const promised = crit ? f.drainCrit : f.drain;
  if (promised > 0 && attacker.alive) {
    drainAmt = Math.min(promised, attacker.maxhp - attacker.hp);
    if (drainAmt > 0) {
      attacker.hp += drainAmt;
      events.push({ type: 'drain', unit: attacker,
        text: '🩸 DRAIN +' + drainAmt });
      run.log.push('🩸 ' + attacker.short + ' drains ' +
        drainAmt + ' HP from ' + target.short + '.');
      // fed prey: truly drinking paints the striker
      // fed exactly as forecast — hunted at +10%/+2
      // until its own side acts again; feeding again
      // only refreshes, never stacks
      if (!attacker.carriedBy) {
        fedNow = !attacker.fed;
        attacker.fed = true;
        if (fedNow) {
          events.push({ type: 'fed', unit: attacker,
            text: '🍖 FED' });
          run.log.push('🍖 ' + attacker.short +
            ' stands mouth-wet — hunted +10%/+2 until its next phase.');
        }
      }
    }
  }
  // reaction prey: a landed reaction blow paints
  // the striker reacted exactly as forecast —
  // hunted at +10%/+2 until its own side acts
  // again; springing again only refreshes
  let reactedNow = false;
  if (!isMainStrike(opts) && !opts.pierce &&
      attacker.alive && !attacker.carriedBy) {
    reactedNow = !attacker.reacted;
    attacker.reacted = true;
    if (reactedNow) {
      events.push({ type: 'reacted', unit: attacker,
        text: '🪤 REACTED' });
      run.log.push('🪤 ' + attacker.short +
        ' stands trap-sprung — hunted +10%/+2 until its next phase.');
    }
  }
  // the shove lands only on a survivor: forecast promised exactly this
  let pushed = null;
  let shovedNow = false;
  let slammedNow = false;
  let splashedNow = false;
  if (!killed && f.push) {
    pushed = f.push;
    if (f.push.kind === 'push') {
      target.x = f.push.to[0]; target.y = f.push.to[1];
      events.push({ type: 'push', unit: target, text: 'SHOVED' });
      // shoved prey: truly driven back by a main
      // strike, the survivor stands off-balance and
      // hunted +10%/+2 until its own side acts,
      // exactly as forecast; re-shoving refreshes
      // the paint silently, never stacks
      if (isMainStrike(opts)) {
        shovedNow = !target.shoved;
        target.shoved = true;
        if (shovedNow) run.log.push('🫸 ' + target.short +
          ' is shoved off-balance — hunted +10%/+2 until its next phase.');
      }
    } else {
      const absorbed2 = Math.min(target.shield, f.push.extra);
      target.shield -= absorbed2;
      target.hp -= f.push.extra - absorbed2;
      events.push({ type: 'hit', unit: target,
        text: (f.push.kind === 'slam' ? 'SLAM -' : 'SPLASH -') + f.push.extra });
      if (target.hp <= 0) die();
      // slammed prey: truly crashed into stone,
      // flesh or rim by a main strike and left
      // standing, the survivor is winded and
      // hunted +10%/+2 until its own side acts,
      // exactly as forecast; splash never paints
      // and re-slamming refreshes silently
      if (target.alive && f.push.kind === 'slam' &&
          isMainStrike(opts)) {
        slammedNow = !target.slammed;
        target.slammed = true;
        if (slammedNow) run.log.push('🧱 ' + target.short +
          ' is slammed winded — hunted +10%/+2 until its next phase.');
      }
      // splashed prey: truly dashed against black
      // water by a main strike and left standing,
      // the survivor is soaked and hunted +10%/+2
      // until its own side acts, exactly as
      // forecast; re-splashing refreshes silently
      if (target.alive && f.push.kind === 'splash' &&
          isMainStrike(opts)) {
        splashedNow = !target.splashed;
        target.splashed = true;
        if (splashedNow) run.log.push('💦 ' + target.short +
          ' is splashed soaked — hunted +10%/+2 until its next phase.');
      }
    }
  }
  // carrier prey: a landed main strike knocks the
  // passenger off the carrier's shoulder exactly as
  // forecast, onto a free tile beside where the carrier
  // now stands; a crit or slam that kills drops her by
  // the fallen-carrier rule instead, and counters and
  // reaction strikes never knock her loose
  let droppedNow = null;
  if (!killed && f.willDrop && target.carrying) {
    const ally = carriedAlly(run, target);
    const at = ally && freeTileNear(run, target.x, target.y, true);
    if (ally && at) {
      ally.x = at[0]; ally.y = at[1]; ally.ap = 0;
      ally.carriedBy = 0; target.carrying = 0;
      droppedNow = ally;
      events.push({ type: 'dropped', unit: ally,
        text: '🛟 DROPPED' });
      run.log.push('🛟 ' + attacker.short + ' knocks ' +
        ally.short + ' off ' + target.short + "'s shoulder!");
    }
  }
  // guardbreak: a landed main strike breaks the
  // defender's guard clean off exactly as forecast; a
  // crit or slam that kills needs no breaking, and
  // counters and reaction strikes never break it
  let brokenGuardNow = false;
  if (!killed && f.willBreakGuard && target.guarding) {
    target.guarding = false; brokenGuardNow = true;
    events.push({ type: 'guardBroken', unit: target,
      text: '🛡 GUARD BROKEN' });
    run.log.push('🛡 ' + attacker.short + ' breaks ' +
      target.short + "'s guard!");
  }
  // watchbreak: a landed main strike breaks the
  // defender's watch clean off exactly as forecast; a
  // crit or slam that kills needs no breaking, and
  // counters and reaction strikes never break it
  let brokenWatchNow = false;
  if (!killed && f.willBreakWatch && target.overwatch) {
    target.overwatch = false; brokenWatchNow = true;
    events.push({ type: 'watchBroken', unit: target,
      text: '◎ WATCH BROKEN' });
    run.log.push('◎ ' + attacker.short + ' breaks ' +
      target.short + "'s watch!");
  }
  // overflow: the killing excess splashes every enemy beside
  // the fallen target, exactly as forecast (a crit splashes
  // deeper); shield absorbs, aim breaks, the fallen shake
  // their line like any fall
  let overflowRes = null;
  if (killed && f.overflow) {
    const dealt = (crit ? f.critDmg : f.dmg) +
      (pushed && pushed.kind !== 'push' ? pushed.extra : 0);
    const splash = Math.min(8, Math.floor((dealt - poolBefore) / 2));
    if (splash >= 1) {
      const hits = []; let kills = 0;
      for (const u of f.overflow.units) {
        if (!u.alive) continue;
        const abs = Math.min(u.shield, splash);
        u.shield -= abs; u.hp -= splash - abs; u.flash = 1;
        hits.push(u);
        events.push({ type: 'overflow', unit: u,
          text: '💥 OVERFLOW -' + splash });
        if (u.hp <= 0) {
          u.hp = 0; u.alive = false; u.aiming = false; kills++;
          events.push({ type: 'die', unit: u,
            text: u.side === 'foe' ? 'BANISHED' : 'FALLEN' });
          if (u.side === 'foe') { run.kills++; run.gold += ri(6, 14); }
          shakeAllies(run, u, events);
        } else if (u.aiming) {
          u.aiming = false;
          events.push({ type: 'aimBroken', unit: u, text: '✛ AIM BROKEN' });
          run.log.push('✛ ' + u.short + "'s aim is broken by the splash!");
        }
      }
      if (hits.length) {
        overflowRes = { dmg: splash, hits, kills };
        run.log.push('💥 Overflow! The blow through ' + target.short +
          ' splashes ' + splash + ' onto ' +
          hits.map(u => u.short).join(', ') + '.');
      }
    }
  }
  // thorns: the standing defender pricks the striker exactly
  // as forecast (a crit or slam that killed pricks nobody);
  // shield absorbs, and a pricked fall shakes its own line
  let thornsAmt = 0, thornsKilled = false;
  if (!killed && f.thorns > 0 && attacker.alive) {
    thornsAmt = f.thorns;
    const tAbs = Math.min(attacker.shield, thornsAmt);
    attacker.shield -= tAbs;
    attacker.hp -= thornsAmt - tAbs; attacker.flash = 1;
    events.push({ type: 'thorns', unit: attacker,
      text: '🌵 THORNS -' + thornsAmt });
    run.log.push('🌵 ' + target.short + "'s thorns prick " +
      attacker.short + ' for ' + thornsAmt + '.');
    if (attacker.hp <= 0) {
      attacker.hp = 0; attacker.alive = false; thornsKilled = true;
      attacker.aiming = false; attacker.warding = false;
      attacker.taunting = false; attacker.guarding = false;
      events.push({ type: 'die', unit: attacker,
        text: attacker.side === 'foe' ? 'BANISHED' : 'FALLEN' });
      if (attacker.side === 'foe') { run.kills++; run.gold += ri(6, 14); }
      shakeAllies(run, attacker, events);
    }
  }
  // suppression lands only on a survivor: forecast promised exactly this
  let suppressed = false;
  if (!killed && f.suppress) {
    target.suppressed = 2; suppressed = true;
    events.push({ type: 'suppressed', unit: target, text: '🎯 SUPPRESSED' });
  }
  // wingdust lands only on a survivor: forecast
  // promised exactly this, and a crit or slam that
  // kills dusts nobody
  let slowedNow = false;
  if (!killed && f.willSlow) {
    target.slow = 2; slowedNow = true;
    events.push({ type: 'slowed', unit: target, text: '🦋 SLOWED' });
    run.log.push('🦋 Wing dust! ' + target.short +
      ' is slowed (-1 movement next phase).');
  }
  // crit bleed lands only on a crit survivor: forecast
  // promised exactly this, and a plain hit, a miss, a
  // reaction crit or a killing crit opens no wound
  let bleedingNow = false;
  if (crit && !killed && f.willBleed) {
    target.bleed = 2; bleedingNow = true;
    events.push({ type: 'bleeding', unit: target, text: '🩸 BLEEDING' });
    run.log.push('🩸 ' + target.short +
      ' is bleeding (-2 HP at its next two phases).');
  }
  // second wind: the forecast promised +1 AP on a kill; a true
  // kill by the main blow (crit, slam and splash included)
  // pays it exactly once per phase
  let wind = false;
  if (killed && f.wind && attacker.alive) {
    attacker.windUsed = true;
    attacker.ap = Math.min(2, attacker.ap + 1);
    wind = true;
    events.push({ type: 'wind', unit: attacker, text: '☀ SECOND WIND +1 AP' });
    run.log.push('☀ ' + attacker.short +
      ' catches a second wind (+1 AP).');
  }
  // winded prey: the granted refresh paints the
  // striker exactly as forecast — hunted at
  // +10%/+2 until its own side acts again; a kill
  // that grants no wind (full-AP opener, wind
  // already spent) and reaction kills paint
  // nobody, already winded only refreshes
  let windedNow = false;
  if (wind && !attacker.carriedBy) {
    attacker.winded = true; windedNow = true;
    events.push({ type: 'winded', unit: attacker, text: '☀ WINDED' });
    run.log.push('☀ ' + attacker.short +
      ' catches its breath in the open — winded, hunted +10%/+2 until its next phase.');
  }
  // blooded prey: a main-strike kill marks the killer
  // exactly as forecast — hunted at +10%/+2 until its
  // own side acts again; reaction kills leave no mark
  let bloodedNow = false;
  if (killed && f.willBlood && attacker.alive) {
    attacker.blooded = true; bloodedNow = true;
    events.push({ type: 'blooded', unit: attacker, text: '🩸 BLOODED' });
    run.log.push('🩸 ' + attacker.short +
      ' is blooded — hunted +10%/+2 until its next phase.');
  }
  // critter prey: a main-strike crit paints the
  // striker exactly as forecast — hunted at
  // +10%/+2 until its own side acts again, kill
  // or not; plain hits and reaction crits paint
  // nobody, already a critter only refreshes, and
  // a striker felled by thorns paints no corpse
  let critterNow = false;
  if (crit && f.willCritter && attacker.alive &&
      !attacker.carriedBy) {
    attacker.critter = true; critterNow = true;
    events.push({ type: 'critter', unit: attacker, text: '🎇 CRITTER' });
    run.log.push('🎇 ' + attacker.short +
      ' crits wide open — hunted +10%/+2 until its next phase.');
  }
  // double-tap prey: the second main strike paints
  // the striker exactly as forecast — hunted at
  // +10%/+2 until its own side acts again, kill or
  // not; the first strike and reaction blows paint
  // nobody, and a striker felled by thorns paints
  // no corpse
  let doubleTapNow = false;
  if (f.willDoubleTap && attacker.alive &&
      !attacker.carriedBy) {
    attacker.doubleTap = true; doubleTapNow = true;
    events.push({ type: 'doubleTap', unit: attacker, text: '✌ DOUBLE-TAP' });
    run.log.push('✌ ' + attacker.short +
      ' swings twice in one phase — hunted +10%/+2 until its next phase.');
  }
  // fresh wound prey: a landed main strike paints
  // the survivor exactly as forecast — hunted at
  // +10%/+2 until its own side acts again; a miss,
  // a killing blow and reaction hits paint nobody,
  // and an already-fresh body only refreshes
  let freshNow = false;
  if (!killed && f.willFresh && target.alive &&
      !target.carriedBy) {
    target.fresh = true; freshNow = true;
    events.push({ type: 'fresh', unit: target, text: '💢 FRESH' });
    run.log.push('💢 ' + target.short +
      ' flinches from the fresh cut — hunted +10%/+2 until its next phase.');
  }
  // countered prey: a landed counterattack paints
  // the striker it answered exactly as forecast —
  // hunted at +10%/+2 until its own side acts
  // again; a counter that misses, a killing answer
  // and every other reaction blow paint nobody
  let counteredNow = false;
  if (opts.counter && !killed && !target.countered &&
      target.alive && !target.carriedBy) {
    target.countered = true; counteredNow = true;
    events.push({ type: 'countered', unit: target,
      text: '🪃 COUNTERED' });
    run.log.push('🪃 The answer lands on ' + target.short +
      ' — hunted +10%/+2 until its next phase.');
  }
  // rampage prey: every strike kill this chapter
  // counts toward the rampage exactly as forecast;
  // the second kill paints the killer hunted at
  // +10%/+2 for the rest of the chapter, later
  // kills only deepen the count, and a killer
  // felled by thorns paints no corpse
  let rampageNow = false;
  if (killed) {
    attacker.rampage = (attacker.rampage || 0) + 1;
    if (attacker.rampage === 2 && attacker.alive &&
        !attacker.carriedBy) {
      rampageNow = true;
      events.push({ type: 'rampage', unit: attacker, text: '🗡 RAMPAGE' });
      run.log.push('🗡 ' + attacker.short +
        ' has felled two this chapter — rampage prey, hunted +10%/+2.');
    }
  }
  // rooted prey: a main strike loosed from stillness
  // paints the striker exactly as forecast — hunted
  // at +10%/+2 until its own side acts again, kill
  // or not; a strike after any true step and reaction
  // blows paint nobody, already rooted only refreshes,
  // and a striker felled by thorns paints no corpse
  let rootedNow = false;
  if (f.willRooted && attacker.alive && !attacker.carriedBy) {
    attacker.rooted = true; rootedNow = true;
    events.push({ type: 'rooted', unit: attacker, text: '🌳 ROOTED' });
    run.log.push('🌳 ' + attacker.short +
      ' strikes from stillness — rooted, hunted +10%/+2 until its next phase.');
  }
  // poise builds only on a survivor; the break resets it
  let staggeredNow = false;
  if (!killed && f.poiseGain > 0) {
    target.poise = (target.poise || 0) + f.poiseGain;
    if (target.poise >= poiseCap(target)) {
      target.poise = 0; target.staggered = 1; staggeredNow = true;
      events.push({ type: 'staggered', unit: target, text: '💫 STAGGERED' });
      run.log.push('💫 ' + target.short +
        ' staggers: next phase 1 AP, -20% hit, -1 movement.');
    }
  }
  // the mark lands only on a survivor: forecast promised exactly this
  let markedNow = false;
  if (!killed && f.willMark) {
    target.marked = 2; target.markedBy = attacker.side;
    target.markerId = attacker.id; markedNow = true;
    events.push({ type: 'marked', unit: target, text: '✦ MARKED' });
  }
  // grudge: the survivor remembers the striker (latest wound
  // overwrites any older feud); a crit or slam that kills
  // teaches nobody, exactly as the forecast promised
  let grudgeSet = false;
  if (!killed && f.willGrudge) {
    target.grudgeId = attacker.id; grudgeSet = true;
    events.push({ type: 'grudge', unit: target, text: '👁 GRUDGE' });
    run.log.push('👁 ' + target.short + ' will remember ' +
      attacker.short + ' (grudge +15% hit, +2 damage).');
  }
  // momentum: a landed main strike banks momentum
  // for the next swing exactly as forecast, kill or
  // not; already riding, the hit renews it silently,
  // and a striker felled by thorns banks nothing
  let momentumNow = false;
  if (isMainStrike(opts) && attacker.alive && !attacker.carriedBy) {
    momentumNow = !f.momentum;
    attacker.momentum = true;
    if (momentumNow) {
      events.push({ type: 'momentum', unit: attacker, text: '💨 MOMENTUM' });
      run.log.push('💨 ' + attacker.short +
        ' rides momentum: next strike +10% hit, +2 damage.');
    }
  }
  // combo: a landed main strike locks onto the survivor
  // (switching foes switches the chain); a killing main
  // blow ends it; reaction strikes leave it untouched
  let comboSet = false;
  if (isMainStrike(opts) && attacker.alive) {
    if (!killed && f.willCombo) {
      attacker.comboId = target.id; comboSet = true;
      events.push({ type: 'combo', unit: attacker, text: '♨ COMBO' });
    } else if (killed) {
      attacker.comboId = 0;
    }
  }
  // sunder: the crack lands only on a standing armoured
  // survivor; re-landing refreshes the timer, never stacks,
  // and a crit or slam that kills cracks nobody
  let sunderedNow = false;
  if (!killed && isMainStrike(opts) && target.def >= 2) {
    sunderedNow = !(target.sundered > 0);
    target.sundered = 2; target.sunderBy = attacker.side;
    if (sunderedNow) {
      events.push({ type: 'sundered', unit: target, text: '🔨 SUNDERED' });
      run.log.push('🔨 ' + attacker.short + ' sunders ' +
        target.short + "'s armour (DEF -2).");
    }
  }
  return { events, hit: true, killed, crit, pushed, suppressed, markedNow, wind, staggeredNow, aimed: f.aim, aimBroken, wardShare: shareDmg, wardKilled, overflow: overflowRes, drain: drainAmt, thorns: thornsAmt, thornsKilled, grudge: f.grudge, grudgeSet, combo: f.combo, comboSet, sunder: f.sunder, sunderedNow, chainbreak: f.chainbreak, severedNow, grudgefix: f.grudgefix, forgotNow, inspired: f.inspired, inspiredNow, snuff: f.snuff, snuffedNow, blooded: f.blooded, bloodedNow, unsteady: f.unsteady, farshot: f.farshot, waterside: f.waterside, flush: f.flush, hilltop: f.hilltop, wallshadow: f.wallshadow, shrinePrey: f.shrinePrey, edgePrey: f.edgePrey, carrier: f.carrier, droppedNow, guardbreak: f.guardbreak, brokenGuardNow, watchbreak: f.watchbreak, brokenWatchNow, willSlow: f.willSlow, slowedNow, slowedPrey: f.slowedPrey, gatePrey: f.gatePrey, wingclip: f.wingclip, opening: f.opening, willBleed: f.willBleed, bleedingNow, bleedingPrey: f.bleedingPrey, fortune: f.fortune, willFortune: f.willFortune, fortuneNow: false, luckbreak: f.luckbreak, willBreakLuck: f.willBreakLuck, brokeLuckNow, momentum: f.momentum, willMomentum: f.willMomentum, momentumNow, momentumBreak: f.momentumBreak, willBreakMomentum: f.willBreakMomentum, brokeMomentumNow, lastLantern: f.lastLantern, stirred: f.stirred, spent: f.spent, shoved: f.shoved, shovedNow, willShove: f.willShove, slammed: f.slammed, slammedNow, willSlam: f.willSlam, splashed: f.splashed, splashedNow, willSplash: f.willSplash, lone: f.lone, cluster: f.cluster, encircled: f.encircled, encircledNow: false, diagonal: f.diagonal, diagonalNow: false, crossline: f.crossline, crosslineNow: false, corridor: f.corridor, corridorNow: false, xcross: f.xcross, xcrossNow: false, knighted: f.knighted, knightedNow: false, filePrey: f.filePrey, filePreyNow: false, diagFile: f.diagFile, diagFileNow: false, ring: f.ring, ringNow: false, outerRing: f.outerRing, outerRingNow: false, doubleRing: f.doubleRing, doubleRingNow: false, fan: f.fan, fanNow: false, diagCorridor: f.diagCorridor, diagCorridorNow: false, echelon: f.echelon, echelonNow: false, camel: f.camel, camelNow: false, stacked: f.stacked, stackedNow: false, lastLine: f.lastLine, lastLineNow: false, duskBell: f.duskBell, duskBellNow: false, corpse: f.corpse, corpseNow: false, graveyard: f.graveyard, graveyardNow: false, fireside: f.fireside, firesideNow: false, bedside: f.bedside, bedsideNow: false, bleedside: f.bleedside, bleedsideNow: false, watchside: f.watchside, watchsideNow: false, luckside: f.luckside, lucksideNow: false, momentside: f.momentside, momentsideNow: false, shakenside: f.shakenside, shakensideNow: false, pinnedside: f.pinnedside, pinnedsideNow: false, staggerside: f.staggerside, staggersideNow: false, sunderside: f.sunderside, sundersideNow: false, markside: f.markside, marksideNow: false, freshside: f.freshside, freshsideNow: false, starside: f.starside, starsideNow: false, guardside: f.guardside, guardsideNow: false, tauntside: f.tauntside, tauntsideNow: false, carrierside: f.carrierside, carriersideNow: false, rampageside: f.rampageside, rampagesideNow: false, grudgeside: f.grudgeside, grudgesideNow: false, chargeside: f.chargeside, chargesideNow: false, slowside: f.slowside, slowsideNow: false, critside: f.critside, critsideNow: false, bloodside: f.bloodside, bloodsideNow: false, reactedside: f.reactedside, reactedsideNow: false, whiffedside: f.whiffedside, whiffedsideNow: false, shovedside: f.shovedside, shovedsideNow: false, slammedside: f.slammedside, slammedsideNow: false, splashedside: f.splashedside, splashedsideNow: false, rootedside: f.rootedside, rootedsideNow: false, dodgedside: f.dodgedside, dodgedsideNow: false, skirmishside: f.skirmishside, skirmishsideNow: false, hustledside: f.hustledside, hustledsideNow: false, swappedside: f.swappedside, swappedsideNow: false, waitedside: f.waitedside, waitedsideNow: false, counteredside: f.counteredside, counteredsideNow: false, tapside: f.tapside, tapsideNow: false, mendedside: f.mendedside, mendedsideNow: false, fedside: f.fedside, fedsideNow: false, postslipside: f.postslipside, postslipsideNow: false, casterside: f.casterside, castersideNow: false, windedside: f.windedside, windedsideNow: false, quaffedside: f.quaffedside, quaffedsideNow: false, hilltopside: f.hilltopside, hilltopsideNow: false, bambooside: f.bambooside, bamboosideNow: false, bridgeside: f.bridgeside, bridgesideNow: false, shrineside: f.shrineside, shrinesideNow: false, coolingside: f.coolingside, coolingsideNow: false, stancecoolingside: f.stancecoolingside, stancecoolingsideNow: false, wallside: f.wallside, wallsideNow: false, rimside: f.rimside, rimsideNow: false, alcoveside: f.alcoveside, alcovesideNow: false, boxedside: f.boxedside, boxedsideNow: false, retracedside: f.retracedside, retracedsideNow: false, gateside: f.gateside, gatesideNow: false, corpseside: f.corpseside, corpsesideNow: false, graveyardside: f.graveyardside, graveyardsideNow: false, encircledside: f.encircledside, encircledsideNow: false, diagonalside: f.diagonalside, diagonalsideNow: false, stackedside: f.stackedside, stackedsideNow: false, crosslineside: f.crosslineside, crosslinesideNow: false, corridorside: f.corridorside, corridorsideNow: false, xcrossside: f.xcrossside, xcrosssideNow: false, knightedside: f.knightedside, knightedsideNow: false, fileside: f.fileside, filesideNow: false, ringside: f.ringside, ringsideNow: false, fanside: f.fanside, fansideNow: false, camelside: f.camelside, camelsideNow: false, echelonside: f.echelonside, echelonsideNow: false, diagcorridorside: f.diagcorridorside, diagcorridorsideNow: false, diagfileside: f.diagfileside, diagfilesideNow: false, outerringside: f.outerringside, outerringsideNow: false, doubleringside: f.doubleringside, doubleringsideNow: false, executeside: f.executeside, executesideNow: false, watersideside: f.watersideside, watersidesideNow: false, stirredside: f.stirredside, stirredsideNow: false, unsteadyside: f.unsteadyside, unsteadysideNow: false, surroundedside: f.surroundedside, surroundedsideNow: false, wingclipside: f.wingclipside, wingclipsideNow: false, corneredside: f.corneredside, corneredsideNow: false, chainbreakside: f.chainbreakside, chainbreaksideNow: false, shieldbreakside: f.shieldbreakside, shieldbreaksideNow: false, pointblankside: f.pointblankside, pointblanksideNow: false, giantside: f.giantside, giantsideNow: false, clusterside: f.clusterside, clustersideNow: false, spentside: f.spentside, spentsideNow: false, pincerside: f.pincerside, pincersideNow: false, desperationside: f.desperationside, desperationsideNow: false, lastlanternside: f.lastlanternside, lastlanternsideNow: false, comboside: f.comboside, combosideNow: false, crossfireside: f.crossfireside, crossfiresideNow: false, farshotside: f.farshotside, farshotsideNow: false, doublingside: f.doublingside, doublingsideNow: false, watchlineside: f.watchlineside, watchlinesideNow: false, rememberedside: f.rememberedside, rememberedsideNow: false, dreadside: f.dreadside, dreadsideNow: false, backside: f.backside, backsideNow: false, aimlineside: f.aimlineside, aimlinesideNow: false, highside: f.highside, highsideNow: false, bambooshadow: f.bambooshadow, bambooshadowNow: false, momentumshadow: f.momentumshadow, momentumshadowNow: false, fortuneshadow: f.fortuneshadow, fortuneshadowNow: false, tauntshadow: f.tauntshadow, tauntshadowNow: false, chargeshadow: f.chargeshadow, chargeshadowNow: false, shrineshadow: f.shrineshadow, bridgeshadow: f.bridgeshadow, bridgeshadowNow: false, guardshadow: f.guardshadow, guardshadowNow: false, wardshadow: f.wardshadow, wardshadowNow: false, shrineshadowNow: false, fresh: f.fresh, freshNow, willFresh: f.willFresh, rampage: f.rampage, rampageNow, willRampage: f.willRampage, boxed: f.boxed, brokenRanks: f.brokenRanks, alcove: f.alcove, doubleTap: f.doubleTap, doubleTapNow, willDoubleTap: f.willDoubleTap, dodged: f.dodged, dodgedNow: false, willDodged: f.willDodged, countered: f.countered, counteredNow, willCountered: f.willCountered, hustled: f.hustled, skirmished: f.skirmished, postslip: f.postslip, swapped: f.swapped, critter: f.critter, critterNow, willCritter: f.willCritter, caster: f.caster, quaffed: f.quaffed, mended: f.mended, fed: f.fed, willFed: f.willFed, fedNow, reacted: f.reacted, willReacted: f.willReacted, reactedNow, rooted: f.rooted, willRooted: f.willRooted, rootedNow, winded: f.winded, willWinded: f.willWinded, windedNow, waited: f.waited, waitedNow: false, cooling: f.cooling, coolingNow: false, stanceCool: f.stanceCool, stanceCoolNow: false, whiffed: f.whiffed, willWhiffed: f.willWhiffed, whiffedNow: false, retraced: f.retraced, retracedNow: false };
}

// Threat map: every tile a living foe could strike next phase —
// union of (move destinations + current tile) expanded by attack
// range, counted per tile so overlapping ghosts read hotter.
// Pure function of run state; the renderer and tests share it.
export function threatTiles(run) {
  const counts = new Map();
  for (const foe of living(run, 'foe')) {
    const seen = new Set();
    const origins = [[foe.x, foe.y], ...[...moveRange(run, foe).tiles.keys()]
      .map(k => k.split(',').map(Number))];
    for (const [ox, oy] of origins) {
      for (const [tx, ty] of attackTiles(run, foe, ox, oy)) {
        const k = key(tx, ty);
        if (!seen.has(k)) { seen.add(k); counts.set(k, (counts.get(k) || 0) + 1); }
      }
    }
  }
  return counts;
}

// Watchers on overwatch who could snap-shoot a mover
// standing at (x,y) — either side sets the watch, the
// mover's enemies answer. Pure function of run state;
// hero movement, foe movement, AI scoring and tests
// share it.
export function overwatchShooters(run, foe, x = foe.x, y = foe.y) {
  return living(run, foe.side === 'hero' ? 'foe' : 'hero')
    .filter(h => h.overwatch &&
    Math.abs(h.x - x) + Math.abs(h.y - y) >= h.rng[0] &&
    Math.abs(h.x - x) + Math.abs(h.y - y) <= h.rng[1] &&
    losClear(run, h.x, h.y, x, y));
}

// Opportunity strike: a ground unit that ends its move no longer
// beside an enemy it started beside offers that enemy one parting
// blow (-15% hit, no counter, no shove/suppression/mark), once
// per striker per phase. Staying adjacent, swapping places,
// being shoved and flying away never offer it; a purely ranged
// enemy (no melee reach) cannot take it. Pure function of run
// state; hero moves, foe moves, AI pricing and tests share it.
export function opportunityStrikers(run, unit, fromX, fromY, toX = unit.x, toY = unit.y) {
  if (unit.fly) return [];
  if (fromX === toX && fromY === toY) return [];
  return living(run, unit.side === 'hero' ? 'foe' : 'hero').filter(u =>
    !u.oppUsed && u.rng[0] <= 1 &&
    Math.abs(u.x - fromX) + Math.abs(u.y - fromY) === 1 &&
    Math.abs(u.x - toX) + Math.abs(u.y - toY) !== 1);
}

// Reinforcements (👻): stalling has a price. On turn 4
// the second host gathers — purple 👻 tiles telegraph
// exactly where it will arrive — and at the start of
// turn 5 it steps onto the board, wardens to move
// first, so the arrival is a decision (rout the host
// before it lands, camp the arrival tiles to shove the
// spawn aside, or fall back and meet it formed), never
// an ambush. Routing every ghost before turn 5 ends
// the chapter clean: speed is rewarded, not punished.
// Story sends one ghost, Normal two, Hard three, kinds
// and arrival tiles fixed per chapter and scaled like
// the chapter host. An occupied or hero-camped arrival
// tile shifts the ghost to the nearest free passable
// tile that no warden stands beside. Pure plan for the
// telegraph; one spawn gate for resolution and tests.
const REINF = [
  { kinds: ['doll', 'doll'], tiles: [[10, 1], [10, 6], [10, 4]] },
  { kinds: ['doll', 'archer'], tiles: [[10, 0], [10, 7], [10, 4]] },
  { kinds: ['jiangshi', 'moth'], tiles: [[1, 0], [9, 0], [5, 0]] },
];
function reinfCount(run) {
  return run.diff === 'story' ? 1 : run.diff === 'hard' ? 3 : 2;
}
export function reinforcementPlan(run) {
  if (run.reinfSpawned || run.turn !== 4 ||
      !living(run, 'foe').length) return [];
  const spec = REINF[run.chapter];
  return spec.kinds.concat('doll').slice(0, reinfCount(run))
    .map((kind, i) => ({ kind, at: spec.tiles[i] }));
}
export function reinforcementTiles(run) {
  return reinforcementPlan(run).map(p => p.at);
}
function freeSpawnTile(run, at, taken) {
  const cands = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    if (tileAt(run, x, y).cost >= 99) continue;
    if (unitAt(run, x, y) || taken.has(key(x, y))) continue;
    const camped = living(run, 'hero')
      .some(h => Math.abs(h.x - x) + Math.abs(h.y - y) <= 1);
    cands.push([Math.abs(x - at[0]) + Math.abs(y - at[1]) +
      (camped ? 100 : 0), x, y]);
  }
  cands.sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1]);
  return cands.length ? [cands[0][1], cands[0][2]] : null;
}
export function spawnReinforcements(run) {
  if (run.reinfSpawned || run.turn < 5) return [];
  run.reinfSpawned = true; // once per chapter, win or lose
  if (!living(run, 'foe').length) return []; // routed in time
  const diff = difficultyById(run.diff);
  const spec = REINF[run.chapter];
  const taken = new Set();
  const spawned = [];
  spec.kinds.concat('doll').slice(0, reinfCount(run))
    .forEach((kind, i) => {
      const at = freeSpawnTile(run, spec.tiles[i], taken);
      if (!at) return;
      taken.add(key(at[0], at[1]));
      const u = makeUnit(GHOSTS[kind], 'foe', at[0], at[1], kind);
      u.maxhp = Math.max(6,
        Math.round((u.maxhp + run.chapter * 2) * diff.foeHp));
      u.hp = u.maxhp;
      u.atk = Math.max(3, u.atk + diff.foeAtk);
      u.ap = 0; // arrives as the wardens move; acts next phase
      run.foes.push(u);
      spawned.push(u);
    });
  if (spawned.length) run.log.push('👻 Reinforcements! ' +
    spawned.map(u => u.short).join(', ') +
    ' join the host — wardens move first!');
  return spawned;
}

// Rescue carry (🛟): swap trades places, but a warden
// ringed by ghosts is still in the ring. For 1 AP a
// warden shoulders an adjacent ally clean off the
// board — untargetable, stances shed, AP spent — and
// carries her at -1 movement until set down free on
// an adjacent tile, or dropped where the carrier
// falls. Who to lift, how far to haul, and where to
// set her down (shrine? behind the line? still in
// range of the pack?) is a real decision, and the
// carrier is honestly the only target left standing.
export function rescueTargets(run, u) {
  if (!u || !u.alive || u.carriedBy || u.carrying) return [];
  return living(run, u.side).filter(a => a !== u && dist(u, a) === 1);
}
export function carriedAlly(run, u) {
  return run.heroes.concat(run.foes)
    .find(a => a.id === u.carrying) || null;
}
export function doRescue(run, u, ally) {
  if (!u || !ally || !u.alive || !ally.alive) return false;
  if (ally.side !== u.side || ally === u || dist(u, ally) !== 1) return false;
  if (u.carrying || u.carriedBy || ally.carrying || ally.carriedBy) return false;
  ally.ap = 0; ally.charge = 0;
  ally.aiming = false; ally.taunting = false;
  ally.warding = false; ally.guarding = false; ally.overwatch = false;
  ally.carriedBy = u.id; u.carrying = ally.id;
  ally.x = u.x; ally.y = u.y; // on the shoulder: coords
  // follow the carrier, carriedBy keeps her off the board
  u.charge = 0;
  run.log.push('🛟 ' + u.short + ' shoulders ' + ally.short +
    ' (rescue carry: off the board, carrier -1 move).');
  return true;
}
function freeTileNear(run, x, y, adjacentOnly) {
  const cands = [];
  for (let ty = 0; ty < ROWS; ty++) for (let tx = 0; tx < COLS; tx++) {
    if (tileAt(run, tx, ty).cost >= 99 || unitAt(run, tx, ty)) continue;
    const d = Math.abs(tx - x) + Math.abs(ty - y);
    if (adjacentOnly ? d !== 1 : d === 0) continue;
    cands.push([d, ty, tx]);
  }
  cands.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return cands.length ? [cands[0][2], cands[0][1]] : null;
}
export function dropCarried(run, u) {
  const ally = carriedAlly(run, u);
  if (!ally) return null;
  const at = freeTileNear(run, u.x, u.y, true);
  if (!at) return null; // ringed in: nowhere to set her down
  ally.x = at[0]; ally.y = at[1]; ally.ap = 0; ally.carriedBy = 0;
  u.carrying = 0;
  run.log.push('🛟 ' + u.short + ' sets ' + ally.short + ' down.');
  return ally;
}
// A fallen carrier drops her passenger where she fell
// (or the nearest free tile): rescue never deletes a
// warden, and checkEnd/startPhase settle it honestly.
export function releaseCarried(run) {
  const released = [];
  for (const ally of run.heroes.concat(run.foes)) {
    if (!ally.carriedBy) continue;
    const carrier = run.heroes.concat(run.foes)
      .find(a => a.id === ally.carriedBy);
    if (carrier && carrier.alive) continue;
    const cx = carrier ? carrier.x : 0, cy = carrier ? carrier.y : 0;
    const at = (inBoard(cx, cy) && tileAt(run, cx, cy).cost < 99 &&
      !unitAt(run, cx, cy)) ? [cx, cy] : freeTileNear(run, cx, cy, false);
    if (!at) continue;
    ally.x = at[0]; ally.y = at[1]; ally.ap = 0; ally.carriedBy = 0;
    if (carrier) carrier.carrying = 0;
    run.log.push('🛟 ' + ally.short +
      ' is dropped as her carrier falls!');
    released.push(ally);
  }
  return released;
}

export function checkEnd(run) {
  releaseCarried(run); // a dropped passenger still stands
  if (living(run, 'foe').length === 0) return 'victory';
  if (living(run, 'hero').length === 0) return 'defeat';
  return null;
}

// ---- Enemy AI: score every (destination, target) pair, take the best. ----
export function planFoe(run, foe) {
  const heroes = living(run, 'hero');
  if (!heroes.length) return null;
  const range = moveRange(run, foe);
  let best = null;
  const consider = (x, y) => {
    for (const h of heroes) {
      const d = Math.abs(x - h.x) + Math.abs(y - h.y);
      if (d < foe.rng[0] || d > foe.rng[1]) continue;
      if (!losClear(run, x, y, h.x, h.y)) continue; // no shooting through walls
      // momentum priced honestly: charge = tiles truly pathed here
      const ghost = { ...foe, x, y,
        aiming: (x === foe.x && y === foe.y) ? foe.aiming : false, // moving breaks aim
        ap: (x === foe.x && y === foe.y) ? foe.ap : 1,
        charge: (x === foe.x && y === foe.y) ? 0 : pathTo(range, foe, x, y).length };
      const f = forecast(run, ghost, h);
      let score = f.hit / 100 * f.dmg;
      if (f.push) score += f.hit / 100 * f.push.extra +
        (f.push.kind === 'push' ? 1.5 : 0); // shove value, same forecast
      if (f.counter) score -= f.counter.hit / 100 * f.counter.dmg * 0.5;
      // a missed swing invites a riposte: price the miss chance
      // times the uplift over the plain counter it replaces
      if (f.riposte) {
        const plain = f.counter ? f.counter.hit / 100 * f.counter.dmg : 0;
        const uplift = f.riposte.hit / 100 * f.riposte.dmg - plain;
        if (uplift > 0) score -= (100 - f.hit) / 100 * uplift * 0.5;
      }
      // vantage: the warden strikes first, and a lethal first
      // blow cancels this ghost's attack entirely — price both
      if (f.vantage && f.counter) {
        score -= f.counter.hit / 100 * f.dmg * 0.4;
        if (f.counter.dmg >= foe.hp + foe.shield)
          score -= f.counter.hit / 100 * 30;
      }
      // opening blow: the pack's first striker crits +20% —
      // price the expected uplift over the plain blow
      if (f.opening) score += f.hit / 100 * 0.2 *
        Math.max(0, f.critDmg - f.dmg);
      // last lantern: a moved or closing ghost crits
      // +20% — price the expected uplift the same way
      if (f.lastLantern) score += f.hit / 100 * 0.2 *
        Math.max(0, f.critDmg - f.dmg);
      if (f.lethal) score += 40 + f.morale * 3; // break the line's nerve
      // a lethal refresh buys the ghost another action: price it
      if (f.wind && f.lethal) score += f.hit / 100 * 8;
      // overflow: killing with excess splashes the pack beside
      // the warden — price the splash and any neighbour it fells
      if (f.overflow) score += f.hit / 100 *
        (f.overflow.dmg * f.overflow.units.length * 0.9 +
         f.overflow.lethal * 25);
      if (f.suppress) score += f.hit / 100 * 2.5; // pinning fire has value
      // a wounded ghost feeds on the blow: price the mending
      if (f.drain) score += f.hit / 100 * f.drain * 0.9;
      // thorns: a melee blow that leaves the warden standing
      // pricks the ghost back — price it, and fear the prick
      // that would fell the ghost itself
      if (f.thorns) score -= f.hit / 100 * f.thorns * 0.9 +
        (f.thornsLethal ? f.hit / 100 * 25 : 0);
      // grudge: striking its remembered foe already prices
      // through the forecast bonus; leaving a warden standing
      // arms her revenge against this ghost — price that too
      if (f.willGrudge) score -= f.hit / 100 * 2;
      // combo: pressing its locked foe already prices through
      // the forecast bonus; landing here builds the chain
      if (f.willCombo) score += f.hit / 100 * 1.5;
      // severing a chained warden denies her pressed blow
      if (f.willSever) score += f.hit / 100 * 1.5;
      // making a remembering warden forget denies her revenge
      if (f.willForget) score += f.hit / 100 * 1.5;
      // felling a warden before its pack inspires the pack
      if (f.willInspire) score += f.hit / 100 * f.willInspire * 1.5;
      // snuffing an inspired warden denies her burning blow
      if (f.willSnuff) score += f.hit / 100 * 1.5;
      // knocking a carried warden loose puts her back
      // on the board in the pack: price the drop
      if (f.willDrop) score += f.hit / 100 * 1.5;
      // breaking a braced warden's guard opens her to
      // every blow after: price the break
      if (f.willBreakGuard) score += f.hit / 100 * 1.0;
      // breaking a watching warden's watch opens the
      // lane for every ghost after: price the break
      if (f.willBreakWatch) score += f.hit / 100 * 1.0;
      // wingdust steals a tile from the warden's next
      // move: price the dusted lantern
      if (f.willSlow) score += f.hit / 100 * 2.0;
      // a crit opens a bleeding wound: price the two
      // expected ticks through the same forecast
      if (f.willBleed) score += f.hit / 100 * f.crit / 100 * 4 * 0.9;
      // a miss banks +20% hit on this ghost's next
      // main strike: price the banked certainty
      if (f.willFortune) score += (100 - f.hit) / 100 * 1.5;
      // breaking a fortunate warden's bank denies her
      // +20% next swing: price the break
      if (f.willBreakLuck) score += f.hit / 100 * 1.5;
      // breaking a riding warden's momentum denies her
      // +10%/+2 next swing: price the break
      if (f.willBreakMomentum) score += f.hit / 100 * 1.5;
      // driving a warden back paints her shoved prey
      // for the pack's next blows — price the paint
      if (f.willShove) score += f.hit / 100 * 1.5;
      // slamming a warden into stone paints her
      // slammed prey for the pack — price the paint
      if (f.willSlam) score += f.hit / 100 * 1.5;
      // splashing a warden against black water
      // paints her splashed prey for the pack —
      // price the paint
      if (f.willSplash) score += f.hit / 100 * 1.5;
      // a landed blow banks +10%/+2 on this ghost's
      // next main strike: price the momentum
      if (f.willMomentum) score += f.hit / 100 * 1.5;
      // felling a warden bloods this ghost: the wardens
      // will hunt it at +10%/+2 on their phase — price it
      if (f.willBlood) score -= f.hit / 100 * 1.5;
      // critting paints this ghost critter prey: the
      // wardens will hunt it at +10%/+2 on their
      // phase — price the paint by the crit chance
      if (f.willCritter) score -= f.hit / 100 * f.crit / 100 * 1.5;
      // feeding paints this ghost fed prey: the
      // wardens will hunt it at +10%/+2 on their
      // phase — price the meal by the landing chance
      if (f.willFed) score -= f.hit / 100 * 1.5;
      // cutting a warden fresh paints her fresh prey:
      // the pack hunts her at +10%/+2 for the rest of
      // the phase — price the pile-on it opens
      if (f.willFresh) score += f.hit / 100 * 1.5;
      // a second kill paints this ghost rampage
      // prey: the wardens will hunt it at +10%/+2
      // for the rest of the chapter — price the
      // rampage by the landing chance
      if (f.willRampage) score -= f.hit / 100 * 1.5;
      // striking from stillness plants this ghost
      // rooted prey: the wardens will hunt it at
      // +10%/+2 on their phase, hit or miss — price
      // the planting flat, so a step first is cheaper
      if (f.willRooted) score -= 1.5;
      // a second swing paints this ghost double-tap
      // prey: the wardens will hunt it at +10%/+2
      // on their phase, hit or miss — price the
      // rhythm flat, so splitting strikes is cheaper
      if (f.willDoubleTap) score -= 1.5;
      // a miss paints the warden dodged prey: the
      // pack hunts her at +10%/+2 for the rest of
      // the phase — price the paint by the miss
      // chance it rides on
      if (f.willDodged) score += (100 - f.hit) / 100 * 1.5;
      // trading into the answer paints this ghost
      // countered prey: the wardens will hunt it at
      // +10%/+2 on their phase — price the paint by
      // the answer's landing chance, so striking
      // from beyond counter reach is cheaper
      if (f.willCountered) score -=
        Math.max(f.counter ? f.counter.hit : 0,
          f.riposte ? f.riposte.hit : 0) / 100 * 1.5;
      // a lethal refresh paints this ghost winded
      // prey: the wardens will hunt it at +10%/+2
      // on their phase — price the caught breath
      // by the landing chance, under the +8 the
      // extra action itself already earns
      if (f.willWinded) score -= f.hit / 100 * 1.5;
      // cracking a warden's armour sets up the pack's blows
      if (f.willSunder) score += f.hit / 100 * 2;
      if (f.willStagger) score += f.hit / 100 * 5; // breaking poise steals an action
      // pushing a warden past half poise makes her
      // unsteady prey for the pack's next blows
      if (f.willUnsteady) score += f.hit / 100 * 1.5;
      // painting a target sets up the pack's focus fire
      if (f.willMark && living(run, 'foe').length > 1) score += f.hit / 100 * 1.5;
      // a partner beside the destination answers with a dual strike
      if (f.follow) score += f.follow.hit / 100 * f.follow.dmg * 0.9;
      // a faster ghost strikes twice; a faster warden answers twice
      if (f.double && f.double.side === 'atk')
        score += f.double.hit / 100 * f.double.dmg * 0.9;
      if (f.double && f.double.side === 'def')
        score -= f.double.hit / 100 * f.double.dmg * 0.5;
      if (h.taunting) score += 25; // the challenge drags the ghost's eye
      // the ward's half is still damage dealt, but the kill is
      // stolen: price the share, and a share that fells the
      // bodyguard itself is a kill by another name
      if (f.ward) score += f.hit / 100 * f.wardShare * 0.9 +
        (f.wardLethal ? f.hit / 100 * 25 : 0);
      score += (1 - h.hp / h.maxhp) * 8;         // finish the wounded
      if (h.kind === 'monk' || h.kind === 'mage') score += 3; // hunt the fragile
      score -= tileAt(run, x, y).cover * -0.02;   // prefer cover (cover lowers foe hit taken)
      score += tileAt(run, x, y).cover * 0.03;
      // leaving a warden's side offers a parting blow: price it
      for (const w of opportunityStrikers(run, foe, foe.x, foe.y, x, y)) {
        const wf = forecast(run, w, { ...foe, x, y },
          { opportunity: true, noPush: true, noFollow: true });
        score -= wf.hit / 100 * wf.dmg * 0.9 + (wf.lethal ? 30 : 0);
      }
      // ghosts fear walking into a watched lane (standing still is safe)
      for (const w of (x === foe.x && y === foe.y) ? [] : overwatchShooters(run, foe, x, y)) {
        const wf = forecast(run, w, { ...foe, x, y }, { overwatch: true });
        score -= wf.hit / 100 * wf.dmg * 0.9 + (wf.lethal ? 30 : 0);
      }
      if (!best || score > best.score) best = { score, moveTo: [x, y], target: h, range };
    }
  };
  consider(foe.x, foe.y);
  for (const k of range.tiles.keys()) {
    const [x, y] = k.split(',').map(Number);
    consider(x, y);
  }
  if (best) return best;
  // No attack available: advance toward nearest hero, prefer cover.
  let bestMove = null;
  for (const k of range.tiles.keys()) {
    const [x, y] = k.split(',').map(Number);
    const drawn = heroes.filter(h => h.taunting);
    const pool = drawn.length ? drawn : heroes; // advance on the taunter
    const nearest = Math.min(...pool.map(h => Math.abs(x - h.x) + Math.abs(y - h.y)));
    let score = -nearest * 10 + tileAt(run, x, y).cover * 0.05;
    for (const w of overwatchShooters(run, foe, x, y)) {
      const wf = forecast(run, w, { ...foe, x, y }, { overwatch: true });
      score -= wf.hit / 100 * wf.dmg * 0.9 + (wf.lethal ? 30 : 0);
    }
    for (const w of opportunityStrikers(run, foe, foe.x, foe.y, x, y)) {
      const wf = forecast(run, w, { ...foe, x, y },
        { opportunity: true, noPush: true, noFollow: true });
      score -= wf.hit / 100 * wf.dmg * 0.9 + (wf.lethal ? 30 : 0);
    }
    if (!bestMove || score > bestMove.score) bestMove = { score, moveTo: [x, y], target: null, range };
  }
  return bestMove;
}

export function startPhase(run, side) {
  run.phase = side;
  // waited prey: the side that just finished with
  // action unspent and no stance set stands idle
  // through the phase to come — painted here as
  // the other side takes over, never on the
  // opening hero phase when the host has not
  // acted yet; a set stance, a carried passenger
  // and a spent unit (spent prey's own mark)
  // paint nobody
  const otherSide = side === 'hero' ? 'foe' : 'hero';
  if (!(side === 'hero' && run.turn === 1)) {
    for (const u of living(run, otherSide)) {
      if (u.ap > 0 && !u.carriedBy && !u.overwatch &&
          !u.guarding && !u.aiming && !u.taunting &&
          !u.warding && !u.waited) {
        u.waited = true;
        run.log.push('⏳ ' + u.short +
          ' idled with action unspent — waited, hunted +10%/+2 until its next phase.');
      }
    }
  }
  if (!run.opening) run.opening = { hero: true, foe: true };
  run.opening[side] = true; // a fresh opening for this phase
  for (const u of run.heroes.concat(run.foes)) u.oppUsed = false;
  // marks painted by this side fade as its phases pass: set at 2,
  // they cover the rest of that phase, the counters between, and
  // the marking side's whole next phase, then lift
  for (const u of run.heroes.concat(run.foes)) {
    if (u.marked > 0 && u.markedBy === side) {
      u.marked--;
      if (u.marked <= 0) { u.markedBy = null; u.markerId = 0; }
    }
    // cracked armour re-forges on the same clock as marks
    if (u.sundered > 0 && u.sunderBy === side) {
      u.sundered--;
      if (u.sundered <= 0) u.sunderBy = null;
    }
  }
  for (const u of living(run, side)) {
    u.ap = u.staggered > 0 ? 1 : 2; u.acted = false; u.charge = 0; u.windUsed = false; u.blooded = false; u.shoved = false; u.slammed = false; u.splashed = false; u.swapped = false; u.critter = false; u.caster = false; u.quaffed = false; u.mended = false; u.fed = false; u.reacted = false; u.rooted = false; u.winded = false; u.waited = false; u.whiffed = false; u.retraced = false; u.fresh = false; u.struck = false; u.doubleTap = false; u.dodged = false; u.countered = false; u.moved = false; u.hustled = false; u.skirmished = false; u.postslip = false; // staggered: one action only; blood cools, footing returns, the crit lantern lowers, the sigil dims, the flask comes down, the linen dulls and the mouth dries as its side acts
    if (u.staggered > 0) u.staggered--;
    u.overwatch = false; // the watch lapses as its side acts again
    u.guarding = false; // the brace lapses as its side acts again
    if (u.guardCd > 0) u.guardCd--;
    u.taunting = false; // the shout fades as its side acts again
    if (u.tauntCd > 0) u.tauntCd--;
    u.warding = false; // the ward stands down as its side acts again
    if (u.wardCd > 0) u.wardCd--;
    if (u.cd > 0) u.cd--;
    if (u.shaken > 0) u.shaken--;
    if (u.inspired > 0) u.inspired--; // inspiration fades as its side acts
    if (u.suppressed > 0) u.suppressed--;
    if (u.burn > 0 && weatherFor(run).id === 'rain') {
      u.burn = 0; // rain douses the burn before it can bite
      run.log.push('🌧 Rain douses the burn on ' + u.short + '.');
    }
    if (u.burn > 0) { u.hp -= 3; u.burn--; u.flash = 1; if (u.hp <= 0) { u.hp = 0; u.alive = false; shakeAllies(run, u); } }
    // the crit wound ticks at dawn, shield or no shield
    if (u.alive && u.bleed > 0) {
      u.hp -= 2; u.bleed--; u.flash = 1;
      run.log.push('🩸 ' + u.short + ' bleeds for 2.');
      if (u.hp <= 0) { u.hp = 0; u.alive = false; shakeAllies(run, u); }
    }
    if (u.slow > 0) u.slow--;
    const t = tileAt(run, u.x, u.y);
    if (t.heal && u.alive && u.hp < u.maxhp) {
      // a shrine that truly mends paints mended prey:
      // bandage-bright through the foe phase to come
      u.hp = Math.min(u.maxhp, u.hp + t.heal);
      u.mended = true;
      run.log.push('🩹 ' + u.short +
        ' mends at the shrine — hunted +10%/+2 until its next phase.');
    }
  }
  releaseCarried(run); // burn or bleed may fell a carrier at dawn
}
