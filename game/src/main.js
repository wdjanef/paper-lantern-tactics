// Paper Lantern Tactics — input, turn flow, screens.
import { COLS, ROWS, TILE, BOARD_X, BOARD_Y, CHAPTERS, BOONS, DIFFICULTIES, difficultyById } from './data.js';
import {
  newRun, loadChapter, moveRange, pathTo, attackTiles, blockedTiles, canHit, forecast, strike,
  planFoe, startPhase, checkEnd, unitAt, living, tileAt, dist, setSeed, rnd, threatTiles, shakeAllies,
  overwatchShooters, losClear, isBackstab, charging, followUpFor, opportunityStrikers, doubling, vantage, ambushFrom, pincerFor, riposteGate,
  reinforcementPlan, spawnReinforcements,
  rescueTargets, doRescue, dropCarried, carriedAlly,
} from './engine.js';
import {
  W, H, drawBoard, drawTopBar, drawTurnOrder, drawUnitCard, drawForecast,
  drawLog, panel, button, rr, burst, floater, tileCenter, drawBackground, drawLantern,
} from './render.js';
import { ensureAudio, sfx, setMuted, isMuted, startMusic, setMood } from './audio.js';

const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const params = new URLSearchParams(location.search);
if (params.get('seed')) setSeed(parseInt(params.get('seed'), 10) || 1);

let screen = 'title'; // title | battle | boon | victory | defeat | help
let difficulty = difficultyById(
  params.get('diff') || localStorage.getItem('plt-diff') || 'normal').id;
let run = newRun(difficulty);
let ui = { selected: null, hover: null, cursor: [1, 3], moveTiles: null, atkTiles: null, blockedTiles: null, abilityTiles: null, swapTiles: null, path: null, mode: 'idle', showThreat: true, threat: null };
let threatSig = '';
function refreshThreat() {
  if (!ui.showThreat || screen !== 'battle') { ui.threat = null; return; }
  const sig = run.chapter + ':' + run.turn + ':' + run.phase + ':' +
    run.foes.map(f => f.alive ? f.x + ',' + f.y : 'x').join('|') + ':' +
    run.heroes.map(h => h.alive ? h.x + ',' + h.y : 'x').join('|');
  if (sig !== threatSig) { threatSig = sig; ui.threat = threatTiles(run); }
}
let buttons = [];
let animQueue = [], animTimer = 0, busy = false;
let boonChoices = [], message = '', messageUntil = 0;
let hoverUnit = null, forecastPair = null;
// Undo-move stack: only plain moves are reversible. Any committed
// action (attack, ability, draught, overwatch, guard, wait, end turn)
// seals the turn and clears the stack.
let undoStack = [];
function sealUndo() { undoStack = []; }
function undoMove() {
  if (screen !== 'battle' || busy || run.phase !== 'hero') return false;
  const e = undoStack.pop();
  if (!e) return false;
  e.unit.x = e.x; e.unit.y = e.y; e.unit.face = e.face; e.unit.ap = e.ap;
  e.unit.charge = e.charge || 0;
  e.unit.aiming = !!e.aiming; // retracing restores the held aim
  e.unit.warding = !!e.warding; // ...and the ward stance
  e.unit.overwatch = !!e.overwatch; // ...and the watch
  e.unit.moved = !!e.moved; // ...and the first leg
  e.unit.hustled = !!e.hustled; // ...unpainting the dash
  e.unit.skirmished = !!e.skirmished; // ...unpainting the slip
  e.unit.postslip = !!e.postslip; // ...unpainting the post-slip
  run.log.length = e.logLen;
  log(e.unit.short + ' retraces their steps (undo).');
  // retraced prey: the doubled-back lantern trail
  // is read by the pack — hunted at +10%/+2 until
  // her own side acts again
  if (!e.unit.retraced) {
    e.unit.retraced = true;
    log('↩ ' + e.unit.short +
      ' retraced over her own lantern trail — hunted +10%/+2 until her next phase.');
  }
  select(e.unit);
  sfx.select();
  return true;
}

function log(s) { run.log.push(s); }
function say(s) { message = s; messageUntil = performance.now() + 2600; }

function fit() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  cv.style.width = W * s + 'px'; cv.style.height = H * s + 'px';
}
addEventListener('resize', fit); fit();

function startGame(chapter = 0) {
  run = newRun(difficulty);
  loadChapter(run, chapter);
  screen = 'battle';
  sealUndo();
  clearSelection();
  setMood(chapter === 2 ? 'boss' : 'battle');
  say(CHAPTERS[chapter].title);
}

function clearSelection() {
  ui.selected = null; ui.moveTiles = null; ui.atkTiles = null; ui.blockedTiles = null;
  ui.abilityTiles = null; ui.swapTiles = null; ui.path = null; ui.mode = 'idle'; forecastPair = null;
}

function select(u) {
  ui.selected = u; ui.mode = 'idle'; ui.abilityTiles = null; ui.swapTiles = null; forecastPair = null;
  refreshRanges();
  sfx.select();
}
function refreshRanges() {
  const u = ui.selected;
  if (!u || u.ap <= 0) { ui.moveTiles = null; ui.atkTiles = null; ui.blockedTiles = null; return; }
  ui.moveTiles = moveRange(run, u).tiles;
  ui.atkTiles = attackTiles(run, u);
  ui.blockedTiles = blockedTiles(run, u);
}

function spendAp(u) {
  u.ap--;
  if (u.ap <= 0) { log(u.short + ' is spent.'); clearSelection(); }
  else refreshRanges();
}

// Parting blows: enemies the mover started beside but no longer
// stands beside strike once each (-15% hit, no counter). A
// committed reaction seals undo — retreat is a real decision.
function resolveOpportunity(u, fromX, fromY) {
  for (const w of opportunityStrikers(run, u, fromX, fromY)) {
    if (!u.alive || checkEnd(run)) break;
    w.oppUsed = true;
    sealUndo();
    const [wx, wy] = tileCenter(w.x, w.y);
    floater(wx, wy - 58, '🗡 PARTING BLOW', '#ffb37a');
    log(w.short + ' strikes at the retreating ' + u.short +
      ' (opportunity, -15% hit)!');
    doAttack(w, u, { opportunity: true, noPush: true, noCounter: true });
  }
}

function doMove(u, x, y) {
  undoStack.push({ unit: u, x: u.x, y: u.y, face: u.face, ap: u.ap, charge: u.charge || 0, aiming: !!u.aiming, warding: !!u.warding, overwatch: !!u.overwatch, moved: !!u.moved, hustled: !!u.hustled, skirmished: !!u.skirmished, postslip: !!u.postslip, logLen: run.log.length });
  // post-slip prey: moving off a post stance —
  // aim, ward or overwatch — abandons the post and
  // paints the slipper, hunted at +10%/+2 until her
  // own side acts again; undoing the slip unpaints
  // her (Retraced still marks the trail). Guard and
  // taunt are body stances and travel unpainted.
  const abandonsPost = !!(u.aiming || u.warding || u.overwatch);
  if (u.aiming) { u.aiming = false; log('✛ ' + u.short + ' lowers the shot to move — aim lost.'); }
  if (u.warding) { u.warding = false; log('⛨ ' + u.short + ' leaves the ward post to move.'); }
  if (u.overwatch) { u.overwatch = false; log('◎ ' + u.short + ' leaves the watch to move.'); }
  const fromX = u.x, fromY = u.y;
  const range = moveRange(run, u);
  const path = pathTo(range, u, x, y);
  u.charge = path.length; // only a truly pathed move builds momentum
  u.x = x; u.y = y;
  const passenger = carriedAlly(run, u); // she rides along
  if (passenger) { passenger.x = x; passenger.y = y; }
  if (path.length > 1) u.face = path[path.length - 1][0] >= path[0][0] ? 1 : -1;
  sfx.move();
  const t = tileAt(run, x, y);
  log(u.short + ' moves to ' + t.name + '.');
  resolveOpportunity(u, fromX, fromY);
  // reaction fire: ghost watchers snap-shoot the moving
  // warden exactly as warden watchers snap at ghosts;
  // a committed reaction seals undo
  if (u.alive && !checkEnd(run)) {
    for (const w of overwatchShooters(run, u)) {
      if (!u.alive) break;
      w.overwatch = false;
      sealUndo();
      const [wx, wy] = tileCenter(w.x, w.y);
      floater(wx, wy - 58, '◎ SNAP SHOT', '#8fe0ff');
      log(w.short + ' snap-shoots the moving ' + u.short + '!');
      doAttack(w, u, { overwatch: true, noCounter: true });
    }
  }
  // hustled prey: a second move in the same phase
  // paints the dasher — hunted at +10%/+2 until
  // her own side acts again; undoing the leg
  // unpaints her (Retraced still marks the trail)
  if (u.alive && u.moved && !u.hustled) {
    u.hustled = true;
    const [hx, hy] = tileCenter(u.x, u.y);
    floater(hx, hy - 58, '🏃 HUSTLED', '#c8e8ff');
    log('🏃 ' + u.short +
      ' dashes twice — hunted +10%/+2 until her next phase.');
  }
  // skirmish prey: moving after a main strike
  // paints the runner — hunted at +10%/+2 until
  // her own side acts again; undoing the slip
  // unpaints her (Retraced still marks the trail)
  if (u.alive && u.struck && !u.skirmished) {
    u.skirmished = true;
    const [sx, sy] = tileCenter(u.x, u.y);
    floater(sx, sy - 58, '🐇 SKIRMISH', '#d8ffc8');
    log('🐇 ' + u.short +
      ' strikes and slips away — hunted +10%/+2 until her next phase.');
  }
  if (u.alive && abandonsPost && !u.postslip) {
    u.postslip = true;
    const [px, py] = tileCenter(u.x, u.y);
    floater(px, py - 58, '🚪 POST-SLIP', '#ffe0b8');
    log('🚪 ' + u.short +
      ' abandons her post — hunted +10%/+2 until her next phase.');
  }
  u.moved = true;
  if (u.alive) spendAp(u); else { clearSelection(); afterAction(); }
}

function applyEvents(events) {
  for (const e of events) {
    const [cx, cy] = tileCenter(e.unit.x, e.unit.y);
    const color = e.type === 'crit' ? '#ffd76e' : e.type === 'miss' ? '#aab4d8' : e.type === 'die' ? '#f6e3b8' : '#ff9a8a';
    floater(cx, cy - 58, e.text, color);
    if (e.type === 'hit' || e.type === 'crit') { burst(cx, cy - 20, '#ffb37a', e.type === 'crit' ? 26 : 14); sfx[e.type === 'crit' ? 'crit' : 'hit'](); }
    if (e.type === 'miss') sfx.miss();
    if (e.type === 'die') { burst(cx, cy - 20, '#f6e3b8', 34); sfx.die(); }
  }
}

function doAttack(atk, def, opts = {}) {
  if (atk.side === 'hero') sealUndo();
  atk.face = def.x >= atk.x ? 1 : -1;
  sfx[atk.weapon === 'bow' ? 'bow' : 'swing']();
  const back = isBackstab(atk, def);
  const charged = charging(atk, def, opts);
  const amb = ambushFrom(run, atk, opts);
  const pinc = pincerFor(run, atk, def, opts);
  // vantage: a half-dead defender who can reach the attacker
  // counters first — a killing first blow cancels the attack
  const vant = vantage(run, atk, def, opts);
  if (vant) {
    const vc = strike(run, def, atk,
      { noPush: true, counter: true, vantage: true });
    applyEvents(vc.events);
    log('⚔ Vantage! ' + def.short +
      (vc.hit ? ' strikes first!' : ' strikes first, but misses.'));
    if (vc.killed) {
      log(atk.name + ' has fallen!');
      afterAction();
      return;
    }
  }
  const res = strike(run, atk, def, opts);
  applyEvents(res.events);
  log(atk.short + (res.hit
    ? (res.combo ? ' ♨ presses the combo on ' : res.grudge ? ' 👁 settles the grudge on ' : res.aimed ? ' ✛ lands the aimed shot on ' : pinc ? ' 🦀 pincers ' : amb ? ' 🌿 ambushes ' : charged ? ' ⚡ charges into ' : back ? ' 🗡 backstabs ' : ' hits ') + def.short + '.'
    : (res.combo ? ' ♨ breaks the combo against ' : res.grudge ? ' 👁 swings the grudge wide of ' : res.aimed ? ' ✛ looses the aimed shot and misses ' : pinc ? ' 🦀 snaps the pincer shut on air beside ' : amb ? ' 🌿 springs the ambush and misses ' : ' misses ') + def.short + '.'));
  if (res.opening) log('🌅 Opening Blow: first strike of the phase, crit +20%.');
  if (res.lastLantern) log('🌇 Last Lantern: struck on the last AP, crit +20%.');
  if (res.killed) log(def.name + ' is banished!');
  if (res.suppressed && def.alive) log('🎯 ' + def.short +
    ' is suppressed: -15% hit, -1 movement next phase.');
  if (res.staggeredNow && def.alive) log('💫 ' + def.short +
    ' staggered: next phase 1 AP, -20% hit, -1 movement.');
  if (res.markedNow && def.alive) log('✦ ' + def.short +
    ' is marked: ' + (atk.side === 'hero' ? 'wardens' : 'ghosts') +
    ' strike it at +10% hit, +2 damage.');
  if (res.pushed && def.alive) log(def.short + (res.pushed.kind === 'push'
    ? ' is shoved back!' : res.pushed.kind === 'slam'
    ? ' slams into what stands behind it!' : ' splashes in the black water!'));
  // dual strike: the ally beside the striker answers, hit or
  // miss, while the target stands and stays in reach; the
  // partner spends no AP and keeps its own momentum
  const partner = followUpFor(run, atk, def, opts);
  if (partner && def.alive && canHit(run, partner, def)) {
    const keptCharge = partner.charge;
    const pf = strike(run, partner, def, { noPush: true });
    partner.charge = keptCharge;
    applyEvents(pf.events);
    log('⚔⚔ ' + partner.short + (pf.hit
      ? ' follows up on ' + def.short + '!'
      : ' follow-up misses ' + def.short + '.'));
    if (pf.killed) log(def.side === 'foe'
      ? def.name + ' is banished!' : def.name + ' has fallen!');
  }
  // counterattack (counters never shove; a vantage defender
  // already answered before the main blow, never twice). A
  // missed main strike overextends the striker: the answer
  // is a riposte at +15% hit and +2 damage, as forecast.
  if (!vant && atk.alive && def.alive && canHit(run, def, atk) && !opts.noCounter) {
    const rip = !res.hit && riposteGate(run, atk, def, opts);
    const c = strike(run, def, atk,
      { noPush: true, counter: true, riposte: rip });
    applyEvents(c.events);
    log(def.short + (rip
      ? (c.hit ? ' ↩ ripostes!' : ' ↩ riposte misses.')
      : (c.hit ? ' counters!' : ' counter misses.')));
    if (c.killed) log(atk.name + ' has fallen!');
  }
  // doubling: the faster side (4+ SPD) strikes a second time
  // after the counter, if both still stand and reach holds —
  // a shove out of range or a killing counter cancels it
  const dbl = doubling(atk, def, opts);
  if (dbl && atk.alive && def.alive) {
    const s2 = dbl === 'atk' ? atk : def;
    const t2 = dbl === 'atk' ? def : atk;
    if (canHit(run, s2, t2)) {
      const r2 = strike(run, s2, t2, { noPush: true });
      applyEvents(r2.events);
      log('⏩ ' + s2.short + (r2.hit
        ? ' doubles — the second strike lands!'
        : ' doubles, but the second strike misses.'));
      if (r2.killed) log(t2.side === 'foe'
        ? t2.name + ' is banished!' : t2.name + ' has fallen!');
    }
  }
  afterAction();
}

function afterAction() {
  const end = checkEnd(run);
  if (end === 'victory') {
    if (run.chapter >= CHAPTERS.length - 1) { screen = 'victory'; sfx.victory(); setMood('calm'); }
    else {
      boonChoices = BOONS.slice().sort(() => rnd() - 0.5).slice(0, 3);
      screen = 'boon'; sfx.victory();
    }
    clearSelection();
  } else if (end === 'defeat') {
    screen = 'defeat'; sfx.defeat(); setMood('calm'); clearSelection();
  }
}

// Signature Prey: unleashing a signature ability
// leaves the caster sigil-wide — hunted at +10%/+2
// until her own side acts again (see casterFor)
function paintCaster(u) {
  if (!u.alive || u.carriedBy) return;
  u.caster = true;
  log('✦ ' + u.short +
    ' stands sigil-wide — hunted +10%/+2 until your next phase.');
}

// Draught Prey: drinking a healing draught leaves
// the drinker flask-raised — hunted at +10%/+2
// until her own side acts again (see quaffedFor)
function paintQuaffed(u) {
  if (!u.alive || u.carriedBy) return;
  u.quaffed = true;
  log('🧪 ' + u.short +
    ' stands flask-raised — hunted +10%/+2 until your next phase.');
}

// Mended Prey: Mending Verse leaves its target
// bandage-bright — hunted at +10%/+2 until her
// own side acts again (see mendedFor)
function paintMended(u) {
  if (!u.alive || u.carriedBy) return;
  u.mended = true;
  log('🩹 ' + u.short +
    ' stands bandage-bright — hunted +10%/+2 until your next phase.');
}

function useAbility(u, targetTile) {
  sealUndo();
  const ab = u.ability;
  if (!ab || u.cd > 0 || u.ap <= 0) return;
  if (u.kind === 'lantern') {
    u.shield += 8;
    for (const h of living(run, 'hero')) if (h !== u && dist(h, u) === 1) h.shield += 4;
    const [cx, cy] = tileCenter(u.x, u.y);
    floater(cx, cy - 58, 'SHIELD OF DAWN', '#9fd0f0'); burst(cx, cy - 24, '#9fd0f0', 20);
    sfx.shield(); log(u.short + ' raises the Shield of Dawn.');
  } else if (u.kind === 'archer') {
    const def = unitAt(run, targetTile[0], targetTile[1]);
    if (!def || def.side !== 'foe') return;
    u.cd = ab.cd; doAttack(u, def, { pierce: true, bonus: 4, noCounter: true });
    log('Piercing Crane ignores cover!');
    paintCaster(u);
    spendAp(u); return;
  } else if (u.kind === 'mage') {
    const [tx, ty] = targetTile;
    const [cx, cy] = tileCenter(tx, ty);
    burst(cx, cy, '#ff9a4b', 44); sfx.nova();
    floater(cx, cy - 40, 'EMBER NOVA', '#ffb37a');
    for (const foe of living(run, 'foe')) {
      if (Math.abs(foe.x - tx) + Math.abs(foe.y - ty) <= 1) {
        foe.hp -= 8; foe.burn = 2; foe.flash = 1; foe.aiming = false; // nova breaks aim
        const [fx, fy] = tileCenter(foe.x, foe.y);
        floater(fx, fy - 58, '-8 BURN', '#ff9a4b');
        if (foe.hp <= 0) { foe.hp = 0; foe.alive = false; run.kills++; log(foe.name + ' burns away!'); shakeAllies(run, foe); }
      }
    }
    log(u.short + ' unleashes Ember Nova.');
  } else if (u.kind === 'monk') {
    const ally = unitAt(run, targetTile[0], targetTile[1]);
    if (!ally || ally.side !== 'hero') return;
    ally.hp = Math.min(ally.maxhp, ally.hp + 12);
    ally.burn = 0; ally.bleed = 0; ally.slow = 0; ally.shaken = 0; ally.suppressed = 0;
    ally.marked = 0; ally.markedBy = null; ally.markerId = 0;
    ally.poise = 0; ally.staggered = 0;
    ally.sundered = 0; ally.sunderBy = null;
    const [cx, cy] = tileCenter(ally.x, ally.y);
    floater(cx, cy - 58, '+12 HEAL', '#8fe0b0'); burst(cx, cy - 24, '#8fe0b0', 18);
    sfx.heal(); log(u.short + ' mends ' + ally.short + '.');
    paintMended(ally);
  }
  u.cd = ab.cd;
  paintCaster(u);
  spendAp(u);
  afterAction();
}

function abilityTilesFor(u) {
  if (u.kind === 'lantern') return [[u.x, u.y]];
  const out = [];
  const maxR = u.kind === 'monk' ? 3 : u.rng[1];
  const minR = u.kind === 'monk' ? 0 : u.rng[0];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const d = Math.abs(x - u.x) + Math.abs(y - u.y);
    // piercing shot and ember nova still need a line; the verse does not
    if (d >= minR && d <= maxR &&
        (u.kind === 'monk' || losClear(run, u.x, u.y, x, y))) out.push([x, y]);
  }
  return out;
}

function usePotion(u) {
  sealUndo();
  if (run.potions <= 0 || u.ap <= 0 || u.hp >= u.maxhp) return;
  run.potions--;
  u.hp = Math.min(u.maxhp, u.hp + 14);
  const [cx, cy] = tileCenter(u.x, u.y);
  floater(cx, cy - 58, '+14 HEAL', '#8fe0b0'); sfx.heal();
  log(u.short + ' drinks a healing draught.');
  paintQuaffed(u);
  spendAp(u);
}

// Spend 1 AP to watch a lane: the first ghost to end its move in
// range takes a snap shot (-15% hit, no counter). One shot each.
function setOverwatch(u) {
  if (!u || u.ap <= 0 || u.overwatch || run.phase !== 'hero' || busy) return;
  sealUndo();
  u.overwatch = true;
  const [cx, cy] = tileCenter(u.x, u.y);
  floater(cx, cy - 58, '◎ OVERWATCH', '#8fe0ff');
  sfx.select();
  log(u.short + ' watches the lane (overwatch).');
  spendAp(u);
}

// Spend 1 AP to brace: attackers suffer -20% hit and -2 damage,
// and this warden's counterattack gains +10% hit and +2 damage
// until the next warden phase. Ghost AI prices it via forecast().
function setGuard(u) {
  if (!u || u.ap <= 0 || u.guarding || run.phase !== 'hero' || busy) return;
  sealUndo();
  u.guarding = true;
  const [cx, cy] = tileCenter(u.x, u.y);
  floater(cx, cy - 58, '🛡 GUARD', '#ffd76e');
  sfx.select();
  log(u.short + ' braces behind the lantern shield (guard).');
  spendAp(u);
}

// Aim (button or F, 1 AP): hold the shot — the next main
// strike gains +20% hit and +20% crit. Moving, swapping or
// taking a landed hit breaks concentration, so an aiming
// warden begs protection and an aiming ghost begs a spoiling
// blow. Committed action: seals undo like guard.
function setAim(u) {
  if (!u || u.ap <= 0 || u.aiming || run.phase !== 'hero' || busy) return;
  sealUndo();
  u.aiming = true;
  const [cx, cy] = tileCenter(u.x, u.y);
  floater(cx, cy - 58, '✛ AIMING', '#b8ffd8');
  sfx.select();
  log(u.short + ' takes aim (✛ +20% hit, +20% crit on the next strike).');
  spendAp(u);
}

// Taunt (button or R, 1 AP): shout the challenge — enemies
// within 3 tiles striking somebody else suffer -15% hit until
// the next warden phase, and ghost AI is drawn to the taunter.
// The tank eats blows meant for fragile allies. Committed
// action: seals undo like guard and aim.
function setTaunt(u) {
  if (!u || u.ap <= 0 || u.taunting || run.phase !== 'hero' || busy) return;
  sealUndo();
  u.taunting = true;
  const [cx, cy] = tileCenter(u.x, u.y);
  floater(cx, cy - 58, '📣 TAUNT!', '#ff9a6e');
  sfx.select();
  log(u.short + ' shouts the challenge (📣 taunt: foes near strike others at -15%).');
  spendAp(u);
}

// Ward (button or P, 1 AP): stand bodyguard — until the next
// warden phase, main strikes at adjacent allies are split,
// half shouldered by this warden. Moving or swapping breaks
// the stance; reaction strikes slip past it. Committed
// action: seals undo like guard, aim and taunt.
function setWard(u) {
  if (!u || u.ap <= 0 || u.warding || run.phase !== 'hero' || busy) return;
  sealUndo();
  u.warding = true;
  const [cx, cy] = tileCenter(u.x, u.y);
  floater(cx, cy - 58, '⛨ WARD', '#9fd0f0');
  sfx.select();
  log(u.short + ' stands ward (⛨ bodyguard: shoulders half of blows at adjacent allies).');
  spendAp(u);
}

// Swap: trade places with an adjacent living ally for 1 AP.
// Only the initiator pays; the ally keeps its AP (a spent or
// wounded warden can be pulled out of the line). Both lose any
// charge momentum — a swap is repositioning, never a free run-up.
// Committed action: seals undo like guard and overwatch.
function swapTargets(u) {
  if (!u || !u.alive) return [];
  return living(run, 'hero').filter(a => a !== u && dist(u, a) === 1);
}
function toggleSwap(u) {
  if (!u || u.ap <= 0 || run.phase !== 'hero' || busy) return;
  if (ui.mode === 'swap') { ui.mode = 'idle'; ui.swapTiles = null; return; }
  const targets = swapTargets(u);
  if (!targets.length) { say('⇄ No adjacent ally to swap with.'); return; }
  ui.mode = 'swap';
  ui.swapTiles = targets.map(a => [a.x, a.y]);
  say('⇄ Choose an adjacent ally to swap places (1 AP).');
  sfx.select();
}
function doSwap(u, ally) {
  if (!u || !ally || u.ap <= 0 || run.phase !== 'hero' || busy) return false;
  if (!ally.alive || ally.side !== 'hero' || ally === u || dist(u, ally) !== 1) return false;
  sealUndo();
  const ux = u.x, uy = u.y;
  u.x = ally.x; u.y = ally.y; ally.x = ux; ally.y = uy;
  u.face = ally.x >= u.x ? 1 : -1;
  ally.face = u.x >= ally.x ? 1 : -1;
  u.charge = 0; ally.charge = 0;
  u.aiming = false; ally.aiming = false; // a swap breaks both aims
  u.warding = false; ally.warding = false; // ...and both ward posts
  u.swapped = true; ally.swapped = true; // both are swapped prey until their next phase
  ui.mode = 'idle'; ui.swapTiles = null;
  const [cx, cy] = tileCenter(u.x, u.y);
  burst(cx, cy - 20, '#7fe8d8', 18);
  floater(cx, cy - 58, '⇄ SWAP', '#7fe8d8');
  sfx.move();
  log(u.short + ' swaps places with ' + ally.short + ' (swap).');
  spendAp(u);
  return true;
}

// Rescue carry: 1 AP shoulders an adjacent ally off
// the board (untargetable, carrier -1 move); setting
// her down again is free. Committed: seals undo.
function toggleRescue(u) {
  if (!u || run.phase !== 'hero' || busy) return;
  if (u.carrying) {
    sealUndo();
    const ally = dropCarried(run, u);
    if (!ally) { say('🛟 Nowhere adjacent to set her down!'); return; }
    const [cx, cy] = tileCenter(ally.x, ally.y);
    burst(cx, cy - 20, '#ffd76e', 16);
    floater(cx, cy - 58, '🛟 DOWN', '#ffe9c4');
    sfx.move();
    select(u);
    afterAction();
    return;
  }
  if (u.ap <= 0) return;
  if (ui.mode === 'rescue') { ui.mode = 'idle'; ui.rescueTiles = null; return; }
  const targets = rescueTargets(run, u);
  if (!targets.length) { say('🛟 No adjacent ally to carry.'); return; }
  ui.mode = 'rescue';
  ui.rescueTiles = targets.map(a => [a.x, a.y]);
  say('🛟 Choose an adjacent ally to shoulder (1 AP, -1 move).');
  sfx.select();
}
function doRescueUi(u, ally) {
  if (!u || u.ap <= 0 || run.phase !== 'hero' || busy) return false;
  sealUndo();
  if (!doRescue(run, u, ally)) return false;
  ui.mode = 'idle'; ui.rescueTiles = null;
  const [cx, cy] = tileCenter(u.x, u.y);
  burst(cx, cy - 20, '#ffd76e', 20);
  floater(cx, cy - 58, '🛟 RESCUE', '#ffe9c4');
  sfx.move();
  spendAp(u);
  return true;
}

function endHeroPhase() {
  sealUndo();
  clearSelection();
  startPhase(run, 'foe');
  say('☾ Ghost Phase');
  sfx.turn();
  busy = true;
  animQueue = living(run, 'foe').sort((a, b) => b.spd - a.spd).map(foe => () => foeAct(foe));
  animQueue.push(() => {
    if (checkEnd(run)) { afterAction(); busy = false; return; }
    run.turn++;
    startPhase(run, 'hero');
    // the second host gathers on turn 4 and arrives at
    // the start of turn 5, wardens to move first
    const plan = reinforcementPlan(run);
    if (plan.length) {
      log('👻 More ghosts gather beyond the lanterns — ' +
        plan.length + ' arrive next turn on the purple tiles! ' +
        'Rout the host first, or meet them formed.');
      say('👻 Reinforcements arrive next turn!');
    }
    const arrived = spawnReinforcements(run);
    if (arrived.length) {
      for (const u of arrived) {
        const [ax, ay] = tileCenter(u.x, u.y);
        burst(ax, ay - 20, '#c99aff', 22);
        floater(ax, ay - 58, '👻 ARRIVES', '#ecd9ff');
      }
      say('👻 Reinforcements! Wardens move first!');
      sfx.turn();
    } else {
      say('☀ Warden Phase — Turn ' + run.turn);
    }
    sfx.turn();
    busy = false;
    afterAction();
  });
  animTimer = performance.now() + 650;
}

function foeAct(foe) {
  if (!foe.alive || checkEnd(run)) return;
  const plan = planFoe(run, foe);
  if (!plan) return;
  const [mx, my] = plan.moveTo;
  if (mx !== foe.x || my !== foe.y) {
    foe.ap = 1; // moving spends one AP, so a kill can refresh it
    const fromX = foe.x, fromY = foe.y;
    foe.face = mx >= foe.x ? 1 : -1;
    foe.charge = pathTo(plan.range, foe, mx, my).length;
    if (foe.aiming) { foe.aiming = false; log('✛ ' + foe.short + ' lowers its shot to move — aim lost.'); }
    if (foe.warding) { foe.warding = false; log('⛨ ' + foe.short + ' leaves the ward post to move.'); }
    if (foe.guarding) { foe.guarding = false; log('🛡 ' + foe.short + ' drops its guard to move.'); }
    if (foe.overwatch) { foe.overwatch = false; log('◎ ' + foe.short + ' leaves the watch to move.'); }
    foe.x = mx; foe.y = my; sfx.move();
    resolveOpportunity(foe, fromX, fromY);
    if (!foe.alive || checkEnd(run)) { foe.ap = 0; return; }
    // reaction fire: each watcher in range fires once, then stands down
    for (const w of overwatchShooters(run, foe)) {
      if (!foe.alive) break;
      w.overwatch = false;
      const [wx, wy] = tileCenter(w.x, w.y);
      floater(wx, wy - 58, '◎ SNAP SHOT', '#8fe0ff');
      log(w.short + ' snap-shoots the moving ' + foe.short + '!');
      doAttack(w, foe, { overwatch: true, noCounter: true });
    }
    if (!foe.alive || checkEnd(run)) { foe.ap = 0; return; }
  }
  if (!(plan.target && plan.target.alive && canHit(run, foe, plan.target)) &&
      foe.rng[1] >= 2 && !foe.overwatch) {
    // no shot worth loosing: the ranged ghost watches
    // the lane instead — the first warden to end her
    // move in reach takes a snap shot, unless the
    // wardens break its watch first (◎⚔ hunted +10/+2)
    foe.overwatch = true;
    const [ox, oy] = tileCenter(foe.x, foe.y);
    floater(ox, oy - 58, '◎ OVERWATCH', '#8fe0ff');
    log('◎ ' + foe.short + ' watches the lane (overwatch: move in reach and be snap-shot — break its watch first)!');
    foe.ap = 0;
    return;
  }
  if (plan.target && plan.target.alive && canHit(run, foe, plan.target)) {
    // a poor shot is not worth loosing: the ghost takes aim
    // instead and telegraphs next phase's +20% — spoil it by
    // landing a blow, guarding, or leaving the lane
    const pf = forecast(run, foe, plan.target);
    // a heavy ghost beside a wounded packmate stands ward
    // instead of a non-lethal strike: half of every main blow
    // at that ally lands on the brute (cooldown keeps it
    // honest) — fell the bodyguard or strike past the pair
    if ((foe.heavy || foe.boss) && !foe.warding && !(foe.wardCd > 0) &&
        !pf.lethal &&
        living(run, 'foe').some(a => a !== foe && dist(foe, a) === 1 &&
          a.hp <= a.maxhp / 2)) {
      foe.warding = true; foe.wardCd = 2;
      const [wx2, wy2] = tileCenter(foe.x, foe.y);
      floater(wx2, wy2 - 58, '⛨ WARD', '#9fd0f0');
      log('⛨ ' + foe.short + ' stands ward over its wounded pack (bodyguard: shoulders half their blows)!');
      foe.ap = 0;
      return;
    }
    // a heavy ghost ringed by wardens bellows instead of a
    // non-lethal strike: next phase their blows at anyone else
    // waver -15% (cooldown keeps it honest, never every phase)
    if ((foe.heavy || foe.boss) && !foe.taunting && !(foe.tauntCd > 0) &&
        !pf.lethal &&
        living(run, 'hero').filter(h => dist(foe, h) <= 3).length >= 2) {
      foe.taunting = true; foe.tauntCd = 2;
      const [tx2, ty2] = tileCenter(foe.x, foe.y);
      floater(tx2, ty2 - 58, '📣 TAUNT!', '#ff9a6e');
      log('📣 ' + foe.short + ' bellows the challenge (taunt: strike it or waver -15%)!');
      foe.ap = 0;
      return;
    }
    // a wounded heavy ghost braces behind its shield
    // instead of a non-lethal strike: attackers suffer
    // -20% hit and -2 damage, its counter gains +10%/+2
    // (cooldown keeps it honest) — break the guard with
    // a landed main strike, or strike past the brute
    if ((foe.heavy || foe.boss) && !foe.guarding &&
        !(foe.guardCd > 0) && !pf.lethal &&
        foe.hp <= foe.maxhp / 2) {
      foe.guarding = true; foe.guardCd = 2;
      const [gx, gy] = tileCenter(foe.x, foe.y);
      floater(gx, gy - 58, '🛡 GUARD', '#ffd76e');
      log('🛡 ' + foe.short + ' braces behind its shield (guard: -20% hit, -2 damage taken; break it with a landed strike)!');
      foe.ap = 0;
      return;
    }
    if (!foe.aiming && pf.hit <= 65 && !pf.lethal) {
      foe.aiming = true;
      const [fx, fy] = tileCenter(foe.x, foe.y);
      floater(fx, fy - 58, '✛ AIMING', '#b8ffd8');
      log('✛ ' + foe.short + ' takes aim at ' + plan.target.short +
        ' instead of a poor shot (' + pf.hit + '%).');
      foe.ap = 0;
      return;
    }
    doAttack(foe, plan.target);
    // second wind: a ghost that moved, killed and refreshed
    // honestly acts once more — the forecast priced this in
    if (foe.alive && foe.ap > 0 && !checkEnd(run)) {
      const again = planFoe(run, foe);
      if (again && again.target && again.target.alive &&
          canHit(run, foe, again.target) &&
          again.moveTo[0] === foe.x && again.moveTo[1] === foe.y) {
        doAttack(foe, again.target);
      }
    }
  }
  foe.ap = 0;
}

function applyBoon(b) {
  for (const h of run.heroes) {
    if (b.id === 'hp') { h.maxhp += 6; h.hp = Math.min(h.maxhp, h.hp + 6); }
    if (b.id === 'atk') h.atk += 2;
    if (b.id === 'def') h.def += 1;
    if (b.id === 'mov') h.mov += 1;
    if (b.id === 'crit') h.critBonus += 10;
    h.level++;
  }
  if (b.id === 'potion') run.potions += 2;
  loadChapter(run, run.chapter + 1);
  screen = 'battle';
  setMood(run.chapter === 2 ? 'boss' : 'battle');
  say(CHAPTERS[run.chapter].title);
}

// ---------- input ----------
function canvasPos(e) {
  const r = cv.getBoundingClientRect();
  return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height];
}
function tileAtPos(px, py) {
  const x = Math.floor((px - BOARD_X) / TILE), y = Math.floor((py - BOARD_Y) / TILE);
  return (x >= 0 && y >= 0 && x < COLS && y < ROWS) ? [x, y] : null;
}

cv.addEventListener('mousemove', e => {
  const [px, py] = canvasPos(e);
  ui.hover = screen === 'battle' ? tileAtPos(px, py) : null;
  hoverUnit = ui.hover ? unitAt(run, ui.hover[0], ui.hover[1]) : null;
  forecastPair = null;
  if (ui.selected && hoverUnit && hoverUnit.side === 'foe' && canHit(run, ui.selected, hoverUnit) && ui.selected.ap > 0) {
    forecastPair = [ui.selected, hoverUnit, forecast(run, ui.selected, hoverUnit)];
  } else if (ui.selected && hoverUnit && hoverUnit.side === 'foe' && ui.selected.ap > 0 &&
      dist(ui.selected, hoverUnit) >= ui.selected.rng[0] &&
      dist(ui.selected, hoverUnit) <= ui.selected.rng[1] &&
      !losClear(run, ui.selected.x, ui.selected.y, hoverUnit.x, hoverUnit.y)) {
    say('✕ No line of sight — a stone wall blocks the shot.');
  }
  if (ui.selected && ui.hover && ui.moveTiles && ui.moveTiles.has(ui.hover[0] + ',' + ui.hover[1])) {
    ui.path = [[ui.selected.x, ui.selected.y], ...pathTo(moveRange(run, ui.selected), ui.selected, ui.hover[0], ui.hover[1])];
  } else ui.path = null;
});

cv.addEventListener('click', e => {
  ensureAudio(); startMusic();
  const [px, py] = canvasPos(e);
  for (const b of buttons) {
    if (!b.disabled && px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
      handleButton(b.id); return;
    }
  }
  if (screen !== 'battle' || busy || run.phase !== 'hero') return;
  const tile = tileAtPos(px, py);
  if (!tile) return;
  const [tx, ty] = tile;
  ui.cursor = tile;
  const clicked = unitAt(run, tx, ty);
  const sel = ui.selected;
  if (sel && ui.mode === 'ability') {
    if (ui.abilityTiles.some(([x, y]) => x === tx && y === ty)) {
      ui.mode = 'idle'; ui.abilityTiles = null;
      useAbility(sel, tile);
    } else { ui.mode = 'idle'; ui.abilityTiles = null; }
    return;
  }
  if (sel && ui.mode === 'swap') {
    if (clicked && clicked.side === 'hero' && clicked !== sel) doSwap(sel, clicked);
    else { ui.mode = 'idle'; ui.swapTiles = null; }
    return;
  }
  if (sel && ui.mode === 'rescue') {
    if (clicked && clicked.side === 'hero' && clicked !== sel) doRescueUi(sel, clicked);
    else { ui.mode = 'idle'; ui.rescueTiles = null; }
    return;
  }
  if (clicked && clicked.side === 'hero') {
    if (clicked.ap > 0) select(clicked);
    else { ui.selected = clicked; ui.moveTiles = null; ui.atkTiles = null; }
    return;
  }
  if (!sel || sel.ap <= 0) return;
  if (clicked && clicked.side === 'foe' && canHit(run, sel, clicked)) {
    doAttack(sel, clicked);
    if (sel.alive) spendAp(sel);
    return;
  }
  if (ui.moveTiles && ui.moveTiles.has(tx + ',' + ty) && !(tx === sel.x && ty === sel.y)) {
    doMove(sel, tx, ty);
  }
});

function handleButton(id) {
  sfx.click();
  if (id === 'start') startGame(0);
  else if (id && id.startsWith('diff-')) {
    difficulty = difficultyById(id.slice(5)).id;
    localStorage.setItem('plt-diff', difficulty);
    say(difficultyById(difficulty).name + ' — ' + difficultyById(difficulty).desc);
  }
  else if (id === 'help') { screen = 'help'; helpPage = 0; }
  else if (id === 'help-prev') helpPage = Math.max(0, helpPage - 1);
  else if (id === 'help-next') helpPage = Math.min(helpPageCount - 1, helpPage + 1);
  else if (id === 'back') screen = 'title';
  else if (id === 'mute') setMuted(!isMuted());
  else if (id === 'endturn' && !busy && run.phase === 'hero') endHeroPhase();
  else if (id === 'ability' && ui.selected && ui.selected.cd <= 0 && ui.selected.ap > 0) {
    if (ui.selected.kind === 'lantern') useAbility(ui.selected, [ui.selected.x, ui.selected.y]);
    else { ui.mode = 'ability'; ui.abilityTiles = abilityTilesFor(ui.selected); say('Choose a target for ' + ui.selected.ability.name); }
  }
  else if (id === 'potion' && ui.selected) usePotion(ui.selected);
  else if (id === 'wait' && ui.selected) { sealUndo(); log(ui.selected.short + ' waits.'); ui.selected.ap = 0; clearSelection(); }
  else if (id === 'overwatch' && ui.selected) setOverwatch(ui.selected);
  else if (id === 'guard' && ui.selected) setGuard(ui.selected);
  else if (id === 'aim' && ui.selected) setAim(ui.selected);
  else if (id === 'taunt' && ui.selected) setTaunt(ui.selected);
  else if (id === 'ward' && ui.selected) setWard(ui.selected);
  else if (id === 'swap' && ui.selected) toggleSwap(ui.selected);
  else if (id === 'rescue' && ui.selected) toggleRescue(ui.selected);
  else if (id === 'undo') undoMove();
  else if (id && id.startsWith('boon')) applyBoon(boonChoices[parseInt(id.slice(4), 10)]);
  else if (id === 'again') startGame(0);
}

addEventListener('keydown', e => {
  ensureAudio(); startMusic();
  const k = e.key.toLowerCase();
  if (screen === 'title') {
    if (k === 'enter' || k === ' ') { startGame(0); return; }
    const pick = { 1: 'story', 2: 'normal', 3: 'hard' }[k];
    if (pick) { difficulty = pick; localStorage.setItem('plt-diff', pick); sfx.click(); }
    return;
  }
  if (screen === 'help') {
    if (k === 'arrowright' || k === 'pagedown' || k === ' ')
      helpPage = Math.min(helpPageCount - 1, helpPage + 1);
    else if (k === 'arrowleft' || k === 'pageup')
      helpPage = Math.max(0, helpPage - 1);
    else if (k === 'escape' || k === 'backspace') screen = 'title';
    return;
  }
  if (screen !== 'battle' || busy) return;
  const cur = ui.cursor || [0, 0];
  if (k === 'arrowleft' || k === 'a') ui.cursor = [Math.max(0, cur[0] - 1), cur[1]];
  else if (k === 'arrowright' || k === 'd') ui.cursor = [Math.min(COLS - 1, cur[0] + 1), cur[1]];
  else if (k === 'arrowup' || k === 'w') ui.cursor = [cur[0], Math.max(0, cur[1] - 1)];
  else if (k === 'arrowdown' || k === 's') ui.cursor = [cur[0], Math.min(ROWS - 1, cur[1] + 1)];
  else if (k === 'tab') {
    e.preventDefault();
    const ready = living(run, 'hero').filter(h => h.ap > 0);
    if (ready.length) {
      const idx = ready.indexOf(ui.selected);
      select(ready[(idx + 1) % ready.length]);
      ui.cursor = [ui.selected.x, ui.selected.y];
    }
  }
  else if (k === 'enter' || k === ' ') {
    const [tx, ty] = ui.cursor;
    const r = cv.getBoundingClientRect();
    cv.dispatchEvent(new MouseEvent('click', {
      clientX: r.left + (BOARD_X + tx * TILE + TILE / 2) * r.width / W,
      clientY: r.top + (BOARD_Y + ty * TILE + TILE / 2) * r.height / H,
    }));
  }
  else if (k === 'e') { if (run.phase === 'hero') endHeroPhase(); }
  else if (k === 't') { ui.showThreat = !ui.showThreat; threatSig = ''; sfx.click(); }
  else if (k === 'o') { if (ui.selected) setOverwatch(ui.selected); }
  else if (k === 'g') { if (ui.selected) setGuard(ui.selected); }
  else if (k === 'f') { if (ui.selected) setAim(ui.selected); }
  else if (k === 'r') { if (ui.selected) setTaunt(ui.selected); }
  else if (k === 'p') { if (ui.selected) setWard(ui.selected); }
  else if (k === 'x') { if (ui.selected) toggleSwap(ui.selected); }
  else if (k === 'c') { if (ui.selected) toggleRescue(ui.selected); }
  else if (k === 'u' || (k === 'z' && (e.ctrlKey || e.metaKey))) undoMove();
  else if (k === 'escape') clearSelection();
  else if (k === 'm') setMuted(!isMuted());
});

// ---------- screens ----------
function drawTitle(t) {
  drawBackground(ctx, t);
  // big tower
  const cx = W / 2;
  ctx.fillStyle = '#141a38';
  for (let i = 0; i < 5; i++) {
    const wdt = 300 - i * 42, y = 560 - i * 78;
    ctx.beginPath();
    ctx.moveTo(cx - wdt / 2 - 34, y); ctx.quadraticCurveTo(cx, y - 30, cx + wdt / 2 + 34, y);
    ctx.lineTo(cx + wdt / 2, y); ctx.lineTo(cx + wdt / 2, y + 62);
    ctx.lineTo(cx - wdt / 2, y + 62); ctx.lineTo(cx - wdt / 2, y);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(232,179,75,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
    for (let j = -1; j <= 1; j++) drawLantern(ctx, cx + j * wdt / 3.2, y + 34, 1.05, t + i * 90 + j * 40);
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f6e3b8'; ctx.font = 'bold 64px Georgia, serif';
  ctx.shadowColor = 'rgba(255,180,90,0.65)'; ctx.shadowBlur = 26;
  ctx.fillText('Paper Lantern Tactics', cx, 128);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#c8d2f2'; ctx.font = 'italic 21px Georgia, serif';
  ctx.fillText('Wardens of the Ninth Tower — a turn-based tactics tale', cx, 164);
  ctx.font = '16px system-ui'; ctx.fillStyle = '#93a0c8';
  ctx.fillText('Four wardens. Three haunted maps. One dawn to win back.', cx, 196);
  ctx.font = '14px system-ui'; ctx.fillStyle = '#93a0c8';
  ctx.fillText('Difficulty — ' + difficultyById(difficulty).desc, cx, 584);
  buttons = DIFFICULTIES.map((d, i) =>
    button(ctx, cx - 228 + i * 156, 596, 144, 40,
      (difficulty === d.id ? '◆ ' : '') + d.name,
      { id: 'diff-' + d.id, primary: difficulty === d.id, font: 16 }));
  buttons.push(
    button(ctx, cx - 150, 648, 300, 50, 'Begin the Climb', { id: 'start', primary: true, font: 19 }),
    button(ctx, cx - 150, 708, 144, 40, 'How to Play', { id: 'help' }),
    button(ctx, cx + 6, 708, 144, 40, isMuted() ? 'Sound: Off' : 'Sound: On', { id: 'mute' }),
  );
}

let helpPage = 0, helpPageCount = 1, helpEntryCount = 0;
function drawHelp(t) {
  drawBackground(ctx, t);
  panel(ctx, 60, 30, 1160, 740, 'HOW TO PLAY');
  ctx.textAlign = 'left'; ctx.fillStyle = '#dfe6ff'; ctx.font = '13px system-ui';
  const lines = [
    '• Each warden has 2 AP per turn. Moving, attacking,',
    '  abilities and draughts each cost 1 AP.',
    '• Click a warden: blue tiles are movement (terrain',
    '  costs differ), red tiles are attack range.',
    '• Hover a ghost in range to see the forecast: hit %,',
    '  damage, crit, and whether it can counterattack.',
    '• Bamboo groves give 25% cover, hills +10% hit,',
    '  shrines heal 4 at the start of your phase.',
    '• Flanking (an ally beside the ghost) grants',
    '  +15% hit and +2 damage.',
    '• Bond 🤝: an ally beside the striker grants +10%',
    '  hit. Spread to flank, or stand shoulder to shoulder.',
    '• Charge ⚡: move 3+ tiles, then strike in melee for',
    '  +10% hit and +3 damage. Ghosts charge you too.',
    '• Red tiles mark the ghost threat range: everywhere',
    '  a ghost can strike next phase. Press T to toggle.',
    '• Undo (U): take back plain moves, newest first.',
    '  Attacking or acting seals the turn.',
    '• Overwatch (O, 1 AP): snap-shoot the first ghost',
    '  ending its move in range, -15% hit, no counter.',
    '• Guard (G, 1 AP): brace until next phase — attackers',
    '  suffer -20% hit and -2 damage; your counterattack',
    '  gains +10% hit and +2 damage. Ghosts route around it.',
    '• Morale: when a unit falls, allies within 3 tiles are',
    '  💧 shaken (-15% hit) for their next phase. The Keeper',
    '  never shakes; Mending Verse cleanses it. A lethal',
    '  forecast names how many would shake — break the line!',
    '• Zone of control: stepping beside a ghost (amber ⛓',
    '  tiles) ends the move — no slipping past its guard.',
    '  Flying moths ignore it; wardens pin ghosts too.',
    '• Facing: units watch the way they last moved or struck.',
    '  Strike a back (🗡) for +10% hit and +3 damage;',
    '  same-column strikes are side hits, never backstabs.',
    '• Shove: a melee hit drives the target one tile back.',
    '  Blocked: SLAM +3. Black water behind: SPLASH +6.',
    '  Moths fly over it; brutes and the Keeper never budge.',
    '• Suppression 🎯: a ranged hit pins the survivor —',
    '  -15% hit and -1 movement for its next phase,',
    '  counterattack included. The Keeper never ducks;',
    '  Mending Verse cleanses it. Ghosts pin you too.',
    '• Mark ✦: a landed strike paints the target — every',
    '  other ally strikes it at +10% hit and +2 damage',
    '  (counters included) until your next phase ends.',
    '  The marker gains nothing; ghosts paint you too.',
    '• Dual strike ⚔⚔: an ally beside the striker who can',
    '  reach the target follows up free, hit or miss, while',
    '  the target stands. The forecast names the partner.',
    '• Line of sight: stone walls block shots. Grey ✕ tiles',
    '  are in range but shadowed — move for a clear lane.',
    '  Bamboo only gives cover; it never blocks.',
    '• Weapon triangle 🔺: Blade cuts Talisman, Talisman',
    '  wards Bow, Bow outranges Blade. Advantage +10% hit',
    '  and +2 damage; disadvantage the mirror. Pick matchups!',
    '• Opportunity 🗡: ending a move away from an enemy',
    '  you started beside offers it a parting blow',
    '  (-15% hit, no counter), once per phase. Staying',
    '  adjacent, swapping and flying never offer it.',
    '• Doubling ⏩: a unit 4+ SPD faster than its foe strikes',
    '  a second time after the counterattack — attacker or',
    '  defender, whoever is faster. Shoving a foe out of reach',
    '  cancels your follow-up; the forecast names it first.',
    '• Swap ⇄ (X, 1 AP): trade places with an adjacent',
    '  ally. Only you pay; pull a wounded warden out of',
    '  the line or step a striker into range. Both lose',
    '  charge momentum, and swapping seals undo.',
    '• Desperation 🔥: a unit at 30% HP or below strikes',
    '  at +15% hit, +2 damage, +10% crit — counterattacks',
    '  too. Finish wounded ghosts; healing calms your own.',
    '• Stagger 💫: landed strikes build poise (12, Keeper',
    '  24). Break it and the unit staggers: next phase',
    '  1 AP, -20% hit, -1 movement. Counters never build.',
    '• Second wind ☀: spend down to 1 AP, then land the',
    '  killing blow to refund +1 AP, once per phase. Opening',
    '  at full AP earns nothing; counters never refresh.',
    '• Weather: the sky turns each round — Clear, Rain 🌧,',
    '  Fog 🌫, Ember Wind 🌬. Ranged shots suffer rain -15%',
    '  and fog -10%/-25%, ride the wind +10%/+1; rain douses',
    '  burn. Melee never cares. The top bar names the next sky.',
    '• Vantage ⚔: a defender at half HP or below who can',
    '  reach you counters BEFORE your blow — a killing first',
    '  strike cancels your attack. Finish from out of reach!',
    '• Aim ✛ (F, 1 AP): hold the shot — your next strike',
    '  gains +20% hit and +20% crit. Moving or taking a hit',
    '  breaks it. Ghosts aim instead of poor shots: spoil them!',
    '• Taunt 📣 (R, 1 AP): shout the challenge — foes',
    '  within 3 striking somebody else suffer -15% hit,',
    '  and ghosts are drawn to you. Heavy ghosts bellow too:',
    '  strike the taunter itself or waver.',
    '• Ward ⛨ (P, 1 AP): stand bodyguard — main strikes',
    '  at adjacent allies split, half shouldered by you.',
    '  Moving breaks it; reactions slip past. Heavy ghosts',
    '  ward their wounded pack too: fell the bodyguard!',
    '• Crossfire ⌖: a ranged ally covering the target',
    '  from distance (apart from striker and target)',
    '  steadies the strike +10% hit, counters too.',
    '  Spread out: bond, flank, or crossfire!',
    '• Ambush 🌿: striking from a bamboo grove bursts',
    '  from the leaves — +15% hit and +2 damage,',
    '  counterattacks too. Hold the bamboo, or beware',
    '  the ghost lurking in it. Reactions never ambush.',
    '• Pincer 🦀: an ally on the exact opposite tile',
    '  of your melee target clamps it — +10% hit and',
    '  +3 damage beyond flank, counters too. Across',
    '  the prey beats beside it. Reactions never pincer.',
    '• Riposte ↩: a main strike that misses overextends',
    '  you — the defender answers at +15% hit, +2 damage.',
    '  The forecast names it; shoving never saves a miss.',
    '• Overflow 💥: killing with damage to spare splashes',
    '  half the excess onto enemies beside the fallen.',
    '  Finish the weak one inside its pack — reactions',
    '  never overflow, and ghosts splash you the same way.',
    '• Drain 🩸: a landed melee strike feeds the striker',
    '  a third of the HP the target loses. Shield soak and',
    '  overkill never count; ghosts drink from you too.',
    '• Thorns 🌵: a melee strike that leaves the defender',
    '  standing pricks the striker for 3 (shield absorbs).',
    '  Kill clean or shoot from range — ghosts prick too.',
    '• Grudge 👁: a survivor remembers who hurt it — its',
    '  next strike at that foe is +15% hit, +2 damage.',
    '  Finish what you poke; reactions never start feuds.',
    '• Combo ♨: a landed strike locks you onto that foe —',
    '  pressing the same ghost is +10% hit, +2 damage.',
    '  A miss breaks the chain; reactions never chain.',
    '• Sunder 🔨: a landed strike on an armoured foe',
    '  (DEF 2+) cracks its armour: DEF -2 for every blow',
    '  after. Crack the brute first; ghosts crack you too.',
    '• Cornered 🧱: a defender with two sides walled off',
    '  (wall, black water, board edge) takes +10% hit and',
    '  +2 damage. Shove ghosts into corners; mind your own!',
    '• Execute ⚰: a defender at 25% HP+shield or below',
    '  takes +10% hit and +3 damage. Heal, shield, swap out!',
    '• High Ground ⛰: striking downhill from a lantern',
    '  hill is +10% hit, +2 damage, counters too. Take it!',
    '• Surrounded 🌀: two enemies pressed against you',
    '  make your strikes +15% hit, +2 damage. Shove one off!',
    '• Giant-slayer 🐉: brutes and the Keeper are big',
    '  targets — your strikes +10% hit, +3 damage. Fell them!',
    '• Kindle 🪔: a burning foe is a lit target — strikes',
    '  +10% hit, +2 damage. Nova first, then pour in!',
    '• Shrine ⛩: striking from a wayside shrine is blessed',
    '  +10% hit, +2 damage, counters too. Take the shrine!',
    '• Shieldbreaker 🪓: a shielded foe is a cracked shell',
    '  — strikes +10% hit, +2 damage. Time Shield of Dawn!',
    '• Spoil ⊘: an aiming foe holds its breath in the open',
    '  — strikes +10% hit, +2 damage. Hunt the held shot!',
    '• Answer 📣⚔: striking the taunter itself +10%/+2!',
    '• Press 💫⚔: a staggered foe is reeling — strikes',
    '  +10% hit, +2 damage. Break poise, then pour in!',
    '• Pinned Prey 📌: a suppressed foe is pinned down',
    '  — strikes +10% hit, +2 damage. Pin, then hunt!',
    '• Wardbreak ⛨⚔: striking the bodyguard itself',
    '  +10% hit, +2 damage. Fell the protector first!',
    '• Rattled Prey 💧⚔: a shaken foe trembles — strikes',
    '  +10% hit, +2 damage. Fell one, hunt its shaken pack!',
    '• Overextended ⚡⚔: a foe still carrying charge',
    '  momentum is caught mid-stride — strikes +10%/+2!',
    '• Cracked Prey 🔨⚔: sundered foe — strikes +10%/+2!',
    '• Point-Blank 🏹⚔: corner an archer in melee — +10%/+2!',
    '• Chainbreak ⛓⚔: a combo-locked foe is fixated —',
    '  strikes +10%/+2, a landed main strike severs it!',
    '• Grudgefix 👁⚔: a remembering foe is fixated —',
    '  strikes +10%/+2, a landed main strike erases it!',
    '• Inspired 🌟: a main-strike kill inspires allies',
    '  who witnessed it (+10%/+2) — morale cuts both ways!',
    '• Snuff 🌟⚔: an inspired foe burns bright — strikes',
    '  +10%/+2, a landed main strike snuffs its light!',
    '• Bridgehead 🌉: a foe on the Paper Bridge is exposed',
    '  to ranged fire +10%/+2 — cross in one move!',
    '• Blooded Prey 🩸⚔: a foe that just felled one of',
    '  yours is hunted +10%/+2 — and your killers too!',
    '• Unsteady Prey 🫨⚔: a foe past half poise sways —',
    '  strikes +10%/+2. Crack poise, then pour in!',
    '• Farshot 🔭: a shot from distance 3+ is full draw —',
    '  +10%/+2. Step back to the edge of your reach!',
    '• Waterside Prey 🌊⚔: a foe beside black water is',
    '  hunted +10%/+2 — mind the bank, step inland!',
    '• Flush Prey 🎋⚔: a foe hiding in bamboo rustles —',
    '  hunted +10%/+2. The grove shelters, not hides!',
    '• Hilltop Prey ⛰⚔: a foe on a lantern hill is',
    '  silhouetted — hunted +10%/+2. Crest, then step down!',
    '• Wallshadow Prey 🪨⚔: a foe beside a stone wall is',
    '  hunted +10%/+2 — mind the shadow, step out of it!',
    '• Shrine Prey ⛩⚔: a foe on the shrine kneels open —',
    '  hunted +10%/+2. Mend, then step off the shrine!',
    '• Edge Prey ◧⚔: a foe on the board rim is hunted',
    '  +10%/+2 — step one tile inward off the rim!',
    '• Reinforcements 👻: on turn 4 purple tiles warn',
    '  where ghosts arrive on turn 5. Rout fast, or brace!',
    '• Rescue 🛟: 1 AP shoulders an adjacent ally off',
    '  the board (-1 move); set her down free. Key C.',
    '• Carrier Prey 🛟⚔: a foe carrying an ally is',
    '  hunted +10%/+2 — a landed main strike drops her!',
    '• Guardbreak 🛡⚔: a braced foe is hunted +10%/+2 —',
    '  a landed main strike breaks its guard clean off!',
    '• Watchbreak ◎⚔: a watching foe is hunted +10%/+2 —',
    '  a landed main strike breaks its watch. Ghosts watch too!',
    '• Wingdust 🦋: a wick moth strike that leaves you',
    '  standing slows you -1 movement next phase. Fell it first!',
    '• Slowed Prey 🦋⚔: a slowed foe is hunted +10%/+2 —',
    '  dust first, then pour into the dusted before it clears!',
    '• Gate Prey 🚪⚔: a foe in the tower gate is hunted',
    '  +10%/+2 — shove the gatekeeper out of the doorway!',
    '• Wingclip 🪽⚔: a flying foe is hunted +10%/+2 —',
    '  clip the moth before it dusts a second warden!',
    '• Opening Blow 🌅: the first main strike each',
    '  phase crits +20% — lead deep, or forfeit it!',
    '• Crit Bleed 🩸: a main-strike crit that leaves',
    '  the foe standing opens a wound: -2 HP at its',
    '  next two phases, shield or not. Mend staunches!',
    '• Bleeding Prey 🩸⚔: a bleeding foe is hunted',
    '  +10%/+2 — open the wound, then pour in!',
    '• Fortune 🍀: a main strike that misses banks',
    '  +20% hit on your next main strike. Spend it deep!',
    '• Luckbreak 🍀⚔: a fortunate foe is hunted',
    '  +10%/+2, and a landed main strike breaks its luck!',
    '• Momentum 💨: a landed main strike banks +10%/+2',
    '  on your next main strike. Lead sure, spend deep!',
    '• Momentum-break 💨⚔: a riding foe is hunted',
    '  +10%/+2, and a landed main strike breaks it!',
    '• Last Lantern 🌇: a main strike on your last',
    '  AP crits +20% — move first, close deep!',
    '• Stirred Prey 👣⚔: a foe who moved 1-2 tiles',
    '  and has not struck is hunted +10%/+2!',
    '• Spent Prey 🪫⚔: a foe with no AP left is',
    '  hunted +10%/+2 — keep 1 AP, or finish first!',
    '• Shoved Prey 🫸⚔: a foe driven one tile back',
    '  is hunted +10%/+2 — shove first, pour in!',
    '• Slammed Prey 🧱⚔: a foe crashed into stone',
    '  is hunted +10%/+2 — slam first, pour in!',
    '• Splashed Prey 💦⚔: a foe dashed on black water',
    '  is hunted +10%/+2 — splash first, pour in!',
    '• Lone Prey 🐺⚔: a foe with no ally within 2',
    '  tiles is hunted +10%/+2 — keep a friend near!',
    '• Swapped Prey 🔀⚔: both wardens who swapped',
    '  are hunted +10%/+2 until your next phase!',
    '• Critter Prey 🎇⚔: a foe that just crit is',
    '  hunted +10%/+2 — and your critters too!',
    '• Signature Prey ✦⚔: a warden who just cast',
    '  her signature is hunted +10%/+2 — cast safe!',
    '• Draught Prey 🧪⚔: a warden who just drank a',
    '  draught is hunted +10%/+2 — drink behind the line!',
    '• Mended Prey 🩹⚔: a warden just healed by verse',
    '  or shrine is hunted +10%/+2 — mend behind the line!',
    '• Fed Prey 🍖⚔: a striker who just fed by drain',
    '  is hunted +10%/+2 — feed out of the pack\'s reach!',
    '• Reaction Prey 🪤⚔: a striker whose reaction',
    '  blow just landed is hunted +10%/+2 — spring safe!',
    '• Cluster Prey 🍇⚔: a defender with 2+ allies',
    '  beside it is hunted +10%/+2 — spread one tile!',
    '• Rooted Prey 🌳⚔: striking from stillness',
    '  roots you, hunted +10%/+2 — step before you strike!',
    '• Winded Prey ☀⚔: catching a second wind',
    '  leaves you hunted +10%/+2 — spend it stepping out!',
    '• Waited Prey ⏳⚔: ending a phase with AP idle',
    '  and no stance leaves you hunted +10%/+2!',
    '• Cooling Prey 🧊⚔: a signature still cooling',
    '  leaves you hunted +10%/+2 — step out!',
    '• Stance-Cooling Prey 🌀⚔: a lapsed guard/taunt/',
    '  ward still cooling leaves you hunted +10%/+2!',
    '• Whiffed Prey 🎐⚔: a reaction blow that missed',
    '  leaves you hunted +10%/+2 — spring it from safety!',
    '• Retraced Prey ↩⚔: undoing a move leaves your',
    '  lantern trail read — hunted +10%/+2!',
    '• Encircled Prey ⭕⚔: ringed by 3+ foes beside',
    '  you, you are hunted +10%/+2 — break the ring!',
    '• Diagonal Prey ◆⚔: pressed on 2+ corner tiles,',
    '  you are hunted +10%/+2 — break the diagonal!',
    '• Crossline Prey ✚⚔: a foe on your row lane and',
    '  one on your column lane hunt you +10%/+2!',
    '• Corridor Prey ↔⚔: foes holding both ends of',
    '  your lane hunt you +10%/+2 — step off it!',
    '• X-Cross Prey ╳⚔: foes holding both your',
    '  diagonals hunt you +10%/+2 — step off them!',
    '• Knighted Prey ♞⚔: 2+ foes a knight leap',
    '  away hunt you +10%/+2 — break the leap!',
    '• File Prey ≣⚔: foes queued 2 and 3 down',
    '  one lane hunt you +10%/+2 — step off it!',
    '• Diagonal File ⧉⚔: foes queued 2 and 3',
    '  down one slant hunt you +10%/+2 — step off!',
    '• Ring Prey ◎⚔: 3+ foes two tiles out ring',
    '  you, hunted +10%/+2 — break the ring!',
    '• Outer Ring ◉⚔: 3+ foes three tiles out',
    '  ring you, hunted +10%/+2 — break it!',
    '• Double Ring ◍⚔: 2+ foes two out and 2+',
    '  three out ring you +10%/+2 — break one!',
    '• Fan Prey 🪭⚔: 3+ foes within three tiles',
    '  on one side fan you +10%/+2 — break through!',
    '• Diagonal Corridor ⤢⚔: foes capping both',
    '  ends of your slant hunt you +10%/+2 — step off!',
    '• Echelon Prey ⧗⚔: foes stepped in echelon',
    '  down one knight line hunt you +10%/+2 — move!',
    '• Camel Prey 🐫⚔: two foes a camel leap out',
    '  (three-and-one) hunt you +10%/+2 — step off!',
    '• Stacked Prey 🗂⚔: three afflictions at once',
    '  hunt you +10%/+2 more — cleanse or swap out!',
    '• Last-of-Line Prey 🕯⚔: the last one standing',
    '  on a side is hunted +10%/+2 — guard her!',
    '• Dusk Bell Prey 🔔⚔: from turn 7 the bell',
    '  tolls and everyone is hunted +10%/+2!',
    '• Corpse-side Prey 🪦⚔: standing beside a',
    '  grave 🪦 is hunted +10%/+2 — step off!',
    '• Graveyard Prey ⚰⚔: between two graves is',
    '  hunted +10%/+2 more — leave the rows!',
    '• Fresh Wound Prey 💢⚔: a body cut by a main',
    '  strike is hunted +10%/+2 — guard her!',
    '• Rampage Prey 🗡⚔: two kills this chapter is',
    '  hunted +10%/+2 — finish the rampager!',
    '• Boxed Prey 📦⚔: all four sides closed is',
    '  hunted +10%/+2 — open a side for her!',
    '• Broken Ranks ⚑⚔: half the host fallen is',
    '  hunted +10%/+2 — guard the remnant!',
    '• Alcove Prey 🕳⚔: three sides closed is',
    '  hunted +10%/+2 — step out of the pocket!',
    '• Double-Tap Prey ✌⚔: a second main strike',
    '  in one phase is hunted +10%/+2 — split!',
    '• Dodged Prey 🍃⚔: slipping a main strike is',
    '  hunted +10%/+2 — guard the dodger!',
    '• Countered Prey 🪃⚔: eating the counterattack',
    '  is hunted +10%/+2 — guard the trader!',
    '• Hustled Prey 🏃⚔: moving twice in one phase',
    '  is hunted +10%/+2 — guard the dasher!',
    '• Post-slip Prey 🚪⚔: moving off an aim, ward',
    '  or overwatch post paints the slipper — main',
    '  strikes and counters against her land at',
    '  +10% hit and +2 damage until her next phase.',
    '  Guard and taunt travel with the body.',
    '• Pincerside Prey 🗜⚔:',
    '  beside a clamped sister',
    '  is hunted +10% hit, +2 dmg!',
    '• Shrineshadow Prey 🛕⚔:',
    '  beside a sister pressed',
    '  by a foe on the shrine',
    '  is hunted +10% hit, +2 dmg!',
    '• Wardshadow Prey ⛨⚔:',
    '  beside a sister pressed',
    '  by a foe in ward stance',
    '  is hunted +10% hit, +2 dmg!',
    '• Guardshadow Prey 🏰⚔:',
    '  beside a sister pressed',
    '  by a foe in guard stance',
    '  is hunted +10% hit, +2 dmg!',
    '• Bridgeshadow Prey 🌁⚔:',
    '  beside a sister pressed',
    '  by a foe on the bridge',
    '  is hunted +10% hit, +2 dmg!',
    '• Chargeshadow Prey 🐎⚔:',
    '  beside a sister pressed',
    '  by a fully charged foe',
    '  is hunted +10% hit, +2 dmg!',
    '• Tauntshadow Prey 🗣⚔:',
    '  beside a sister pressed',
    '  by a taunting foe is',
    '  hunted +10% hit, +2 dmg!',
    '• Fortuneshadow Prey 🍀⚔:',
    '  beside a sister pressed',
    '  by a fortune-holding foe',
    '  is hunted +10% hit, +2 dmg!',
    '• Momentumshadow Prey 💨⚔:',
    '  beside a sister pressed',
    '  by a momentum-riding foe',
    '  is hunted +10% hit, +2 dmg!',
    '• Bambooshadow Prey 🎋⚔:',
    '  beside a sister shadowed',
    '  by a foe in the bamboo',
    '  is hunted +10% hit, +2 dmg!',
    '• Highside Prey 🏔⚔:',
    '  beside a sister loomed',
    '  over from a hill crest',
    '  is hunted +10% hit, +2 dmg!',
    '• Aimlineside Prey ✛⚔:',
    '  beside a sister held',
    '  in an enemy aim is',
    '  hunted +10% hit, +2 dmg!',
    '• Backside Prey 🗡⚔:',
    '  beside a sister whose',
    '  back is turned to a foe',
    '  is hunted +10% hit, +2 dmg!',
    '• Dreadside Prey 👹⚔:',
    '  beside a sister a giant',
    '  enemy looms over is',
    '  hunted +10% hit, +2 dmg!',
    '• Rememberedside Prey 🪢⚔:',
    '  beside a sister an enemy',
    '  remembers by name is',
    '  hunted +10% hit, +2 dmg!',
    '• Watchlineside Prey 🔦⚔:',
    '  beside a sister an enemy',
    '  snap-shot already covers',
    '  is hunted +10% hit, +2 dmg!',
    '• Doublingside Prey ⏩⚔:',
    '  beside a sister a faster',
    '  foe already reaches is',
    '  hunted +10% hit, +2 dmg!',
    '• Farshotside Prey 🔭⚔:',
    '  beside a sister an enemy',
    '  bow covers at full draw',
    '  is hunted +10% hit, +2 dmg!',
    '• Crossfireside Prey ⌖⚔:',
    '  beside a sister two',
    '  enemy firing lanes cover',
    '  is hunted +10% hit, +2 dmg!',
    '• Comboside Prey ♨⚔:',
    '  beside a sister an enemy',
    '  has combo-locked is',
    '  hunted +10% hit, +2 dmg!',
    '• Lastlanternside Prey 🌆⚔:',
    '  beside a sister on her last',
    '  action point is hunted',
    '  +10% hit, +2 dmg!',
    '• Desperationside Prey 🩹⚔:',
    '  beside a desperate sister',
    '  is hunted +10% hit, +2 dmg!',
    '• Spentside Prey 🪫⚔:',
    '  beside a spent sister',
    '  is hunted +10% hit, +2 dmg!',
    '• Clusterside Prey 🧲⚔:',
    '  beside a clustered sister',
    '  is hunted +10% hit, +2 dmg!',
    '• Giantside Prey 🗿⚔:',
    '  beside a giant sister',
    '  is hunted +10% hit, +2 dmg!',
    '• Pointblankside Prey 🎯⚔:',
    '  beside a bow-sister',
    '  is hunted +10% hit, +2 dmg!',
    '• Shieldbreakside Prey 🛡⚔:',
    '  beside a shielded sister',
    '  is hunted +10% hit, +2 dmg!',
    '• Chainbreakside Prey ⛓⚔:',
    '  beside a combo-locked sister',
    '  is hunted +10% hit, +2 dmg!',
    '• Corneredside Prey 🧱⚔:',
    '  beside a cornered sister',
    '  is hunted +10% hit, +2 dmg!',
    '• Wingclipside Prey 🪽⚔:',
    '  beside a flying sister',
    '  is hunted +10% hit, +2 dmg!',
    '• Surroundedside Prey 🌀⚔:',
    '  beside a twice-pressed sister',
    '  is hunted +10% hit, +2 dmg!',
    '• Unsteadyside Prey 🫨⚔:',
    '  beside a swaying sister',
    '  is hunted +10% hit, +2 dmg!',
    '• Stirredside Prey 👣⚔:',
    '  beside a half-stepped sister',
    '  is hunted +10% hit, +2 dmg!',
    '• Watersideside Prey 🌊⚔:',
    '  beside a sister on the bank',
    '  is hunted +10% hit, +2 dmg!',
    '• Executeside Prey ⚰⚔:',
    '  beside an ally on the execute',
    '  line is hunted +10% hit, +2 dmg!',
    '• Doubleringside Prey ◍⚔:',
    '  beside a double-ringed ally',
    '  is hunted +10% hit, +2 dmg!',
    '• Outerringside Prey ◉⚔:',
    '  beside an outer-ringed ally',
    '  is hunted +10% hit, +2 dmg!',
    '• Diagfileside Prey ⧉⚔:',
    '  beside a slant-pressed ally',
    '  is hunted +10% hit, +2 dmg!',
    '• Diagcorridorside Prey ⤢⚔:',
    '  beside a slant-capped ally',
    '  is hunted +10% hit, +2 dmg!',
    '• Echelonside Prey ⧗⚔: beside',
    '  an echelon-stepped ally is',
    '  hunted +10% hit, +2 damage!',
    '• Camelside Prey 🐫⚔: beside',
    '  a camel-pressed ally is',
    '  hunted +10% hit, +2 damage!',
    '• Fanside Prey 🪭⚔: beside',
    '  a fanned ally is',
    '  hunted +10% hit, +2 damage!',
    '• Ringside Prey ◎⚔: beside',
    '  a ringed ally is',
    '  hunted +10% hit, +2 damage!',
    '• Fileside Prey ≣⚔: beside',
    '  a file-queued ally is',
    '  hunted +10% hit, +2 damage!',
    '• Knightedside Prey ♞⚔: beside',
    '  a knight-pressed ally is',
    '  hunted +10% hit, +2 damage!',
    '• Xcrossside Prey ╳⚔: beside',
    '  an X-caught ally is',
    '  hunted +10% hit, +2 damage!',
    '• Corridorside Prey ↔⚔: beside',
    '  a corridor-caught ally is',
    '  hunted +10% hit, +2 damage!',
    '• Crosslineside Prey ✚⚔: beside',
    '  a crosslined ally is',
    '  hunted +10% hit, +2 damage!',
    '• Stackedside Prey 🗂⚔: beside',
    '  a three-sealed ally is',
    '  hunted +10% hit, +2 damage!',
    '• Diagonalside Prey ◥⚔: beside',
    '  a corner-pressed ally is',
    '  hunted +10% hit, +2 damage!',
    '• Encircledside Prey ⭕⚔: beside',
    '  a ringed ally is hunted',
    '  +10% hit and +2 damage!',
    '• Graveyardside Prey ⚰⚔: beside',
    '  an ally between two graves',
    '  is hunted +10%/+2 more!',
    '• Corpseside Prey 🕯⚔: beside',
    '  a grave-keeping ally is',
    '  hunted +10%/+2 — move off!',
    '• Gateside Prey 🏯⚔: beside',
    '  a gate-holding ally is',
    '  hunted +10%/+2 — yield!',
    '• Retracedside Prey 👣⚔: beside',
    '  a doubled-back ally is',
    '  hunted +10%/+2 — commit!',
    '• Boxedside Prey 📦⚔: beside',
    '  a sealed ally is hunted',
    '  +10%/+2 — open her box!',
    '• Alcoveside Prey 🪺⚔: beside',
    '  a pocketed ally is hunted',
    '  +10%/+2 — escort from afar!',
    '• Rimside Prey 🧭⚔: beside',
    '  a rim-standing ally is hunted',
    '  +10%/+2 — escort inland!',
    '• Wallside Prey 🏰⚔: beside',
    '  a wall-hugging ally is hunted',
    '  +10%/+2 — escort afar!',
    '• Stancecoolingside Prey 🪫⚔:',
    '  beside a stance-cooling ally is',
    '  hunted +10%/+2 — escort afar!',
    '• Coolingside Prey 🧊⚔: standing',
    '  beside a cooling ally is hunted',
    '  +10%/+2 — escort her afar!',
    '• Shrineside Prey ⛩⚔: standing',
    '  beside a shrine-kneeling ally',
    '  is hunted +10%/+2 — escort afar!',
    '• Bridgeside Prey 🌉⚔: standing',
    '  beside a bridge-crossing ally',
    '  is hunted +10%/+2 — escort afar!',
    '• Bambooside Prey 🎋⚔: standing',
    '  beside a grove-hidden ally is',
    '  hunted +10%/+2 — escort afar!',
    '• Hilltopside Prey ⛰⚔: standing',
    '  beside a hill-holding ally is',
    '  hunted +10%/+2 — escort afar!',
    '• Quaffedside Prey 🧪⚔: standing',
    '  beside a quaffed ally is',
    '  hunted +10%/+2 — escort afar!',
    '• Windedside Prey 🌬⚔: standing',
    '  beside a winded ally is',
    '  hunted +10%/+2 — escort afar!',
    '• Casterside Prey 🔮⚔: standing',
    '  beside a just-cast ally is',
    '  hunted +10%/+2 — escort afar!',
    '• Postslipside Prey 🚪⚔: standing',
    '  beside a post-slipped ally is',
    '  hunted +10%/+2 — escort afar!',
    '• Fedside Prey 🍽⚔: standing beside',
    '  a just-fed ally is hunted',
    '  +10%/+2 — escort from afar!',
    '• Mendedside Prey 🩹⚔: standing beside',
    '  a just-mended ally is hunted',
    '  +10%/+2 — escort from afar!',
    '• Tapside Prey 🥁⚔: standing beside',
    '  an ally who struck twice is hunted',
    '  +10%/+2 — escort from afar!',
    '• Counteredside Prey ↩⚔: standing beside',
    '  an ally just countered is hunted',
    '  +10%/+2 — escort from afar!',
    '• Waitedside Prey 💤⚔: standing beside',
    '  an ally who idled last phase is',
    '  hunted +10%/+2 — escort from afar!',
    '• Swappedside Prey 🔀⚔: standing beside',
    '  a just-swapped ally is hunted',
    '  +10%/+2 — escort from afar!',
    '• Hustledside Prey 👟⚔: standing beside',
    '  a double-march ally is hunted',
    '  +10%/+2 — escort from afar!',
    '• Skirmishside Prey 🐰⚔: standing beside',
    '  a hit-and-run ally is hunted',
    '  +10%/+2 — cover from afar!',
    '• Dodgedside Prey 🌀⚔: standing beside',
    '  a slipped ally is hunted',
    '  +10%/+2 — escort from afar!',
    '• Rootedside Prey 🌲⚔: standing beside',
    '  a rooted ally is hunted',
    '  +10%/+2 — escort from afar!',
    '• Splashedside Prey 💦⚔: standing beside',
    '  a just-splashed ally is hunted',
    '  +10%/+2 — escort from afar!',
    '• Slammedside Prey 🧱⚔: standing beside',
    '  a just-slammed ally is hunted',
    '  +10%/+2 — escort from afar!',
    '• Shovedside Prey 🫸⚔: standing beside',
    '  a just-shoved ally is hunted',
    '  +10%/+2 — escort from afar!',
    '• Whiffedside Prey 🍃⚔: standing beside',
    '  an ally whose reaction missed is',
    '  hunted +10%/+2 — escort from afar!',
    '• Reactedside Prey 🪤⚔: standing beside',
    '  an ally who just reacted is hunted',
    '  +10%/+2 — escort from afar!',
    '• Bloodside Prey 🗡⚔: standing beside',
    '  an ally who just killed is hunted',
    '  +10%/+2 — escort from afar!',
    '• Critside Prey 🎇⚔: standing beside',
    '  an ally who just crit is hunted',
    '  +10%/+2 — escort from afar!',
    '• Slowside Prey 🐌⚔: standing beside',
    '  a slowed ally is hunted',
    '  +10%/+2 — escort from afar!',
    '• Chargeside Prey 🏇⚔: standing beside',
    '  a long-charging ally is hunted',
    '  +10%/+2 — escort from afar!',
    '• Grudgeside Prey 🧿⚔: standing beside',
    '  a grudge-holding ally is hunted',
    '  +10%/+2 — screen from afar!',
    '• Rampageside Prey 👹⚔: standing beside',
    '  a rampaging ally (2+ kills) is',
    '  hunted +10%/+2 — escort from afar!',
    '• Carrierside Prey 🎒⚔: standing beside',
    '  a carrying ally (🎒) is hunted',
    '  +10%/+2 — escort from afar!',
    '• Tauntside Prey 📣⚔: standing beside',
    '  a taunting ally (📣) is hunted',
    '  +10%/+2 — leave the shout!',
    '• Guardside Prey 🛡⚔: standing beside',
    '  a guarding ally (🛡) is hunted',
    '  +10%/+2 — leave the brace!',
    '• Starside Prey 🌟⚔: standing beside',
    '  an inspired ally (🌟) is hunted',
    '  +10%/+2 — leave the star-fire!',
    '• Freshside Prey 💢⚔: standing beside',
    '  a freshly wounded ally (💢) is',
    '  hunted +10%/+2 — leave the cut!',
    '• Markside Prey 🏷⚔: standing beside',
    '  a marked ally (🏷) is hunted',
    '  +10%/+2 — leave the paint!',
    '• Sunderside Prey 🔨⚔: standing beside',
    '  a sundered ally (🔨) is hunted',
    '  +10%/+2 — leave the crack!',
    '• Staggerside Prey 💫⚔: standing beside',
    '  a staggered ally (💫) is hunted',
    '  +10%/+2 — leave the sway!',
    '• Pinnedside Prey 🎯⚔: standing beside',
    '  a pinned ally (🎯) is hunted',
    '  +10%/+2 — leave the beaten zone!',
    '• Shakenside Prey 😨⚔: standing beside',
    '  an ally shaken by a death (😨) is',
    '  hunted +10%/+2 — spread off!',
    '• Momentside Prey 💨⚔: standing beside',
    '  an ally riding momentum (💨) is',
    '  hunted +10%/+2 — spread off!',
    '• Luckside Prey 🍀⚔: standing beside an',
    '  ally holding banked fortune (🍀)',
    '  is hunted +10%/+2 — spread off!',
    '• Watchside Prey 👁⚔: standing beside an',
    '  ally holding a post (watch/aim/ward)',
    '  is hunted +10%/+2 — spread off!',
    '• Bleedside Prey 🩸⚔: standing beside a',
    '  bleeding ally is hunted +10%/+2 —',
    '  staunch her or step off!',
    '• Bedside Prey 🛏⚔: standing beside an',
    '  ally at half health or less is hunted',
    '  +10%/+2 — heal her or step off!',
    '• Fireside Prey 🔥⚔: standing beside a',
    '  burning ally is hunted +10%/+2 — step off!',
    '• Skirmish Prey 🐇⚔: striking then moving away',
    '  is hunted +10%/+2 — guard the runner!',
    '• Every warden has a signature ability on cooldown.',
    '• Rout the ghosts on three maps; defeat the Keeper',
    '  of the Ninth Tower to bring back the dawn.',
    '• Keys: WASD/arrows cursor, Enter select, Tab next,',
    '  O watch, G guard, F aim, R taunt, P ward, X swap,',
    '  C carry, E end turn, M mute, U undo, T threat.',
    '• Pick Story, Normal or Hard on the title screen (1/2/3).',
  ];
  // Paged help: the system list outgrew one screen (8px
  // type on 4.95px rows overlapped into mush). Entries
  // pack whole into three wide columns per page at a
  // readable 13px/17px; the page count grows with the
  // list, so new systems never squeeze the type again.
  const entries = [];
  for (const s of lines) {
    if (s.startsWith('•') || !entries.length) entries.push([s]);
    else entries[entries.length - 1].push(s);
  }
  helpEntryCount = entries.length;
  const LH = 17, GAP = 7, TOP = 92, COLH = 584;
  const cols = [[]];
  let used = 0;
  for (const e of entries) {
    const h = e.length * LH + GAP;
    if (used + h > COLH && cols[cols.length - 1].length) {
      cols.push([]); used = 0;
    }
    cols[cols.length - 1].push(e); used += h;
  }
  helpPageCount = Math.ceil(cols.length / 3);
  helpPage = Math.max(0, Math.min(helpPage, helpPageCount - 1));
  ctx.textAlign = 'right'; ctx.fillStyle = '#93a0c8';
  ctx.font = '13px system-ui';
  ctx.fillText('Page ' + (helpPage + 1) + ' / ' + helpPageCount +
    '   ·   ← → to turn', 1192, 52);
  ctx.textAlign = 'left'; ctx.fillStyle = '#dfe6ff';
  ctx.font = '13px system-ui';
  for (let c = 0; c < 3; c++) {
    const col = cols[helpPage * 3 + c];
    if (!col) break;
    let y = TOP;
    for (const e of col) {
      for (const s of e) { ctx.fillText(s, 88 + c * 372, y); y += LH; }
      y += GAP;
    }
  }
  buttons = [
    button(ctx, 340, 692, 150, 40, '← Prev',
      { id: 'help-prev', disabled: helpPage <= 0 }),
    button(ctx, 505, 692, 270, 40, 'Back', { id: 'back', primary: true }),
    button(ctx, 790, 692, 150, 40, 'Next →',
      { id: 'help-next', disabled: helpPage >= helpPageCount - 1 }),
  ];
}

function drawBattle(t) {
  refreshThreat();
  drawBoard(ctx, run, ui, t);
  drawTopBar(ctx, run, t);
  const px = 832, pw = 424;
  drawTurnOrder(ctx, run, px, 84, pw);
  const inspect = forecastPair ? forecastPair[1] : (hoverUnit || ui.selected);
  drawUnitCard(ctx, run, inspect, px, 168, pw);
  buttons = [];
  if (forecastPair) {
    drawForecast(ctx, run, forecastPair[0], forecastPair[1], forecastPair[2], px, 346, pw);
  } else {
    panel(ctx, px, 346, pw, 150, 'OBJECTIVE');
    ctx.textAlign = 'left'; ctx.fillStyle = '#dfe6ff'; ctx.font = '15px system-ui';
    const obj = CHAPTERS[run.chapter].objective;
    const words = obj.split(' '); let line = '', ly = 386;
    for (const w of words) {
      if ((line + w).length > 44) { ctx.fillText(line, px + 14, ly); ly += 22; line = ''; }
      line += w + ' ';
    }
    ctx.fillText(line, px + 14, ly);
    ctx.fillStyle = '#93a0c8'; ctx.font = '13px system-ui';
    ctx.fillText('Tab: next · U: undo move · E: end turn · Esc: cancel', px + 14, 452);
    ctx.fillStyle = ui.showThreat ? '#ff9a8a' : '#93a0c8';
    ctx.fillText(ui.showThreat
      ? '▦ Red tiles: ghost threat range (T to hide)'
      : '▦ Threat range hidden (T to show)', px + 14, 474);
  }
  const sel = ui.selected;
  const canAct = sel && sel.ap > 0 && run.phase === 'hero' && !busy;
  buttons.push(button(ctx, px, 508, 116, 46,
    sel && sel.ability ? '✦ ' + sel.ability.name + (sel.cd > 0 ? ' (' + sel.cd + ')' : '') : '✦ Ability',
    { id: 'ability', disabled: !canAct || !sel.ability || sel.cd > 0, font: 11 }));
  buttons.push(button(ctx, px + 120, 508, 88, 46, 'Draught ×' + run.potions,
    { id: 'potion', disabled: !canAct || run.potions <= 0 || sel.hp >= sel.maxhp, font: 11 }));
  buttons.push(button(ctx, px + 212, 508, 72, 46,
    ui.mode === 'swap' ? '⇄ Pick…' : '⇄ Swap',
    { id: 'swap', disabled: !canAct || !swapTargets(sel).length, font: 11 }));
  buttons.push(button(ctx, px + 288, 508, 68, 46,
    sel && sel.taunting ? '📣 Taunting' : '📣 Taunt',
    { id: 'taunt', disabled: !canAct || sel.taunting, font: 11 }));
  buttons.push(button(ctx, px + 360, 508, 64, 46,
    sel && sel.warding ? '⛨ Warding' : '⛨ Ward',
    { id: 'ward', disabled: !canAct || sel.warding, font: 11 }));
  buttons.push(button(ctx, px, 564, 54, 46, 'Wait', { id: 'wait', disabled: !canAct, font: 12 }));
  buttons.push(button(ctx, px + 58, 564, 78, 46,
    undoStack.length ? '↩ Undo ×' + undoStack.length : '↩ Undo',
    { id: 'undo', disabled: !undoStack.length || busy || run.phase !== 'hero', font: 12 }));
  buttons.push(button(ctx, px + 140, 564, 88, 46,
    sel && sel.overwatch ? '◎ Watching' : '◎ Overwatch',
    { id: 'overwatch', disabled: !canAct || sel.overwatch, font: 11 }));
  buttons.push(button(ctx, px + 232, 564, 70, 46,
    sel && sel.guarding ? '🛡 Guarded' : '🛡 Guard',
    { id: 'guard', disabled: !canAct || sel.guarding, font: 11 }));
  buttons.push(button(ctx, px + 306, 564, 62, 46,
    sel && sel.aiming ? '✛ Aimed' : '✛ Aim',
    { id: 'aim', disabled: !canAct || sel.aiming, font: 12 }));
  buttons.push(button(ctx, px + 372, 564, 52, 46, 'End »',
    { id: 'endturn', disabled: busy || run.phase !== 'hero', hot: true, font: 12 }));
  buttons.push(button(ctx, px, 618, 150, 40,
    sel && sel.carrying
      ? '🛟 Set ' + (carriedAlly(run, sel)?.short || 'ally') + ' down'
      : ui.mode === 'rescue' ? '🛟 Pick…' : '🛟 Rescue (C)',
    { id: 'rescue', font: 11,
      disabled: !sel || busy || run.phase !== 'hero' ||
        (!sel.carrying && (!canAct || !rescueTargets(run, sel).length)) }));
  ctx.fillStyle = '#93a0c8'; ctx.font = '12px system-ui'; ctx.textAlign = 'left';
  ctx.fillText(sel && sel.carrying
    ? 'Carrying: -1 move, passenger untargetable'
    : 'Shoulder an adjacent ally off the board', px + 160, 643);
  drawLog(ctx, run, px, 666, pw, 114);
  // phase banner
  if (performance.now() < messageUntil && message) {
    ctx.fillStyle = 'rgba(10,13,30,0.82)';
    rr(ctx, 190, 330, 460, 64, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(232,179,75,0.7)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#f6e3b8'; ctx.font = 'bold 24px Georgia, serif'; ctx.textAlign = 'center';
    ctx.fillText(message, 420, 371);
  }
}

function drawBoon(t) {
  drawBoard(ctx, run, { ...ui, moveTiles: null, atkTiles: null }, t);
  drawTopBar(ctx, run, t);
  ctx.fillStyle = 'rgba(6,8,20,0.72)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f6e3b8'; ctx.font = 'bold 42px Georgia, serif';
  ctx.fillText('The way is clear!', W / 2, 210);
  ctx.fillStyle = '#c8d2f2'; ctx.font = '18px system-ui';
  ctx.fillText('Choose a boon before the next chapter. Wardens level up.', W / 2, 246);
  buttons = boonChoices.map((b, i) => {
    const x = 240 + i * 280, y = 300;
    panel(ctx, x, y, 250, 210, 'BOON');
    drawLantern(ctx, x + 125, y + 74, 1.7, t + i * 120);
    ctx.fillStyle = '#ffd76e'; ctx.font = 'bold 20px Georgia, serif'; ctx.textAlign = 'center';
    ctx.fillText(b.name, x + 125, y + 128);
    ctx.fillStyle = '#dfe6ff'; ctx.font = '14px system-ui';
    const words = b.desc.split(' '); let line = '', ly = y + 156;
    for (const w of words) {
      if ((line + w).length > 30) { ctx.fillText(line, x + 125, ly); ly += 20; line = ''; }
      line += w + ' ';
    }
    ctx.fillText(line, x + 125, ly);
    return button(ctx, x + 35, y + 232, 180, 46, 'Take it', { id: 'boon' + i, primary: true });
  });
}

function drawEnd(t, won) {
  drawBackground(ctx, t);
  const cx = W / 2;
  drawLantern(ctx, cx, 210, 3.2, t);
  ctx.textAlign = 'center';
  ctx.fillStyle = won ? '#f6e3b8' : '#c8d2f2';
  ctx.font = 'bold 56px Georgia, serif';
  ctx.shadowColor = won ? 'rgba(255,190,90,0.8)' : 'rgba(120,140,220,0.6)';
  ctx.shadowBlur = 24;
  ctx.fillText(won ? '☀ Dawn Returns' : '☾ The Light Fades', cx, 350);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#dfe6ff'; ctx.font = '19px system-ui';
  ctx.fillText(won
    ? 'The Keeper is banished. Paper lanterns rise over the tower.'
    : 'The wardens fall, but the tower remembers their names.', cx, 396);
  ctx.fillStyle = '#93a0c8'; ctx.font = '16px system-ui';
  ctx.fillText('Ghosts banished: ' + run.kills + '   ·   Gold gathered: ' + run.gold +
    '   ·   Chapters cleared: ' + (won ? 3 : run.chapter) +
    '   ·   Difficulty: ' + difficultyById(run.diff).name, cx, 436);
  buttons = [button(ctx, cx - 150, 500, 300, 54, 'Play Again', { id: 'again', primary: true, font: 18 })];
}

// screenshot poses
const shot = params.get('shot');
if (shot === 'battle' || shot === 'forecast' || shot === 'boss' || shot === 'overwatch' || shot === 'undo' || shot === 'zoc' || shot === 'los' || shot === 'backstab' || shot === 'shove' || shot === 'guard' || shot === 'morale' || shot === 'bond' || shot === 'charge' || shot === 'suppress' || shot === 'mark' || shot === 'dual' || shot === 'triangle' || shot === 'swap' || shot === 'opp' || shot === 'double' || shot === 'desperate' || shot === 'wind' || shot === 'stagger' || shot === 'weather' || shot === 'vantage' || shot === 'aim' || shot === 'taunt' || shot === 'ward' || shot === 'cross' || shot === 'ambush' || shot === 'pincer' || shot === 'riposte' || shot === 'overflow' || shot === 'drain' || shot === 'thorns' || shot === 'grudge' || shot === 'combo' || shot === 'sunder' || shot === 'cornered' || shot === 'execute' || shot === 'high' || shot === 'surrounded' || shot === 'giant' || shot === 'kindle' || shot === 'shrine' || shot === 'shieldbreak' || shot === 'spoil' || shot === 'answer' || shot === 'press' || shot === 'pinned' || shot === 'wardbreak' || shot === 'rattled' || shot === 'overext' || shot === 'cracked' || shot === 'pointblank' || shot === 'chainbreak' || shot === 'grudgefix' || shot === 'inspired' || shot === 'snuff' || shot === 'bridge' || shot === 'blooded' || shot === 'unsteady' || shot === 'farshot' || shot === 'waterside' || shot === 'flush' || shot === 'hilltop' || shot === 'wallshadow' || shot === 'shrineprey' || shot === 'edgeprey' || shot === 'reinf' || shot === 'rescue' || shot === 'carrier' || shot === 'guardbreak' || shot === 'watchbreak' || shot === 'wingdust' || shot === 'slowedprey' || shot === 'gateprey' || shot === 'wingclip' || shot === 'opening' || shot === 'bleed' || shot === 'bleedingprey' || shot === 'fortune' || shot === 'luckbreak' || shot === 'momentum' || shot === 'momentumbreak' || shot === 'lastlantern' || shot === 'stirred' || shot === 'spent' || shot === 'shoved' || shot === 'slammed' || shot === 'splashed' || shot === 'lone' || shot === 'swapped' || shot === 'critter' || shot === 'caster' || shot === 'quaffed' || shot === 'mended' || shot === 'fed' || shot === 'reacted' || shot === 'cluster' || shot === 'rooted' || shot === 'winded' || shot === 'waited' || shot === 'cooling' || shot === 'stancecool' || shot === 'whiffed' || shot === 'retraced' || shot === 'encircled' || shot === 'diagonal' || shot === 'crossline' || shot === 'corridor' || shot === 'xcross' || shot === 'knighted' || shot === 'fileprey' || shot === 'diagfile' || shot === 'ring' || shot === 'outerring' || shot === 'doublering' || shot === 'fan' || shot === 'diagcorridor' || shot === 'echelon' || shot === 'camel' || shot === 'stacked' || shot === 'lastline' || shot === 'duskbell' || shot === 'corpse' || shot === 'graveyard' || shot === 'fresh' || shot === 'rampage' || shot === 'boxed' || shot === 'brokenranks' || shot === 'alcove' || shot === 'doubletap' || shot === 'dodged' || shot === 'countered' || shot === 'hustled' || shot === 'skirmish' || shot === 'postslip' || shot === 'fireside' || shot === 'bedside' || shot === 'bleedside' || shot === 'watchside' || shot === 'luckside' || shot === 'momentside' || shot === 'shakenside' || shot === 'pinnedside' || shot === 'staggerside' || shot === 'sunderside' || shot === 'markside' || shot === 'freshside' || shot === 'starside' || shot === 'guardside' || shot === 'tauntside' || shot === 'carrierside' || shot === 'rampageside' || shot === 'grudgeside' || shot === 'chargeside' || shot === 'slowside' || shot === 'critside' || shot === 'bloodside' || shot === 'reactedside' || shot === 'whiffedside' || shot === 'shovedside' || shot === 'slammedside' || shot === 'splashedside' || shot === 'rootedside' || shot === 'dodgedside' || shot === 'skirmishside' || shot === 'hustledside' || shot === 'swappedside' || shot === 'waitedside' || shot === 'counteredside' || shot === 'tapside' || shot === 'mendedside' || shot === 'fedside' || shot === 'postslipside' || shot === 'casterside' || shot === 'windedside' || shot === 'quaffedside' || shot === 'hilltopside' || shot === 'bambooside' || shot === 'bridgeside' || shot === 'shrineside' || shot === 'coolingside' || shot === 'stancecoolingside' || shot === 'wallside' || shot === 'rimside' || shot === 'alcoveside' || shot === 'boxedside' || shot === 'retracedside' || shot === 'gateside' || shot === 'corpseside' || shot === 'graveyardside' || shot === 'encircledside' || shot === 'diagonalside' || shot === 'stackedside' || shot === 'crosslineside' || shot === 'corridorside' || shot === 'xcrossside' || shot === 'knightedside' || shot === 'fileside' || shot === 'ringside' || shot === 'fanside' || shot === 'camelside' || shot === 'echelonside' || shot === 'diagcorridorside' || shot === 'diagfileside' || shot === 'outerringside' || shot === 'doubleringside' || shot === 'executeside' || shot === 'watersideside' || shot === 'stirredside' || shot === 'unsteadyside' || shot === 'surroundedside' || shot === 'wingclipside' || shot === 'corneredside' || shot === 'chainbreakside' || shot === 'shieldbreakside' || shot === 'pointblankside' || shot === 'giantside' || shot === 'clusterside' || shot === 'spentside' || shot === 'pincerside' || shot === 'desperationside' || shot === 'lastlanternside' || shot === 'comboside' || shot === 'crossfireside' || shot === 'farshotside' || shot === 'doublingside' || shot === 'watchlineside' || shot === 'rememberedside' || shot === 'dreadside' || shot === 'backside' || shot === 'aimlineside' || shot === 'highside' || shot === 'tauntshadow' || shot === 'fortuneshadow' || shot === 'momentumshadow' || shot === 'bambooshadow' || shot === 'chargeshadow' || shot === 'shrineshadow' || shot === 'bridgeshadow' || shot === 'guardshadow' || shot === 'wardshadow' || shot === 'cardwrap') {
  startGame((shot === 'boss' || shot === 'gateprey') ? 2
    : (shot === 'los' || shot === 'wallshadow' || shot === 'wallside') ? 1 : 0);
  if (shot === 'los') {
    // archer west of the chapter-II stone walls, ghosts in their
    // shadow: red range is honestly cut, grey ✕ tiles mark the rest
    run.heroes[0].x = 2; run.heroes[0].y = 3;
    run.heroes[1].x = 3; run.heroes[1].y = 1;
    run.heroes[2].x = 2; run.heroes[2].y = 5;
    run.heroes[3].x = 1; run.heroes[3].y = 3;
    run.foes[3].x = 6; run.foes[3].y = 1; // moth behind the wall
    run.foes[0].x = 4; run.foes[0].y = 3; // jiangshi in the shadow
    select(run.heroes[1]);
    log('Grey ✕ tiles: in range, but the stone wall blocks the shot.');
  } else if (shot === 'gateprey') {
    // chapter III: the jiangshi holds the tower gate
    // itself; the knight's forecast names the gate prey
    run.heroes[0].x = 5; run.heroes[0].y = 1;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1;
    run.foes[7].x = 5; run.foes[7].y = 0; // jiangshi in the gate
    run.foes[7].hp = 20; run.foes[7].maxhp = 20;
    run.foes[7].face = -1;
    run.foes[0].x = 5; run.foes[0].y = 5; // Keeper steps back, no crossfire
    select(run.heroes[0]);
    hoverUnit = run.foes[7];
    forecastPair = [run.heroes[0], run.foes[7],
      forecast(run, run.heroes[0], run.foes[7])];
    log('🚪⚔ Gate Prey: +10% hit, +2 damage vs a foe in the tower gate. Shove the gatekeeper out!');
  } else if (shot === 'wingclip') {
    // chapter I: the wick moth drifts beside the knight;
    // the forecast names the wingclip hunt
    run.heroes[0].x = 5; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1;
    run.foes[4].x = 6; run.foes[4].y = 3; // moth
    run.foes[4].hp = 20; run.foes[4].maxhp = 20;
    run.foes[4].face = -1;
    select(run.heroes[0]);
    hoverUnit = run.foes[4];
    forecastPair = [run.heroes[0], run.foes[4],
      forecast(run, run.heroes[0], run.foes[4])];
    log('🪽⚔ Wingclip: +10% hit, +2 damage vs a flying foe. Clip the moth first!');
  } else if (shot === 'opening') {
    // chapter I: dawn unspent — the knight's forecast
    // crit line names the opening blow
    run.heroes[0].x = 5; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1;
    run.foes[0].x = 6; run.foes[0].y = 3; // doll
    run.foes[0].hp = 20; run.foes[0].maxhp = 20;
    run.foes[0].face = -1;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🌅 Opening Blow: first strike of the phase crits +20%. Lead deep!');
  } else if (shot === 'bleedingprey') {
    // chapter I: the doll already bleeds; the
    // knight's forecast names the bleeding prey
    run.heroes[0].x = 5; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1;
    run.foes[0].x = 6; run.foes[0].y = 3; // doll, bleeding
    run.foes[0].hp = 20; run.foes[0].maxhp = 20;
    run.foes[0].bleed = 2; run.foes[0].face = -1;
    run.foes[1].x = 10; run.foes[1].y = 0;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🩸⚔ Bleeding Prey: +10% hit, +2 damage vs a bleeding foe. Open the wound, then pour in!');
  } else if (shot === 'fortune') {
    // chapter I: the knight just whiffed; banked
    // fortune names +20% in his next forecast
    run.heroes[0].x = 5; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1; run.heroes[0].fortune = true;
    run.foes[0].x = 6; run.foes[0].y = 3; // doll
    run.foes[0].hp = 20; run.foes[0].maxhp = 20;
    run.foes[0].face = -1;
    run.foes[1].x = 10; run.foes[1].y = 0;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🍀 Fortune: a missed main strike banks +20% hit on the next. Spend it deep!');
  } else if (shot === 'luckbreak') {
    // chapter I: the doll just whiffed and holds
    // banked fortune; the knight hunts it deeper
    run.heroes[0].x = 5; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1;
    run.foes[0].x = 6; run.foes[0].y = 3; // doll, fortunate
    run.foes[0].hp = 20; run.foes[0].maxhp = 20;
    run.foes[0].fortune = true; run.foes[0].face = -1;
    run.foes[1].x = 10; run.foes[1].y = 0;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🍀⚔ Luckbreak: +10% hit, +2 damage vs a fortunate foe. Break its luck before it cashes!');
  } else if (shot === 'momentumbreak') {
    // chapter I: the doll just landed a blow and
    // rides momentum; the knight hunts it deeper
    run.heroes[0].x = 5; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1;
    run.foes[0].x = 6; run.foes[0].y = 3; // doll, riding
    run.foes[0].hp = 20; run.foes[0].maxhp = 20;
    run.foes[0].momentum = true; run.foes[0].face = -1;
    run.foes[1].x = 10; run.foes[1].y = 0;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('💨⚔ Momentum-break: +10% hit, +2 damage vs a riding foe. Break its momentum before it spends!');
  } else if (shot === 'caster') {
    // chapter I: the widow stands in the doll's
    // reach with Ember Nova ready — casting paints
    // her sigil-wide for the ghosts' phase
    run.opening.hero = false;
    run.heroes[2].x = 3; run.heroes[2].y = 3;
    run.heroes[2].hp = run.heroes[2].maxhp;
    run.heroes[2].face = 1; run.heroes[2].ap = 2;
    run.heroes[2].cd = 0; run.heroes[2].caster = false;
    run.heroes[0].x = 3; run.heroes[0].y = 5;
    run.heroes[3].x = 2; run.heroes[3].y = 5;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 5; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[2]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[2], run.foes[0],
      forecast(run, run.heroes[2], run.foes[0])];
    log('✦ Signature Prey: cast Ember Nova and the widow stands sigil-wide — hunted +10%/+2. Cast from safety!');
  } else if (shot === 'quaffed') {
    // chapter I: the wounded knight stands in the
    // doll's reach with a draught ready — drinking
    // paints her flask-raised for the ghosts' phase
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = 18; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].quaffed = false;
    run.heroes[2].x = 3; run.heroes[2].y = 5;
    run.heroes[3].x = 2; run.heroes[3].y = 5;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 5; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🧪 Draught Prey: drink and the knight stands flask-raised — hunted +10%/+2. Drink behind the line!');
  } else if (shot === 'mended') {
    // chapter I: the wounded knight stands in the
    // doll's reach with the monk's verse ready —
    // mending paints her bandage-bright; the doll
    // dawned on a shrine and is mended prey too
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = 18; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].mended = false;
    run.heroes[3].x = 2; run.heroes[3].y = 5;
    run.heroes[3].hp = run.heroes[3].maxhp;
    run.heroes[3].ap = 2; run.heroes[3].cd = 0;
    run.heroes[3].caster = false;
    run.heroes[2].x = 3; run.heroes[2].y = 5;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, mended
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].mended = true;
    run.foes[1].x = 5; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[3]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🩹 Mended Prey: the doll dawned mended and is hunted +10%/+2 — and mending the knight paints her too. Mend behind the line!');
  } else if (shot === 'fed') {
    // chapter I: the wounded knight stands in the
    // doll's reach — her blow would drink and paint
    // her fed; the doll just fed on a warden and is
    // fed prey already
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = 30; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].fed = false;
    run.heroes[3].x = 3; run.heroes[3].y = 5;
    run.heroes[2].x = 2; run.heroes[2].y = 5;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, fed
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].fed = true;
    run.foes[1].x = 5; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🍖 Fed Prey: the doll just fed and is hunted +10%/+2 — and drinking paints the knight too. Feed out of reach!');
  } else if (shot === 'reacted') {
    // chapter I: the doll just sprang an overwatch
    // snap-shot and stands trap-sprung; the knight
    // hunts it deeper, and her own reaction would
    // paint her too
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].reacted = false;
    run.heroes[3].x = 3; run.heroes[3].y = 5;
    run.heroes[2].x = 2; run.heroes[2].y = 5;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, reacted
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].reacted = true;
    run.foes[1].x = 5; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🪤 Reaction Prey: the doll just sprang a snap-shot and is hunted +10%/+2. Spring your traps out of reach!');
  } else if (shot === 'cluster') {
    // chapter I: the doll bunched shoulder to
    // shoulder with two packmates — the knight's
    // forecast names her cluster prey, lanterns
    // tangled
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[3].x = 3; run.heroes[3].y = 5;
    run.heroes[2].x = 2; run.heroes[2].y = 5;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, bunched
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 5; run.foes[1].y = 3;
    run.foes[2].x = 4; run.foes[2].y = 2;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🍇 Cluster Prey: a foe bunched with 2+ allies beside it is hunted +10%/+2. Spread one tile!');
  } else if (shot === 'rooted') {
    // chapter I: the doll struck from stillness and
    // stands rooted where it struck — the knight's
    // forecast names her rooted prey, and her own
    // still strike would root her too
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].rooted = false;
    run.heroes[3].x = 3; run.heroes[3].y = 5;
    run.heroes[2].x = 2; run.heroes[2].y = 5;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, rooted
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].rooted = true;
    run.foes[1].x = 6; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🌳 Rooted Prey: a foe that struck from stillness is hunted +10%/+2. Step before you strike!');
  } else if (shot === 'winded') {
    // chapter I: the doll spent down, felled a foe
    // and caught its second wind in the open — the
    // knight's forecast names her winded prey
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2; run.heroes[0].winded = false;
    run.heroes[3].x = 3; run.heroes[3].y = 5;
    run.heroes[2].x = 2; run.heroes[2].y = 5;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, winded
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].winded = true;
    run.foes[1].x = 6; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('☀ Winded Prey: a foe that caught its second wind is hunted +10%/+2. Spend the wind stepping out!');
  } else if (shot === 'waited') {
    // chapter I: the doll idled its phase away with
    // action unspent and no stance set — the
    // knight's forecast names her waited prey
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2; run.heroes[0].waited = false;
    run.heroes[3].x = 3; run.heroes[3].y = 5;
    run.heroes[2].x = 2; run.heroes[2].y = 5;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, waited
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].waited = true;
    run.foes[1].x = 6; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⏳ Waited Prey: a foe that idled its phase away is hunted +10%/+2. Spend the action or set a stance!');
  } else if (shot === 'cooling') {
    // chapter I: the doll's signature is still
    // cooling, sigil dim — the knight's forecast
    // names her cooling prey
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2; run.heroes[0].cd = 0;
    run.heroes[3].x = 3; run.heroes[3].y = 5;
    run.heroes[2].x = 2; run.heroes[2].y = 5;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, cooling
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].cd = 2; run.foes[0].caster = false;
    run.foes[1].x = 6; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🧊 Cooling Prey: a foe whose signature is still cooling is hunted +10%/+2. Time the cast, step out while it rekindles!');
  } else if (shot === 'stancecool') {
    // chapter I: the doll's guard has lapsed but
    // its stance cooldown still runs — the
    // knight's forecast names her stance-cooling prey
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2; run.heroes[0].cd = 0;
    run.heroes[0].guardCd = 0; run.heroes[0].tauntCd = 0;
    run.heroes[0].wardCd = 0;
    run.heroes[3].x = 3; run.heroes[3].y = 5;
    run.heroes[2].x = 2; run.heroes[2].y = 5;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, stance-cooling
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].cd = 0; run.foes[0].caster = false;
    run.foes[0].guarding = false; run.foes[0].guardCd = 1;
    run.foes[0].taunting = false; run.foes[0].tauntCd = 0;
    run.foes[0].warding = false; run.foes[0].wardCd = 0;
    run.foes[1].x = 6; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🌀 Stance-Cooling Prey: a foe whose lapsed guard is still cooling is hunted +10%/+2. Time the stance, step out while it rekindles!');
  } else if (shot === 'whiffed') {
    // chapter I: the doll whiffed its parting blow
    // and stands over-swung — the knight's
    // forecast names her whiffed prey
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2; run.heroes[0].whiffed = false;
    run.heroes[0].reacted = false;
    run.heroes[3].x = 3; run.heroes[3].y = 5;
    run.heroes[2].x = 2; run.heroes[2].y = 5;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, whiffed
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].whiffed = true; run.foes[0].reacted = false;
    run.foes[1].x = 6; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🎐 Whiffed Prey: a foe whose reaction blow missed is hunted +10%/+2. Bait the swing, then hunt the over-swing!');
  } else if (shot === 'retraced') {
    // chapter I: the doll retraced its steps and
    // stands on read ground — the knight's
    // forecast names her retraced prey
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2; run.heroes[0].retraced = false;
    run.heroes[3].x = 3; run.heroes[3].y = 5;
    run.heroes[2].x = 2; run.heroes[2].y = 5;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, retraced
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].retraced = true;
    run.foes[1].x = 6; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('↩ Retraced Prey: a foe who undid her move is hunted +10%/+2. Undo from safety, or pay for the look!');
  } else if (shot === 'encircled') {
    // chapter I: the doll ringed on three sides
    // by knight, monk and widow — the knight's
    // forecast names her encircled prey, no side
    // left to slip toward
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2;
    run.heroes[3].x = 4; run.heroes[3].y = 2;
    run.heroes[2].x = 4; run.heroes[2].y = 4;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, ringed
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⭕ Encircled Prey: a foe ringed by 3+ wardens beside it is hunted +10%/+2. Close the third side!');
  } else if (shot === 'diagonal') {
    // chapter I: the doll corner-pressed by monk
    // and widow on her diagonal tiles — neither
    // flanks her, yet the knight's forecast names
    // her diagonal prey all the same
    run.opening.hero = false;
    run.heroes[0].x = 2; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2;
    run.heroes[3].x = 4; run.heroes[3].y = 2;
    run.heroes[2].x = 4; run.heroes[2].y = 4;
    run.heroes[1].x = 0; run.heroes[1].y = 7;
    run.foes[0].x = 3; run.foes[0].y = 3; // doll, corner-pressed
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 5; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('◆ Diagonal Prey: a foe pressed on 2+ corner tiles is hunted +10%/+2. Take both corners!');
  } else if (shot === 'crossline') {
    // chapter I: the doll in the crosshairs —
    // monk keeps her row lane, widow her column
    // lane, and the knight's forecast names her
    // crossline prey
    run.opening.hero = false;
    run.heroes[0].x = 2; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2;
    run.heroes[3].x = 5; run.heroes[3].y = 3;
    run.heroes[2].x = 3; run.heroes[2].y = 5;
    run.heroes[1].x = 1; run.heroes[1].y = 4;
    run.foes[0].x = 3; run.foes[0].y = 3; // doll, crossed
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 4; run.foes[1].y = 4;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('✚ Crossline Prey: a foe with a hunter on its row lane and one on its column lane is hunted +10%/+2. Complete the cross!');
  } else if (shot === 'corridor') {
    // chapter I: the doll caught in the corridor —
    // archer holds the west end of its row, monk
    // the east end, and the knight's forecast
    // names her corridor prey
    run.opening.hero = false;
    run.heroes[0].x = 2; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2;
    run.heroes[1].x = 0; run.heroes[1].y = 3;
    run.heroes[3].x = 5; run.heroes[3].y = 3;
    run.heroes[2].x = 1; run.heroes[2].y = 5;
    run.foes[0].x = 3; run.foes[0].y = 3; // doll, corridor-caught
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 4; run.foes[1].y = 4;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('↔ Corridor Prey: a foe with hunters holding both ends of its lane is hunted +10%/+2. Close the corridor!');
  } else if (shot === 'xcross') {
    // chapter I: the doll caught in the X —
    // archer holds its north-west diagonal, monk
    // its north-east diagonal, and the knight's
    // forecast names her X-cross prey
    run.opening.hero = false;
    run.heroes[0].x = 2; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2;
    run.heroes[1].x = 1; run.heroes[1].y = 1;
    run.heroes[3].x = 5; run.heroes[3].y = 1;
    run.heroes[2].x = 2; run.heroes[2].y = 5;
    run.foes[0].x = 3; run.foes[0].y = 3; // doll, X-caught
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 4; run.foes[1].y = 4;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('╳ X-Cross Prey: a foe with hunters holding both its diagonals is hunted +10%/+2. Complete the X!');
  } else if (shot === 'knighted') {
    // chapter I: the doll pressed by two riders —
    // archer a knight leap north-west, monk a
    // knight leap north-east, and the knight's
    // forecast names her knighted prey
    run.opening.hero = false;
    run.heroes[0].x = 2; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2;
    run.heroes[1].x = 1; run.heroes[1].y = 2;
    run.heroes[3].x = 5; run.heroes[3].y = 2;
    run.heroes[2].x = 2; run.heroes[2].y = 6;
    run.foes[0].x = 3; run.foes[0].y = 3; // doll, knight-pressed
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 4; run.foes[1].y = 4;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('♞ Knighted Prey: a foe pressed by two hunters a knight leap away is hunted +10%/+2. Complete the press!');
  } else if (shot === 'fileprey') {
    // chapter I: the doll with monk and widow
    // queued in file east of her — two and
    // three tiles down her row — and the
    // knight's forecast names her file prey
    run.opening.hero = false;
    run.heroes[0].x = 2; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2;
    run.heroes[3].x = 5; run.heroes[3].y = 3;
    run.heroes[2].x = 6; run.heroes[2].y = 3;
    run.heroes[1].x = 1; run.heroes[1].y = 6;
    run.foes[0].x = 3; run.foes[0].y = 3; // doll, file-pressed
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 4; run.foes[1].y = 4;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('≣ File Prey: a foe with hunters queued two and three down one lane is hunted +10%/+2. Close the file!');
  } else if (shot === 'diagfile') {
    // chapter I: the doll with monk and widow
    // queued in file down her southeast slant
    // — two and three tiles away — and the
    // knight's forecast names her slant prey
    run.opening.hero = false;
    run.heroes[0].x = 2; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2;
    run.heroes[3].x = 5; run.heroes[3].y = 5;
    run.heroes[2].x = 6; run.heroes[2].y = 6;
    run.heroes[1].x = 1; run.heroes[1].y = 6;
    run.foes[0].x = 3; run.foes[0].y = 3; // doll, slant-pressed
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 4; run.foes[1].y = 4;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⧉ Diagonal File: a foe with hunters queued two and three down one slant is hunted +10%/+2. Close the file!');
  } else if (shot === 'ring') {
    // chapter I: monk, widow and archer close
    // the ring two tiles out around the doll
    // and the knight's forecast names her ring
    // prey (her pressed corners stack honestly)
    run.opening.hero = false;
    run.heroes[0].x = 2; run.heroes[0].y = 3;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2;
    run.heroes[3].x = 4; run.heroes[3].y = 4;
    run.heroes[2].x = 4; run.heroes[2].y = 2;
    run.heroes[1].x = 5; run.heroes[1].y = 3;
    run.foes[0].x = 3; run.foes[0].y = 3; // doll, ringed
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('◎ Ring Prey: three hunters two tiles out close the ring, hunted +10%/+2. Break the ring!');
  } else if (shot === 'outerring') {
    // chapter I: archer, widow and monk close
    // the outer ring three tiles out around
    // the doll and the knight's forecast names
    // her outer-ring prey (her crossline stacks
    // honestly where the lanes cross her)
    run.opening.hero = false;
    run.heroes[0].x = 2; run.heroes[0].y = 4;
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 2;
    run.heroes[1].x = 0; run.heroes[1].y = 4;
    run.heroes[2].x = 3; run.heroes[2].y = 1;
    run.heroes[3].x = 5; run.heroes[3].y = 5;
    run.foes[0].x = 3; run.foes[0].y = 4; // doll, outer-ringed
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 5;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('◉ Outer Ring Prey: three hunters three tiles out close the ring, hunted +10%/+2. Break the ring!');
  } else if (shot === 'doublering') {
    // chapter I: the widow stands on the inner
    // ring herself, the monk joins her there,
    // archer and knight close the outer ring,
    // and the widow's forecast names the doll
    // double-ring prey
    run.opening.hero = false;
    run.heroes[2].x = 5; run.heroes[2].y = 4; // widow, inner ring
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].face = 1; run.heroes[2].ap = 2;
    run.heroes[2].charge = 1;
    run.heroes[3].x = 6; run.heroes[3].y = 3; // monk, inner ring
    run.heroes[1].x = 8; run.heroes[1].y = 2; // archer, outer ring
    run.heroes[0].x = 9; run.heroes[0].y = 5; // knight, outer ring
    run.foes[0].x = 7; run.foes[0].y = 4; // doll, double-ringed
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 7; run.foes[1].y = 5;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[2]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[2], run.foes[0],
      forecast(run, run.heroes[2], run.foes[0])];
    log('◍ Double Ring Prey: two hunters on each ring, hunted +10%/+2. Break either ring!');
  } else if (shot === 'fan') {
    // chapter I: all four wardens mass west of
    // the doll inside three tiles, the fan
    // opened toward her, and the knight's
    // forecast names her fan prey
    run.opening.hero = false;
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, in the fan
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[2].x = 5; run.heroes[2].y = 5; // widow, fan wing
    run.heroes[3].x = 5; run.heroes[3].y = 3; // monk, fan wing
    run.heroes[1].x = 4; run.heroes[1].y = 4; // archer, fan tail
    run.foes[0].x = 7; run.foes[0].y = 4; // doll, fanned
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 7; run.foes[1].y = 5;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🪭 Fan Prey: the whole pack massed on one side, hunted +10%/+2. Break through the fan!');
  } else if (shot === 'diagcorridor') {
    // chapter I: the widow caps the doll's
    // northwest slant end and the monk her
    // southeast end, both two diagonal steps
    // out, and the knight's forecast names
    // her diagonal corridor prey
    run.opening.hero = false;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[2].x = 4; run.heroes[2].y = 2; // widow, NW cap
    run.heroes[3].x = 8; run.heroes[3].y = 6; // monk, SE cap
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, capped
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 6;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⤢ Diagonal Corridor: both ends of her slant capped, hunted +10%/+2. Step off the slant!');
  } else if (shot === 'echelon') {
    // chapter I: the widow stands a knight's
    // move southeast of the doll and the monk
    // exactly twice that offset, stepped in
    // echelon down one knight line, and the
    // knight's forecast names her echelon prey
    run.opening.hero = false;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[2].x = 8; run.heroes[2].y = 5; // widow, first step
    run.heroes[3].x = 10; run.heroes[3].y = 6; // monk, second step
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, stepped
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 6;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⧗ Echelon Prey: foes stepped down one knight line, hunted +10%/+2. Step off the stair!');
  } else if (shot === 'camel') {
    // chapter I: the widow stands a camel's
    // leap southeast of the doll and the monk
    // a camel's leap the other way round, and
    // the knight's forecast names her camel prey
    run.opening.hero = false;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[2].x = 9; run.heroes[2].y = 5; // widow, camel leap
    run.heroes[3].x = 7; run.heroes[3].y = 7; // monk, camel leap
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, camel-pressed
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 6;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🐫 Camel Prey: two foes a camel leap out, hunted +10%/+2. Step off the leap!');
  } else if (shot === 'stacked') {
    // chapter I: the doll burns, bleeds and
    // drags a slowed foot — three seals at
    // once — and the knight's forecast names
    // her stacked prey on top of each hunt
    run.opening.hero = false;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 2; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, three seals
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].burn = 2; run.foes[0].bleed = 2;
    run.foes[0].slow = 2;
    run.foes[1].x = 6; run.foes[1].y = 6;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🗂 Stacked Prey: three afflictions at once, hunted +10%/+2 more. Cleanse or swap out!');
  } else if (shot === 'lastline') {
    // chapter I: every other ghost is already
    // routed — the doll stands as the last of
    // her line, and the knight's forecast names
    // the last-of-line hunt on top of her lone
    // one; no ally left to answer for her
    run.opening.hero = false;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 2; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, last of her line
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes.forEach((u, i) => {
      if (i > 0) { u.alive = false; u.hp = 0; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🕯 Last-of-Line Prey: the last ghost standing, hunted +10%/+2. Finish her!');
  } else if (shot === 'duskbell') {
    // chapter I, seventh turn: the tower bell has
    // tolled dusk — every defender still standing
    // is hunted +10%/+2, doll and knight alike;
    // the forecast names the bell on the doll
    run.opening.hero = false;
    run.turn = 7;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 2; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at dusk
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 6; // packmate, not lone
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🔔 Dusk Bell Prey: the seventh bell tolled, every defender hunted +10%/+2. Finish it!');
  } else if (shot === 'corpse') {
    // chapter I: a fallen ghost lies marked 🪦
    // beside the doll — grave-side prey, hunted
    // +10%/+2; the forecast names the grave
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, grave-side
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 6; // packmate, not lone
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    run.foes[2].x = 6; run.foes[2].y = 3; // fallen, marked
    run.foes[2].hp = 0; run.foes[2].alive = false;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🪦 Corpse-side Prey: she lingers by the grave, hunted +10%/+2. Finish her!');
  } else if (shot === 'fireside') {
    // chapter I: the packmate burns on the tile
    // below the doll — fireside prey, hunted
    // +10%/+2; the forecast names the fire
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, fireside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, alight
    run.foes[1].burn = 2;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🔥 Fireside Prey: she hugs the burning packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'bedside') {
    // chapter I: the packmate bleeds at a third
    // of her health on the tile below the doll —
    // bedside prey, hunted +10%/+2; the forecast
    // names the vigil
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the bedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, bleeding
    run.foes[1].hp = 8; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🛏 Bedside Prey: she keeps vigil over the bleeding packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'bleedside') {
    // chapter I: the packmate bleeds from an
    // open crit wound on the tile below the
    // doll, whole in health but dripping —
    // bleedside prey, hunted +10%/+2; the
    // forecast names the bloodside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the bloodside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, bleeding
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].bleed = 2;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🩸 Bleedside Prey: she staunches the bleeding packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'watchside') {
    // chapter I: the packmate below the doll
    // holds overwatch, eyes down the lane —
    // the doll covering her post is watchside
    // prey, hunted +10%/+2; the forecast names
    // the watchside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the watchside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, on watch
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].overwatch = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('👁 Watchside Prey: she covers the watching packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'luckside') {
    // chapter I: the packmate below the doll
    // holds banked fortune, clover unspent —
    // the doll covering her is luckside prey,
    // hunted +10%/+2; the forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the luckside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, clovered
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].fortune = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🍀 Luckside Prey: she covers the lucky packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'momentside') {
    // chapter I: the packmate below the doll
    // rides banked momentum, slipstream
    // unspent — the doll covering her is
    // momentside prey, hunted +10%/+2; the
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the momentside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, riding
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].momentum = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('💨 Momentside Prey: she covers the riding packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'shakenside') {
    // chapter I: the packmate below the doll
    // watched a sister fall and still trembles
    // — the doll covering her is shakenside
    // prey, hunted +10%/+2; the forecast
    // names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the shakenside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, shaken
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].shaken = 2;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('😨 Shakenside Prey: she covers the trembling packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'pinnedside') {
    // chapter I: the packmate below the doll
    // is pinned by ranged fire — the doll
    // covering her inside the beaten zone is
    // pinnedside prey, hunted +10%/+2; the
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the pinnedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, pinned
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].suppressed = 2;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🎯 Pinnedside Prey: she covers the pinned packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'staggerside') {
    // chapter I: the packmate below the doll
    // is staggered, poise broken — the doll
    // covering her inside the sway is
    // staggerside prey, hunted +10%/+2; the
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the staggerside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, staggered
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].staggered = 1;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('💫 Staggerside Prey: she covers the staggered packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'sunderside') {
    // chapter I: the packmate below the doll
    // is sundered, plates split — the doll
    // covering her at the crack is
    // sunderside prey, hunted +10%/+2; the
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the sunderside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, sundered
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].sundered = 2;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🔨 Sunderside Prey: she covers the cracked packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'markside') {
    // chapter I: the packmate below the doll
    // is painted with a mark — the doll
    // covering her at the paint is markside
    // prey, hunted +10%/+2; the forecast
    // names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the markside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, painted
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].marked = 2;
    run.foes[1].markedBy = 'hero';
    run.foes[1].markerId = run.heroes[1].id;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🏷 Markside Prey: she covers the painted packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'freshside') {
    // chapter I: the packmate below the doll
    // carries a fresh wound — the doll
    // covering her at the cut is freshside
    // prey, hunted +10%/+2; the forecast
    // names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the freshside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, freshly cut
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].fresh = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('💢 Freshside Prey: she covers the freshly cut packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'starside') {
    // chapter I: the packmate below the doll
    // burns inspired — the doll covering her
    // at the star-fire is starside prey,
    // hunted +10%/+2; the forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the starside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, inspired
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].inspired = 2;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🌟 Starside Prey: she covers the inspired packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'guardside') {
    // chapter I: the packmate below the doll
    // stands braced — the doll covering her
    // at the guardside is guardside prey,
    // hunted +10%/+2; the forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the guardside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, braced
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].guarding = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🛡 Guardside Prey: she covers the guarding packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'tauntside') {
    // chapter I: the packmate below the doll
    // stands mid-shout — the doll covering her
    // at the tauntside is tauntside prey,
    // hunted +10%/+2; the forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the tauntside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, shouting
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].taunting = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('📣 Tauntside Prey: she covers the taunting packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'carrierside') {
    // chapter I: the packmate below the doll
    // shoulders a wounded friend — the doll
    // escorting her at the carrierside is
    // carrierside prey, hunted +10%/+2; the
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the carrierside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, carrying
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[2].x = 6; run.foes[2].y = 5; // passenger, on her back
    run.foes[2].hp = 8; run.foes[2].maxhp = 24;
    run.foes[1].carrying = run.foes[2].id;
    run.foes[2].carriedBy = run.foes[1].id;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i - 2; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🎒 Carrierside Prey: she escorts the carrying packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'rampageside') {
    // chapter I: the packmate below the doll
    // is on a rampage — the doll escorting
    // her at the rampageside is rampageside
    // prey, hunted +10%/+2; the forecast
    // names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the rampageside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, rampaging
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].rampage = 2;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('👹 Rampageside Prey: she escorts the rampaging packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'grudgeside') {
    // chapter I: the packmate below the doll
    // holds a grudge against the knight — the
    // doll screening her at the grudgeside is
    // grudgeside prey, hunted +10%/+2; the
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the grudgeside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, remembering
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].grudgeId = run.heroes[0].id;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🧿 Grudgeside Prey: she screens the remembering packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'chargeside') {
    // chapter I: the packmate below the doll
    // still carries her long charge — the doll
    // escorting her at the chargeside is
    // chargeside prey, hunted +10%/+2; the
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the chargeside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, still galloping
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].charge = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🏇 Chargeside Prey: she escorts the galloping packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'slowside') {
    // chapter I: the packmate below the doll
    // drags wingdust-heavy feet — the doll
    // escorting her at the slowside is
    // slowside prey, hunted +10%/+2; the
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the slowside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, dust-heavy
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].slow = 2;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🐌 Slowside Prey: she escorts the dust-heavy packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'critside') {
    // chapter I: the packmate below the doll
    // just crit, lantern still swung wide —
    // the doll escorting her at the critside
    // is critside prey, hunted +10%/+2; the
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the critside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, just crit
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].critter = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🎇 Critside Prey: she escorts the critting packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'bloodside') {
    // chapter I: the packmate below the doll
    // just felled a warden, blood still on
    // her lantern — the doll escorting her at
    // the bloodside is bloodside prey, hunted
    // +10%/+2; the forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the bloodside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, just killed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].blooded = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🗡 Bloodside Prey: she escorts the blooded packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'reactedside') {
    // chapter I: the packmate below the doll
    // just landed a reaction strike, trap
    // sprung — the doll escorting her at the
    // reactedside is reactedside prey, hunted
    // +10%/+2; the forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the reactedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, just reacted
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].reacted = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🪤 Reactedside Prey: she escorts the reacted packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'whiffedside') {
    // chapter I: the packmate below the doll
    // just whiffed her reaction strike at
    // empty air — the doll escorting her at
    // the whiffedside is whiffedside prey,
    // hunted +10%/+2; the forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the whiffedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, just whiffed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].whiffed = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🍃 Whiffedside Prey: she escorts the whiffed packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'shovedside') {
    // chapter I: the packmate below the doll
    // was just shoved one tile back and is
    // still reeling — the doll escorting her
    // at the shovedside is shovedside prey,
    // hunted +10%/+2; the forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the shovedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, just shoved
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].shoved = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🫸 Shovedside Prey: she escorts the shoved packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'slammedside') {
    // chapter I: the packmate below the doll
    // was just slammed into a wall and is
    // still ringing — the doll escorting her
    // at the slammedside is slammedside prey,
    // hunted +10%/+2; the forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the slammedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, just slammed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].slammed = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🧱 Slammedside Prey: she escorts the slammed packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'splashedside') {
    // chapter I: the packmate below the doll
    // was just splashed by overflow and is
    // still dripping — the doll escorting her
    // at the splashedside is splashedside prey,
    // hunted +10%/+2; the forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the splashedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, just splashed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].splashed = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('💦 Splashedside Prey: she escorts the splashed packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'rootedside') {
    // chapter I: the packmate below the doll
    // struck from stillness and rooted herself
    // — the doll escorting her at the
    // rootedside is rootedside prey, hunted
    // +10%/+2; the forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the rootedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, rooted
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].rooted = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🌲 Rootedside Prey: she escorts the rooted packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'dodgedside') {
    // chapter I: the packmate below the doll
    // slipped a main strike and is still off
    // her planted foot — the doll escorting
    // her at the dodgedside is dodgedside
    // prey, hunted +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the dodgedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, slipped
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].dodged = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🌀 Dodgedside Prey: she escorts the slipped packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'skirmishside') {
    // chapter I: the packmate below the doll
    // struck and slipped away, back still
    // turned — the doll covering her retreat
    // at the skirmishside is skirmishside
    // prey, hunted +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the skirmishside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, retreating
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].skirmished = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🐰 Skirmishside Prey: she covers the retreating packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'hustledside') {
    // chapter I: the packmate below the doll
    // spent both actions marching, still
    // breathing hard — the doll escorting
    // her at the hustledside is hustledside
    // prey, hunted +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the hustledside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, breathless
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].hustled = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('👟 Hustledside Prey: she escorts the breathless packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'swappedside') {
    // chapter I: the packmate below the doll
    // just traded places, landing tile read
    // by all — the doll escorting her at
    // the swappedside is swappedside prey,
    // hunted +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the swappedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, just shuffled
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].swapped = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🔀 Swappedside Prey: she escorts the shuffled packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'waitedside') {
    // chapter I: the packmate below the doll
    // idled her last phase, lantern lowered
    // — the doll escorting her at the
    // waitedside is waitedside prey, hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the waitedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, idled last phase
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].waited = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('💤 Waitedside Prey: she escorts the drowsy packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'pincerside') {
    // chapter I stage: the
    // sister at (3,4) is
    // clamped between the
    // archer (3,3) and the
    // widow (3,5), and the
    // jiangshi screening her
    // from the bamboo at
    // (4,4) is hunted
    // +10%/+2; forecast names
    // the pincerside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[1].x = 3; run.heroes[1].y = 3; // archer, north jaw
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[2].x = 3; run.heroes[2].y = 5; // widow, south jaw
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the pincerside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, clamped
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🗜 Pincerside Prey: she screens the clamped sister, hunted +10%/+2. Break one jaw first!');
  } else if (shot === 'shrineshadow') {
    // chapter I stage: the
    // archer stands on the
    // shrine at (9,3) and
    // presses the sister
    // at (9,2), and the
    // jiangshi screening
    // her at (8,2) is
    // hunted +10%/+2;
    // forecast names the
    // shrineshadow
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 7; run.heroes[0].y = 2; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[0].aiming = false;
    run.heroes[1].x = 9; run.heroes[1].y = 3; // archer, on the shrine
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].grudgeId = 0;
    run.heroes[1].spd = 6; run.heroes[1].overwatch = false;
    run.heroes[1].aiming = false; run.heroes[1].fly = false;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].heavy = false; run.heroes[2].boss = false;
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[2].aiming = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.heroes[3].aiming = false;
    run.foes[0].x = 8; run.foes[0].y = 2; // jiangshi, in the shrineshadow
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[0].aiming = false;
    run.foes[1].x = 9; run.foes[1].y = 2; // sister, under the shrine shadow
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].face = 1; run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false; run.foes[1].aiming = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes[2].aiming = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; u.aiming = false; u.heavy = false; u.boss = false; u.fly = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🛕 Shrineshadow Prey: she screens the sister under the shrine shadow, hunted +10%/+2. Pull her off the steps!');
  } else if (shot === 'wardshadow') {
    // chapter I stage: the
    // archer raises her
    // ward at (7,5) and
    // presses the sister
    // at (7,4), and the
    // jiangshi screening
    // her at (7,3) is
    // hunted +10%/+2;
    // forecast names the
    // wardshadow
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 8; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = -1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[0].aiming = false; run.heroes[0].guarding = false;
    run.heroes[0].warding = false;
    run.heroes[1].x = 7; run.heroes[1].y = 5; // archer, ward raised
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].grudgeId = 0;
    run.heroes[1].spd = 6; run.heroes[1].overwatch = false;
    run.heroes[1].aiming = false; run.heroes[1].fly = false;
    run.heroes[1].guarding = false; run.heroes[1].warding = true;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].heavy = false; run.heroes[2].boss = false;
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[2].aiming = false; run.heroes[2].guarding = false;
    run.heroes[2].warding = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.heroes[3].aiming = false; run.heroes[3].guarding = false;
    run.heroes[3].warding = false;
    run.foes[0].x = 7; run.foes[0].y = 3; // jiangshi, in the wardshadow
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = 1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[0].aiming = false; run.foes[0].guarding = false;
    run.foes[0].warding = false;
    run.foes[1].x = 7; run.foes[1].y = 4; // sister, pressed by the ward
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].face = -1; run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false; run.foes[1].aiming = false;
    run.foes[1].guarding = false; run.foes[1].warding = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes[2].aiming = false; run.foes[2].guarding = false;
    run.foes[2].warding = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; u.aiming = false; u.guarding = false; u.warding = false; u.heavy = false; u.boss = false; u.fly = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⛨ Wardshadow Prey: she screens the sister pressed by the ward, hunted +10%/+2. Break the ward!');
  } else if (shot === 'guardshadow') {
    // chapter I stage: the
    // archer braces in
    // guard stance at
    // (7,5) and presses
    // the sister at
    // (7,4), and the
    // jiangshi screening
    // her at (7,3) is
    // hunted +10%/+2;
    // forecast names the
    // guardshadow
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 8; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = -1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[0].aiming = false; run.heroes[0].guarding = false;
    run.heroes[1].x = 7; run.heroes[1].y = 5; // archer, braced in guard stance
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].grudgeId = 0;
    run.heroes[1].spd = 6; run.heroes[1].overwatch = false;
    run.heroes[1].aiming = false; run.heroes[1].fly = false;
    run.heroes[1].guarding = true;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].heavy = false; run.heroes[2].boss = false;
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[2].aiming = false; run.heroes[2].guarding = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.heroes[3].aiming = false; run.heroes[3].guarding = false;
    run.foes[0].x = 7; run.foes[0].y = 3; // jiangshi, in the guardshadow
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = 1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[0].aiming = false; run.foes[0].guarding = false;
    run.foes[1].x = 7; run.foes[1].y = 4; // sister, pressed by the brace
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].face = -1; run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false; run.foes[1].aiming = false;
    run.foes[1].guarding = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes[2].aiming = false; run.foes[2].guarding = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; u.aiming = false; u.guarding = false; u.heavy = false; u.boss = false; u.fly = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🏰 Guardshadow Prey: she screens the sister pressed by the brace, hunted +10%/+2. Break the guard!');
  } else if (shot === 'bridgeshadow') {
    // chapter I stage: the
    // archer holds the
    // bridge at (6,4) and
    // presses the sister
    // at (7,4), and the
    // jiangshi screening
    // her at (7,3) is
    // hunted +10%/+2;
    // forecast names the
    // bridgeshadow
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 8; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = -1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[0].aiming = false;
    run.heroes[1].x = 6; run.heroes[1].y = 4; // archer, on the bridge
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].grudgeId = 0;
    run.heroes[1].spd = 6; run.heroes[1].overwatch = false;
    run.heroes[1].aiming = false; run.heroes[1].fly = false;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].heavy = false; run.heroes[2].boss = false;
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[2].aiming = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.heroes[3].aiming = false;
    run.foes[0].x = 7; run.foes[0].y = 3; // jiangshi, in the bridgeshadow
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = 1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[0].aiming = false;
    run.foes[1].x = 7; run.foes[1].y = 4; // sister, pressed from the planks
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].face = -1; run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false; run.foes[1].aiming = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes[2].aiming = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; u.aiming = false; u.heavy = false; u.boss = false; u.fly = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🌁 Bridgeshadow Prey: she screens the sister pressed from the planks, hunted +10%/+2. Shove the holder off the bridge!');
  } else if (shot === 'chargeshadow') {
    // chapter I stage: the
    // archer stands fully
    // charged at (0,2) and
    // presses the sister
    // at (1,2), and the
    // jiangshi screening
    // her at (2,2) is
    // hunted +10%/+2;
    // forecast names the
    // chargeshadow
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 2; run.heroes[0].y = 1; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[0].aiming = false;
    run.heroes[1].x = 0; run.heroes[1].y = 2; // archer, fully charged
    run.heroes[1].charge = 3;
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].grudgeId = 0;
    run.heroes[1].spd = 6; run.heroes[1].overwatch = false;
    run.heroes[1].aiming = false; run.heroes[1].fly = false;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].heavy = false; run.heroes[2].boss = false;
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[2].aiming = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.heroes[3].aiming = false;
    run.foes[0].x = 2; run.foes[0].y = 2; // jiangshi, in the chargeshadow
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[0].aiming = false;
    run.foes[1].x = 1; run.foes[1].y = 2; // sister, under the coil
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].face = -1; run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false; run.foes[1].aiming = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes[2].aiming = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; u.aiming = false; u.heavy = false; u.boss = false; u.fly = false; u.charge = 0; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🐎 Chargeshadow Prey: she screens the sister under the coil, hunted +10%/+2. Bait the charge out!');
  } else if (shot === 'tauntshadow') {
    // chapter I stage: the
    // archer shouts at
    // (0,2) and presses
    // the sister at (1,2),
    // and the jiangshi
    // screening her at
    // (2,2) is hunted
    // +10%/+2 under the
    // shout; forecast
    // names the
    // tauntshadow
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 2; run.heroes[0].y = 1; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[0].aiming = false; run.heroes[0].momentum = false;
    run.heroes[0].fortune = false; run.heroes[0].taunting = false;
    run.heroes[1].x = 0; run.heroes[1].y = 2; // archer, shouting
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].grudgeId = 0;
    run.heroes[1].spd = 6; run.heroes[1].overwatch = false;
    run.heroes[1].aiming = false; run.heroes[1].fly = false;
    run.heroes[1].momentum = false; run.heroes[1].fortune = false;
    run.heroes[1].taunting = true;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].heavy = false; run.heroes[2].boss = false;
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[2].aiming = false; run.heroes[2].momentum = false;
    run.heroes[2].fortune = false; run.heroes[2].taunting = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.heroes[3].aiming = false; run.heroes[3].momentum = false;
    run.heroes[3].fortune = false; run.heroes[3].taunting = false;
    run.foes[0].x = 2; run.foes[0].y = 2; // jiangshi, in the tauntshadow
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0; run.foes[0].momentum = false;
    run.foes[0].fortune = false; run.foes[0].taunting = false;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[0].aiming = false;
    run.foes[1].x = 1; run.foes[1].y = 2; // sister, under the shout
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].face = -1; run.foes[1].ap = 2; // faces the shouter, no backside
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1]; run.foes[1].momentum = false;
    run.foes[1].fortune = false; run.foes[1].taunting = false;
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false; run.foes[1].aiming = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0; run.foes[2].momentum = false;
    run.foes[2].fortune = false; run.foes[2].taunting = false;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes[2].aiming = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; u.aiming = false; u.heavy = false; u.boss = false; u.fly = false; u.momentum = false; u.fortune = false; u.taunting = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🗣 Tauntshadow Prey: she screens the sister under the shout, hunted +10%/+2. Answer the shouter first!');
  } else if (shot === 'fortuneshadow') {
    // chapter I stage: the
    // archer holds fortune
    // at (0,2) and presses
    // the sister at (1,2),
    // and the jiangshi
    // screening her at
    // (2,2) is hunted
    // +10%/+2; forecast
    // names the
    // fortuneshadow
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 2; run.heroes[0].y = 1; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[0].aiming = false; run.heroes[0].momentum = false;
    run.heroes[0].fortune = false;
    run.heroes[1].x = 0; run.heroes[1].y = 2; // archer, holding fortune
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].grudgeId = 0;
    run.heroes[1].spd = 6; run.heroes[1].overwatch = false;
    run.heroes[1].aiming = false; run.heroes[1].fly = false;
    run.heroes[1].momentum = false; run.heroes[1].fortune = true;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].heavy = false; run.heroes[2].boss = false;
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[2].aiming = false; run.heroes[2].momentum = false;
    run.heroes[2].fortune = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.heroes[3].aiming = false; run.heroes[3].momentum = false;
    run.heroes[3].fortune = false;
    run.foes[0].x = 2; run.foes[0].y = 2; // jiangshi, in the fortuneshadow
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0; run.foes[0].momentum = false;
    run.foes[0].fortune = false;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[0].aiming = false;
    run.foes[1].x = 1; run.foes[1].y = 2; // sister, under the clover
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].face = -1; run.foes[1].ap = 2; // faces the holder, no backside
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1]; run.foes[1].momentum = false;
    run.foes[1].fortune = false;
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false; run.foes[1].aiming = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0; run.foes[2].momentum = false;
    run.foes[2].fortune = false;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes[2].aiming = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; u.aiming = false; u.heavy = false; u.boss = false; u.fly = false; u.momentum = false; u.fortune = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🍀 Fortuneshadow Prey: she screens the sister under the clover, hunted +10%/+2. Break the fortune first!');
  } else if (shot === 'momentumshadow') {
    // chapter I stage: the
    // archer rides momentum
    // at (0,2) and presses
    // the sister at (1,2),
    // and the jiangshi
    // screening her at
    // (2,2) is hunted
    // +10%/+2; forecast
    // names the
    // momentumshadow
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 2; run.heroes[0].y = 1; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[0].aiming = false; run.heroes[0].momentum = false;
    run.heroes[1].x = 0; run.heroes[1].y = 2; // archer, riding momentum
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].grudgeId = 0;
    run.heroes[1].spd = 6; run.heroes[1].overwatch = false;
    run.heroes[1].aiming = false; run.heroes[1].fly = false;
    run.heroes[1].momentum = true;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].heavy = false; run.heroes[2].boss = false;
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[2].aiming = false; run.heroes[2].momentum = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.heroes[3].aiming = false; run.heroes[3].momentum = false;
    run.foes[0].x = 2; run.foes[0].y = 2; // jiangshi, in the momentumshadow
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0; run.foes[0].momentum = false;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[0].aiming = false;
    run.foes[1].x = 1; run.foes[1].y = 2; // sister, under the slipstream
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].face = -1; run.foes[1].ap = 2; // faces the rider, no backside
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1]; run.foes[1].momentum = false;
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false; run.foes[1].aiming = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0; run.foes[2].momentum = false;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes[2].aiming = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; u.aiming = false; u.heavy = false; u.boss = false; u.fly = false; u.momentum = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('💨 Momentumshadow Prey: she screens the sister under the slipstream, hunted +10%/+2. Break the rider first!');
  } else if (shot === 'bambooshadow') {
    // chapter I stage: the
    // archer lurks in the
    // bamboo at (1,1) and
    // shadows the sister
    // at (1,2), and the
    // jiangshi screening
    // her at (2,2) is
    // hunted +10%/+2;
    // forecast names the
    // bambooshadow
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 2; run.heroes[0].y = 1; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[0].aiming = false;
    run.heroes[1].x = 1; run.heroes[1].y = 1; // archer, in the bamboo
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].grudgeId = 0;
    run.heroes[1].spd = 6; run.heroes[1].overwatch = false;
    run.heroes[1].aiming = false; run.heroes[1].fly = false;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].heavy = false; run.heroes[2].boss = false;
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[2].aiming = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.heroes[3].aiming = false;
    run.foes[0].x = 2; run.foes[0].y = 2; // jiangshi, in the bambooshadow
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[0].aiming = false;
    run.foes[1].x = 1; run.foes[1].y = 2; // sister, under the grove shadow
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].face = 1; run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false; run.foes[1].aiming = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes[2].aiming = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; u.aiming = false; u.heavy = false; u.boss = false; u.fly = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🎋 Bambooshadow Prey: she screens the sister under the grove shadow, hunted +10%/+2. Pull her out of the stalks!');
  } else if (shot === 'highside') {
    // chapter I stage: the
    // archer holds the hill
    // at (1,3) and looms
    // over the sister at
    // (1,2), and the
    // jiangshi screening her
    // at (2,2) is hunted
    // +10%/+2; forecast
    // names the highside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 2; run.heroes[0].y = 1; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = -1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[0].aiming = false;
    run.heroes[1].x = 1; run.heroes[1].y = 3; // archer, on the crest
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].grudgeId = 0;
    run.heroes[1].spd = 6; run.heroes[1].overwatch = false;
    run.heroes[1].aiming = false; run.heroes[1].fly = false;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].heavy = false; run.heroes[2].boss = false;
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[2].aiming = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.heroes[3].aiming = false;
    run.foes[0].x = 2; run.foes[0].y = 2; // jiangshi, at the highside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = 1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[0].aiming = false;
    run.foes[1].x = 1; run.foes[1].y = 2; // sister, under the crest
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].face = -1; run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false; run.foes[1].aiming = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes[2].aiming = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; u.aiming = false; u.heavy = false; u.boss = false; u.fly = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🏔 Highside Prey: she screens the sister under the crest, hunted +10%/+2. Pull her off the slope!');
  } else if (shot === 'aimlineside') {
    // chapter I stage: the
    // archer at (3,2) holds
    // her aim on the sister
    // at (3,4), and the
    // jiangshi screening her
    // from the bamboo at
    // (4,4) is hunted
    // +10%/+2; forecast
    // names the aimlineside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[0].aiming = false;
    run.heroes[1].x = 3; run.heroes[1].y = 2; // archer, aim held
    run.heroes[1].rng = [2, 2]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].grudgeId = 0;
    run.heroes[1].spd = 6; run.heroes[1].overwatch = false;
    run.heroes[1].aiming = true;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].heavy = false; run.heroes[2].boss = false;
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[2].aiming = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.heroes[3].aiming = false;
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the aimlineside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[0].aiming = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, held in the aim
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].face = -1; run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false; run.foes[1].aiming = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes[2].aiming = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; u.aiming = false; u.heavy = false; u.boss = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('✛ Aimlineside Prey: she screens the sister held in the aim, hunted +10%/+2. Break the aim!');
  } else if (shot === 'backside') {
    // chapter I stage: the
    // widow stands behind
    // the sister at (3,4),
    // who watches east from
    // (2,4), and the
    // jiangshi screening her
    // from the bamboo at
    // (4,4) is hunted
    // +10%/+2; forecast
    // names the backside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].grudgeId = 0;
    run.heroes[1].spd = 6; run.heroes[1].overwatch = false;
    run.heroes[2].x = 2; run.heroes[2].y = 4; // widow, behind the sister
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].heavy = false; run.heroes[2].boss = false;
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the backside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, back turned
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].face = 1; run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; u.heavy = false; u.boss = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🗡 Backside Prey: she screens the sister whose back is turned, hunted +10%/+2. Turn and face the knife!');
  } else if (shot === 'dreadside') {
    // chapter I stage: the
    // widow looms giant over
    // the sister at (3,4)
    // from (3,3), and the
    // jiangshi screening her
    // from the bamboo at
    // (4,4) is hunted
    // +10%/+2; forecast
    // names the dreadside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].grudgeId = 0;
    run.heroes[1].spd = 6; run.heroes[1].overwatch = false;
    run.heroes[2].x = 3; run.heroes[2].y = 3; // widow, looming giant
    run.heroes[2].hp = 40; run.heroes[2].maxhp = 40;
    run.heroes[2].heavy = true; run.heroes[2].boss = false;
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the dreadside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, under the shadow
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; u.heavy = false; u.boss = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('👹 Dreadside Prey: she screens the sister a giant looms over, hunted +10%/+2. Step out of the shadow!');
  } else if (shot === 'rememberedside') {
    // chapter I stage: the
    // archer remembers the
    // sister at (3,4) by
    // name, and the jiangshi
    // screening her from the
    // bamboo at (4,4) is
    // hunted +10%/+2;
    // forecast names the
    // rememberedside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].grudgeId = 0;
    run.heroes[0].spd = 6; run.heroes[0].overwatch = false;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, remembering the sister
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].spd = 6;
    run.heroes[1].overwatch = false;
    run.heroes[1].grudgeId = run.foes[1].id;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].grudgeId = 0;
    run.heroes[2].spd = 6; run.heroes[2].overwatch = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].grudgeId = 0;
    run.heroes[3].spd = 6; run.heroes[3].overwatch = false;
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the rememberedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].grudgeId = 0;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, remembered by name
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].grudgeId = 0;
    run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].grudgeId = 0;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.grudgeId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🪢 Rememberedside Prey: she screens the sister an enemy remembers, hunted +10%/+2. Untie the knot!');
  } else if (shot === 'watchlineside') {
    // chapter I stage: the
    // archer at (1,4) on
    // overwatch already
    // covers the sister at
    // (3,4), and the jiangshi
    // screening her from the
    // bamboo at (4,4) is
    // hunted +10%/+2;
    // forecast names the
    // watchlineside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].spd = 6;
    run.heroes[0].overwatch = false;
    run.heroes[1].x = 1; run.heroes[1].y = 4; // archer, watching the sister
    run.heroes[1].rng = [2, 2]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].spd = 6;
    run.heroes[1].overwatch = true;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].spd = 6;
    run.heroes[2].overwatch = false;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].spd = 6;
    run.heroes[3].overwatch = false;
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the watchlineside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].spd = 6; run.foes[0].overwatch = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, under the drawn lane
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 6;
    run.foes[1].overwatch = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].spd = 6; run.foes[2].overwatch = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.rng = [1, 1]; u.spd = 6; u.overwatch = false; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🔦 Watchlineside Prey: she screens the sister under the drawn lane, hunted +10%/+2. Break the watch!');
  } else if (shot === 'doublingside') {
    // chapter I stage: the
    // archer at (1,4), 4 SPD
    // over the sister at
    // (3,4), already reaches
    // her, and the jiangshi
    // screening her from the
    // bamboo at (4,4) is
    // hunted +10%/+2;
    // forecast names the
    // doublingside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0; run.heroes[0].spd = 6;
    run.heroes[1].x = 1; run.heroes[1].y = 4; // archer, the faster foe
    run.heroes[1].rng = [2, 2]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0; run.heroes[1].spd = 8;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0; run.heroes[2].spd = 6;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0; run.heroes[3].spd = 6;
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the doublingside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[0].spd = 6;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, outsped and reached
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false; run.foes[1].spd = 4;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes[2].spd = 6;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.rng = [1, 1]; u.spd = 6; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⏩ Doublingside Prey: she screens the sister under the faster blade, hunted +10%/+2. Break its reach!');
  } else if (shot === 'farshotside') {
    // chapter I stage: the
    // archer at (0,4) covers
    // the sister at (3,4) at
    // full draw, and the
    // jiangshi screening her
    // from the bamboo at
    // (4,4) is hunted
    // +10%/+2; forecast names
    // the farshotside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 4; // archer, the drawn bow
    run.heroes[1].rng = [2, 3]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0;
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the farshotside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, under the bow
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.rng = [1, 1]; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🔭 Farshotside Prey: she screens the sister under the drawn bow, hunted +10%/+2. Close inside the draw!');
  } else if (shot === 'crossfireside') {
    // chapter I stage: two
    // hero firing lanes cover
    // the sister at (3,4), and
    // the jiangshi screening
    // her from the bamboo at
    // (4,4) is hunted
    // +10%/+2; forecast names
    // the crossfireside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0;
    run.heroes[1].x = 1; run.heroes[1].y = 4; // archer, first lane
    run.heroes[1].rng = [2, 2]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0;
    run.heroes[2].x = 2; run.heroes[2].y = 2; // widow, second lane
    run.heroes[2].rng = [3, 3]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.heroes[3].rng = [1, 1]; run.heroes[3].shield = 0;
    run.heroes[3].charge = 0; run.heroes[3].poise = 0;
    run.heroes[3].comboId = 0;
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the crossfireside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, in the lanes
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; u.rng = [1, 1]; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⌖ Crossfireside Prey: she screens the sister in the lanes, hunted +10%/+2. Break a lane first!');
  } else if (shot === 'comboside') {
    // chapter I stage: the
    // monk has combo-locked
    // the sister at (3,4), and
    // the jiangshi screening
    // her from the bamboo at
    // (4,4) is hunted
    // +10%/+2; forecast names
    // the comboside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[0].comboId = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[1].comboId = 0;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[2].comboId = 0;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, the chaser
    run.heroes[3].comboId = run.foes[1].id;
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the comboside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false; run.foes[0].comboId = 0;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, combo-locked
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false; run.foes[2].comboId = 0;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; u.comboId = 0; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('♨ Comboside Prey: she screens the combo-locked sister, hunted +10%/+2. Sever the chain first!');
  } else if (shot === 'lastlanternside') {
    // chapter I stage: the
    // sister at (3,4) is down
    // to her last action
    // point, and the jiangshi
    // screening her from the
    // bamboo at (4,4) is
    // hunted +10%/+2;
    // forecast names the
    // lastlanternside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the lastlanternside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, one point left
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].ap = 1;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🌆 Lastlanternside Prey: she screens the sister on her last point, hunted +10%/+2. Spend it or step off!');
  } else if (shot === 'desperationside') {
    // chapter I stage: the
    // sister at (3,4) is
    // desperate at 7/24 hp,
    // and the jiangshi
    // screening her from the
    // bamboo at (4,4) is
    // hunted +10%/+2 on top
    // of bedside; forecast
    // names the
    // desperationside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[1].rng = [1, 1]; run.heroes[1].shield = 0;
    run.heroes[1].charge = 0; run.heroes[1].poise = 0;
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[2].rng = [1, 1]; run.heroes[2].shield = 0;
    run.heroes[2].charge = 0; run.heroes[2].poise = 0;
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the desperationside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, desperate
    run.foes[1].hp = 7; run.foes[1].maxhp = 24;
    run.foes[1].ap = 2;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🩹 Desperationside Prey: she screens the desperate sister, hunted +10%/+2. Heal her past three-tenths!');
  } else if (shot === 'spentside') {
    // chapter I stage: the
    // sister at (3,4) is
    // spent, both AP gone,
    // and the jiangshi
    // screening her from the
    // bamboo at (4,4) is
    // hunted +10%/+2;
    // forecast names the
    // spentside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the spentside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, spent
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].ap = 0;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false;
    run.foes[2].x = 10; run.foes[2].y = 5; // third body, far off
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🪫 Spentside Prey: she screens the guttered lantern, hunted +10%/+2. Screen from two tiles off!');
  } else if (shot === 'clusterside') {
    // chapter I stage: the
    // sister at (3,4) huddles
    // with the packmate at
    // (2,4), and the jiangshi
    // screening the huddle
    // from the bamboo at
    // (4,4) is hunted
    // +10%/+2; forecast names
    // the clusterside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the clusterside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, clustered
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].rng = [1, 1];
    run.foes[1].heavy = false; run.foes[1].boss = false;
    run.foes[1].fly = false;
    run.foes[2].x = 2; run.foes[2].y = 4; // third body, the huddle
    run.foes[2].hp = 20; run.foes[2].maxhp = 20;
    run.foes[2].shield = 0; run.foes[2].charge = 0;
    run.foes[2].poise = 0; run.foes[2].rng = [1, 1];
    run.foes[2].heavy = false; run.foes[2].boss = false;
    run.foes[2].fly = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🧲 Clusterside Prey: she screens the huddle, hunted +10%/+2. Screen from two tiles off!');
  } else if (shot === 'giantside') {
    // chapter I stage: the
    // brute sister at (3,4)
    // looms over the lane, and
    // the jiangshi screening
    // her from the bamboo at
    // (4,4) is hunted +10%/+2;
    // forecast names the
    // giantside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[0].heavy = false; run.heroes[0].boss = false;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the giantside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = false; run.foes[0].boss = false;
    run.foes[0].fly = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, a mountain
    run.foes[1].hp = 24; run.foes[1].maxhp = 34;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].rng = [1, 1];
    run.foes[1].heavy = true; run.foes[1].boss = false;
    run.foes[1].fly = false;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🗿 Giantside Prey: she screens her giant sister, hunted +10%/+2. Screen from two tiles off!');
  } else if (shot === 'pointblankside') {
    // chapter I stage: the
    // moth sister at (3,4)
    // carries a bow useless at
    // arm's length, and the
    // jiangshi screening her
    // from the bamboo at (4,4)
    // is hunted +10%/+2;
    // forecast names the
    // pointblankside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0; run.heroes[0].rng = [1, 1];
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the pointblankside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0; run.foes[0].rng = [1, 1];
    run.foes[0].heavy = true; run.foes[0].fly = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, bow useless up close
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0; run.foes[1].rng = [2, 3];
    run.foes[1].fly = false;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🎯 Pointblankside Prey: she screens her bow-sister, hunted +10%/+2. Let the archer step back first!');
  } else if (shot === 'shieldbreakside') {
    // chapter I stage: the
    // moth sister at (3,4) is
    // bright behind her shell,
    // and the jiangshi
    // screening her from the
    // bamboo at (4,4) is hunted
    // +10%/+2; forecast names
    // the shieldbreakside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].shield = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the shieldbreakside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].shield = 0;
    run.foes[0].heavy = true; run.foes[0].fly = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, bright behind her shell
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].shield = 8; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = 0;
    run.foes[1].fly = false;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🛡 Shieldbreakside Prey: she screens her shielded sister, hunted +10%/+2. Let the shell lapse first!');
  } else if (shot === 'chainbreakside') {
    // chapter I stage: the
    // moth sister at (3,4) is
    // combo-locked onto the
    // knight, and the jiangshi
    // screening her from the
    // bamboo at (4,4) is hunted
    // +10%/+2; forecast names
    // the chainbreakside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[0].comboId = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the chainbreakside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].comboId = 0;
    run.foes[0].heavy = true; run.foes[0].fly = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, chained onto the knight
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].comboId = run.heroes[0].id;
    run.foes[1].fly = false;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⛓ Chainbreakside Prey: she screens her chained sister, hunted +10%/+2. Break the chain first!');
  } else if (shot === 'corneredside') {
    // chapter I stage: black
    // water seals the moth
    // sister at (3,4) on two
    // sides, and the jiangshi
    // screening her from the
    // bamboo at (4,4) is hunted
    // +10%/+2; forecast names
    // the corneredside
    run.opening.hero = false;
    run.turn = 3;
    run.map[3][3] = 'W';
    run.map[4][2] = 'W';
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the corneredside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].heavy = true; run.foes[0].fly = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // sister, cornered by water
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].fly = false;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🧱 Corneredside Prey: she screens her cornered sister, hunted +10%/+2. Pull her out of the corner!');
  } else if (shot === 'wingclipside') {
    // chapter I stage: the moth
    // hovers at (3,4) on the wing,
    // and the jiangshi screening
    // her from the bamboo at
    // (4,4) is hunted +10%/+2;
    // forecast names the
    // wingclipside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the wingclipside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].heavy = true; run.foes[0].fly = false;
    run.foes[1].x = 3; run.foes[1].y = 4; // moth, on the wing
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes[1].fly = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🪽 Wingclipside Prey: she screens her flying sister, hunted +10%/+2. Let the moth drift on!');
  } else if (shot === 'surroundedside') {
    // chapter I stage: the packmate
    // at (3,4) is pressed by the
    // widow at (2,4) and the archer
    // at (3,5) — three living seals
    // make her an alcove too, so
    // alcoveside stacks honestly —
    // and the jiangshi escorting her
    // from the bamboo at (4,4) is
    // hunted; forecast names the
    // surroundedside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[1].x = 3; run.heroes[1].y = 5; // archer, pressing
    run.heroes[2].x = 2; run.heroes[2].y = 4; // widow, pressing
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the surroundedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4; // packmate, twice-pressed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 0; run.foes[1].staggered = 0;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🌀 Surroundedside Prey: she screens her twice-pressed sister, hunted +10%/+2. Drive a presser off!');
  } else if (shot === 'unsteadyside') {
    // chapter I stage: the packmate
    // at (3,4) sways past half
    // poise, and the jiangshi
    // escorting her from the bamboo
    // at (4,4) is hunted +10%/+2;
    // forecast names the
    // unsteadyside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0; run.heroes[0].poise = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the unsteadyside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].poise = 0;
    run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4; // packmate, swaying
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].shield = 0; run.foes[1].charge = 0;
    run.foes[1].poise = 6; run.foes[1].staggered = 0;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🫨 Unsteadyside Prey: she screens her swaying sister, hunted +10%/+2. Steady her below half!');
  } else if (shot === 'stirredside') {
    // chapter I stage: the packmate
    // at (3,4) still carries a short
    // step (charge 1), and the
    // jiangshi escorting her from
    // the bamboo at (4,4) is hunted
    // +10%/+2; forecast names the
    // stirredside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the stirredside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4; // packmate, half-stepped
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].shield = 0; run.foes[1].charge = 1;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('👣 Stirredside Prey: she screens her half-stepped sister, hunted +10%/+2. Let her settle or finish the escort!');
  } else if (shot === 'watersideside') {
    // chapter I stage: the packmate
    // at (4,5) stands on the bank
    // beside black water at (5,5),
    // and the jiangshi escorting
    // her from the bamboo at (4,4)
    // is hunted +10%/+2; forecast
    // names the watersideside
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the watersideside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 4; run.foes[1].y = 5; // packmate, on the bank
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].shield = 0; run.foes[1].fly = false;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🌊 Watersideside Prey: she screens her bank-bound sister, hunted +10%/+2. Pull her off the bank or finish the escort!');
  } else if (shot === 'executeside') {
    // chapter I stage: the packmate
    // at (3,4) is on the execute
    // line at 6/24, and the jiangshi
    // escorting her from the bamboo
    // at (4,4) is hunted +10%/+2 on
    // top of bedside; forecast
    // names both
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, far off
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, far off
    run.heroes[3].x = 10; run.heroes[3].y = 0; // monk, far off
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the executeside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4; // packmate, on the line
    run.foes[1].hp = 6; run.foes[1].maxhp = 24;
    run.foes[1].shield = 0;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⚰ Executeside Prey: she screens her dying sister, hunted +10%/+2. Heal her off the line or finish the escort!');
  } else if (shot === 'doubleringside') {
    // chapter I stage: the packmate
    // at (3,4) is ringed twice over
    // — knight (4,3) and monk (3,2)
    // on the inner ring, archer
    // (0,4) and widow (2,6) on the
    // outer — and the jiangshi
    // escorting her from the bamboo
    // at (4,4) is hunted +10%/+2
    // (the row-and-column hunters
    // also crossline her, so the
    // forecast honestly names both);
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, inner ring, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 4; // archer, outer ring west
    run.heroes[2].x = 2; run.heroes[2].y = 6; // widow, outer ring southwest
    run.heroes[3].x = 3; run.heroes[3].y = 2; // monk, inner ring north
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the doubleringside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4; // packmate, double-ringed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('◍ Doubleringside Prey: she screens her double-ringed sister, hunted +10%/+2. Break a ring or finish her!');
  } else if (shot === 'outerringside') {
    // chapter I stage: the packmate
    // at (3,4) is outer-ringed by
    // three hunters three tiles out
    // — archer (0,4) west, widow
    // (3,1) north, monk (5,5)
    // southeast — and the jiangshi
    // escorting her from the bamboo
    // at (4,4) is hunted +10%/+2
    // (the row-and-column hunters
    // also crossline her, so the
    // forecast honestly names both);
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 4; // archer, ring hunter west
    run.heroes[2].x = 3; run.heroes[2].y = 1; // widow, ring hunter north
    run.heroes[3].x = 5; run.heroes[3].y = 5; // monk, ring hunter southeast
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the outerringside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4; // packmate, outer-ringed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('◉ Outerringside Prey: she screens her outer-ringed sister, hunted +10%/+2. Break the ring or finish her!');
  } else if (shot === 'diagfileside') {
    // chapter I stage: the packmate
    // at (3,4) has two hunters queued
    // in file down her northwest
    // slant — archer (1,2) two tiles
    // out, widow (0,1) three — and
    // the jiangshi escorting her from
    // the bamboo at (4,4) is hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 1; run.heroes[1].y = 2; // archer, queued two out
    run.heroes[2].x = 0; run.heroes[2].y = 1; // widow, queued three out
    run.heroes[3].x = 0; run.heroes[3].y = 6; // monk, off both slants
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the diagfileside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4; // packmate, slant-pressed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⧉ Diagfileside Prey: she screens her slant-pressed sister, hunted +10%/+2. Break the file or finish her!');
  } else if (shot === 'diagcorridorside') {
    // chapter I stage: the packmate
    // at (3,4) is capped at both ends
    // of her northwest-southeast
    // slant — archer (1,2) two steps
    // out, widow (5,6) two steps the
    // other way — and the jiangshi
    // escorting her from the bamboo
    // at (4,4) is hunted +10%/+2;
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 1; run.heroes[1].y = 2; // archer, northwest end
    run.heroes[2].x = 5; run.heroes[2].y = 6; // widow, southeast end
    run.heroes[3].x = 0; run.heroes[3].y = 6; // monk, off the SW slant
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the diagcorridorside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4; // packmate, slant-capped
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⤢ Diagcorridorside Prey: she screens her slant-capped sister, hunted +10%/+2. Break an end or finish her!');
  } else if (shot === 'echelonside') {
    // chapter I stage: the packmate
    // at (3,4) is stepped by an
    // echelon stair — archer (5,5) a
    // knight's move out, widow (7,6)
    // exactly twice that offset —
    // and the jiangshi escorting her
    // from the bamboo at (4,4) is
    // hunted +10%/+2; forecast names
    // it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 5; run.heroes[1].y = 5; // archer, first step
    run.heroes[2].x = 7; run.heroes[2].y = 6; // widow, second step
    run.heroes[3].x = 0; run.heroes[3].y = 7; // monk, clear of it
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the echelonside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4; // packmate, echelon-stepped
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⧗ Echelonside Prey: she screens her echelon-stepped sister, hunted +10%/+2. Break the stair or finish her!');
  } else if (shot === 'camelside') {
    // chapter I stage: the packmate
    // at (3,4) is pressed by camel
    // riders — widow (0,3) three
    // west and one north, archer
    // (2,1) one west and three
    // north — and the jiangshi
    // escorting her from the bamboo
    // at (4,4) is hunted +10%/+2;
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 2; run.heroes[1].y = 1; // archer, camel rider
    run.heroes[2].x = 0; run.heroes[2].y = 3; // widow, camel rider
    run.heroes[3].x = 0; run.heroes[3].y = 7; // monk, clear of it
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the camelside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4; // packmate, camel-pressed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🐫 Camelside Prey: she screens her camel-pressed sister, hunted +10%/+2. Break the leap or finish her!');
  } else if (shot === 'fanside') {
    // chapter I stage: the packmate
    // at (3,4) has the fan opened
    // west of her — widow (2,2),
    // archer (0,4), monk (2,4), all
    // three tiles out — and the
    // jiangshi escorting her from
    // the bamboo at (4,4) is hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 4; run.heroes[0].y = 3; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 4; // archer, fan west
    run.heroes[2].x = 2; run.heroes[2].y = 2; // widow, fan west
    run.heroes[3].x = 2; run.heroes[3].y = 4; // monk, fan west
    run.foes[0].x = 4; run.foes[0].y = 4; // jiangshi, at the fanside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4; // packmate, fanned
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🪭 Fanside Prey: she screens her fanned sister, hunted +10%/+2. Break the fan or finish her!');
  } else if (shot === 'ringside') {
    // chapter I stage: the packmate
    // at (3,4) is ringed by three
    // hunters two tiles out — the
    // knight southwest at (2,5), the
    // widow north at (3,2), the monk
    // northeast at (4,3) — and the
    // jiangshi escorting her at the
    // ringside (3,5) is hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 2; run.heroes[0].y = 5; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 7; // archer, clear
    run.heroes[2].x = 3; run.heroes[2].y = 2; // widow, ring north
    run.heroes[3].x = 4; run.heroes[3].y = 3; // monk, ring northeast
    run.foes[0].x = 3; run.foes[0].y = 5; // jiangshi, at the ringside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4; // packmate, ringed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 0; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('◎ Ringside Prey: she screens her ringed sister, hunted +10%/+2. Break the ring or finish her!');
  } else if (shot === 'fileside') {
    // chapter I stage: the packmate
    // at (3,4) has two hunters
    // queued in file down her lane —
    // the widow two east at (5,4),
    // the monk three east at (6,4)
    // — and the jiangshi escorting
    // her at the fileside (3,5) is
    // hunted +10%/+2; forecast
    // names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 2; run.heroes[0].y = 5; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 7; // archer, clear
    run.heroes[2].x = 5; run.heroes[2].y = 4; // widow, queued two east
    run.heroes[3].x = 6; run.heroes[3].y = 4; // monk, queued three east
    run.foes[0].x = 3; run.foes[0].y = 5; // jiangshi, at the fileside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 3; run.foes[1].y = 4; // packmate, file-queued
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 0; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('≣ Fileside Prey: she screens her file-queued sister, hunted +10%/+2. Break the file or finish her!');
  } else if (shot === 'knightedside') {
    // chapter I stage: the packmate at
    // (8,4) is pressed by two riders —
    // the widow a knight's leap north
    // at (9,2), the monk a knight's
    // leap east at (10,5) — and the
    // jiangshi escorting her at the
    // knightedside (7,4) is hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 2; run.heroes[1].y = 7; // archer, clear
    run.heroes[2].x = 9; run.heroes[2].y = 2; // widow, rider north
    run.heroes[3].x = 10; run.heroes[3].y = 5; // monk, rider east
    run.foes[0].x = 7; run.foes[0].y = 4; // jiangshi, at the knightedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 4; // packmate, knight-pressed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 0; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('♞ Knightedside Prey: she screens her knight-pressed sister, hunted +10%/+2. Break the press or finish her!');
  } else if (shot === 'xcrossside') {
    // chapter I stage: the packmate at
    // (8,4) is caught in an X — the
    // archer holds her north-west
    // diagonal from (5,1), the widow
    // her south-west diagonal from
    // (5,7) — and the jiangshi
    // escorting her at the xcrossside
    // (7,4) is hunted +10%/+2;
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, striking
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 5; run.heroes[1].y = 1; // archer, NW lane
    run.heroes[2].x = 5; run.heroes[2].y = 7; // widow, SW lane
    run.heroes[3].x = 2; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 7; run.foes[0].y = 4; // jiangshi, at the xcrossside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 4; // packmate, X-caught
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i + 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('╳ Xcrossside Prey: she screens her X-caught sister, hunted +10%/+2. Break a lane or finish her!');
  } else if (shot === 'corridorside') {
    // chapter I stage: the packmate at
    // (8,4) is caught in a corridor —
    // the knight holds her row's west
    // end from (6,4), the widow the
    // east end from (10,4) — and the
    // jiangshi escorting her at the
    // corridorside (7,4) is hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, west end
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 7; // archer, clear
    run.heroes[2].x = 10; run.heroes[2].y = 4; // widow, east end
    run.heroes[3].x = 2; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 7; run.foes[0].y = 4; // jiangshi, at the corridorside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 4; // packmate, corridor-caught
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i + 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('↔ Corridorside Prey: she screens her corridor-caught sister, hunted +10%/+2. Open an end or finish her!');
  } else if (shot === 'crosslineside') {
    // chapter I stage: the packmate at
    // (8,4) is pinned in a crossline —
    // the knight sights down her row
    // from (6,4), the archer down her
    // column from (8,1) — and the
    // jiangshi escorting her at the
    // crosslineside (7,4) is hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, row lane
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 8; run.heroes[1].y = 1; // archer, column lane
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 2; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 7; run.foes[0].y = 4; // jiangshi, at the crosslineside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 4; // packmate, crosslined
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i + 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('✚ Crosslineside Prey: she screens her crosslined sister, hunted +10%/+2. Break a lane or finish her!');
  } else if (shot === 'stackedside') {
    // chapter I stage: the packmate at
    // (8,4) burns, bleeds and drags a
    // slowed foot — three seals at once
    // — and the jiangshi escorting her
    // at the stackedside (7,4) is hunted
    // +10%/+2 on top of the three
    // single-seal sides; forecast names
    // it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 2; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 7; run.foes[0].y = 4; // jiangshi, at the stackedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 4; // packmate, three seals
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].burn = 2; run.foes[1].bleed = 2;
    run.foes[1].slow = 2;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i + 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🗂 Stackedside Prey: she screens her three-sealed sister, hunted +10%/+2 more. Cleanse a seal or finish her!');
  } else if (shot === 'diagonalside') {
    // chapter I stage: the packmate at
    // (8,4) is corner-pressed by archer
    // (9,3) and widow (9,5), and the
    // jiangshi escorting her straight
    // at the diagonalside (7,4) is
    // hunted +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 9; run.heroes[1].y = 3; // archer, NE corner
    run.heroes[2].x = 9; run.heroes[2].y = 5; // widow, SE corner
    run.heroes[3].x = 0; run.heroes[3].y = 7; // monk, far off
    run.foes[0].x = 7; run.foes[0].y = 4; // jiangshi, at the diagonalside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 4; // packmate, corner-pressed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i + 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('◥ Diagonalside Prey: she holds the straight side beside her corner-pressed sister, hunted +10%/+2. Finish her!');
  } else if (shot === 'encircledside') {
    // chapter I stage: the packmate at
    // (8,4) is ringed by archer (8,3),
    // widow (8,5) and monk (9,4), and
    // the jiangshi escorting her at the
    // encircledside (7,4) is hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 8; run.heroes[1].y = 3; // archer, north presser
    run.heroes[2].x = 8; run.heroes[2].y = 5; // widow, south presser
    run.heroes[3].x = 9; run.heroes[3].y = 4; // monk, east presser
    run.foes[0].x = 7; run.foes[0].y = 4; // jiangshi, at the encircledside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 4; // packmate, ringed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i + 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⭕ Encircledside Prey: she holds the last open tile beside her ringed sister, hunted +10%/+2. Finish her!');
  } else if (shot === 'graveyardside') {
    // chapter I stage: two fallen ghosts
    // lie at (9,4) and (8,3), the
    // packmate keeps double vigil
    // between them at (8,4), and the
    // jiangshi escorting her at the
    // graveyardside (7,4) is hunted
    // +10%/+2 over corpseside;
    // forecast names both
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 2; run.heroes[1].y = 6; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 6; // widow, clear
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 7; run.foes[0].y = 4; // jiangshi, at the graveyardside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 4; // packmate, keeping double vigil
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[2].x = 9; run.foes[2].y = 4; // the fallen, east grave
    run.foes[2].hp = 0; run.foes[2].alive = false;
    run.foes[3].x = 8; run.foes[3].y = 3; // the fallen, north grave
    run.foes[3].hp = 0; run.foes[3].alive = false;
    run.foes.forEach((u, i) => {
      if (i > 3) { u.x = 10; u.y = i + 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⚰ Graveyardside Prey: she escorts the double vigil, hunted +10%/+2 more. Finish her!');
  } else if (shot === 'corpseside') {
    // chapter I stage: a fallen ghost
    // lies at (9,4), the packmate keeps
    // vigil beside her at (8,4), and the
    // jiangshi escorting the mourner at
    // the corpseside (7,4) is hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 2; run.heroes[1].y = 6; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 6; // widow, clear
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 7; run.foes[0].y = 4; // jiangshi, at the corpseside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 4; // packmate, keeping vigil
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[2].x = 9; run.foes[2].y = 4; // the fallen, by the grave
    run.foes[2].hp = 0; run.foes[2].alive = false;
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 10; u.y = i + 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🕯 Corpseside Prey: she escorts the mourner, hunted +10%/+2. Finish her!');
  } else if (shot === 'gateside') {
    // chapter I stage with the tower
    // gate painted at (8,4): the packmate
    // holds it and the jiangshi escorting
    // her at the gateside (7,4) is hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.map[4][8] = 'G';
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 2; run.heroes[1].y = 6; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 6; // widow, clear
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 7; run.foes[0].y = 4; // jiangshi, at the gateside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 4; // packmate, holding the gate
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i + 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🏯 Gateside Prey: she escorts the gatekeeper, hunted +10%/+2. Finish her!');
  } else if (shot === 'retracedside') {
    // chapter I: the packmate doubled
    // back to (8,4) and the jiangshi
    // escorting her at the retracedside
    // (7,4) is hunted +10%/+2; forecast
    // names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 2; run.heroes[1].y = 6; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 6; // widow, clear
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 7; run.foes[0].y = 4; // jiangshi, at the retracedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 4; // packmate, doubled back
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].retraced = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i + 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('👣 Retracedside Prey: she escorts the doubled-back sister, hunted +10%/+2. Finish her!');
  } else if (shot === 'boxedside') {
    // chapter I: the packmate is sealed
    // at (8,4) — widow north, a doll
    // east, a doll south, the jiangshi
    // herself west — and the jiangshi
    // escorting her at the boxedside
    // (7,4) is hunted +10%/+2; forecast
    // names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 2; run.heroes[1].y = 6; // archer, clear
    run.heroes[2].x = 8; run.heroes[2].y = 3; // widow, seals the north
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 7; run.foes[0].y = 4; // jiangshi, at the boxedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 4; // packmate, sealed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[2].x = 9; run.foes[2].y = 4; // seals the east
    run.foes[3].x = 8; run.foes[3].y = 5; // seals the south
    run.foes.forEach((u, i) => {
      if (i > 3) { u.x = 10; u.y = i + 2; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('📦 Boxedside Prey: she escorts the sealed sister, hunted +10%/+2. Finish her!');
  } else if (shot === 'alcoveside') {
    // chapter I: the packmate is pocketed
    // at (8,4) — widow north, archer east,
    // the jiangshi herself west, south
    // mouth open — and the jiangshi
    // escorting her at the alcoveside
    // (7,4) is hunted +10%/+2; forecast
    // names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 6; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 2; run.heroes[1].y = 6; // archer, clear
    run.heroes[2].x = 8; run.heroes[2].y = 3; // widow, seals the north
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 7; run.foes[0].y = 4; // jiangshi, at the alcoveside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 4; // packmate, pocketed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[2].x = 9; run.foes[2].y = 4; // seals the east
    run.foes.forEach((u, i) => {
      if (i > 2) { u.x = 8 + i; u.y = 7; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🪺 Alcoveside Prey: she escorts the pocketed sister, hunted +10%/+2. Finish her!');
  } else if (shot === 'rimside') {
    // chapter I: the packmate stands on
    // the rim at (0,2) — the jiangshi
    // escorting her at the rimside (1,2)
    // is hunted +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 2; run.heroes[0].y = 2; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = -1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 0;
    run.heroes[1].x = 5; run.heroes[1].y = 3; // archer, clear
    run.heroes[2].x = 5; run.heroes[2].y = 4; // widow, clear
    run.heroes[3].x = 8; run.heroes[3].y = 4; // monk, clear
    run.foes[0].x = 1; run.foes[0].y = 2; // jiangshi, at the rimside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = 1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 0; run.foes[1].y = 2; // packmate, heels over the drop
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 9; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🧭 Rimside Prey: she escorts the rim-standing sister, hunted +10%/+2. Finish her!');
  } else if (shot === 'wallside') {
    // chapter II: the packmate hugs the
    // stone wall at (6,2) — the jiangshi
    // escorting her at the wallside (6,1)
    // is hunted +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 7; run.heroes[0].y = 1; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = -1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 10; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 1; // jiangshi, at the wallside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = 1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 2; // packmate, shoulder to stone
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🏰 Wallside Prey: she escorts the wall-hugging sister, hunted +10%/+2. Finish her!');
  } else if (shot === 'stancecoolingside') {
    // chapter I: the packmate's brace is
    // spent at (8,2), stance still cooling
    // — the doll escorting her at the
    // stancecoolingside is hunted +10%/+2;
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 7; run.heroes[0].y = 3; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 10; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 8; run.foes[0].y = 3; // doll, at the stancecoolingside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 2; // packmate, brace spent
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].guardCd = 2;
    run.foes[1].guarding = false;
    run.foes[1].taunting = false;
    run.foes[1].warding = false;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🪫 Stancecoolingside Prey: she escorts the spent sister, hunted +10%/+2. Finish her!');
  } else if (shot === 'coolingside') {
    // chapter I: the packmate's signature
    // still cools at (8,2), sigil dim —
    // the doll escorting her at the
    // coolingside is hunted +10%/+2;
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 7; run.heroes[0].y = 3; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 10; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 8; run.foes[0].y = 3; // doll, at the coolingside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 2; // packmate, still cooling
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].cd = 2; run.foes[1].caster = false;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🧊 Coolingside Prey: she escorts the cooling sister, hunted +10%/+2. Finish her!');
  } else if (shot === 'shrineside') {
    // chapter I: the packmate kneels at the
    // wayside shrine at (9,3), incense
    // curling — the doll escorting her at
    // the shrine's edge is shrineside prey,
    // hunted +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 7; run.heroes[0].y = 3; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 10; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 8; run.foes[0].y = 3; // doll, at the shrineside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 9; run.foes[1].y = 3; // packmate, at the shrine
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⛩ Shrineside Prey: she escorts the shrine-kneeler, hunted +10%/+2. Finish her!');
  } else if (shot === 'bridgeside') {
    // chapter I: the packmate crosses the
    // paper bridge at (5,3), planks creaking
    // — the doll escorting her at the bridge
    // end is bridgeside prey, hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 3; run.heroes[0].y = 3; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 10; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, at the bridgeside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 5; run.foes[1].y = 3; // packmate, on the bridge
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🌉 Bridgeside Prey: she escorts the bridge-crosser, hunted +10%/+2. Finish her!');
  } else if (shot === 'bambooside') {
    // chapter I: the packmate hides in the
    // bamboo at (4,4), stalks rustling — the
    // doll escorting her at the bambooside
    // is bambooside prey, hunted +10%/+2;
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 2; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 10; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 3; run.foes[0].y = 4; // doll, at the bambooside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 4; run.foes[1].y = 4; // packmate, in the bamboo
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🎋 Bambooside Prey: she escorts the grove-hider, hunted +10%/+2. Finish her!');
  } else if (shot === 'hilltopside') {
    // chapter I: the packmate holds the
    // lantern hill at (1,3), crest planted —
    // the doll escorting her at the
    // hilltopside is hilltopside prey, hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 3; run.heroes[0].y = 3; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = -1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 10; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 2; run.foes[0].y = 3; // doll, at the hilltopside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = 1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 1; run.foes[1].y = 3; // packmate, on the hill
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⛰ Hilltopside Prey: she escorts the crest-holder, hunted +10%/+2. Finish her!');
  } else if (shot === 'quaffedside') {
    // chapter I: the packmate below the doll
    // just quaffed a draught, flask still
    // raised — the doll escorting her at the
    // quaffedside is quaffedside prey, hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the quaffedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, quaffed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].quaffed = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🧪 Quaffedside Prey: she escorts the gulping packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'windedside') {
    // chapter I: the packmate below the doll
    // just caught her second wind over a
    // kill, breath still ragged — the doll
    // escorting her at the windedside is
    // windedside prey, hunted +10%/+2;
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the windedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, winded
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].winded = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🌬 Windedside Prey: she escorts the panting packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'casterside') {
    // chapter I: the packmate below the doll
    // just worked her signature, sigil still
    // flared — the doll escorting her at the
    // casterside is casterside prey, hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the casterside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, just cast
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].caster = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🔮 Casterside Prey: she escorts the freshly cast packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'postslipside') {
    // chapter I: the packmate below the doll
    // just abandoned her post, empty watch
    // swinging — the doll escorting her at
    // the postslipside is postslipside prey,
    // hunted +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the postslipside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, just slipped
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].postslip = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🚪 Postslipside Prey: she escorts the freshly slipped packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'fedside') {
    // chapter I: the packmate below the doll
    // just fed by drain, mouth still wet —
    // the doll escorting her at the fedside
    // is fedside prey, hunted +10%/+2;
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the fedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, just fed
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].fed = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🍽 Fedside Prey: she escorts the freshly fed packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'mendedside') {
    // chapter I: the packmate below the doll
    // was just mended, bandage bright — the
    // doll escorting her at the mendedside
    // is mendedside prey, hunted +10%/+2;
    // forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the mendedside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, just mended
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].mended = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🩹 Mendedside Prey: she escorts the bandaged packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'tapside') {
    // chapter I: the packmate below the doll
    // loosed a second main strike, rhythm
    // read — the doll escorting her at the
    // tapside is tapside prey, hunted
    // +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the tapside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, struck twice
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].doubleTap = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🥁 Tapside Prey: she escorts the drumming packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'counteredside') {
    // chapter I: the packmate below the doll
    // just ate a counterattack, blade still
    // ringing — the doll escorting her at
    // the counteredside is counteredside
    // prey, hunted +10%/+2; forecast names it
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, clear
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, at the counteredside
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 5; // packmate, just countered
    run.foes[1].hp = 24; run.foes[1].maxhp = 24;
    run.foes[1].countered = true;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('↩ Counteredside Prey: she escorts the ringing packmate, hunted +10%/+2. Finish her!');
  } else if (shot === 'graveyard') {
    // chapter I: two fallen ghosts lie marked 🪦
    // above and below the doll — graveyard prey,
    // hunted a further +10%/+2 on top of the
    // grave-side hunt; the forecast names both
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, between graves
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 6; run.foes[1].y = 6; // packmate, not lone
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    run.foes[2].x = 6; run.foes[2].y = 3; // fallen, marked
    run.foes[2].hp = 0; run.foes[2].alive = false;
    run.foes[3].x = 6; run.foes[3].y = 5; // fallen, marked
    run.foes[3].hp = 0; run.foes[3].alive = false;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⚰ Graveyard Prey: she stands between two graves, hunted +10%/+2 more. Finish her!');
  } else if (shot === 'fresh') {
    // chapter I: the doll was just cut by a main
    // strike and still flinches — fresh wound prey,
    // hunted +10%/+2 until her side acts; the
    // forecast names the wound and the pile-on
    run.opening.hero = false;
    run.turn = 3;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, fresh-cut
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].fresh = true;
    run.foes[1].x = 6; run.foes[1].y = 6; // packmate, not lone
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('💢 Fresh Wound Prey: she still flinches from the cut, hunted +10%/+2. Pile on!');
  } else if (shot === 'rampage') {
    // chapter I: the doll has felled two wardens
    // this chapter and carries the rampage openly
    // — hunted +10%/+2 for the rest of the
    // chapter; the forecast names the rampage
    run.opening.hero = false;
    run.turn = 4;
    run.heroes[0].x = 5; run.heroes[0].y = 4; // knight, beside her
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 3; run.heroes[3].y = 6; // monk, in earshot
    run.foes[0].x = 6; run.foes[0].y = 4; // doll, rampaging
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].rampage = 2;
    run.foes[1].x = 6; run.foes[1].y = 6; // packmate, not lone
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🗡 Rampage Prey: she has felled two this chapter, hunted +10%/+2. Finish her!');
  } else if (shot === 'boxed') {
    // chapter I: the doll is penned in the corner
    // — two board edges and two warden bodies seal
    // all four sides, so she is boxed prey hunted
    // +10%/+2 on top of cornered; the forecast
    // names the box
    run.opening.hero = false;
    run.turn = 4;
    run.heroes[0].x = 1; run.heroes[0].y = 0; // knight, east body
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = -1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 5; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 5; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 0; run.heroes[3].y = 1; // monk, south body
    run.foes[0].x = 0; run.foes[0].y = 0; // doll, boxed in corner
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 1; run.foes[1].y = 1; // packmate, in earshot
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i + 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('📦 Boxed Prey: all four sides are sealed, hunted +10%/+2. Strike!');
  } else if (shot === 'brokenranks') {
    // chapter I: half the paper host already lies
    // in graves along the east edge — three
    // standing of six — so the doll is broken
    // ranks prey hunted +10%/+2; the forecast
    // names the rout
    run.opening.hero = false;
    run.turn = 4;
    run.heroes[0].x = 7; run.heroes[0].y = 4; // knight, west of doll
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 0; run.heroes[2].y = 7; // widow, clear
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 8; run.foes[0].y = 4; // doll, broken ranks
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 5; // packmate, in earshot
    run.foes[2].x = 10; run.foes[2].y = 0; // last standing ghost
    run.foes.forEach((u, i) => {
      if (i > 2) { u.alive = false; u.hp = 0; u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('⚑ Broken Ranks: half the host has fallen, hunted +10%/+2. Strike!');
  } else if (shot === 'alcove') {
    // chapter I: the doll stands in a three-sided
    // pocket — knight west, widow north, packmate
    // south, only the east mouth open — so she is
    // alcove prey hunted +10%/+2; the forecast
    // names the pocket
    run.opening.hero = false;
    run.turn = 4;
    run.heroes[0].x = 7; run.heroes[0].y = 4; // knight, west of doll
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 0; run.heroes[1].y = 0; // archer, clear
    run.heroes[2].x = 8; run.heroes[2].y = 3; // widow, north side
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 8; run.foes[0].y = 4; // doll, in the alcove
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 8; run.foes[1].y = 5; // packmate, south side
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 2; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🕳 Alcove Prey: three sides are closed, hunted +10%/+2. Strike!');
  } else if (shot === 'doubletap') {
    // chapter I: the doll already swung twice on
    // the ghosts' phase and the knight has struck
    // once this phase, so the forecast names the
    // doll double-tap prey and promises ✌? on the
    // knight's second swing
    run.opening.hero = false;
    run.turn = 4;
    run.heroes[0].x = 7; run.heroes[0].y = 4; // knight
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 1;
    run.heroes[0].charge = 1; run.heroes[0].struck = true;
    run.heroes[1].x = 8; run.heroes[1].y = 3; // archer, answering
    run.heroes[2].x = 1; run.heroes[2].y = 6; // widow, clear
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 8; run.foes[0].y = 4; // doll, double-tap prey
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].doubleTap = true;
    run.foes.forEach((u, i) => {
      if (i > 0) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('✌ Double-Tap Prey: the second swing is hunted +10%/+2. Strike!');
  } else if (shot === 'dodged') {
    // chapter I: the doll slipped a blow on the
    // ghosts' phase, so the forecast names her
    // dodged prey and the knight hunts the slip
    run.opening.hero = false;
    run.turn = 4;
    run.heroes[0].x = 7; run.heroes[0].y = 4; // knight
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 8; run.heroes[1].y = 3; // archer, answering
    run.heroes[2].x = 1; run.heroes[2].y = 6; // widow, clear
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 8; run.foes[0].y = 4; // doll, dodged prey
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].dodged = true;
    run.foes.forEach((u, i) => {
      if (i > 0) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🍃 Dodged Prey: slipping the blow is hunted +10%/+2. Strike!');
  } else if (shot === 'countered') {
    // chapter I: the doll traded into the knight's
    // answer on the ghosts' phase, so the forecast
    // names her countered prey — and promises the
    // knight the same paint if her answer lands
    run.opening.hero = false;
    run.turn = 4;
    run.heroes[0].x = 7; run.heroes[0].y = 4; // knight
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 8; run.heroes[1].y = 3; // archer, answering
    run.heroes[2].x = 1; run.heroes[2].y = 6; // widow, clear
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 8; run.foes[0].y = 4; // doll, countered prey
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].countered = true;
    run.foes.forEach((u, i) => {
      if (i > 0) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🪃 Countered Prey: eating the answer is hunted +10%/+2. Strike!');
  } else if (shot === 'hustled') {
    // chapter I: the doll dashed twice on the
    // ghosts' phase, so the forecast names her
    // hustled prey beside the knight
    run.opening.hero = false;
    run.turn = 4;
    run.heroes[0].x = 7; run.heroes[0].y = 4; // knight
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 8; run.heroes[1].y = 3; // archer, answering
    run.heroes[2].x = 1; run.heroes[2].y = 6; // widow, clear
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 8; run.foes[0].y = 4; // doll, hustled prey
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].moved = true;
    run.foes[0].hustled = true;
    run.foes.forEach((u, i) => {
      if (i > 0) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🏃 Hustled Prey: dashing twice is hunted +10%/+2. Strike!');
  } else if (shot === 'skirmish') {
    // chapter I: the doll struck and slipped away
    // on the ghosts' phase, so the forecast names
    // her skirmish prey beside the knight
    run.opening.hero = false;
    run.turn = 4;
    run.heroes[0].x = 7; run.heroes[0].y = 4; // knight
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 8; run.heroes[1].y = 3; // archer, answering
    run.heroes[2].x = 1; run.heroes[2].y = 6; // widow, clear
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 8; run.foes[0].y = 4; // doll, skirmish prey
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].struck = true;
    run.foes[0].skirmished = true;
    run.foes.forEach((u, i) => {
      if (i > 0) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🐇 Skirmish Prey: strike-and-run is hunted +10%/+2. Strike!');
  } else if (shot === 'postslip') {
    // chapter I: the doll set her watch and then
    // slipped off the post on the ghosts' phase, so
    // the forecast names her post-slip prey beside
    // the knight
    run.opening.hero = false;
    run.turn = 4;
    run.heroes[0].x = 7; run.heroes[0].y = 4; // knight
    run.heroes[0].hp = 40; run.heroes[0].maxhp = 40;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].charge = 1;
    run.heroes[1].x = 8; run.heroes[1].y = 3; // archer, answering
    run.heroes[2].x = 1; run.heroes[2].y = 6; // widow, clear
    run.heroes[3].x = 1; run.heroes[3].y = 7; // monk, clear
    run.foes[0].x = 8; run.foes[0].y = 4; // doll, post-slip prey
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].postslip = true;
    run.foes.forEach((u, i) => {
      if (i > 0) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🚪 Post-slip Prey: abandoning a post is hunted +10%/+2. Strike!');
  } else if (shot === 'cardwrap') {
    // chapter I: the doll carries nearly every
    // status and prey mark at once — her unit card
    // and the forecast fold the tag lines into the
    // panel with a "+ N more" tail instead of
    // painting past the edge
    run.opening.hero = false;
    const k = run.heroes[0], d = run.foes[0];
    k.x = 5; k.y = 4; k.hp = 60; k.maxhp = 60;
    k.face = 1; k.ap = 2; k.charge = 1;
    k.burn = 2; k.bleed = 2; k.slow = 2;
    k.shaken = 1; k.suppressed = 1; k.staggered = 1;
    k.marked = 2; k.sundered = 2; k.fortune = true;
    k.momentum = true; k.blooded = true;
    run.heroes[1].x = 0; run.heroes[1].y = 0;
    run.heroes[2].x = 0; run.heroes[2].y = 7;
    run.heroes[3].x = 2; run.heroes[3].y = 7;
    d.x = 6; d.y = 4; d.hp = 60; d.maxhp = 60;
    d.face = -1; d.ap = 0; d.charge = 3; d.heavy = true;
    d.shield = 6; d.burn = 2; d.bleed = 2; d.slow = 2;
    d.shaken = 1; d.suppressed = 1; d.staggered = 1;
    d.marked = 2; d.sundered = 2; d.inspired = 1;
    d.overwatch = true; d.guarding = true;
    d.aiming = true; d.fortune = true; d.momentum = true;
    d.taunting = true; d.warding = true;
    d.blooded = true; d.shoved = true; d.slammed = true;
    d.splashed = true; d.swapped = true; d.critter = true;
    d.caster = true; d.quaffed = true; d.mended = true;
    d.fed = true; d.reacted = true; d.rooted = true;
    d.winded = true; d.waited = true; d.whiffed = true;
    d.retraced = true; d.cd = 2; d.guardCd = 1;
    d.grudgeId = k.id; d.comboId = k.id; d.rng = [2, 3];
    run.foes[1].x = 6; run.foes[1].y = 6;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(k);
    hoverUnit = d;
    forecastPair = [k, d, forecast(run, k, d)];
    log('🗂 Card Wrap: every mark at once, folded into the panel.');
  } else if (shot === 'critter') {
    // chapter I: the doll just crit a warden and
    // stands lantern-wide; the knight hunts it
    // deeper, and her own crit would paint her too
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[3].x = 3; run.heroes[3].y = 5;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, critter
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[0].critter = true;
    run.foes[1].x = 5; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🎇 Critter Prey: a foe that just crit is hunted +10%/+2. Crit from safety — yours are hunted too!');
  } else if (shot === 'swapped') {
    // chapter I: the knight just traded places
    // with the monk and still finds her footing;
    // the doll's forecast hunts her for it
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].swapped = true;
    run.heroes[3].x = 3; run.heroes[3].y = 5;
    run.heroes[3].swapped = true;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0;
    run.foes[1].x = 5; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.foes[0], run.heroes[0],
      forecast(run, run.foes[0], run.heroes[0])];
    log('🔀 Swapped Prey: both wardens who swapped are hunted +10%/+2 until your next phase!');
  } else if (shot === 'swapped') {
    // chapter I: the knight just traded places
    // with the monk and still finds her footing;
    // the doll's forecast hunts her for it
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.heroes[0].swapped = true;
    run.heroes[3].x = 3; run.heroes[3].y = 5;
    run.heroes[3].swapped = true;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0; run.foes[0].heavy = true;
    run.foes[1].x = 5; run.foes[1].y = 3;
    run.foes.forEach((u, i) => {
      if (i > 1) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.foes[0], run.heroes[0],
      forecast(run, run.foes[0], run.heroes[0])];
    log('🔀 Swapped Prey: both wardens who swapped are hunted +10%/+2 until your next phase!');
  } else if (shot === 'lone') {
    // chapter I: the doll lunged beyond call of
    // her pack — every other ghost is far east —
    // and the knight's forecast names her lone
    // prey in the lantern dark
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.foes[0].x = 4; run.foes[0].y = 3; // doll, alone
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].ap = 2;
    run.foes[0].charge = 0;
    run.foes.forEach((u, i) => {
      if (i > 0) { u.x = 10; u.y = i - 1; }
    });
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🐺 Lone Prey: a foe beyond call of its pack is hunted +10%/+2. Keep a friend within 2 tiles!');
  } else if (shot === 'splashed') {
    // chapter I: the doll was just dashed against
    // the black water and stands soaked on the
    // bank — the knight's forecast names her
    // hunted, lantern hissing
    run.opening.hero = false;
    run.heroes[0].x = 3; run.heroes[0].y = 1;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.foes[0].x = 4; run.foes[0].y = 1; // doll on the bank
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].splashed = true;
    // packmate within call: splashed, not also lone
    run.foes[1].x = 5; run.foes[1].y = 0;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('💦 Splashed Prey: a foe dashed on black water is hunted +10%/+2. Splash first, pour in!');
  } else if (shot === 'slammed') {
    // chapter I: the doll was just crashed into
    // the rim and stands winded — the knight's
    // forecast names her hunted, breath gone
    run.opening.hero = false;
    run.heroes[0].x = 7; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.foes[0].x = 8; run.foes[0].y = 3; // doll
    run.foes[0].hp = 24; run.foes[0].maxhp = 24;
    run.foes[0].face = -1; run.foes[0].slammed = true;
    run.foes[1].x = 10; run.foes[1].y = 0;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🧱 Slammed Prey: a foe crashed into stone is hunted +10%/+2. Slam first, pour in!');
  } else if (shot === 'shoved') {
    // chapter I: the doll was just driven back and
    // stands off-balance — the knight's forecast
    // names her hunted, lantern still swinging
    run.opening.hero = false;
    run.heroes[0].x = 5; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.foes[0].x = 6; run.foes[0].y = 3; // doll
    run.foes[0].hp = 20; run.foes[0].maxhp = 20;
    run.foes[0].face = -1; run.foes[0].shoved = true;
    run.foes[1].x = 10; run.foes[1].y = 0;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🫸 Shoved Prey: a foe driven one tile back is hunted +10%/+2. Shove first, pour in!');
  } else if (shot === 'spent') {
    // chapter I: the doll already acted deep and
    // stands spent — the knight's forecast names
    // her hunted, lantern guttering
    run.opening.hero = false;
    run.heroes[0].x = 5; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.foes[0].x = 6; run.foes[0].y = 3; // doll
    run.foes[0].hp = 20; run.foes[0].maxhp = 20;
    run.foes[0].face = -1; run.foes[0].ap = 0;
    run.foes[1].x = 10; run.foes[1].y = 0;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🪫 Spent Prey: a foe with no AP left is hunted +10%/+2. Keep 1 AP, or finish first!');
  } else if (shot === 'stirred') {
    // chapter I: the doll took a short step and has
    // not struck — the knight's forecast names her
    // stirred, lantern still swinging
    run.opening.hero = false;
    run.heroes[0].x = 5; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1; run.heroes[0].ap = 2;
    run.foes[0].x = 6; run.foes[0].y = 3; // doll
    run.foes[0].hp = 20; run.foes[0].maxhp = 20;
    run.foes[0].face = -1; run.foes[0].charge = 2;
    run.foes[1].x = 10; run.foes[1].y = 0;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('👣 Stirred Prey: a foe who moved 1-2 tiles and has not struck is hunted +10%/+2!');
  } else if (shot === 'lastlantern') {
    // chapter I: dawn spent, one AP left — the
    // knight's forecast crit line names the dusk
    run.opening.hero = false;
    run.heroes[0].x = 5; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1; run.heroes[0].ap = 1;
    run.foes[0].x = 6; run.foes[0].y = 3; // doll
    run.foes[0].hp = 20; run.foes[0].maxhp = 20;
    run.foes[0].face = -1;
    run.foes[1].x = 10; run.foes[1].y = 0;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🌇 Last Lantern: a strike on your last AP crits +20%. Move first, close deep!');
  } else if (shot === 'momentum') {
    // chapter I: the knight just landed a blow and
    // rides momentum; his next forecast names +10%/+2
    run.heroes[0].x = 5; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1; run.heroes[0].momentum = true;
    run.foes[0].x = 6; run.foes[0].y = 3; // doll
    run.foes[0].hp = 20; run.foes[0].maxhp = 20;
    run.foes[0].face = -1;
    run.foes[1].x = 10; run.foes[1].y = 0;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('💨 Momentum: a landed main strike banks +10% hit, +2 damage on the next. Lead sure, spend deep!');
  } else if (shot === 'bleed') {
    // chapter I: the doll already bleeds from a crit;
    // the forecast crit line promises the next wound
    run.heroes[0].x = 5; run.heroes[0].y = 3;
    run.heroes[0].hp = run.heroes[0].maxhp;
    run.heroes[0].face = 1;
    run.foes[0].x = 6; run.foes[0].y = 3; // doll
    run.foes[0].hp = 20; run.foes[0].maxhp = 20;
    run.foes[0].face = -1;
    run.foes[1].x = 7; run.foes[1].y = 2; // second doll, bleeding
    run.foes[1].hp = 20; run.foes[1].maxhp = 20;
    run.foes[1].face = -1;
    run.foes[1].bleed = 2;
    select(run.heroes[0]);
    hoverUnit = run.foes[0];
    forecastPair = [run.heroes[0], run.foes[0],
      forecast(run, run.heroes[0], run.foes[0])];
    log('🩸 Crit Bleed: a crit that leaves the foe standing bleeds it -2 HP for two phases!');
  } else if (shot !== 'boss') {
    // stage a readable mid-battle: move heroes up, wound a ghost
    run.heroes[0].x = 5; run.heroes[0].y = 3;
    run.heroes[1].x = 4; run.heroes[1].y = 4;
    run.heroes[2].x = 4; run.heroes[2].y = 2;
    run.heroes[3].x = 3; run.heroes[3].y = 3;
    run.foes[0].x = 6; run.foes[0].y = 3; run.foes[0].hp = 9;
    run.foes[4].x = 7; run.foes[4].y = 2;
    select(run.heroes[0]);
    if (shot === 'overwatch') {
      run.heroes[1].overwatch = true; run.heroes[1].ap = 1;
      run.heroes[2].overwatch = true; run.heroes[2].ap = 1;
      log('Archer watches the lane (overwatch).');
      log('Widow watches the lane (overwatch).');
    }
    if (shot === 'undo') {
      undoStack.push({ unit: run.heroes[0], x: 3, y: 3, face: 1, ap: 2, logLen: run.log.length });
      undoStack.push({ unit: run.heroes[1], x: 2, y: 4, face: 1, ap: 2, logLen: run.log.length });
      run.heroes[0].ap = 1; run.heroes[1].ap = 1;
      log('Lantern moves to stone floor.');
      log('Archer moves to bamboo grove.');
    }
    if (shot === 'zoc') {
      // knight faces the doll: amber chain tiles ring the ghost,
      // and the blue range honestly stops at its guard
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.foes[0].x = 7; run.foes[0].y = 3; run.foes[0].hp = 15;
      run.foes[4].x = 8; run.foes[4].y = 5;
      select(run.heroes[0]);
      log('Amber ⛓ tiles: a ghost guard ends the move there.');
    }
    if (shot === 'backstab') {
      // doll watches east; knight stands at its back, forecast live
      run.foes[0].face = 1;
      run.heroes[0].x = 5; run.heroes[0].y = 3;
      run.foes[0].x = 6; run.foes[0].y = 3; run.foes[0].hp = 15;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🗡 The doll watches east — strike its back: +10% hit, +3 damage.');
    }
    if (shot === 'shove') {
      // doll backed against the black water: forecast promises SPLASH
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.foes[0].x = 5; run.foes[0].y = 3; run.foes[0].hp = 15;
      run.map[3][6] = 'W';
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🌊 Black water at its back — a melee hit splashes for +6.');
    }
    if (shot === 'guard') {
      // front line braced; forecast shows the doll striking a guard
      run.heroes[0].guarding = true; run.heroes[0].ap = 1;
      run.heroes[3].guarding = true; run.heroes[3].ap = 1;
      hoverUnit = run.heroes[0];
      forecastPair = [run.foes[0], run.heroes[0], forecast(run, run.foes[0], run.heroes[0])];
      log('🛡 Guard: attackers -20% hit, -2 damage; counter +10%, +2.');
    }
    if (shot === 'morale') {
      // a doll just fell: its neighbours shake, forecast live
      run.foes[0].hp = 4;
      run.foes[4].x = 7; run.foes[4].y = 3; run.foes[4].shaken = 2;
      run.foes[1].x = 8; run.foes[1].y = 2; run.foes[1].shaken = 2;
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('💧 A fall shakes allies within 3 tiles: -15% hit.');
    }
    if (shot === 'bond') {
      // archer at the knight's shoulder: forecast names the bond
      run.heroes[1].x = 5; run.heroes[1].y = 4;
      run.foes[0].hp = 15;
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🤝 Bond: an ally beside the striker grants +10% hit.');
    }
    if (shot === 'charge') {
      // knight just ran four tiles: momentum live, forecast names it
      run.heroes[0].charge = 4; run.heroes[0].ap = 1;
      run.foes[0].hp = 15;
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('⚡ Charge: a 3+ tile approach strikes at +10% hit, +3 damage.');
    }
    if (shot === 'suppress') {
      // archer pins the doll at range; forecast names suppression
      run.heroes[1].x = 3; run.heroes[1].y = 3;
      run.foes[0].hp = 15; run.foes[4].suppressed = 2;
      select(run.heroes[1]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[1], run.foes[0], forecast(run, run.heroes[1], run.foes[0])];
      log('🎯 Suppression: a ranged hit pins the survivor (-15% hit, -1 movement).');
    }
    if (shot === 'mark') {
      // archer painted the doll; knight's forecast names the mark
      run.foes[0].hp = 15;
      run.foes[0].marked = 2; run.foes[0].markedBy = 'hero';
      run.foes[0].markerId = run.heroes[1].id;
      run.heroes[1].ap = 1;
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('✦ Mark: allies strike the painted ghost at +10% hit, +2 damage.');
    }
    if (shot === 'dual') {
      // archer at the knight's shoulder, in range of the doll:
      // the forecast names her free follow-up strike
      run.heroes[1].x = 5; run.heroes[1].y = 4;
      run.foes[0].hp = 15;
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('⚔⚔ Dual strike: the ally beside the striker follows up free.');
    }
    if (shot === 'triangle') {
      // knight's blade against the moth's talisman: edge live
      run.foes[4].x = 6; run.foes[4].y = 3; run.foes[4].hp = 13;
      hoverUnit = run.foes[4];
      forecastPair = [run.heroes[0], run.foes[4], forecast(run, run.heroes[0], run.foes[4])];
      log('🔺 Weapon triangle: Blade cuts Talisman (+10% hit, +2 damage).');
    }
    if (shot === 'swap') {
      // wounded archer beside the knight: swap tiles lit teal
      run.heroes[1].x = 5; run.heroes[1].y = 4; run.heroes[1].hp = 6;
      run.heroes[2].x = 4; run.heroes[2].y = 3;
      run.foes[0].hp = 15;
      toggleSwap(run.heroes[0]);
      log('⇄ Swap: trade places with an adjacent ally for 1 AP.');
    }
    if (shot === 'opp') {
      // knight beside the doll: retreat offers a parting blow
      run.foes[0].hp = 15;
      select(run.heroes[0]);
      log('🗡 Opportunity: retreat from the doll and it strikes (-15% hit).');
    }
    if (shot === 'double') {
      // archer (SPD 9) draws on the doll (SPD 5): forecast
      // promises the second strike after any counter
      run.heroes[1].x = 4; run.heroes[1].y = 3;
      run.heroes[0].x = 5; run.heroes[0].y = 5; // no flank/bond/dual clutter
      run.foes[0].hp = 15;
      select(run.heroes[1]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[1], run.foes[0], forecast(run, run.heroes[1], run.foes[0])];
      log('⏩ Doubling: 4+ SPD faster strikes twice — Archer 9 vs Doll 5.');
    }
    if (shot === 'desperate') {
      // knight cornered at low HP: forecast names the fury
      run.heroes[0].hp = Math.max(1, Math.floor(run.heroes[0].maxhp * 0.25));
      run.foes[0].hp = 15;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🔥 Desperation: at 30% HP or below, +15% hit, +2 damage, +10% crit.');
    }
    if (shot === 'wind') {
      // knight already moved (1 AP left) and faces a dying doll:
      // the forecast promises the second-wind refund on the kill
      run.heroes[0].ap = 1;
      run.foes[0].hp = 4;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('☀ Second wind: at 1 AP, the killing blow refunds +1 AP.');
    }
    if (shot === 'stagger') {
      // doll one blow from breaking: forecast names the stagger
      run.foes[0].poise = 8; run.foes[0].hp = 14;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('💫 Stagger: break poise (12) and it reels — 1 AP, -20% hit.');
    }
    if (shot === 'weather') {
      // round two: rain soaks the archer's bowstring at range;
      // the forecast names the sky, the top bar names the next
      run.turn = 2;
      run.heroes[1].x = 3; run.heroes[1].y = 3;
      run.heroes[0].x = 5; run.heroes[0].y = 5;
      run.heroes[3].x = 3; run.heroes[3].y = 5;
      run.foes[0].hp = 15;
      select(run.heroes[1]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[1], run.foes[0], forecast(run, run.heroes[1], run.foes[0])];
      log('🌧 Rain: ranged shots -15% hit, burn doused. Fog next round.');
    }
    if (shot === 'vantage') {
      // doll at half HP beside the knight: forecast warns it
      // counters before the knight's blow lands
      run.foes[0].maxhp = 30; run.foes[0].hp = 15;
      run.heroes[1].x = 4; run.heroes[1].y = 5;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('⚔ Vantage: at half HP or below, the defender strikes first!');
    }
    if (shot === 'aim') {
      // archer holds the shot on the doll: forecast names the aim
      run.heroes[1].aiming = true; run.heroes[1].ap = 1;
      select(run.heroes[1]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[1], run.foes[0], forecast(run, run.heroes[1], run.foes[0])];
      log('✛ Aim: +20% hit, +20% crit — moving or a landed hit breaks it.');
    }
    if (shot === 'taunt') {
      // knight bellows beside the doll while the archer lines
      // up the doll: forecast names the distraction, and the
      // knight wears the 📣 badge
      run.heroes[0].taunting = true; run.heroes[0].ap = 1;
      run.foes[4].x = 6; run.foes[4].y = 4; run.foes[4].taunting = true;
      run.foes[0].hp = 15;
      select(run.heroes[1]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[1], run.foes[0], forecast(run, run.heroes[1], run.foes[0])];
      log('📣 Taunt: the knight draws every eye — foes striking others waver -15%.');
    }
    if (shot === 'ward') {
      // knight stands ward beside the archer while the moth
      // wards the doll: the forecast names the shared half
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].warding = true; run.heroes[0].ap = 1;
      run.foes[4].x = 6; run.foes[4].y = 4; run.foes[4].warding = true;
      run.foes[0].hp = 15;
      select(run.heroes[1]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[1], run.foes[0], forecast(run, run.heroes[1], run.foes[0])];
      log('⛨ Ward: the moth shoulders half of every blow at the doll.');
    }
    if (shot === 'cross') {
      // archer covers the doll from three tiles north while
      // the knight strikes: forecast names the crossfire
      run.heroes[1].x = 6; run.heroes[1].y = 0;
      run.foes[0].hp = 15;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('⌖ Crossfire: the archer covers the doll — the knight strikes +10% hit.');
    }
    if (shot === 'ambush') {
      // the knight lurks in the bamboo grove at (4,4) and
      // bursts out at the doll on the bridge: forecast
      // names the ambush
      run.heroes[0].x = 4; run.heroes[0].y = 4;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.foes[0].x = 5; run.foes[0].y = 4; run.foes[0].hp = 15;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🌿 Ambush: the knight bursts from the bamboo — +15% hit, +2 damage.');
    }
    if (shot === 'pincer') {
      // knight west of the doll, monk directly east of it:
      // the doll is clamped — forecast names the pincer
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[3].x = 6; run.heroes[3].y = 3;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.foes[0].x = 5; run.foes[0].y = 3; run.foes[0].hp = 15;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🦀 Pincer: monk across the doll — the knight strikes +10% hit, +3 damage.');
    }
    if (shot === 'riposte') {
      // knight beside a full-strength doll: forecast warns
      // a missed swing invites the doll's riposte
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].maxhp = 30; run.foes[0].hp = 30;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('↩ Riposte: miss the doll and it answers at +15% hit, +2 damage.');
    }
    if (shot === 'overflow') {
      // a 4-HP doll inside its pack: the knight's killing
      // blow splashes both neighbours — forecast names it
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3; run.foes[0].hp = 4;
      run.foes[1].x = 6; run.foes[1].y = 3;
      run.foes[2].x = 5; run.foes[2].y = 4;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('💥 Overflow: kill the weak doll and half the excess splashes its pack.');
    }
    if (shot === 'drain') {
      // a wounded knight beside a full doll: the forecast
      // promises the drink before he commits
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = 18;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3; run.foes[0].hp = 14;
      run.foes[1].x = 9; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 3;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🩸 Drain: the wounded knight feeds on a landed melee blow.');
    }
    if (shot === 'thorns') {
      // a full knight beside a sturdy doll: the blow will
      // not kill, so the forecast names the prick he pays
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3; run.foes[0].hp = 14;
      run.foes[1].x = 9; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 3;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🌵 Thorns: leave the doll standing and it pricks the knight for 3.');
    }
    if (shot === 'grudge') {
      // the doll remembers the knight's last blow: its
      // forecast against him names the grudge bonus, and
      // it wears the 👁 badge
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3; run.foes[0].hp = 14;
      run.foes[0].grudgeId = run.heroes[0].id;
      run.foes[1].x = 9; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 3;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.foes[0], run.heroes[0], forecast(run, run.foes[0], run.heroes[0])];
      log('👁 Grudge: the doll remembers the knight — +15% hit, +2 damage.');
    }
    if (shot === 'combo') {
      // the knight's last blow landed on the doll: pressing
      // the same ghost names the combo bonus in the forecast
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3; run.foes[0].hp = 20;
      run.heroes[0].comboId = run.foes[0].id;
      run.foes[1].x = 9; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 3;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('♨ Combo: press the same doll — +10% hit, +2 damage.');
    }
    if (shot === 'sunder') {
      // the knight cracked the doll's armour last blow:
      // pressing it now names the broken DEF in the forecast
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3; run.foes[0].hp = 20;
      run.foes[0].def = 4;
      run.foes[0].sundered = 2; run.foes[0].sunderBy = 'hero';
      run.foes[1].x = 9; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 3;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🔨 Sunder: cracked armour — DEF -2 on every blow.');
    }
    if (shot === 'cornered') {
      // the doll is backed into the board corner: two sides
      // are the edge itself, so the knight's forecast names
      // the cornered bonus and the doll wears the 🧱 badge
      run.heroes[0].x = 1; run.heroes[0].y = 0;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 0; run.foes[0].y = 0; run.foes[0].hp = 20;
      run.foes[0].face = 1; // watching the knight: no backstab
      run.foes[1].x = 9; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 3;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🧱 Cornered: +10% hit, +2 damage.');
    }
    if (shot === 'execute') {
      // the doll stands at a quarter health: the knight's
      // forecast names the execute bonus and the doll
      // wears the ⚰ badge — finish it before desperation
      run.heroes[0].x = 5; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 6; run.foes[0].y = 3; run.foes[0].hp = 3;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 9; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 3;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('⚰ Execute: +10% hit, +3 damage at quarter health.');
    }
    if (shot === 'high') {
      // the knight holds the lantern hill at (1,3) and
      // strikes down at the doll below: the forecast
      // names the high-ground bonus
      run.heroes[0].x = 1; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 2; run.foes[0].y = 3; run.foes[0].hp = 20;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 9; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 3;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('⛰ High Ground: +10% hit, +2 damage downhill.');
    }
    if (shot === 'surrounded') {
      // two dolls press the knight on the causeway; the
      // forecast names the surrounded whirl
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3; run.foes[0].hp = 20;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 4; run.foes[1].y = 2;
      run.foes[2].x = 10; run.foes[2].y = 3;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🌀 Surrounded: +15% hit, +2 damage, counters too.');
    }
    if (shot === 'giant') {
      // the knight faces a gate-brute frame on the
      // causeway; the forecast names the giant-slayer
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].heavy = true; run.foes[0].maxhp = 34;
      run.foes[0].hp = 34; run.foes[0].def = 4;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 9; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 3;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🐉 Giant-slayer: +10% hit, +3 damage vs giants.');
    }
    if (shot === 'kindle') {
      // the knight faces a burning doll on the causeway;
      // the forecast names the kindled target
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].burn = 2;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 9; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 3;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🪔 Kindle: +10% hit, +2 damage vs burning foes.');
    }
    if (shot === 'shrine') {
      // the knight stands blessed on the wayside shrine
      // and faces the doll; the forecast names it
      run.heroes[0].x = 9; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 8; run.foes[0].y = 3;
      run.foes[0].hp = 20;
      run.foes[0].face = 1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('⛩ Shrine: +10% hit, +2 damage from the shrine.');
    }
    if (shot === 'shieldbreak') {
      // the doll stands behind a dawn shield; the
      // forecast names the axe that splits it
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].shield = 8;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🪓 Shieldbreaker: +10% hit, +2 damage vs shielded foes.');
    }
    if (shot === 'spoil') {
      // the doll holds its breath in the open; the
      // forecast names the spoil that punishes it
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].aiming = true;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('⊘ Spoil: +10% hit, +2 damage vs aiming foes.');
    }
    if (shot === 'answer') {
      // the doll bellows the challenge in the open; the
      // forecast names the answer that punishes it
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].taunting = true;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('📣 Answer: +10% hit, +2 damage vs the taunter itself.');
    }
    if (shot === 'press') {
      // the doll reels from a broken poise; the forecast
      // names the press that punishes the stagger
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].staggered = 1;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('💫 Press: +10% hit, +2 damage vs staggered foes.');
    }
    if (shot === 'pinned') {
      // the doll is pinned by suppression fire; the
      // forecast names the hunt that punishes the pin
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].suppressed = 1;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('📌 Pinned Prey: +10% hit, +2 damage vs suppressed foes.');
    }
    if (shot === 'wardbreak') {
      // the doll stands ward post; the forecast names
      // the deeper blow that breaks the bodyguard
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].warding = true;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('⛨ Wardbreak: +10% hit, +2 damage vs the bodyguard itself.');
    }
    if (shot === 'rattled') {
      // the doll watched an ally fall and trembles; the
      // forecast names the deeper hunt before it steadies
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].shaken = 2;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('💧 Rattled Prey: +10% hit, +2 damage vs shaken foes.');
    }
    if (shot === 'overext') {
      // the doll ran three tiles and has not spent the
      // blow; the forecast names the deeper catch
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].charge = 3;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('⚡ Overextended: +10% hit, +2 damage vs a charging foe.');
    }
    if (shot === 'cracked') {
      // the doll's armour hangs cracked; the forecast
      // names the hunt that pours into the crack
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].def = 2;
      run.foes[0].sundered = 2; run.foes[0].sunderBy = 'hero';
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🔨 Cracked Prey: +10% hit, +2 damage vs sundered foes.');
    }
    if (shot === 'pointblank') {
      // the bone archer is cornered at arm's length; the
      // forecast names the deeper blow it cannot answer
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[2].x = 5; run.foes[2].y = 3;
      run.foes[2].hp = 20; run.foes[2].maxhp = 20;
      run.foes[2].face = -1; // watching the knight: no backstab
      run.foes[0].x = 10; run.foes[0].y = 4;
      run.foes[1].x = 10; run.foes[1].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[2];
      forecastPair = [run.heroes[0], run.foes[2], forecast(run, run.heroes[0], run.foes[2])];
      log('🏹 Point-Blank Prey: +10% hit, +2 damage vs a cornered archer.');
    }
    if (shot === 'chainbreak') {
      // the doll is combo-locked onto the monk and fixated;
      // the forecast names the hunt and the severing blow
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].comboId = run.heroes[3].id;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('⛓ Chainbreak: +10% hit, +2 damage vs a combo-locked foe; a landed strike severs it.');
    }
    if (shot === 'grudgefix') {
      // the doll remembers the monk and is fixated on him;
      // the forecast names the hunt and the forgetting blow
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].grudgeId = run.heroes[3].id;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('👁 Grudgefix: +10% hit, +2 damage vs a remembering foe; a landed strike erases it.');
    }
    if (shot === 'inspired') {
      // the knight witnessed a fall and burns inspired;
      // the forecast names the steadier, heavier blow
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[0].inspired = 2;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🌟 Inspired: +10% hit, +2 damage after witnessing a kill.');
    }
    if (shot === 'snuff') {
      // the doll witnessed a fall and burns inspired;
      // the forecast names the hunt and the snuffing blow
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].inspired = 2;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🌟 Snuff: +10% hit, +2 damage vs an inspired foe; a landed strike snuffs it.');
    }
    if (shot === 'bridge') {
      // the doll stands exposed on the Paper Bridge;
      // the archer's forecast names the bridge shot
      run.heroes[0].x = 0; run.heroes[0].y = 7;
      run.heroes[1].x = 2; run.heroes[1].y = 3;
      run.heroes[1].hp = run.heroes[1].maxhp;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 34; run.foes[0].maxhp = 34;
      run.foes[0].face = -1; // watching the archer: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[1]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[1], run.foes[0],
        forecast(run, run.heroes[1], run.foes[0])];
      log('🌉 Bridgehead: ranged strikes +10% hit, +2 damage vs a foe on the Paper Bridge.');
    }
    if (shot === 'blooded') {
      // the doll just felled a warden and stands blooded
      // over the body; the forecast names the hunt
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].blooded = true;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🩸 Blooded Prey: +10% hit, +2 damage vs a foe that just felled one of yours.');
    }
    if (shot === 'unsteady') {
      // the doll's poise is cracked past half (8 of 12);
      // it sways unsteady and the forecast names the hunt
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 5; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].poise = 8;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🫨 Unsteady Prey: +10% hit, +2 damage vs a foe past half poise.');
    }
    if (shot === 'farshot') {
      // the archer stands at full draw, three tiles from
      // the bone archer; the forecast names the farshot
      // and her full-draw counter answers in kind
      run.heroes[0].x = 0; run.heroes[0].y = 2;
      run.heroes[1].x = 0; run.heroes[1].y = 4;
      run.heroes[1].hp = run.heroes[1].maxhp;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 7;
      run.foes[0].x = 10; run.foes[0].y = 0;
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 3; run.foes[2].y = 4;
      run.foes[2].hp = 20; run.foes[2].maxhp = 20;
      run.foes[2].face = -1; // watching the archer: no backstab
      select(run.heroes[1]);
      hoverUnit = run.foes[2];
      forecastPair = [run.heroes[1], run.foes[2], forecast(run, run.heroes[1], run.foes[2])];
      log('🔭 Farshot: +10% hit, +2 damage from distance 3+, full draw.');
    }
    if (shot === 'waterside') {
      // the paper doll stands on the bank beside black
      // water; the knight's forecast names the hunt
      run.heroes[0].x = 4; run.heroes[0].y = 3;
      run.heroes[1].x = 0; run.heroes[1].y = 4;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 7;
      run.foes[0].x = 4; run.foes[0].y = 2;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].face = -1; // same column: a side hit, no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 7;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🌊 Waterside Prey: +10% hit, +2 damage vs a foe beside black water.');
    }
    if (shot === 'flush') {
      // the paper doll hides in the bamboo grove; the
      // knight's forecast names the rustling hunt
      run.heroes[0].x = 3; run.heroes[0].y = 3;
      run.heroes[1].x = 0; run.heroes[1].y = 4;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 7;
      run.foes[0].x = 3; run.foes[0].y = 2;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].face = -1; // same column: a side hit, no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 7;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('🎋 Flush Prey: +10% hit, +2 damage vs a foe hiding in bamboo.');
    }
    if (shot === 'hilltop') {
      // the paper doll stands silhouetted on the lantern
      // hill; the knight's forecast names the crest hunt
      run.heroes[0].x = 2; run.heroes[0].y = 3;
      run.heroes[0].face = -1;
      run.heroes[1].x = 10; run.heroes[1].y = 0;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 7;
      run.foes[0].x = 1; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].face = 1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 7;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
      log('⛰ Hilltop Prey: +10% hit, +2 damage vs a foe on a lantern hill.');
    }
    if (shot === 'wallshadow') {
      // the paper doll stands in the chapter-II wall's
      // shadow; the knight's forecast names the hunt
      run.heroes[0].x = 3; run.heroes[0].y = 0;
      run.heroes[0].face = 1;
      run.heroes[1].x = 10; run.heroes[1].y = 0;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 7;
      run.foes[4].x = 3; run.foes[4].y = 1;
      run.foes[4].hp = 20; run.foes[4].maxhp = 20;
      run.foes[4].face = -1; // same column: a side hit
      run.foes[0].x = 10; run.foes[0].y = 4;
      run.foes[1].x = 10; run.foes[1].y = 7;
      run.foes[2].x = 9; run.foes[2].y = 7;
      run.foes[3].x = 0; run.foes[3].y = 0;
      run.foes[5].x = 10; run.foes[5].y = 6;
      select(run.heroes[0]);
      hoverUnit = run.foes[4];
      forecastPair = [run.heroes[0], run.foes[4],
        forecast(run, run.heroes[0], run.foes[4])];
      log('🪨 Wallshadow Prey: +10% hit, +2 damage vs a foe beside a stone wall.');
    }
    if (shot === 'shrineprey') {
      // the paper doll kneels on the chapter-I shrine;
      // the knight's forecast names the shrine hunt
      run.heroes[0].x = 8; run.heroes[0].y = 3;
      run.heroes[0].face = 1;
      run.heroes[1].x = 10; run.heroes[1].y = 0;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 7;
      run.foes[0].x = 9; run.foes[0].y = 3;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 7;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0],
        forecast(run, run.heroes[0], run.foes[0])];
      log('⛩ Shrine Prey: +10% hit, +2 damage vs a foe on the shrine.');
    }
    if (shot === 'edgeprey') {
      // the paper doll stands on the east rim; the
      // knight's forecast names the edge hunt
      run.heroes[0].x = 9; run.heroes[0].y = 4;
      run.heroes[0].face = 1;
      run.heroes[1].x = 0; run.heroes[1].y = 0;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 7;
      run.foes[0].x = 10; run.foes[0].y = 4;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 10; run.foes[1].y = 0;
      run.foes[2].x = 10; run.foes[2].y = 7;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0],
        forecast(run, run.heroes[0], run.foes[0])];
      log('◧ Edge Prey: +10% hit, +2 damage vs a foe on the rim.');
    }
    if (shot === 'reinf') {
      // turn 4: the purple arrival tiles telegraph the
      // second host; one foe remains, wardens formed west
      run.turn = 4;
      run.heroes[0].x = 4; run.heroes[0].y = 4;
      run.heroes[1].x = 3; run.heroes[1].y = 3;
      run.heroes[2].x = 3; run.heroes[2].y = 5;
      run.heroes[3].x = 4; run.heroes[3].y = 6;
      run.foes.forEach((f, i) => { if (i !== 0) f.alive = false; });
      run.foes[0].x = 8; run.foes[0].y = 4;
      select(run.heroes[0]);
      log('👻 Reinforcements arrive next turn on the purple tiles!');
    }
    if (shot === 'rescue') {
      // the knight shoulders the wounded archer clear
      // of the pack; widow and monk hold the line west
      run.heroes[0].x = 4; run.heroes[0].y = 4;
      run.heroes[1].x = 5; run.heroes[1].y = 4;
      run.heroes[1].hp = 6;
      run.heroes[2].x = 3; run.heroes[2].y = 5;
      run.heroes[3].x = 3; run.heroes[3].y = 3;
      run.foes[0].x = 7; run.foes[0].y = 4;
      run.foes[1].x = 7; run.foes[1].y = 3;
      doRescue(run, run.heroes[0], run.heroes[1]);
      run.heroes[0].ap = 1;
      select(run.heroes[0]);
    }
    if (shot === 'carrier') {
      // the doll shoulders its pack-mate; the knight's
      // forecast names the hunt and the dropping blow
      run.heroes[0].x = 2; run.heroes[0].y = 4;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 3; run.foes[0].y = 4;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[1].x = 4; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      run.foes[3].x = 10; run.foes[3].y = 7;
      doRescue(run, run.foes[0], run.foes[1]);
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0],
        forecast(run, run.heroes[0], run.foes[0])];
      log('🛟 Carrier Prey: +10% hit, +2 damage vs a carrying foe; a landed strike drops her.');
    }
    if (shot === 'guardbreak') {
      // the doll braces behind its shield; the knight's
      // forecast names the hunt and the breaking blow
      run.heroes[0].x = 2; run.heroes[0].y = 4;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 3; run.foes[0].y = 4;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].face = -1; // watching the knight: no backstab
      run.foes[0].guarding = true;
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 0;
      run.foes[3].x = 10; run.foes[3].y = 7;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0],
        forecast(run, run.heroes[0], run.foes[0])];
      log('🛡 Guardbreak: +10% hit, +2 damage vs a braced foe; a landed strike breaks its guard.');
    }
    if (shot === 'watchbreak') {
      // the bone archer watches the lane; the paper
      // archer's forecast names the hunt and the
      // breaking shot before she commits
      run.heroes[1].x = 3; run.heroes[1].y = 7;
      run.heroes[1].hp = run.heroes[1].maxhp;
      run.heroes[0].x = 0; run.heroes[0].y = 0;
      run.heroes[2].x = 0; run.heroes[2].y = 2;
      run.heroes[3].x = 0; run.heroes[3].y = 4;
      run.foes[2].x = 5; run.foes[2].y = 7;
      run.foes[2].hp = 20; run.foes[2].maxhp = 20;
      run.foes[2].face = -1; // watching the lane west
      run.foes[2].overwatch = true;
      run.foes[0].x = 10; run.foes[0].y = 0;
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[3].x = 10; run.foes[3].y = 7;
      select(run.heroes[1]);
      hoverUnit = run.foes[2];
      forecastPair = [run.heroes[1], run.foes[2],
        forecast(run, run.heroes[1], run.foes[2])];
      log('◎ Watchbreak: +10% hit, +2 damage vs a watching foe; a landed strike breaks its watch.');
    }
    if (shot === 'wingdust') {
      // the wick moth hovers over the knight; its
      // forecast names the wing dust before it strikes
      run.heroes[0].x = 2; run.heroes[0].y = 4;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[0].face = 1; // watching the moth: no backstab
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[4].x = 3; run.foes[4].y = 4; // the moth
      run.foes[4].hp = 20; run.foes[4].maxhp = 20;
      run.foes[0].x = 10; run.foes[0].y = 0;
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 7;
      run.foes[3].x = 9; run.foes[3].y = 7;
      run.foes[5].x = 9; run.foes[5].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[4];
      forecastPair = [run.foes[4], run.heroes[0],
        forecast(run, run.foes[4], run.heroes[0])];
      log('🦋 Wingdust: a moth strike that leaves you standing slows you -1 movement next phase.');
    }
    if (shot === 'slowedprey') {
      // the doll drags wing-dust; the knight's
      // forecast names the slowed prey bonus
      run.heroes[0].x = 2; run.heroes[0].y = 4;
      run.heroes[0].hp = run.heroes[0].maxhp;
      run.heroes[0].face = 1;
      run.heroes[1].x = 0; run.heroes[1].y = 7;
      run.heroes[2].x = 0; run.heroes[2].y = 6;
      run.heroes[3].x = 0; run.heroes[3].y = 2;
      run.foes[0].x = 3; run.foes[0].y = 4;
      run.foes[0].hp = 20; run.foes[0].maxhp = 20;
      run.foes[0].slow = 2; run.foes[0].face = -1;
      run.foes[1].x = 10; run.foes[1].y = 4;
      run.foes[2].x = 10; run.foes[2].y = 7;
      run.foes[3].x = 9; run.foes[3].y = 7;
      run.foes[4].x = 9; run.foes[4].y = 0;
      run.foes[5].x = 10; run.foes[5].y = 0;
      select(run.heroes[0]);
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0],
        forecast(run, run.heroes[0], run.foes[0])];
      log('🦋⚔ Slowed Prey: +10% hit, +2 damage vs a slowed foe. Dust first, then pour in!');
    }
    if (shot === 'forecast') {
      hoverUnit = run.foes[0];
      forecastPair = [run.heroes[0], run.foes[0], forecast(run, run.heroes[0], run.foes[0])];
    }
  } else {
    run.heroes[0].x = 5; run.heroes[0].y = 4;
    run.heroes[1].x = 4; run.heroes[1].y = 5;
    select(run.heroes[1]);
  }
  message = ''; messageUntil = 0;
}

function frame(t) {
  for (const u of run.heroes.concat(run.foes)) if (u.flash > 0) u.flash -= 0.04;
  if (busy && animQueue.length && t >= animTimer) {
    const fn = animQueue.shift();
    fn();
    animTimer = t + 620;
  }
  buttons = [];
  if (screen === 'title') drawTitle(t);
  else if (screen === 'help') drawHelp(t);
  else if (screen === 'battle') drawBattle(t);
  else if (screen === 'boon') drawBoon(t);
  else if (screen === 'victory') drawEnd(t, true);
  else if (screen === 'defeat') drawEnd(t, false);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// hooks for automated self-play
window.__tactics = {
  get screen() { return screen; },
  get run() { return run; },
  get ui() { return ui; },
  get busy() { return busy; },
  get difficulty() { return difficulty; },
  start: () => startGame(0),
  select, endHeroPhase, undoMove,
  get undoDepth() { return undoStack.length; },
  get helpPage() { return helpPage; },
  get helpPageCount() { return helpPageCount; },
  get helpEntryCount() { return helpEntryCount; },
};
