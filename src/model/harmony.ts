import { diatonic, fromDiatonic, midiOf, spell } from './pitch';
import type { Pitch } from './types';

/**
 * Functional-harmony shorthand:
 *
 *   I  [iiø/vi V/vi] → vi | [{ii/IV} V/IV] → IV iii | [ii V] →
 *
 * - Roman numerals: upper case major, lower case minor; `ø` half-diminished, `°` diminished,
 *   `+` augmented, then `7` `maj7` `add6` `9` `sus4` …; `b` / `#` in front lowers / raises the degree.
 * - Inversions as figured bass: `I6` first (3rd in the bass), `I64` second (5th in the bass),
 *   sevenths `V65` `V43` `V42`; or by the tone in the bass: `I^3` `I^5` `V7^7`.
 * - `X/Y`: X in the key of Y (secondary function).
 * - `[ … ]` brackets a cadence aimed at what follows, `{ … }` marks a chord as optional,
 *   `→` shows where it resolves, `|` or a new line starts a new row.
 */

export interface Key {
  /** key signature */
  fifths: number;
  minor: boolean;
}

export interface Chord {
  /** as typed, tidied: `iiø/vi` */
  roman: string;
  /** chord symbol in the key: `Bø7` */
  name: string;
  root: Pitch;
  /** chord tones above the root, lowest first, in the octave of `root` */
  pitches: Pitch[];
  optional: boolean;
  /** index in `pitches` of the tone in the bass: 0 root position, 1 first inversion, 2 second … */
  inv: number;
  /** the inversion was typed, not chosen by the voicing setting */
  explicit: boolean;
  /** numeral without inversion figure, the keys it is borrowed from, and the symbol without slash bass */
  head: string;
  via: string[];
  symbol: string;
}

/** How chords without a typed inversion are voiced. */
export type Voicing = 'root' | 'first' | 'second' | 'smooth';
export const INVERSION = ['Root position', 'First inversion (3rd in the bass)', 'Second inversion (5th in the bass)', 'Third inversion (7th in the bass)'];

export type Item =
  | { kind: 'chord'; chord: Chord; open: string; close: string }
  | { kind: 'arrow' }
  | { kind: 'error'; text: string };

/** One row of the progression as written. */
export type Row = Item[];

const MAJOR_TONIC = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const MINOR_TONIC = ['Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#'];
const STEPS = 'CDEFGAB';
const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10];
const NUMERALS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii'];

export function tonicOf(key: Key): Pitch {
  const n = (key.minor ? MINOR_TONIC : MAJOR_TONIC)[Math.max(-7, Math.min(7, key.fifths)) + 7];
  return { step: STEPS.indexOf(n[0]), alter: n[1] === '#' ? 1 : n[1] === 'b' ? -1 : 0, octave: 4 };
}

const acc = (alter: number) => ['𝄫', '♭', '', '♯', '𝄪'][alter + 2] ?? '';
export const noteName = (p: Pitch) => `${STEPS[p.step]}${acc(p.alter)}`;
export const keyTitle = (key: Key) => `${noteName(tonicOf(key))} ${key.minor ? 'minor' : 'major'}`;

/** A pitch `steps` staff steps and `semis` semitones above another, spelled accordingly. */
function above(p: Pitch, steps: number, semis: number): Pitch {
  const base = fromDiatonic(diatonic(p) + steps, 0);
  const alter = midiOf(p) + semis - midiOf(base);
  return Math.abs(alter) <= 2 ? { ...base, alter } : spell(midiOf(p) + semis, alter < 0);
}

/** [semitones, staff steps] of each chord tone above the root. */
type Shape = [number, number][];
const TRIAD: Record<string, Shape> = {
  maj: [[0, 0], [4, 2], [7, 4]],
  min: [[0, 0], [3, 2], [7, 4]],
  dim: [[0, 0], [3, 2], [6, 4]],
  aug: [[0, 0], [4, 2], [8, 4]],
};

interface Quality {
  shape: Shape;
  /** suffix of the chord symbol */
  symbol: string;
}

/** Chord quality from the numeral's case and what follows it. */
function quality(upper: boolean, suffix: string, sevenths: boolean, degree: number, minorKey: boolean): Quality | null {
  // in a minor key the plain ii is the diminished chord of the scale (ii/vi in C is B°)
  if (minorKey && !upper && degree === 1 && suffix === '') suffix = sevenths ? 'ø' : 'o';
  let s = suffix.replace(/°|º/g, 'o').replace(/∅/g, 'ø').replace(/Δ|△/g, 'maj7').replace(/M7/g, 'maj7');
  let base = upper ? 'maj' : 'min';
  if (s.startsWith('ø')) {
    s = s.slice(1).replace(/^7/, '');
    return s ? null : { shape: [...TRIAD.dim, [10, 6]], symbol: 'ø7' };
  }
  if (s.startsWith('o') || s.startsWith('dim')) {
    s = s.replace(/^(o|dim)/, '');
    if (s === '7') return { shape: [...TRIAD.dim, [9, 6]], symbol: '°7' };
    return s ? null : { shape: TRIAD.dim, symbol: '°' };
  }
  if (s.startsWith('+') || s.startsWith('aug')) {
    s = s.replace(/^(\+|aug)/, '');
    base = 'aug';
  }
  const m = base === 'min' ? 'm' : base === 'aug' ? '+' : '';
  const tri = TRIAD[base];
  if (s === '' && sevenths && base !== 'aug') s = upper ? (degree === 4 ? '7' : 'maj7') : '7';
  switch (s) {
    case '':
      return { shape: tri, symbol: m };
    case '7':
      return { shape: [...tri, [10, 6]], symbol: `${m}7` };
    case 'maj7':
      return { shape: [...tri, [11, 6]], symbol: base === 'min' ? 'm(maj7)' : `${m}maj7` };
    case 'add6':
      return { shape: [...tri, [9, 5]], symbol: `${m}6` };
    case '9':
      return { shape: [...tri, [10, 6], [14, 8]], symbol: `${m}9` };
    case 'maj9':
      return { shape: [...tri, [11, 6], [14, 8]], symbol: `${m}maj9` };
    case 'sus4':
    case 'sus':
      return { shape: [[0, 0], [5, 3], [7, 4]], symbol: 'sus4' };
    case 'sus2':
      return { shape: [[0, 0], [2, 1], [7, 4]], symbol: 'sus2' };
    case '7sus4':
    case '7sus':
      return { shape: [[0, 0], [5, 3], [7, 4], [10, 6]], symbol: '7sus4' };
    default:
      return null;
  }
}

const NUMERAL = /^([b#♭♯]?)(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(.*)$/;

/** Root of a numeral in a key: scale degree of the major or natural-minor scale, bent by an accidental. */
function degreeRoot(tonic: Pitch, minor: boolean, text: string): { root: Pitch; upper: boolean; degree: number; rest: string; label: string } | null {
  const m = NUMERAL.exec(text);
  if (!m) return null;
  const degree = NUMERALS.indexOf(m[2].toLowerCase());
  const bend = m[1] === 'b' || m[1] === '♭' ? -1 : m[1] ? 1 : 0;
  const root = above(tonic, degree, (minor ? MINOR_SCALE : MAJOR_SCALE)[degree] + bend);
  return { root, upper: m[2] === m[2].toUpperCase(), degree, rest: m[3], label: `${bend < 0 ? '♭' : bend > 0 ? '♯' : ''}${m[2]}` };
}

const FIGURED = /^(ø7?|o7?|°7?|º7?|dim7?|\+|aug)?(65|64|43|42|6)$/;
const BY_TONE = /\^([357])$/;

/** Split an inversion off a numeral's suffix: figured bass (`6` `64` `65` `43` `42`) or bass tone (`^3`). */
function inversionOf(rest: string): { rest: string; inv?: number; tone?: number } {
  const t = BY_TONE.exec(rest);
  if (t) return { rest: rest.slice(0, t.index), tone: +t[1] - 1 };
  const f = FIGURED.exec(rest);
  if (!f) return { rest };
  const q = (f[1] ?? '').replace(/7$/, '');
  if (f[2] === '6' || f[2] === '64') return { rest: q, inv: f[2] === '6' ? 1 : 2 };
  return { rest: `${q}7`, inv: f[2] === '65' ? 1 : f[2] === '43' ? 2 : 3 };
}

/** Figured-bass ending of a numeral for an inversion. */
function figure(head: string, tones: number, inv: number, seventh: boolean): string {
  if (!inv) return head;
  const m = /^(.*?)(ø7?|°7?|\+|7)?$/.exec(head);
  const stem = m?.[1] ?? head;
  const q = (m?.[2] ?? '').replace(/7$/, '');
  const plain = /^[♭♯]?[IViv]+$/.test(stem);
  if (plain && tones === 3) return `${stem}${q}${['', '6', '64'][inv]}`;
  if (plain && tones === 4 && seventh) return `${stem}${q}${['7', '65', '43', '42'][inv]}`;
  return `${head}^${[1, 3, 5, 7][inv] ?? inv + 1}`;
}

/** The same chord with another tone in the bass. */
export function invert(chord: Chord, inv: number, explicit = chord.explicit): Chord {
  const n = Math.max(0, Math.min(inv, chord.pitches.length - 1));
  const seventh = chord.pitches.length === 4 && diatonic(chord.pitches[3]) - diatonic(chord.pitches[0]) === 6;
  return {
    ...chord,
    inv: n,
    explicit,
    roman: [figure(chord.head, chord.pitches.length, n, seventh), ...chord.via].join('/'),
    name: chord.symbol + (n ? `/${noteName(chord.pitches[n])}` : ''),
  };
}

/** One chord token (`V7`, `iiø/vi`, `bVII`, `I6`) in a key. */
export function parseChord(token: string, key: Key, sevenths = false): Chord | null {
  const [head, ...targets] = token.split('/');
  // secondary functions read right to left: ii/V/vi is ii of (V of vi)
  let tonic = tonicOf(key);
  let minor = key.minor;
  const labels: string[] = [];
  for (const t of targets.reverse()) {
    const d = degreeRoot(tonic, minor, t);
    if (!d || d.rest) return null;
    tonic = d.root;
    minor = !d.upper;
    labels.unshift(d.label);
  }
  const d = degreeRoot(tonic, minor, head);
  if (!d) return null;
  const turned = inversionOf(d.rest);
  const q = quality(d.upper, turned.rest, sevenths, d.degree, minor);
  if (!q) return null;
  let inv = turned.inv ?? 0;
  if (turned.tone !== undefined) inv = q.shape.findIndex(([, steps]) => steps === turned.tone);
  if (inv < 0 || inv >= q.shape.length) return null;
  const root = { ...d.root, octave: 4 };
  const shown = turned.rest.replace(/^o|^dim/, '°').replace(/º/g, '°').replace(/∅/g, 'ø');
  const symbol = noteName(root) + q.symbol;
  const base: Chord = {
    roman: [d.label + shown, ...labels].join('/'),
    name: symbol,
    root,
    pitches: q.shape.map(([semis, steps]) => above(root, steps, semis)),
    optional: false,
    inv: 0,
    explicit: false,
    head: d.label + shown,
    via: labels,
    symbol,
  };
  return inv || turned.inv !== undefined || turned.tone !== undefined ? invert(base, inv, true) : base;
}

/** Parse a whole progression into rows of chords, arrows and (for anything not understood) errors. */
export function parseProgression(src: string, key: Key, sevenths = false, voicing: Voicing = 'root'): Row[] {
  const rows: Row[] = [];
  for (const line of src.split(/[|\n]/)) {
    const row: Row = [];
    let open = '';
    let optional = 0;
    const text = line.replace(/->|—>|=>/g, '→').replace(/([[\]{}→])/g, ' $1 ');
    for (const tok of text.split(/\s+/).filter(Boolean)) {
      const last = row[row.length - 1];
      if (tok === '[' || tok === '{') {
        open += tok;
        if (tok === '{') optional++;
      } else if (tok === ']' || tok === '}') {
        if (tok === '}') optional = Math.max(0, optional - 1);
        if (last?.kind === 'chord') last.close += tok;
      } else if (tok === '→') row.push({ kind: 'arrow' });
      else {
        const chord = parseChord(tok, key, sevenths);
        if (chord) row.push({ kind: 'chord', chord: { ...chord, optional: optional > 0 }, open, close: '' });
        else row.push({ kind: 'error', text: tok });
        open = '';
      }
    }
    if (row.length) rows.push(row);
  }
  if (voicing !== 'root') revoice(rows, voicing);
  return rows;
}

const mean = (ps: Pitch[]) => ps.reduce((a, p) => a + midiOf(p), 0) / ps.length;

/** Apply the voicing setting to every chord whose inversion was not typed. */
function revoice(rows: Row[], voicing: Voicing) {
  let prev: number | null = null;
  for (const row of rows)
    for (const item of row) {
      if (item.kind !== 'chord') continue;
      let c = item.chord;
      if (!c.explicit) {
        if (voicing === 'first') c = invert(c, 1);
        else if (voicing === 'second') c = invert(c, 2);
        else if (voicing === 'smooth' && prev !== null) {
          // the inversion whose hand position moves least from the chord before
          let cost = Infinity;
          for (let i = 0; i < item.chord.pitches.length; i++) {
            const cand = invert(item.chord, i);
            const d = Math.abs(mean(voice(cand, 0, prev).hand) - prev);
            if (d < cost - 1e-9) [c, cost] = [cand, d];
          }
        }
        item.chord = c;
      }
      prev = mean(voice(c, SMOOTH_FLOOR, prev ?? undefined).hand);
    }
}

/** Where a smooth voicing starts when nothing else is said. */
export const SMOOTH_FLOOR = 48;
export const centre = mean;

/** Text of one item as written in the score under the staff. */
export function itemLabel(row: Row, i: number): string {
  const it = row[i];
  if (it.kind !== 'chord') return '';
  return `${it.open}${it.chord.roman}${it.close}${row[i + 1]?.kind === 'arrow' ? ' →' : ''}`;
}

/**
 * Close-position voicing with its lowest note at or above `floor` (a MIDI number), plus a bass note.
 * The chord's inversion decides which tone is lowest, in the hand and in the bass.
 */
export function voice(chord: Chord, floor: number, near?: number): { hand: Pitch[]; bass: Pitch } {
  const turned = [...chord.pitches.slice(chord.inv), ...chord.pitches.slice(0, chord.inv).map((p) => ({ ...p, octave: p.octave + 1 }))];
  let lift = Math.ceil((floor - midiOf(turned[0])) / 12);
  // with a centre to stay near, take the octave closest to it
  if (near !== undefined) lift = Math.round((near - mean(turned)) / 12);
  const hand = turned.map((p) => ({ ...p, octave: p.octave + lift }));
  const low = { ...turned[0], octave: 2 };
  return { hand, bass: midiOf(low) < 41 ? { ...low, octave: 3 } : low };
}
