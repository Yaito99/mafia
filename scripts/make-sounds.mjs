/**
 * Synthesises every sound in the game into public/sounds/.
 *
 *   node scripts/make-sounds.mjs
 *
 * Original audio, built from oscillators and noise, so there is nothing to
 * license or credit. To use a different recording, replace the .wav with one of
 * the same name — and do not run this again, or it will write over it.
 *
 * Two of these are cut to the animation they play under. If you change the
 * timings here, change them there:
 *
 *   kill.wav    the hit is 0.44s in      GROW_MS in night-reveal.tsx
 *   thrown.wav  kick 0.15s, splash 1.95s .lynch-throw in globals.css
 */

import { mkdirSync, writeFileSync } from "node:fs";

const OUT = new URL("../public/sounds/", import.meta.url);
const TAU = Math.PI * 2;

// Seeded, so a rebuild writes byte-identical files.
let seed = 7;
const noise = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2147483648 - 1;
};

const track = (secs, rate) => ({ rate, data: new Float32Array(Math.round(secs * rate)) });

/** Adds `fn(t, dt)` from `start` for `len` seconds. `wrap` is for seamless loops. */
function add(tr, start, len, fn, wrap = false) {
  const from = Math.round(start * tr.rate);
  const n = Math.round(len * tr.rate);
  for (let i = 0; i < n; i++) {
    const v = fn(i / tr.rate, 1 / tr.rate);
    const at = from + i;
    if (wrap) tr.data[at % tr.data.length] += v;
    else if (at < tr.data.length) tr.data[at] += v;
  }
}

const attack = (t, a) => Math.min(1, t / a);
const decay = (t, d) => Math.exp(-t / d);

/** One-pole lowpass; the cutoff may move. */
function lowpass() {
  let y = 0;
  return (x, hz, dt) => (y += (1 - Math.exp(-TAU * hz * dt)) * (x - y));
}
/** An oscillator that keeps its phase while the pitch slides. */
function osc(shape = Math.sin) {
  let p = 0;
  return (hz, dt) => shape((p += TAU * hz * dt));
}
const saw = (p) => 2 * ((p / TAU) % 1) - 1;

/** Four combs and two allpasses: a cheap stone room. */
function reverb(tr, wet, seconds, loop = false) {
  const { data, rate } = tr;
  const n = data.length;
  const passes = loop ? 2 : 1; // the second pass starts with the first's tail
  const out = new Float32Array(n);
  for (const ms of [29.7, 37.1, 41.1, 43.7]) {
    const d = Math.round((ms / 1000) * rate);
    const g = Math.pow(0.001, d / rate / seconds);
    const buf = new Float32Array(d);
    const lp = lowpass();
    for (let k = 0; k < n * passes; k++) {
      const y = buf[k % d];
      buf[k % d] = data[k % n] + lp(y, 3200, 1 / rate) * g;
      if (k >= n * (passes - 1)) out[k % n] += y / 4;
    }
  }
  for (const ms of [5, 1.7]) {
    const d = Math.round((ms / 1000) * rate);
    const buf = new Float32Array(d);
    for (let k = 0; k < n * passes; k++) {
      const x = out[k % n];
      const y = buf[k % d] - 0.7 * x;
      buf[k % d] = x + 0.7 * y;
      if (k >= n * (passes - 1)) out[k % n] = y;
    }
  }
  for (let i = 0; i < n; i++) data[i] += out[i] * wet;
}

function save(name, tr, { peak = 0.9, fade = 0.25 } = {}) {
  const { data, rate } = tr;
  const n = data.length;
  // Soft clip before normalising, for density without a hard edge.
  let max = 0;
  for (let i = 0; i < n; i++) {
    data[i] = Math.tanh(data[i]);
    max = Math.max(max, Math.abs(data[i]));
  }
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const tail = fade ? Math.min(1, (n - 1 - i) / (fade * rate)) : 1;
    buf.writeInt16LE(Math.round((data[i] / max) * peak * tail * 32767), 44 + i * 2);
  }
  writeFileSync(new URL(name, OUT), buf);
  console.log(`${name.padEnd(12)} ${(n / rate).toFixed(1)}s ${Math.round(buf.length / 1024)} KB`);
}

mkdirSync(OUT, { recursive: true });

// --- kill: an indrawn breath, a blade, two brass stabs, a long low room -----
{
  const tr = track(3.4, 32000);
  const HIT = 0.44;

  const breath = lowpass();
  add(tr, 0, HIT, (t, dt) => breath(noise(), 300 + 6000 * (t / HIT) ** 2, dt) * (t / HIT) ** 2 * 0.7);
  for (const detune of [1, 1.013, 0.987]) {
    const o = osc(saw);
    const lp = lowpass();
    add(tr, 0, HIT, (t, dt) =>
      lp(o(110 * detune * 2 ** ((t / HIT) * 1.5), dt), 900 + 2500 * (t / HIT), dt) * (t / HIT) ** 3 * 0.35);
  }

  const edge = lowpass();
  add(tr, HIT, 0.3, (t, dt) => {
    const x = noise();
    return (x - edge(x, 2600, dt)) * decay(t, 0.05) * 0.9;
  });
  for (const hz of [2137, 3391, 4729, 6151]) {
    const o = osc();
    add(tr, HIT, 0.9, (t, dt) => o(hz, dt) * decay(t, 0.16) * 0.1);
  }

  // A tritone with a semitone ground into it, then the same chord dropped.
  const stab = (at, notes, len, gain) => {
    for (const hz of notes)
      for (const detune of [0.995, 1.006]) {
        const o = osc(saw);
        const lp = lowpass();
        const lp2 = lowpass();
        add(tr, at, len * 4, (t, dt) => {
          const cut = 350 + 3400 * decay(t, 0.12);
          return lp2(lp(o(hz * detune, dt), cut, dt), cut * 1.4, dt) * attack(t, 0.006) * decay(t, len) * gain;
        });
      }
  };
  stab(HIT, [73.4, 146.8, 207.7, 220, 311.1], 0.17, 0.34);
  stab(HIT + 0.34, [55, 110, 155.6, 164.8, 233.1], 0.6, 0.36);

  for (const [at, gain] of [[HIT, 0.9], [HIT + 0.34, 1.1]]) {
    const o = osc();
    add(tr, at, 1.4, (t, dt) => o(38 + 70 * decay(t, 0.05), dt) * decay(t, 0.32) * gain);
  }
  reverb(tr, 0.55, 2.2);
  save("kill.wav", tr, { fade: 0.6 });
}

// --- saved: the same room, warming up ---------------------------------------
{
  const tr = track(2.6, 32000);
  [146.8, 220, 293.7, 370, 440, 587.3].forEach((hz, i) => {
    const a = osc();
    const b = osc();
    add(tr, i * 0.11, 2.2, (t, dt) =>
      (a(hz, dt) + 0.35 * b(hz * 2.004, dt)) * attack(t, 0.05) * decay(t, 0.75) * 0.22);
  });
  const air = lowpass();
  add(tr, 0, 1.1, (t, dt) => {
    const x = noise();
    return (x - air(x, 5000, dt)) * Math.sin((Math.PI * t) / 1.1) ** 2 * 0.05;
  });
  reverb(tr, 0.7, 2);
  save("saved.wav", tr, { peak: 0.75, fade: 0.6 });
}

// --- thrown: boot, tumble, a long way down, water ---------------------------
{
  const tr = track(4, 32000);
  const KICK = 0.15;
  const SPLASH = 1.95;

  const boot = osc();
  add(tr, KICK, 0.4, (t, dt) => boot(48 + 130 * decay(t, 0.03), dt) * decay(t, 0.09) * 1.3);
  const slap = lowpass();
  add(tr, KICK, 0.12, (t, dt) => slap(noise(), 1800, dt) * decay(t, 0.02) * 1.6);

  // Air, chopped as the card turns over; the turns come quicker as it falls.
  const air = lowpass();
  const under = lowpass();
  const turn = osc();
  add(tr, KICK + 0.05, 1.35, (t, dt) => {
    const k = t / 1.35;
    const x = air(noise(), 700 + 1500 * Math.sin(Math.PI * k), dt);
    const chop = 0.55 + 0.45 * turn(2.5 + 4 * k, dt);
    return (x - under(x, 250, dt)) * chop * Math.sin(Math.PI * k) * 1.3;
  });
  const drop = osc();
  add(tr, 0.85, 1.05, (t, dt) => drop(620 * 2 ** (-2.2 * (t / 1.05)), dt) * Math.sin((Math.PI * t) / 1.05) * 0.1);

  const deep = osc();
  add(tr, SPLASH, 0.6, (t, dt) => deep(55 + 90 * decay(t, 0.06), dt) * decay(t, 0.14) * 1.1);
  const water = lowpass();
  const water2 = lowpass();
  add(tr, SPLASH, 1.2, (t, dt) => {
    const cut = 500 + 4200 * decay(t, 0.16);
    return water2(water(noise(), cut, dt), cut, dt) * attack(t, 0.008) * decay(t, 0.24) * 2.2;
  });
  // Bubbles: each a short sine sliding up.
  for (const [at, hz] of [[0.22, 310], [0.37, 420], [0.49, 350], [0.68, 520], [0.94, 460]]) {
    const o = osc();
    add(tr, SPLASH + at, 0.12, (t, dt) => o(hz * (1 + 5 * t), dt) * attack(t, 0.008) * decay(t, 0.035) * 0.35);
  }
  reverb(tr, 0.6, 2.6);
  save("thrown.wav", tr, { fade: 0.7 });
}

// --- night: a loop to sleep to ----------------------------------------------
{
  const BAR = 6;
  const tr = track(BAR * 4, 22050);
  const chords = [
    [73.4, 110, 146.8, 174.6],
    [58.3, 116.5, 146.8, 174.6],
    [98, 116.5, 146.8, 196],
    [55, 110, 138.6, 164.8],
  ];
  chords.forEach((notes, bar) => {
    for (const hz of notes)
      for (const detune of [0.997, 1.003]) {
        const o = osc(saw);
        const lp = lowpass();
        const lp2 = lowpass();
        // Longer than the bar, so each chord dissolves into the next.
        const len = BAR + 2.5;
        add(tr, bar * BAR, len, (t, dt) => {
          const swell = Math.sin((Math.PI * t) / len) ** 1.2;
          const cut = 220 + 260 * swell;
          return lp2(lp(o(hz * detune, dt), cut, dt), cut, dt) * swell * 0.16;
        }, true);
      }
  });
  // A few far-off notes. Off the beat, so nobody taps along.
  for (const [at, hz] of [[1.5, 587.3], [2.6, 698.5], [7.9, 466.2], [10.2, 587.3], [13.4, 784], [14.5, 698.5], [19.6, 554.4], [21.3, 440]]) {
    const o = osc();
    const o2 = osc();
    add(tr, at, 3, (t, dt) => (o(hz, dt) + 0.25 * o2(hz * 2.76, dt) * decay(t, 0.1)) * attack(t, 0.004) * decay(t, 0.6) * 0.09, true);
  }
  reverb(tr, 0.8, 3.2, true);
  save("night.wav", tr, { peak: 0.6, fade: 0 });
}
