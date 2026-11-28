import { describe, expect, it } from 'vitest';
import { parseProgression } from './harmony';
import { generateMelody, type Span } from './melody';
import { midiOf } from './pitch';

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const BAR = 384;
const spansOf = (src: string): Span[] =>
  parseProgression(src, { fifths: 0, minor: false })
    .flat()
    .flatMap((x) => (x.kind === 'chord' ? [x.chord] : []))
    .map((c, i) => ({ pos: i * BAR, dur: BAR, pitches: c.pitches, root: c.root }));
const make = (form: 'period' | 'sentence', seed: number, src = 'I vi [V/ii] → ii | V [IV V] → I') => {
  const spans = spansOf(src);
  return { spans, ...generateMelody({ form, spans, start: 0, length: spans.length * BAR, bar: BAR, beat: 96, split: 2, fifths: 0, rand: seeded(seed) }) };
};
/** rhythm + contour of the notes inside [from, from+len) */
const shape = (notes: { pos: number; dur: number }[], from: number, len: number) =>
  notes.filter((n) => n.pos >= from && n.pos < from + len).map((n) => `${n.pos - from}:${n.dur}`).join(' ');

describe('generateMelody', () => {
  for (const form of ['period', 'sentence'] as const)
    it(`${form}: fills the bars, no overlaps, chord tones where it counts, ends on the root`, () => {
      for (let seed = 1; seed <= 80; seed++) {
        const { notes, spans, sections } = make(form, seed);
        expect(sections.length).toBe(4);
        notes.forEach((n, i) => {
          expect(n.dur).toBeGreaterThan(0);
          expect(n.dur % 12).toBe(0);
          if (i) expect(n.pos).toBeGreaterThanOrEqual(notes[i - 1].pos + notes[i - 1].dur);
          expect(midiOf(n.pitch)).toBeGreaterThanOrEqual(57);
          expect(midiOf(n.pitch)).toBeLessThanOrEqual(86);
          // every bar opens on a tone of its chord
          if (n.pos % BAR === 0) expect(spans[n.pos / BAR].pitches.some((t) => t.step === n.pitch.step && t.alter === n.pitch.alter)).toBe(true);
        });
        // each bar has music at its downbeat
        for (let b = 0; b < 8; b++) expect(notes.some((n) => n.pos === b * BAR)).toBe(true);
        const last = notes[notes.length - 1];
        expect(last.pitch.step).toBe(0);
        expect(last.pos + last.dur).toBe(8 * BAR);
      }
    });

  it('period: the basic idea returns at the half-way point', () => {
    const { notes, sections } = make('period', 7);
    expect(sections.map((s) => s.label)).toEqual(['a', 'b', 'a′', 'b′']);
    expect(shape(notes, 4 * BAR, 2 * BAR)).toBe(shape(notes, 0, 2 * BAR));
  });

  it('sentence: the idea is stated twice, then broken into fragments', () => {
    const { notes, sections } = make('sentence', 7);
    expect(sections.map((s) => s.label)).toEqual(['a', 'a′', 'frag', 'cad']);
    expect(shape(notes, 2 * BAR, 2 * BAR)).toBe(shape(notes, 0, 2 * BAR));
    expect(shape(notes, 5 * BAR, BAR)).toBe(shape(notes, 4 * BAR, BAR));
  });

  it('uses the chord’s own accidentals under a secondary dominant', () => {
    // V/ii in C is A major: any C in that bar on a chord-tone spot is C♯
    for (let seed = 1; seed <= 40; seed++) {
      const { notes } = make('period', seed);
      for (const n of notes) if (n.pos >= 2 * BAR && n.pos < 3 * BAR && n.pitch.step === 0) expect(n.pitch.alter).toBe(1);
    }
  });
});
