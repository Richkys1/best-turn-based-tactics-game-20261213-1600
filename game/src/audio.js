// audio.js — all sound is synthesized with WebAudio: sword clashes, bow
// twangs, ember whooshes, heal chimes and a slow plucked-string war loop.
// No audio files, no network. Starts on first user gesture (browser rule).

let ctx = null;
let master = null;
let muted = false;
let musicTimer = null;
let musicStep = 0;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}
export function isMuted() { return muted; }

function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(gain).connect(master);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}

function noise(dur, vol = 0.2, freq = 1200, delay = 0, q = 0.8) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  src.connect(filter).connect(gain).connect(master);
  src.start(t0);
}

export const sfx = {
  select() { tone(660, 0.07, 'triangle', 0.12); tone(880, 0.09, 'triangle', 0.10, null, 0.05); },
  move() { noise(0.16, 0.10, 500); tone(196, 0.12, 'sine', 0.06); },
  cancel() { tone(440, 0.09, 'triangle', 0.10, 330); },
  error() { tone(160, 0.16, 'square', 0.08, 120); },
  sword() { noise(0.14, 0.28, 3200, 0, 2); tone(1560, 0.18, 'triangle', 0.12, 720); },
  lance() { noise(0.20, 0.22, 900); tone(392, 0.16, 'sawtooth', 0.07, 196); },
  bow() { tone(920, 0.14, 'triangle', 0.16, 240); noise(0.10, 0.10, 2400, 0.02); },
  magic() { tone(1180, 0.35, 'sine', 0.16, 320); noise(0.35, 0.14, 700, 0, 0.6); tone(1760, 0.25, 'sine', 0.08, 880, 0.06); },
  heal() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.28, 'sine', 0.12, null, i * 0.09)); },
  hit() { noise(0.12, 0.30, 400); tone(110, 0.16, 'sine', 0.28, 55); },
  crit() { noise(0.25, 0.34, 2600, 0, 1.4); tone(2093, 0.30, 'triangle', 0.16, 1047); tone(98, 0.30, 'sine', 0.30, 49, 0.03); },
  miss() { noise(0.22, 0.16, 1800, 0, 3); tone(1320, 0.18, 'sine', 0.05, 660); },
  death() { tone(392, 0.5, 'triangle', 0.16, 98); noise(0.4, 0.14, 300); },
  levelup() { [392, 523, 659, 784].forEach((f, i) => tone(f, 0.32, 'triangle', 0.14, null, i * 0.11)); },
  turnPlayer() { tone(523, 0.18, 'triangle', 0.14); tone(784, 0.26, 'triangle', 0.14, null, 0.13); },
  turnEnemy() { tone(311, 0.22, 'triangle', 0.14); tone(233, 0.32, 'triangle', 0.14, null, 0.15); },
  victory() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.4, 'triangle', 0.15, null, i * 0.16)); },
  defeat() { [392, 370, 349, 311].forEach((f, i) => tone(f, 0.5, 'triangle', 0.14, null, i * 0.24)); },
  seize() { tone(784, 0.3, 'triangle', 0.15); tone(1175, 0.45, 'triangle', 0.15, null, 0.16); },
};

// A slow modal pluck loop (D dorian) with a soft war-drum pulse. Two bars
// of melody, a bass note on the bar, sparse harmony — quiet under the SFX.
const MELODY = [293.7, 0, 349.2, 440, 0, 392, 349.2, 0, 293.7, 0, 261.6, 293.7, 0, 0, 220, 0,
                293.7, 0, 349.2, 440, 523.3, 0, 440, 392, 349.2, 0, 392, 329.6, 293.7, 0, 0, 0];
const BASS = [73.4, 0, 0, 0, 87.3, 0, 0, 0, 65.4, 0, 0, 0, 98, 0, 0, 0,
              73.4, 0, 0, 0, 87.3, 0, 0, 0, 110, 0, 0, 0, 73.4, 0, 0, 0];

export function startMusic() {
  if (!ctx || musicTimer) return;
  const stepMs = 300;
  musicTimer = setInterval(() => {
    if (muted || !ctx) return;
    const i = musicStep % MELODY.length;
    if (MELODY[i]) tone(MELODY[i], 0.55, 'triangle', 0.075);
    if (BASS[i]) tone(BASS[i], 1.1, 'sine', 0.13);
    if (i % 8 === 4) noise(0.09, 0.045, 180); // distant drum
    musicStep++;
  }, stepMs);
}

export function stopMusic() {
  if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
}
