import type { Clef, Pitch } from './types';

export const STEP_NAMES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
const STEP_SEMIS = [0, 2, 4, 5, 7, 9, 11];
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];

export const midiOf = (p: Pitch) => (p.octave + 1) * 12 + STEP_SEMIS[p.step] + p.alter;
/** Diatonic index: steps from C0. */
export const diatonic = (p: Pitch) => p.octave * 7 + p.step;

export const fromDiatonic = (d: number, alter = 0): Pitch => ({
  step: ((d % 7) + 7) % 7,
  octave: Math.floor(d / 7),
  alter,
});

/** Alteration that the key signature gives to a step. */
export function keyAlter(fifths: number, step: number): number {
  if (fifths > 0) return SHARP_ORDER.slice(0, fifths).includes(step) ? 1 : 0;
  if (fifths < 0) return FLAT_ORDER.slice(0, -fifths).includes(step) ? -1 : 0;
  return 0;
}

const ACC = ['bb', 'b', '', '#', '##'];
export const accText = (alter: number) => ACC[alter + 2] ?? '';
export const accGlyph = (alter: number) => ['𝄫', '♭', '', '♯', '𝄪'][alter + 2] ?? '';

/** VexFlow key string, e.g. `f#/4`. */
export const vexKey = (p: Pitch) => `${STEP_NAMES[p.step].toLowerCase()}${accText(p.alter)}/${p.octave}`;
export const pitchName = (p: Pitch) => `${STEP_NAMES[p.step]}${accGlyph(p.alter)}${p.octave}`;

const MAJOR = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const MINOR = ['ab', 'eb', 'bb', 'f', 'c', 'g', 'd', 'a', 'e', 'b', 'f#', 'c#', 'g#', 'd#', 'a#'];
export const keyName = (fifths: number) => MAJOR[fifths + 7] ?? 'C';
export const keyLabel = (fifths: number) =>
  `${pretty(MAJOR[fifths + 7])} major / ${pretty(MINOR[fifths + 7].replace(/^./, (c) => c.toUpperCase()))} minor`;
const pretty = (s: string) => s.replace('#', '♯').replace(/(?<=.)b/, '♭');

/** Parse "D", "Bb", "f#m", "c minor", "3#", "2b" → fifths, or null. */
export function parseKey(input: string): number | null {
  const s = input.trim();
  const n = /^(\d)\s*([#b♯♭sf])$/i.exec(s);
  if (n) return /[#♯s]/i.test(n[2]) ? +n[1] : -+n[1];
  const m = /^([A-Ga-g])\s*([#b♯♭]?)\s*(m|min|minor|maj|major)?$/.exec(s);
  if (!m) return null;
  const acc = m[2].replace('♯', '#').replace('♭', 'b');
  const minor = !!m[3] && /^m(in|inor)?$/.test(m[3]);
  const name = m[1].toUpperCase() + acc;
  const idx = minor ? MINOR.indexOf(name.toLowerCase()) : MAJOR.indexOf(name);
  return idx < 0 ? null : idx - 7;
}

export const clefCentre = (clef: Clef): Pitch =>
  clef === 'bass'
    ? { step: 1, alter: 0, octave: 3 }
    : clef === 'alto'
      ? { step: 0, alter: 0, octave: 4 }
      : clef === 'tenor'
        ? { step: 5, alter: 0, octave: 3 }
        : { step: 6, alter: 0, octave: 4 };

/** Pitch with the given step name closest to a reference pitch. */
export function nearest(step: number, ref: Pitch, alter: number): Pitch {
  const rd = diatonic(ref);
  let best = fromDiatonic(ref.octave * 7 + step, alter);
  for (const o of [ref.octave - 1, ref.octave + 1]) {
    const c = fromDiatonic(o * 7 + step, alter);
    if (Math.abs(diatonic(c) - rd) < Math.abs(diatonic(best) - rd)) best = c;
  }
  return best;
}

export function transposeDiatonic(p: Pitch, steps: number, fifths: number): Pitch {
  const d = diatonic(p) + steps;
  const step = ((d % 7) + 7) % 7;
  return fromDiatonic(d, keyAlter(fifths, step));
}

export function transposeChromatic(p: Pitch, semis: number): Pitch {
  const alter = p.alter + semis;
  if (Math.abs(alter) <= 1) return { ...p, alter };
  // respell onto the neighbouring step
  const dir = Math.sign(semis);
  const d = diatonic(p) + dir;
  const base = fromDiatonic(d, 0);
  const target = midiOf(p) + semis;
  return { ...base, alter: target - midiOf(base) };
}

export const sortPitches = (ps: Pitch[]) => [...ps].sort((a, b) => midiOf(a) - midiOf(b));

const FLAT_PC = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];
const SHARP_PC = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];

/** Spell a MIDI number with at most one accidental. */
export function spell(midi: number, flats = false): Pitch {
  const pc = ((midi % 12) + 12) % 12;
  const step = (flats ? FLAT_PC : SHARP_PC)[pc];
  const base = fromDiatonic((Math.floor(midi / 12) - 1) * 7 + step, 0);
  return { ...base, alter: midi - midiOf(base) };
}

/** Spell a MIDI number the way the key would: flats in flat keys, B♭ / E♭ near C major. */
export function spellInKey(midi: number, fifths: number): Pitch {
  const pc = ((midi % 12) + 12) % 12;
  return spell(midi, fifths < 0 || (fifths <= 1 && pc === 10) || (fifths === 0 && pc === 3));
}
