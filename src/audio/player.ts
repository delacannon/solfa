import { drumKey, instrument } from '../model/instruments';
import { keyAlter, midiOf } from '../model/pitch';
import { VEL, levelAt, pedalUntil, techniqueAt, trillAt } from '../model/expression';
import { barAt, barMap, flowLength, playOrder, posAtSeconds, secondsAt } from '../model/time';
import { WHOLE, val, type Flow, type Pitch, type Project, type Sound } from '../model/types';
import { tremStrokes } from '../model/ornaments';
import { SAMPLE_SETS, sampleMidi } from './samples';
import { connectMt32, disconnectMt32, mt32Note, mt32On, mt32Silence, type Roms } from './mt32';

interface Patch {
  osc: [OscillatorType, number, number, number][]; // type, freq ratio, gain, detune cents
  cutoff: number;
  attack: number;
  /** seconds to decay to silence while held; 0 = sustained */
  decay: number;
  release: number;
}

const PATCH: Record<Sound, Patch> = {
  piano: { osc: [['triangle', 1, 0.8, 0], ['sine', 2, 0.22, 3], ['sine', 3, 0.06, 0]], cutoff: 4200, attack: 0.004, decay: 2.6, release: 0.22 },
  strings: { osc: [['sawtooth', 1, 0.42, -5], ['sawtooth', 1, 0.42, 6]], cutoff: 2300, attack: 0.09, decay: 0, release: 0.2 },
  wind: { osc: [['triangle', 1, 0.7, 0], ['sine', 2, 0.18, 0]], cutoff: 3200, attack: 0.035, decay: 0, release: 0.1 },
  brass: { osc: [['sawtooth', 1, 0.55, 0], ['square', 1, 0.12, 4]], cutoff: 1500, attack: 0.05, decay: 0, release: 0.12 },
  pluck: { osc: [['triangle', 1, 0.7, 0], ['square', 1, 0.1, 0]], cutoff: 3400, attack: 0.003, decay: 1.1, release: 0.15 },
  voice: { osc: [['sine', 1, 0.7, 0], ['triangle', 1, 0.25, 4]], cutoff: 2600, attack: 0.07, decay: 0, release: 0.16 },
  mallet: { osc: [['sine', 1, 0.8, 0], ['sine', 4, 0.2, 0]], cutoff: 6000, attack: 0.002, decay: 0.9, release: 0.2 },
  // unpitched percussion: inharmonic partials, very fast decay — a thunk rather than a tone
  drum: { osc: [['triangle', 1, 0.8, 0], ['square', 1.78, 0.35, 15], ['sawtooth', 2.73, 0.2, -22]], cutoff: 2600, attack: 0.001, decay: 0.28, release: 0.06 },
};

/** Loudness (0–1) each dynamic plays at. */
export { VEL };

let ctx: AudioContext | null = null;
let out: AudioNode;
/** Everything that is heard passes through here (a recording taps it). */
let master: AudioNode;
let live: { stop: () => void }[] = [];
let raf = 0;

function audio(): AudioContext {
  if (ctx) return ctx;
  ctx = new AudioContext();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.connect(ctx.destination);
  master = comp;
  const bus = ctx.createGain();
  bus.gain.value = 0.5;
  bus.connect(comp);
  // small generated room
  const len = Math.floor(ctx.sampleRate * 1.7);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  const rev = ctx.createConvolver();
  rev.buffer = ir;
  const wet = ctx.createGain();
  wet.gain.value = 0.22;
  bus.connect(rev).connect(wet).connect(comp);
  out = bus;
  return ctx;
}

/* ───────── sampled instruments (CC BY 3.0 sets in public/samples), pitch-shifted from the nearest sample ───────── */

const loaded = new Map<string, Map<number, AudioBuffer>>();
const loading = new Map<string, Promise<void>>();
const PERCUSSIVE = new Set<Sound>(['piano', 'pluck', 'mallet', 'drum']);

/** Fetch and decode one sample set once. Resolves even on failure — the synth patch is the fallback. */
export function loadSet(set: string): Promise<void> {
  let job = loading.get(set);
  if (job) return job;
  if (set.includes('+')) {
    // "low+high": the high set, extended downwards with the low set (viola = cello below the violin's range)
    const [low, high] = set.split('+');
    job = Promise.all([loadSet(low), loadSet(high)]).then(() => {
      const hi = loaded.get(high);
      const lo = loaded.get(low);
      if (!hi) return;
      const floor = Math.min(...hi.keys());
      loaded.set(set, new Map([...[...(lo ?? [])].filter(([m]) => m < floor), ...hi]));
    });
    loading.set(set, job);
    return job;
  }
  const names = SAMPLE_SETS[set];
  if (!names) return Promise.resolve();
  const a = audio();
  const bufs = new Map<number, AudioBuffer>();
  job = Promise.all(
    names.map((name) =>
      fetch(`${import.meta.env.BASE_URL}samples/${set}/${name}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((buf) => a.decodeAudioData(buf))
        .then((buf) => void bufs.set(sampleMidi(name), buf))
        .catch(() => undefined),
    ),
  ).then(() => {
    if (bufs.size) loaded.set(set, bufs);
  });
  loading.set(set, job);
  return job;
}

function sampleNote(set: string, sound: Sound, t0: number, dur: number, midi: number, vel: number, dest: AudioNode): boolean {
  const bufs = loaded.get(set);
  if (!bufs) return false;
  let root = -1;
  for (const m of bufs.keys()) if (root < 0 || Math.abs(m - midi) < Math.abs(root - midi)) root = m;
  const buf = bufs.get(root);
  if (!buf) return false;
  const a = audio();
  const perc = PERCUSSIVE.has(sound);
  const src = a.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = Math.pow(2, (midi - root) / 12);
  // softer playing = darker tone, as on a real instrument
  const lp = a.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = perc ? 900 + vel * vel * 13000 : 2200 + vel * 11000;
  lp.Q.value = 0.3;
  const env = a.createGain();
  const end = t0 + dur;
  const peak = perc ? vel * vel * 1.5 + 0.05 : vel * 1.15 + 0.05;
  if (perc) env.gain.setValueAtTime(peak, t0);
  else {
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peak, t0 + 0.02);
  }
  // release: dampers / bow lift — quick but never abrupt; low notes ring a little longer
  env.gain.setTargetAtTime(0.0001, end, perc ? (midi < 48 ? 0.14 : 0.09) : 0.06);
  src.connect(lp).connect(env).connect(dest);
  src.start(t0);
  src.stop(end + 1.2);
  const h = {
    stop: () => {
      try {
        env.gain.cancelScheduledValues(0);
        env.gain.setTargetAtTime(0.0001, a.currentTime, 0.03);
        src.stop(a.currentTime + 0.15);
      } catch {
        /* already stopped */
      }
    },
  };
  live.push(h);
  src.onended = () => (live = live.filter((x) => x !== h));
  return true;
}

/** Switch playback to the MT-32 emulator (false: no ROMs yet, ask for them) or back to the built-in sounds. */
export async function useMt32(on: boolean, roms?: Roms | null): Promise<boolean> {
  stop();
  if (!on) {
    disconnectMt32();
    return true;
  }
  const a = audio();
  void a.resume();
  const mix = a.createGain();
  mix.gain.value = 1.6;
  mix.connect(master);
  return connectMt32(a, mix, roms);
}

/** The sound of the app as a stream, for recording. */
export function audioStream(): MediaStream {
  const a = audio();
  const tap = a.createMediaStreamDestination();
  master.connect(tap);
  return tap.stream;
}

function tone(t0: number, dur: number, midi: number, vel: number, sound: Sound, dest: AudioNode, set?: string) {
  if (mt32On()) {
    // a player's volume fader (0.8 = as written) scales how hard the note is struck
    const fader = dest !== out && dest instanceof GainNode ? dest.gain.value / 0.8 : 1;
    return mt32Note(t0, dur, midi, vel * fader, sound);
  }
  if (set && sampleNote(set, sound, t0, dur, midi, vel, dest)) return;
  const a = audio();
  const p = PATCH[sound];
  const f = 440 * Math.pow(2, (midi - 69) / 12);
  const env = a.createGain();
  const lp = a.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = Math.min(12000, p.cutoff + f * 1.5);
  const peak = vel * 0.5;
  const end = t0 + dur;
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(peak, t0 + p.attack);
  if (p.decay) env.gain.setTargetAtTime(0.0001, t0 + p.attack, p.decay / 4);
  env.gain.setTargetAtTime(0.0001, end, p.release / 3);
  const oscs = p.osc.map(([type, ratio, gain, detune]) => {
    const o = a.createOscillator();
    o.type = type;
    o.frequency.value = f * ratio;
    o.detune.value = detune;
    const g = a.createGain();
    g.gain.value = gain;
    o.connect(g).connect(lp);
    o.start(t0);
    o.stop(end + p.release * 2 + 0.05);
    return o;
  });
  lp.connect(env).connect(dest);
  const h = {
    stop: () => {
      try {
        env.gain.cancelScheduledValues(0);
        env.gain.setTargetAtTime(0.0001, a.currentTime, 0.02);
        oscs.forEach((o) => o.stop(a.currentTime + 0.1));
      } catch {
        /* already stopped */
      }
    },
  };
  live.push(h);
  oscs[0].onended = () => (live = live.filter((x) => x !== h));
}

/** Short audition of pitches (note entry, selection). */
export function blip(midis: number[], sound: Sound, set?: string, dur = 0.35, vel = 0.6) {
  if (typeof AudioContext === 'undefined') return; // tests and headless runs stay silent
  const a = audio();
  void a.resume();
  if (set) void loadSet(set);
  const len = PERCUSSIVE.has(sound) ? Math.max(dur, 0.9) : Math.max(dur, 0.5);
  midis.forEach((m) => tone(a.currentTime + 0.01, len, m, vel, sound, out, set));
}

/**
 * Metronome for recording: `countIn` beats of click, then keeps clicking.
 * Returns the wall-clock time (performance.now ms) of the first recorded beat, and a stop handle.
 */
export function metronome(beatSec: number, beatsPerBar: number, countIn: number): { t0: number; stop: () => void } {
  const a = audio();
  void a.resume();
  const first = a.currentTime + 0.12;
  let beat = 0;
  const tick = () => {
    while (first + beat * beatSec < a.currentTime + 0.25) {
      const when = first + beat * beatSec;
      const osc = a.createOscillator();
      const g = a.createGain();
      osc.frequency.value = beat % beatsPerBar === 0 ? 1760 : 1175;
      g.gain.setValueAtTime(beat < countIn ? 0.5 : 0.28, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.05);
      osc.connect(g).connect(a.destination);
      osc.start(when);
      osc.stop(when + 0.06);
      beat++;
    }
  };
  tick();
  const timer = window.setInterval(tick, 60);
  return { t0: performance.now() + (first + countIn * beatSec - a.currentTime) * 1000, stop: () => clearInterval(timer) };
}

/** Playback speed: 1 = the written tempo, 0.5 = half as fast. Takes effect at the next Play. */
let rate = 1;
export const setRate = (r: number) => void (rate = Math.max(0.25, Math.min(2, r)));

/** A click on every beat of the playback (study view). Takes effect at the next Play. */
let click = false;
export const setClick = (on: boolean) => void (click = on);

function clickAt(when: number, strong: boolean) {
  const a = audio();
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.frequency.value = strong ? 1760 : 1175;
  g.gain.setValueAtTime(strong ? 0.3 : 0.16, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.05);
  osc.connect(g).connect(master);
  osc.start(when);
  osc.stop(when + 0.06);
}

let session = 0;
let pump = 0;
/** Seconds of music kept scheduled ahead of the playhead (background-tab timers fire once a second). */
const LOOKAHEAD = 3;

export function stop() {
  session++;
  cancelAnimationFrame(raf);
  clearInterval(pump);
  live.forEach((h) => h.stop());
  live = [];
  mt32Silence();
}

/** Play from `fromPos`; with `toPos` stop exactly there (loop playback restarts from `onEnd`). */
export function play(project: Project, flow: Flow, fromPos: number, onPos: (pos: number) => void, onEnd: () => void, toPos?: number) {
  stop();
  const a = audio();
  void a.resume();
  const mine = session;
  const anySolo = project.players.some((p) => p.solo);
  const sets = new Set<string>();
  for (const p of project.players) {
    const set = instrument(p.instrumentId).samples;
    if (set && !p.mute && (!anySolo || p.solo)) sets.add(set);
  }
  // wait for the samples (first play only), but never hold playback hostage to the network
  const ready = Promise.race([Promise.all([...sets].map(loadSet)), new Promise<void>((r) => setTimeout(r, 6000))]);
  void ready.then(() => {
    if (mine === session) start(project, flow, fromPos, onPos, onEnd, toPos);
  });
}

function start(project: Project, flow: Flow, fromPos: number, onPos: (pos: number) => void, onEnd: () => void, toPos?: number) {
  const a = audio();
  const bars = barMap(flow);
  const total = Math.min(flowLength(bars), toPos ?? Infinity);
  // practice speed: every time in the piece is stretched by it
  const sec = (pos: number) => secondsAt(flow, bars, pos) / rate;
  const t0 = a.currentTime + 0.08;
  // the stretches of music to play, in order: one for a loop range, otherwise the flow with its repeats taken
  let order = toPos === undefined ? playOrder(flow, bars) : [{ from: fromPos, to: total }];
  const first = order.findIndex((seg) => fromPos >= seg.from && fromPos < seg.to);
  order = first < 0 ? [{ from: fromPos, to: total }] : [{ from: fromPos, to: order[first].to }, ...order.slice(first + 1)];
  let clock = 0;
  const segs = order.map((seg) => {
    const out = { ...seg, at: clock, sec: sec(seg.to) - sec(seg.from) };
    clock += out.sec;
    return out;
  });
  const anySolo = project.players.some((p) => p.solo);
  // notes are handed to the audio graph a few seconds ahead of time, not all at once: a long score
  // scheduled whole puts thousands of idle nodes on the audio thread, which then cannot keep up
  const queue: { t: number; run: () => void }[] = [];
  const later = (when: number, len: number, midi: number, vel: number, sound: Sound, dest: AudioNode, set?: string) =>
    queue.push({ t: when, run: () => tone(when, len, midi, vel, sound, dest, set) });

  for (const pl of project.players) {
    if (pl.mute || (anySolo && !pl.solo)) continue;
    const ins = instrument(pl.instrumentId);
    const gain = a.createGain();
    gain.gain.value = pl.volume;
    gain.connect(out);
    ins.staves.forEach((_, si) => {
      const tr = flow.tracks[`${pl.id}:${si}`];
      if (!tr) return;
      for (const seg of segs)
      for (const ev of tr.events) {
        if (ev.pos + ev.dur <= seg.from || ev.pos >= seg.to) continue;
        const s = Math.max(ev.pos, seg.from);
        // dynamics shaped by hairpins
        let vel = levelAt(tr, ev.pos);
        let len = sec(Math.min(ev.pos + ev.dur, seg.to)) - sec(s);
        const ar = ev.artics ?? [];
        if (ar.includes('staccato')) len *= 0.45;
        else if (ar.includes('marcato')) len *= 0.8;
        else if (ar.includes('fermata')) len *= 1.6;
        else if (!ar.includes('tenuto')) len *= 0.94;
        if (ar.includes('accent')) vel = Math.min(1, vel * 1.25);
        if (ar.includes('marcato')) vel = Math.min(1, vel * 1.35);
        // playing techniques colour the sound until countermanded
        const tech = techniqueAt(tr, ev.pos);
        if (tech === 'pizz.' || tech === 'mute') len = Math.min(len, 0.22);
        else if (tech === 'con sord.' || tech === 'sul tasto') vel *= 0.78;
        const when = t0 + seg.at + sec(s) - sec(seg.from);
        // the sustain pedal holds the sound until it lifts
        const lift = pedalUntil(tr, s);
        if (lift !== undefined) len = Math.max(len, sec(Math.min(lift, seg.to)) - sec(s));
        if (trillAt(tr, ev.pos, ev.voice ?? 0) && len > 0.15) {
          // a trill: the note and the next one up in the key, alternating quickly
          const fifths = barAt(bars, ev.pos).fifths;
          const each = 0.075;
          for (const p of ev.pitches) {
            const up = p.step === 6 ? { step: 0, octave: p.octave + 1 } : { step: p.step + 1, octave: p.octave };
            const upper = midiOf({ ...up, alter: keyAlter(fifths, up.step) });
            for (let t = 0, i = 0; t < len - 0.02; t += each, i++) later(when + t, Math.min(each * 1.1, len - t), i % 2 ? upper : midiOf(p), vel * (i ? 0.85 : 1), ins.sound, gain, ins.samples);
          }
          continue;
        }
        const orn = ev.ornament;
        const fifths2 = barAt(bars, ev.pos).fifths;
        const upKey = (p: Pitch) => {
          const q = p.step === 6 ? { step: 0, octave: p.octave + 1 } : { step: p.step + 1, octave: p.octave };
          return { ...q, alter: keyAlter(fifths2, q.step) };
        };
        const dnKey = (p: Pitch) => {
          const q = p.step === 0 ? { step: 6, octave: p.octave - 1 } : { step: p.step - 1, octave: p.octave };
          return { ...q, alter: keyAlter(fifths2, q.step) };
        };
        const strokes = tremStrokes(orn);
        if (strokes && len > 0.1) {
          // single-note tremolo: repeated attacks at the stroke value
          const secPerTick = len / (Math.min(ev.pos + ev.dur, seg.to) - s);
          const each = Math.max(0.05, secPerTick * val(8 * 2 ** (strokes - 1)));
          for (let t = 0; t < len - 0.02; t += each)
            for (const p of ev.pitches) later(when + t, Math.min(each * 1.05, len - t), drumKey(ins, p) ?? midiOf(p), vel * (t ? 0.9 : 1), ins.sound, gain, ins.samples);
        } else if ((orn === 'mordent' || orn === 'invMordent') && len > 0.2) {
          // main–neighbour–main; the neighbour below for a mordent, above when inverted
          const each = 0.07;
          for (const p of ev.pitches) {
            const nb = orn === 'mordent' ? dnKey(p) : upKey(p);
            later(when, each, midiOf(p), vel, ins.sound, gain, ins.samples);
            later(when + each, each, midiOf(nb), vel * 0.85, ins.sound, gain, ins.samples);
            later(when + each * 2, len - each * 2, midiOf(p), vel * 0.95, ins.sound, gain, ins.samples);
          }
        } else if ((orn === 'turn' || orn === 'invTurn') && len > 0.3) {
          // held note, then the 4-note turn figure in its second half
          const q = Math.min(0.09, len / 8);
          const t1 = len - 4 * q;
          for (const p of ev.pitches) {
            later(when, t1, midiOf(p), vel, ins.sound, gain, ins.samples);
            const seq = orn === 'turn' ? [upKey(p), p, dnKey(p), p] : [dnKey(p), p, upKey(p), p];
            seq.forEach((n, i) => later(when + t1 + i * q, q * 1.1, midiOf(n), vel * 0.85, ins.sound, gain, ins.samples));
          }
        } else for (const p of ev.pitches) later(when, len, drumKey(ins, p) ?? midiOf(p), vel, ins.sound, gain, ins.samples);
        // grace notes: quick, lighter, squeezed in just ahead of the beat
        if (ev.graces?.length && ev.pos >= seg.from) {
          const each = Math.min(0.07, 0.2 / ev.graces.length);
          ev.graces.forEach((chord, i) => {
            const at = Math.max(t0, when - (ev.graces!.length - i) * each);
            for (const p of chord) later(at, each * 1.4, midiOf(p), vel * 0.8, ins.sound, gain, ins.samples);
          });
        }
      }
    });
  }

  if (click)
    for (const seg of segs)
      for (const b of bars) {
        const beat = WHOLE / b.meter.den;
        // a pickup bar holds only its last beats
        for (let pos = b.start + b.len - beat, i = 0; pos >= b.start - 1; pos -= beat, i++) {
          if (pos < seg.from || pos >= seg.to) continue;
          const when = t0 + seg.at + sec(pos) - sec(seg.from);
          const strong = pos <= b.start && !b.lead;
          queue.push({ t: when, run: () => clickAt(when, strong) });
        }
      }

  queue.sort((x, y) => x.t - y.t);
  let next = 0;
  const feed = () => {
    while (next < queue.length && queue[next].t < a.currentTime + LOOKAHEAD) queue[next++].run();
  };
  feed();
  // a timer, not the animation frame: playback carries on in a background tab
  pump = window.setInterval(feed, 250);
  const endSec = clock;
  const tick = () => {
    const el = a.currentTime - t0;
    if (el >= endSec + (toPos === undefined ? 0.4 : 0)) {
      stop();
      onEnd();
      return;
    }
    const now = Math.max(0, el);
    const seg = segs.find((x) => now < x.at + x.sec) ?? segs[segs.length - 1];
    onPos(Math.min(seg.to, posAtSeconds(flow, bars, (now - seg.at + sec(seg.from)) * rate)));
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}
