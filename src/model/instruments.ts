import type { Instrument } from './types';

const i = (
  id: string,
  name: string,
  abbr: string,
  family: string,
  staves: Instrument['staves'],
  sound: Instrument['sound'],
  samples?: string,
  /** sounding relative to written: [semitones, staff steps] */
  tr?: [number, number],
  perc?: number,
): Instrument => ({ id, name, abbr, family, staves, sound, samples, ...(tr ? { transpose: { chromatic: tr[0], diatonic: tr[1] } } : {}), ...(perc !== undefined ? { perc } : {}) });

export const INSTRUMENTS: Instrument[] = [
  i('piccolo', 'Piccolo', 'Picc.', 'Woodwinds', ['treble'], 'wind', 'flute', [12, 7]),
  i('flute', 'Flute', 'Fl.', 'Woodwinds', ['treble'], 'wind', 'flute'),
  i('oboe', 'Oboe', 'Ob.', 'Woodwinds', ['treble'], 'wind'),
  i('clarinet', 'Clarinet', 'Cl.', 'Woodwinds', ['treble'], 'wind', 'clarinet', [-2, -1]),
  { ...i('bass-clarinet', 'Bass Clarinet', 'B. Cl.', 'Woodwinds', ['bass'], 'wind', 'clarinet', [-14, -8]), transposedClef: 'treble' },
  i('bassoon', 'Bassoon', 'Bsn.', 'Woodwinds', ['bass'], 'wind', 'bassoon'),
  i('alto-sax', 'Alto Saxophone', 'A. Sax.', 'Woodwinds', ['treble'], 'wind', 'saxophone', [-9, -5]),
  i('tenor-sax', 'Tenor Saxophone', 'T. Sax.', 'Woodwinds', ['treble'], 'wind', 'saxophone', [-14, -8]),
  i('recorder', 'Recorder', 'Rec.', 'Woodwinds', ['treble'], 'wind', 'flute'),
  i('horn', 'Horn', 'Hn.', 'Brass', ['treble'], 'brass', 'french-horn', [-7, -4]),
  i('trumpet', 'Trumpet', 'Tpt.', 'Brass', ['treble'], 'brass', 'trumpet', [-2, -1]),
  i('trombone', 'Trombone', 'Tbn.', 'Brass', ['bass'], 'brass', 'trombone'),
  i('tuba', 'Tuba', 'Tba.', 'Brass', ['bass'], 'brass', 'tuba'),
  i('piano', 'Piano', 'Pno.', 'Keyboards', ['treble', 'bass'], 'piano', 'piano'),
  i('organ', 'Organ', 'Org.', 'Keyboards', ['treble', 'bass'], 'wind', 'organ'),
  i('harpsichord', 'Harpsichord', 'Hpsd.', 'Keyboards', ['treble', 'bass'], 'pluck'),
  i('harp', 'Harp', 'Hp.', 'Plucked', ['treble', 'bass'], 'pluck', 'harp'),
  i('guitar', 'Guitar', 'Gtr.', 'Plucked', ['treble'], 'pluck', 'guitar-acoustic', [-12, -7]),
  i('snare', 'Snare Drum', 'S.D.', 'Percussion', ['perc'], 'drum', undefined, undefined, 38),
  i('bassdrum', 'Bass Drum', 'B.D.', 'Percussion', ['perc'], 'drum', undefined, undefined, 36),
  i('crash', 'Crash Cymbal', 'Cym.', 'Percussion', ['perc'], 'drum', undefined, undefined, 49),
  i('triangle', 'Triangle', 'Trgl.', 'Percussion', ['perc'], 'drum', undefined, undefined, 81),
  i('woodblock', 'Woodblock', 'W.B.', 'Percussion', ['perc'], 'drum', undefined, undefined, 76),
  {
    ...i('drumset', 'Drum Set', 'Dr.', 'Percussion', ['perc'], 'drum', undefined, undefined, 38),
    // staff positions bottom-up: 0 = bottom line … 8 = top line
    kit: [
      { name: 'Bass Drum', perc: 36, line: 1 },
      { name: 'Floor Tom', perc: 43, line: 3 },
      { name: 'Snare', perc: 38, line: 4 },
      { name: 'Mid Tom', perc: 47, line: 5 },
      { name: 'High Tom', perc: 48, line: 6 },
      { name: 'Ride', perc: 51, line: 7, head: 'x' },
      { name: 'Hi-Hat', perc: 42, line: 8, head: 'x' },
      { name: 'Crash', perc: 49, line: 9, head: 'x' },
    ],
  },
  i('xylophone', 'Xylophone', 'Xyl.', 'Percussion', ['treble'], 'mallet', 'xylophone', [12, 7]),
  i('marimba', 'Marimba', 'Mar.', 'Percussion', ['treble', 'bass'], 'mallet'),
  i('vibraphone', 'Vibraphone', 'Vib.', 'Percussion', ['treble'], 'mallet'),
  i('glockenspiel', 'Glockenspiel', 'Glock.', 'Percussion', ['treble'], 'mallet', undefined, [24, 14]),
  i('soprano', 'Soprano', 'S.', 'Voices', ['treble'], 'voice'),
  i('alto', 'Alto', 'A.', 'Voices', ['treble'], 'voice'),
  i('tenor', 'Tenor', 'T.', 'Voices', ['treble8vb'], 'voice'),
  i('bass', 'Bass', 'B.', 'Voices', ['bass'], 'voice'),
  i('violin', 'Violin', 'Vln.', 'Strings', ['treble'], 'strings', 'violin'),
  i('viola', 'Viola', 'Vla.', 'Strings', ['alto'], 'strings', 'cello+violin'),
  i('cello', 'Violoncello', 'Vc.', 'Strings', ['bass'], 'strings', 'cello'),
  i('contrabass', 'Contrabass', 'Cb.', 'Strings', ['bass'], 'strings', 'contrabass', [-12, -7]),
];

const byId = new Map(INSTRUMENTS.map((x) => [x.id, x]));
export const instrument = (id: string): Instrument => byId.get(id) ?? INSTRUMENTS[0];
export const FAMILIES = [...new Set(INSTRUMENTS.map((x) => x.family))];

/* ───────── percussion kits ───────── */

import { diatonic } from './pitch';
import type { KitItem, Pitch } from './types';

/** Diatonic index of the perc staff's bottom line (E4 on treble positions). */
const KIT_BASE = 30;

/** The stored pitch that puts a kit item on its staff position. */
export const kitPitch = (line: number): Pitch => ({ step: (KIT_BASE + line) % 7, alter: 0, octave: Math.floor((KIT_BASE + line) / 7) });

/** The kit item a stored pitch names (nearest staff position). */
export function kitItemOf(ins: Instrument, p: Pitch): KitItem | undefined {
  if (!ins.kit?.length) return undefined;
  const pos = diatonic(p) - KIT_BASE;
  return [...ins.kit].sort((a, b) => Math.abs(a.line - pos) - Math.abs(b.line - pos))[0];
}

/** The GM drum key a stored pitch sounds as on this instrument (kit item, else the single perc key). */
export const drumKey = (ins: Instrument, p: Pitch): number | undefined => (ins.kit ? kitItemOf(ins, p)?.perc : ins.perc);
