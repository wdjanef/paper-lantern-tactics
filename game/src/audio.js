// Synthesized audio: no assets, everything from oscillators and noise.
let ctx = null, master = null, muted = false, musicTimer = null, step = 0;

export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
  } catch (e) { ctx = null; }
}
export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.5; }
export function isMuted() { return muted; }

function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.15, freq = 1200, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const len = Math.max(1, (ctx.sampleRate * dur) | 0);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master); src.start(t);
}

export const sfx = {
  select() { tone(660, 0.07, 'triangle', 0.12); },
  move() { noise(0.12, 0.06, 500); tone(220, 0.1, 'sine', 0.05, 180); },
  swing() { noise(0.14, 0.14, 2400); },
  bow() { tone(900, 0.16, 'sawtooth', 0.05, 300); noise(0.1, 0.08, 3000); },
  hit() { noise(0.16, 0.22, 700); tone(140, 0.18, 'square', 0.1, 70); },
  crit() { tone(1200, 0.2, 'square', 0.1, 2400); noise(0.2, 0.2, 1800); },
  miss() { noise(0.12, 0.08, 3200); },
  die() { tone(320, 0.5, 'triangle', 0.16, 60); noise(0.4, 0.1, 400, 0.05); },
  heal() { tone(523, 0.25, 'sine', 0.12); tone(659, 0.3, 'sine', 0.12, null, 0.1); tone(784, 0.4, 'sine', 0.12, null, 0.2); },
  nova() { noise(0.5, 0.3, 300); tone(90, 0.5, 'sine', 0.25, 40); },
  shield() { tone(392, 0.3, 'triangle', 0.14); tone(587, 0.35, 'triangle', 0.1, null, 0.08); },
  turn() { tone(440, 0.15, 'triangle', 0.1); tone(440, 0.15, 'triangle', 0.1, null, 0.18); },
  victory() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.45, 'triangle', 0.16, null, i * 0.16)); },
  defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.55, 'triangle', 0.16, null, i * 0.22)); },
  click() { tone(520, 0.05, 'triangle', 0.08); },
};

// Sparse pentatonic plucks, mood shifts with danger.
const SCALES = { calm: [262, 294, 330, 392, 440, 523], battle: [220, 262, 294, 330, 392, 440], boss: [196, 233, 262, 311, 392, 466] };
let mood = 'calm';
export function setMood(m) { mood = m; }
export function startMusic() {
  if (musicTimer || !ctx) return;
  musicTimer = setInterval(() => {
    if (muted || !ctx) return;
    step++;
    const scale = SCALES[mood] || SCALES.calm;
    if (step % 2 === 0) tone(scale[(Math.random() * scale.length) | 0], 0.9, 'triangle', 0.045);
    if (step % 8 === 0) tone(scale[0] / 2, 1.8, 'sine', 0.07);
    if (mood !== 'calm' && step % 4 === 2) noise(0.08, 0.03, 900);
  }, 460);
}
