// Synthesized sound + haptics. No assets. Each has its own toggle (persisted).
type Prefs = { sound: boolean; haptics: boolean; lite: 'auto' | 'on' | 'off'; reduced: 'auto' | 'on' | 'off' };
const KEY = 'unfairludo.prefs.v1';

function load(): Prefs {
  try { return { sound: true, haptics: true, lite: 'auto', reduced: 'auto', ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return { sound: true, haptics: true, lite: 'auto', reduced: 'auto' }; }
}
export const prefs: Prefs = load();
const listeners = new Set<() => void>();
export function setPref<K extends keyof Prefs>(k: K, v: Prefs[K]) {
  prefs[k] = v;
  localStorage.setItem(KEY, JSON.stringify(prefs));
  listeners.forEach((l) => l());
}
export const subscribePrefs = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

let ctx: AudioContext | null = null;
function ac(): AudioContext | null {
  if (!prefs.sound) return null;
  if (ctx && ctx.state === 'closed') ctx = null;
  if (!ctx) {
    const C = window.AudioContext || (window as any).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  // a context the browser paused (tab or app in the background; iOS calls it 'interrupted') has to be started again
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  return ctx;
}
/** back from another tab or app: start the audio again straight away, and again on the first tap (some phones only allow it from a touch) */
const wakeAudio = () => { if (prefs.sound && !document.hidden) ac(); };
document.addEventListener('visibilitychange', wakeAudio);
window.addEventListener('focus', wakeAudio);
window.addEventListener('pageshow', wakeAudio);
for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(ev, () => { if (prefs.sound) ac(); }, { passive: true });

function tone(freq: number, dur: number, type: OscillatorType = 'triangle', vol = 0.12, delay = 0, slideTo?: number) {
  const c = ac();
  if (!c || c.state !== 'running') return; // a paused context would hold the sound and fire it late, all at once
  const t = c.currentTime + delay;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}
function noise(dur: number, vol = 0.08, delay = 0, hp = 800) {
  const c = ac();
  if (!c || c.state !== 'running') return;
  const t = c.currentTime + delay;
  const buf = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * dur)), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
  f.type = 'highpass'; f.frequency.value = hp;
  s.buffer = buf; g.gain.value = vol;
  s.connect(f).connect(g).connect(c.destination);
  s.start(t);
}

export function haptic(p: number | number[]) {
  if (!prefs.haptics) return;
  try { if ((navigator as any).userActivation?.hasBeenActive !== false) navigator.vibrate?.(p); } catch { /* unsupported */ }
}

export const sfx = {
  // dice clatter: a handful of short plastic clicks that thin out, then a soft landing tap
  roll() {
    let t = 0;
    for (let i = 0; i < 7; i++) {
      noise(0.03, 0.07 - i * 0.006, t, 3200 + Math.random() * 1800);
      tone(1500 + Math.random() * 900, 0.04, 'triangle', 0.03, t);
      t += 0.05 + i * 0.016 + Math.random() * 0.02;
    }
    noise(0.05, 0.06, t, 1800); tone(520, 0.07, 'triangle', 0.05, t, 380);
    haptic(18);
  },
  settle() { tone(220, 0.12, 'triangle', 0.14, 0, 140); noise(0.06, 0.08, 0, 300); haptic(28); },
  hop() { tone(540 + Math.random() * 60, 0.07, 'triangle', 0.07); },
  capture() { tone(160, 0.28, 'sawtooth', 0.12, 0, 60); noise(0.2, 0.12, 0, 400); haptic([40, 30, 60]); },
  mine() { noise(0.45, 0.2, 0, 150); tone(90, 0.4, 'sawtooth', 0.15, 0, 40); haptic([60, 40, 90]); },
  card() { noise(0.12, 0.05, 0, 3000); tone(660, 0.12, 'sine', 0.07, 0.02, 990); haptic(10); },
  finish() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, 'sine', 0.1, i * 0.07)); haptic([20, 20, 20]); },
  turn() { tone(660, 0.12, 'sine', 0.1); tone(880, 0.16, 'sine', 0.1, 0.12); haptic([14, 50, 14]); },
  pop() { tone(420, 0.08, 'sine', 0.08, 0, 640); },
  error() { tone(150, 0.14, 'square', 0.05); haptic(30); },
  tick() { tone(900, 0.03, 'sine', 0.05); haptic(8); },
  win() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.25, 'triangle', 0.1, i * 0.1)); },
  vote() { tone(500, 0.1, 'sine', 0.08, 0, 700); },
  // one sound per card, played with its notification
  hijack() { tone(300, 0.14, 'sawtooth', 0.08, 0, 760); tone(900, 0.1, 'square', 0.04, 0.12, 1300); haptic(12); },
  recoil() { tone(520, 0.22, 'sawtooth', 0.1, 0, 140); noise(0.12, 0.05, 0, 600); haptic(14); },
  turbo() { tone(240, 0.28, 'sawtooth', 0.08, 0, 1300); noise(0.22, 0.05, 0, 2200); haptic(12); },
  reroll() { for (let i = 0; i < 4; i++) { noise(0.03, 0.06, i * 0.06, 3000); tone(600 + i * 90, 0.05, 'triangle', 0.04, i * 0.06); } },
  swap() { tone(600, 0.11, 'sine', 0.08, 0, 920); tone(920, 0.11, 'sine', 0.08, 0.11, 600); },
  shield() { tone(700, 0.26, 'sine', 0.08, 0, 1150); tone(1400, 0.3, 'triangle', 0.04, 0.08); haptic(10); },
  dodge() { noise(0.16, 0.06, 0, 2500); tone(1200, 0.12, 'sine', 0.05, 0, 600); },
  steal() { tone(900, 0.06, 'square', 0.05); tone(1300, 0.06, 'square', 0.05, 0.07); tone(800, 0.12, 'triangle', 0.05, 0.14, 400); },
  minePlace() { tone(120, 0.12, 'square', 0.08, 0, 100); tone(80, 0.22, 'square', 0.08, 0.15, 55); haptic(10); },
  resurrect() { [392, 523, 659, 784].forEach((f, i) => tone(f, 0.16, 'sine', 0.08, i * 0.08)); tone(1568, 0.3, 'triangle', 0.03, 0.3); },
  switch() { tone(500, 0.12, 'triangle', 0.08, 0, 920); tone(920, 0.12, 'triangle', 0.08, 0.12, 500); haptic(10); },
  freeze() { noise(0.5, 0.08, 0, 5000); [2093, 2637, 3136, 3951].forEach((f, i) => tone(f, 0.35, 'sine', 0.05, i * 0.05, f * 0.8)); tone(180, 0.5, 'sine', 0.08, 0, 90); haptic([20, 30, 20]); },
  thaw() { noise(0.35, 0.05, 0, 3500); [1568, 1318, 1046, 784].forEach((f, i) => tone(f, 0.18, 'sine', 0.05, i * 0.09)); tone(300, 0.3, 'triangle', 0.06, 0.1, 200); },
};
