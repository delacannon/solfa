import { describe, expect, it } from 'vitest';
import { generateProgression } from './generate';
import { parseProgression } from './harmony';

/** small deterministic generator */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('generateProgression', () => {
  for (const minor of [false, true])
    for (const chords of [8, 12, 16])
      for (const secondary of [1, 2] as const)
        it(`${minor ? 'minor' : 'major'}, ${chords} chords, ${secondary} secondary`, () => {
          for (let seed = 1; seed <= 60; seed++) {
            const g = generateProgression({ chords, secondary, minor, rand: seeded(seed) });
            const items = parseProgression(g.text, { fifths: 0, minor }).flat();
            expect(items.filter((x) => x.kind === 'error')).toEqual([]);
            const list = items.filter((x) => x.kind === 'chord');
            expect(list.length).toBe(chords);
            expect(list[0].chord.roman).toBe(minor ? 'i' : 'I');
            // the asked number of secondary dominants, each followed by its target
            const sec = list.filter((x) => x.chord.roman.startsWith('V/'));
            expect(sec.length).toBe(secondary);
            expect(g.secondary.length).toBe(secondary);
            for (const s of sec) expect(list[list.indexOf(s) + 1].chord.roman).toBe(s.chord.roman.slice(2));
            // a cadence: a bracket that is not a secondary dominant
            expect(list.some((x) => x.open.includes('[') && !x.chord.roman.includes('/'))).toBe(true);
            expect(g.cadence).not.toBe('');
            // no chord twice in a row
            list.forEach((x, i) => i && expect(x.chord.roman).not.toBe(list[i - 1].chord.roman));
          }
        });

  it('never goes below eight chords', () => {
    const g = generateProgression({ chords: 3, secondary: 1, minor: false, rand: seeded(5) });
    expect(parseProgression(g.text, { fifths: 0, minor: false }).flat().filter((x) => x.kind === 'chord').length).toBe(8);
  });
});
