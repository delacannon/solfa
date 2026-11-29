import { describe, expect, it } from 'vitest';
import { levelAt, pedalUntil } from './expression';
import { ottavaAt, parseSpan, pruneSpanners, spanNotes } from './spanners';
import { TPQ, type Track } from './types';

const q = TPQ;
const note = (id: string, pos: number, voice = 0) => ({ id, pos, dur: q, pitches: [{ step: 0, alter: 0, octave: 4 }], ...(voice ? { voice } : {}) });

describe('spanners', () => {
  it('reads what is typed in the lines popover', () => {
    expect(parseSpan('<')).toEqual({ kind: 'hairpin', cresc: true });
    expect(parseSpan('>o')).toEqual({ kind: 'hairpin', cresc: false, niente: true });
    expect(parseSpan('8vb')).toEqual({ kind: 'ottava', octaves: -1 });
    expect(parseSpan('15ma')).toEqual({ kind: 'ottava', octaves: 2 });
    expect(parseSpan('ped')).toEqual({ kind: 'pedal' });
    expect(parseSpan('tr')).toEqual({ kind: 'trill' });
    expect(parseSpan('line rit.')).toEqual({ kind: 'line', text: 'rit.' });
    expect(parseSpan('--accel.')).toEqual({ kind: 'line', text: 'accel.', dashed: true });
    expect(parseSpan('nonsense')).toBeNull();
  });

  it('joins the notes of its own voice and lets go when they are gone', () => {
    const t: Track = {
      events: [note('a', 0), note('b', q), note('x', 0, 1), note('c', 2 * q)],
      dynamics: [],
      spanners: [
        { id: 's', kind: 'slur', from: 0, to: 2 * q },
        { id: 'h', kind: 'hairpin', cresc: true, from: 0, to: 3 * q },
      ],
    };
    expect(spanNotes(t, t.spanners[0]).map((e) => e.id)).toEqual(['a', 'b']);
    t.events = t.events.filter((e) => e.id !== 'b');
    pruneSpanners(t);
    expect(t.spanners.map((s) => s.id)).toEqual(['h']);
  });

  it('moves written pitch only inside an octave line', () => {
    const t: Track = { events: [], dynamics: [], spanners: [{ id: 'o', kind: 'ottava', octaves: 1, from: q, to: 3 * q }] };
    expect([ottavaAt(t, 0), ottavaAt(t, q), ottavaAt(t, 3 * q)]).toEqual([0, 1, 0]);
  });
});

describe('expression', () => {
  const t: Track = {
    events: [],
    dynamics: [
      { id: 'd1', pos: 0, text: 'p' },
      { id: 'd2', pos: 4 * q, text: 'f' },
      { id: 'd3', pos: 8 * q, text: 'mf' },
    ],
    spanners: [
      { id: 'h1', kind: 'hairpin', cresc: true, from: 0, to: 4 * q },
      { id: 'h2', kind: 'hairpin', cresc: false, from: 8 * q, to: 10 * q },
      { id: 'p', kind: 'pedal', from: 0, to: 2 * q },
    ],
  };
  it('ramps a hairpin to the dynamic at its end', () => {
    expect(levelAt(t, 0)).toBeCloseTo(0.42);
    expect(levelAt(t, 2 * q)).toBeCloseTo((0.42 + 0.82) / 2);
    expect(levelAt(t, 4 * q)).toBeCloseTo(0.82);
  });
  it('steps softer through an open hairpin and holds there', () => {
    expect(levelAt(t, 9 * q)).toBeCloseTo(0.68 - 0.11);
    expect(levelAt(t, 12 * q)).toBeCloseTo(0.68 - 0.22);
  });
  it('holds notes under the pedal', () => {
    expect(pedalUntil(t, q)).toBe(2 * q);
    expect(pedalUntil(t, 2 * q)).toBeUndefined();
  });
});
