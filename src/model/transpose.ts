import { diatonic, fromDiatonic, midiOf, spellInKey } from './pitch';
import type { Clef, Instrument, Interval, Pitch, Track } from './types';

/** Octave clefs are a display transposition of their own. */
const CLEF_SHIFT: Partial<Record<Clef, Interval>> = { treble8vb: { chromatic: -12, diatonic: -7 } };
export const plainClef = (clef: Clef): Exclude<Clef, 'treble8vb' | 'perc'> => (clef === 'treble8vb' ? 'treble' : clef === 'perc' ? 'treble' : clef);

/**
 * How a staff is written relative to how it sounds. Octave transposers (piccolo, contrabass,
 * guitar …) are written transposed even in a concert-pitch score; the others only in
 * transposed layouts.
 */
export function staffShift(ins: Instrument, clef: Clef, transposed: boolean): Interval | null {
  const t = ins.transpose && (transposed || ins.transpose.chromatic % 12 === 0) ? ins.transpose : null;
  const c = CLEF_SHIFT[clef];
  if (!t && !c) return null;
  return { chromatic: (t?.chromatic ?? 0) + (c?.chromatic ?? 0), diatonic: (t?.diatonic ?? 0) + (c?.diatonic ?? 0) };
}

const wrap = (f: number) => (f > 7 ? f - 12 : f < -7 ? f + 12 : f);
const fifthsOf = (semis: number) => ((((semis * 7) % 12) + 18) % 12) - 6;

/** Key signature a staff shows for a concert key. */
export function writtenFifths(concert: number, shift: Interval | null): number {
  if (!shift || shift.chromatic % 12 === 0) return concert;
  return wrap(concert - fifthsOf(shift.chromatic));
}

function move(p: Pitch, steps: number, semis: number, fifths: number, exact: boolean): Pitch {
  const midi = midiOf(p) + semis;
  if (!exact) return spellInKey(midi, fifths);
  const base = fromDiatonic(diatonic(p) + steps, 0);
  const alter = midi - midiOf(base);
  return Math.abs(alter) <= 2 ? { ...base, alter } : spellInKey(midi, fifths);
}

/** The key wrapped enharmonically (C♯ major shown as D♭): interval spelling no longer fits, spell by key. */
const exact = (concert: number, shift: Interval) => shift.chromatic % 12 === 0 || Math.abs(concert - fifthsOf(shift.chromatic)) <= 7;

/** Concert pitch → the pitch written on the staff. */
export function toWritten(p: Pitch, shift: Interval | null, concertFifths: number): Pitch {
  if (!shift) return p;
  return move(p, -shift.diatonic, -shift.chromatic, writtenFifths(concertFifths, shift), exact(concertFifths, shift));
}

/** A pitch written on the staff → concert pitch. */
export function toConcert(p: Pitch, shift: Interval | null, concertFifths: number): Pitch {
  if (!shift) return p;
  return move(p, shift.diatonic, shift.chromatic, concertFifths, exact(concertFifths, shift));
}

/** Clef in force in a bar. */
export function clefAt(track: Track | undefined, bar: number, base: Clef): Clef {
  let hit = base;
  let at = -1;
  for (const c of track?.clefs ?? []) if (c.bar <= bar && c.bar > at) [hit, at] = [c.clef, c.bar];
  return hit;
}

/** Clef a staff starts with in a layout. */
export const baseClef = (ins: Instrument, staff: number, transposed: boolean): Clef =>
  staff === 0 && transposed && ins.transposedClef ? ins.transposedClef : (ins.staves[staff] ?? 'treble');
