import { describe, expect, it } from 'vitest';
import { notateBar, notateStaff, splitSpan } from './notate';
import { TPQ, TPQ_V1, type NoteEvent, type Tuplet } from '../model/types';

/** Values below are written in quarters of 96 (32nd = 12) and scaled to the real grid. */
const K = TPQ / TPQ_V1;
const T = (n: number) => n * K;
const u = (n: number) => n / K;
const durs = (s: number, e: number, num: number, den: number, rest = false) =>
  splitSpan(T(s), T(e), { num, den }, rest).map((p) => u(p.dur));
const ev = (pos: number, dur: number): NoteEvent => ({ id: `e${pos}`, pos: T(pos), dur: T(dur), pitches: [{ step: 0, alter: 0, octave: 4 }] });
const bar = (events: NoteEvent[], start: number, len: number, meter: { num: number; den: number }, voice = 0, tuplets: Tuplet[] = []) =>
  notateBar(events, T(start), T(len), meter, voice, tuplets.map((t) => ({ ...t, pos: T(t.pos), span: T(t.span) }))).map((t) => ({ ...t, pos: u(t.pos), dur: u(t.dur), base: u(t.base) }));

describe('splitSpan', () => {
  it('keeps simple values', () => {
    expect(durs(0, 384, 4, 4)).toEqual([384]);
    expect(durs(0, 144, 4, 4)).toEqual([144]);
    expect(durs(96, 192, 4, 4)).toEqual([96]);
  });
  it('shows the half bar in 4/4', () => {
    expect(durs(96, 384, 4, 4)).toEqual([96, 192]);
    expect(durs(144, 240, 4, 4)).toEqual([48, 48]);
    expect(durs(96, 240, 4, 4)).toEqual([96, 48]);
  });
  it('allows exact syncopations', () => {
    expect(durs(96, 288, 4, 4)).toEqual([192]);
    expect(durs(48, 144, 4, 4)).toEqual([96]);
    expect(durs(48, 192, 4, 4)).toEqual([48, 96]);
  });
  it('splits rests on their own grid', () => {
    expect(durs(48, 384, 4, 4, true)).toEqual([48, 96, 192]);
    expect(durs(0, 288, 4, 4, true)).toEqual([192, 96]);
  });
  it('groups compound meters by dotted beat', () => {
    expect(durs(0, 288, 6, 8)).toEqual([288]);
    expect(durs(0, 144, 6, 8)).toEqual([144]);
    expect(durs(96, 192, 6, 8)).toEqual([48, 48]);
    expect(durs(144, 288, 6, 8, true)).toEqual([144]);
  });
  it('always covers the span exactly', () => {
    for (let s = 0; s < 384; s += 12)
      for (let e = s + 12; e <= 384; e += 12)
        for (const r of [true, false]) expect(durs(s, e, 4, 4, r).reduce((a, b) => a + b, 0)).toBe(e - s);
  });
});

describe('notateBar', () => {
  const m = { num: 4, den: 4 };
  it('fills an empty bar with a bar rest', () => {
    const t = bar([], 0, 384, m);
    expect(t).toHaveLength(1);
    expect(t[0].fullBar).toBe(true);
  });
  it('ties a note across the barline', () => {
    const e = [ev(288, 192)];
    const a = bar(e, 0, 384, m);
    const b = bar(e, 384, 384, m);
    expect(a.at(-1)).toMatchObject({ dur: 96, tieNext: true, first: true });
    expect(b[0]).toMatchObject({ dur: 96, tiePrev: true, tieNext: false, first: false });
    expect(b.slice(1).every((x) => x.rest)).toBe(true);
  });
  it('fills gaps with rests', () => {
    const t = bar([ev(96, 96)], 0, 384, m);
    expect(t.map((x) => [x.rest, x.dur])).toEqual([
      [true, 96],
      [false, 96],
      [true, 192],
    ]);
  });
});

describe('voices and tuplets', () => {
  const meter = { num: 4, den: 4 };
  const tp = { id: 't', pos: 96, span: 96, voice: 0, actual: 3, normal: 2 };

  it('writes a triplet at scaled-up values and fills it with rests', () => {
    const toks = bar([ev(0, 96), ev(96, 32), ev(160, 32)], 0, 384, meter, 0, [tp]);
    expect(toks.map((t) => [t.pos, t.dur, t.base, t.rest, t.tuplet ?? ''])).toEqual([
      [0, 96, 96, false, ''],
      [96, 32, 48, false, 't'],
      [128, 32, 48, true, 't'],
      [160, 32, 48, false, 't'],
      [192, 192, 192, true, ''],
    ]);
  });

  it('writes a long note inside a triplet as one value', () => {
    const toks = bar([ev(96, 64), ev(160, 32)], 0, 384, meter, 0, [tp]).filter((t) => t.tuplet);
    expect(toks.map((t) => [t.dur, t.base])).toEqual([
      [64, 96],
      [32, 48],
    ]);
  });

  it('shows extra voices only where they have music', () => {
    const track = { events: [ev(0, 384), { ...ev(384, 192), id: 'v2', voice: 1 }], dynamics: [], spanners: [] };
    expect(notateStaff(track, 0, T(384), meter).map((t) => t.voice)).toEqual([0]);
    const bar2 = notateStaff(track, T(384), T(384), meter);
    expect(bar2.map((t) => [t.voice, t.rest, t.fullBar ?? false])).toEqual([
      [0, true, true],
      [1, false, false],
      [1, true, false],
    ]);
  });
});

describe('ties across the beat', () => {
  it('writes an off-beat eighth that straddles a beat as two tied sixteenths', () => {
    const toks = bar([ev(72, 48)], 0, 384, { num: 4, den: 4 }).filter((t) => !t.rest);
    expect(toks.map((t) => [t.pos, t.dur, t.tieNext])).toEqual([
      [72, 24, true],
      [96, 24, false],
    ]);
  });
  it('keeps the off-beat quarter and the 16–8–16 figure whole', () => {
    expect(bar([ev(48, 96)], 0, 384, { num: 4, den: 4 }).filter((t) => !t.rest).map((t) => t.dur)).toEqual([96]);
    expect(bar([ev(24, 48)], 0, 384, { num: 4, den: 4 }).filter((t) => !t.rest).map((t) => t.dur)).toEqual([48]);
  });
});

describe('exact time', () => {
  const m = { num: 4, den: 4 };
  const at = (pos: number, dur: number, id = `n${pos}`): NoteEvent => ({ id, pos, dur, pitches: [{ step: 0, alter: 0, octave: 4 }] });
  const notes = (toks: ReturnType<typeof notateBar>) => toks.filter((t) => !t.rest);

  it('writes five sixteenths in the time of four', () => {
    const q = TPQ;
    const evs = [0, 1, 2, 3, 4].map((i) => at(q + (i * q) / 5, q / 5));
    const toks = notes(notateBar(evs, 0, 4 * q, m, 0, [{ id: 'q5', pos: q, span: q, voice: 0, actual: 5, normal: 4 }]));
    expect(toks).toHaveLength(5);
    expect(toks.every((t) => t.base === q / 4 && t.tuplet === 'q5' && Number.isInteger(t.pos))).toBe(true);
    expect(toks.map((t) => t.pos)).toEqual(evs.map((e) => e.pos));
  });

  it('writes seven eighths over a half note', () => {
    const q = TPQ;
    const evs = Array.from({ length: 7 }, (_, i) => at((i * 2 * q) / 7, (2 * q) / 7));
    const toks = notes(notateBar(evs, 0, 4 * q, m, 0, [{ id: 's7', pos: 0, span: 2 * q, voice: 0, actual: 7, normal: 4 }]));
    expect(toks.map((t) => t.base)).toEqual(Array(7).fill(q / 2));
  });

  it('nests a triplet inside a quintuplet', () => {
    const q = TPQ;
    // quintuplet of eighths over a half note; its first two eighths hold a triplet of eighths
    const unit = (2 * q) / 5;
    const trip = (2 * unit) / 3;
    const evs = [at(0, trip, 'a'), at(trip, trip, 'b'), at(2 * trip, trip, 'c'), at(2 * unit, unit, 'd'), at(3 * unit, unit, 'e'), at(4 * unit, unit, 'f')];
    const tuplets: Tuplet[] = [
      { id: 'out', pos: 0, span: 2 * q, voice: 0, actual: 5, normal: 4 },
      { id: 'in', pos: 0, span: 2 * unit, voice: 0, actual: 3, normal: 2 },
    ];
    const toks = notes(notateBar(evs, 0, 4 * q, m, 0, tuplets));
    expect(toks.map((t) => [t.evId, t.base, t.tuplet, t.tuplets?.join('>')])).toEqual([
      ['a', q / 2, 'in', 'out>in'],
      ['b', q / 2, 'in', 'out>in'],
      ['c', q / 2, 'in', 'out>in'],
      ['d', q / 2, 'out', 'out'],
      ['e', q / 2, 'out', 'out'],
      ['f', q / 2, 'out', 'out'],
    ]);
    expect(toks.map((t) => t.pos)).toEqual(evs.map((e) => e.pos));
  });

  it('writes 64ths and 128ths', () => {
    const toks = notes(notateBar([at(0, TPQ / 16), at(TPQ / 16, TPQ / 32)], 0, 4 * TPQ, m));
    expect(toks.map((t) => t.base)).toEqual([TPQ / 16, TPQ / 32]);
  });

  it('writes a double-dotted value from the start of its span', () => {
    expect(notes(notateBar([at(0, (TPQ * 7) / 4)], 0, 4 * TPQ, m)).map((t) => [t.base, t.dots])).toEqual([[TPQ, 2]]);
  });
});
