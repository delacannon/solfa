import { diatonic, fromDiatonic, keyAlter } from './pitch';
import type { Pitch } from './types';

/**
 * Melody generator over a chord progression, shaped by a classical phrase structure.
 *
 * - Period: antecedent (basic idea + contrasting idea, left open) then consequent
 *   (the basic idea again + the contrasting idea, now closing on the root).
 * - Sentence: presentation (basic idea, then the basic idea repeated on the new harmony),
 *   continuation (fragments of the idea in sequence) and a cadential close.
 *
 * Notes on strong beats and chord changes are chord tones; the rest move by step in the key.
 */

export type Form = 'period' | 'sentence';
export const FORMS: [Form, string, string][] = [
  ['period', 'Period', 'Question and answer: idea + contrast (left open), then the idea again + a contrast that closes'],
  ['sentence', 'Sentence', 'Idea, idea repeated, then fragments of it pushing to a cadence'],
];

/** A chord sounding over a stretch of time (ticks). */
export interface Span {
  pos: number;
  dur: number;
  /** chord tones, any octave */
  pitches: Pitch[];
  root: Pitch;
}

export interface MelNote {
  pos: number;
  dur: number;
  pitch: Pitch;
}

export interface MelodyOptions {
  form: Form;
  spans: Span[];
  /** first tick and length of the stretch to fill */
  start: number;
  length: number;
  /** ticks in a bar, in a beat, and pieces a beat splits into (2 simple, 3 compound) */
  bar: number;
  beat: number;
  split: 2 | 3;
  fifths: number;
  /** middle of the melody's range */
  centre?: Pitch;
  rand?: () => number;
}

/** One note of an idea: offset from its start, length, staff steps from its first note. */
interface Cell {
  at: number;
  dur: number;
  step: number;
}
type Idea = Cell[];

export interface Section {
  /** `a` basic idea, `a′` its repeat, `b` contrasting idea, `frag` fragment, `cad` close */
  label: string;
  pos: number;
  len: number;
}

export function generateMelody(o: MelodyOptions): { notes: MelNote[]; sections: Section[] } {
  const rand = o.rand ?? Math.random;
  const pick = <T>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
  const bars = Math.max(1, Math.round(o.length / o.bar));
  // four sections when the length allows it; an idea is at least one bar
  const ideaLen = Math.max(1, Math.floor(bars / 4)) * o.bar;
  const count = Math.ceil(o.length / ideaLen);
  const mid = diatonic(o.centre ?? { step: 6, alter: 0, octave: 4 });

  /** Rhythm and contour of an idea. `closing` ideas fall and end on a bar-long note. */
  const idea = (len: number, closing: boolean): Idea => {
    const cells: Cell[] = [];
    const nBars = Math.max(1, Math.round(len / o.bar));
    const beats = Math.round(o.bar / o.beat);
    let step = 0;
    const move = (at: number) => {
      // an arch: rise in the first half, fall in the second; closing ideas only fall
      const up = !closing && at < len / 2;
      const d = pick(up ? [1, 1, 1, 2, -1] : [-1, -1, -1, -2, 1]);
      step = Math.max(-4, Math.min(5, step + d));
    };
    const add = (at: number, dur: number) => {
      if (cells.length) move(at);
      cells.push({ at, dur, step });
    };
    for (let b = 0; b < nBars; b++) {
      const base = b * o.bar;
      const last = b === nBars - 1;
      // the last bar lands: a long note from the middle (the whole bar when closing a longer idea)
      const landing = last ? (closing && nBars > 1 ? 0 : Math.floor(beats / 2)) : beats;
      let i = 0;
      while (i < landing) {
        const at = base + i * o.beat;
        const r = rand();
        const room = landing - i;
        if (r < 0.14 && room >= 2 && i % 2 === 0) {
          add(at, 2 * o.beat);
          i += 2;
        } else if (r < 0.26 && room >= 2 && o.split === 2) {
          add(at, o.beat * 1.5);
          add(at + o.beat * 1.5, o.beat / 2);
          i += 2;
        } else if (r < 0.6) {
          const piece = o.beat / o.split;
          for (let k = 0; k < o.split; k++) add(at + k * piece, piece);
          i += 1;
        } else {
          add(at, o.beat);
          i += 1;
        }
      }
      if (last) {
        const at = base + landing * o.beat;
        const rest = len - at;
        // an open idea breathes: leave the last beat silent when there is room
        const breath = !closing && rest >= 3 * o.beat ? o.beat : 0;
        if (rest > 0) add(at, rest - breath);
      }
    }
    return cells;
  };

  /** The start of an idea, cut to a length. */
  const cut = (src: Idea, len: number): Idea =>
    src.filter((c) => c.at < len).map((c) => ({ ...c, dur: Math.min(c.dur, len - c.at) }));

  const spanAt = (pos: number) => o.spans.find((s) => pos >= s.pos && pos < s.pos + s.dur) ?? o.spans[o.spans.length - 1];
  const strong = o.bar % (2 * o.beat) === 0 ? o.bar / 2 : o.bar;
  /** Nearest staff position to `d` whose step is one of `tones`. */
  const snap = (d: number, tones: Pitch[]) => {
    for (const off of [0, -1, 1, -2, 2, -3, 3]) if (tones.some((t) => t.step === (((d + off) % 7) + 7) % 7)) return d + off;
    return d;
  };

  const notes: MelNote[] = [];
  let lastD = mid;
  /** Put an idea at a position, starting near `anchor`; chord tones on strong beats and chord changes. */
  const place = (src: Idea, pos: number, anchor: number, end?: 'root') => {
    let shift = 0;
    src.forEach((c, i) => {
      const at = pos + c.at;
      const span = spanAt(at);
      if (!span) return;
      let d = anchor + c.step + shift;
      const final = i === src.length - 1;
      if (i === 0 || final || (at - o.start) % strong === 0 || span.pos === at) {
        const to = snap(d, final && end === 'root' ? [span.root] : span.pitches);
        shift += to - d;
        d = to;
      }
      // stay inside a tenth around the centre
      while (d > mid + 6) d -= 7;
      while (d < mid - 6) d += 7;
      const stepOf = ((d % 7) + 7) % 7;
      const tone = span.pitches.find((t) => t.step === stepOf);
      notes.push({ pos: at, dur: c.dur, pitch: fromDiatonic(d, tone ? tone.alter : keyAlter(o.fifths, stepOf)) });
      lastD = d;
    });
  };

  const a = idea(ideaLen, false);
  const b = idea(ideaLen, false);
  const close = idea(ideaLen, true);
  const sections: Section[] = [];
  for (let i = 0; i < count; i++) {
    const pos = o.start + i * ideaLen;
    const len = Math.min(ideaLen, o.start + o.length - pos);
    const lastOne = i === count - 1;
    const fit = (src: Idea) => (len < ideaLen ? cut(src, len) : src);
    let label: string;
    if (lastOne && count > 1 && o.form === 'period') {
      // the answer: the contrasting idea again, now held to the end and closing on the root
      label = 'b′';
      const held = b.map((c, k) => (k === b.length - 1 ? { ...c, dur: ideaLen - c.at } : c));
      place(fit(held), pos, lastD + 1, 'root');
    } else if (lastOne && count > 1) {
      label = 'cad';
      place(fit(close), pos, lastD + 1, 'root');
    } else if (o.form === 'period') {
      if (i % 2 === 0) {
        label = i === 0 ? 'a' : 'a′';
        place(fit(a), pos, mid);
      } else {
        label = 'b';
        place(fit(b), pos, lastD + pick([-1, 1]));
      }
    } else if (i < 2) {
      label = i === 0 ? 'a' : 'a′';
      // the repeat sits where the new harmony puts it, often a step higher
      place(fit(a), pos, mid + (i === 0 ? 0 : pick([0, 1, 2])));
    } else {
      // continuation: half-length fragments of the idea, each a step above the last
      label = 'frag';
      const half = Math.max(o.beat, Math.round(len / 2 / o.beat) * o.beat);
      const frag = cut(a, half);
      const from = mid + pick([0, 1]);
      place(frag, pos, from);
      if (len > half) place(cut(a, len - half), pos + half, from + 1);
    }
    sections.push({ label, pos, len });
  }
  return { notes, sections };
}
