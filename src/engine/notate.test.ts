import { describe, expect, it } from 'vitest';
import { notateBar, notateStaff, splitSpan } from './notate';
import type { NoteEvent } from '../model/types';

const durs = (s: number, e: number, num: number, den: number, rest = false) =>
  splitSpan(s, e, { num, den }, rest).map((p) => p.dur);
const ev = (pos: number, dur: number): NoteEvent => ({ id: `e${pos}`, pos, dur, pitches: [{ step: 0, alter: 0, octave: 4 }] });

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
    const t = notateBar([], 0, 384, m);
    expect(t).toHaveLength(1);
    expect(t[0].fullBar).toBe(true);
  });
  it('ties a note across the barline', () => {
    const e = [ev(288, 192)];
    const a = notateBar(e, 0, 384, m);
    const b = notateBar(e, 384, 384, m);
    expect(a.at(-1)).toMatchObject({ dur: 96, tieNext: true, first: true });
    expect(b[0]).toMatchObject({ dur: 96, tiePrev: true, tieNext: false, first: false });
    expect(b.slice(1).every((x) => x.rest)).toBe(true);
  });
  it('fills gaps with rests', () => {
    const t = notateBar([ev(96, 96)], 0, 384, m);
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
    const toks = notateBar([ev(0, 96), ev(96, 32), ev(160, 32)], 0, 384, meter, 0, [tp]);
    expect(toks.map((t) => [t.pos, t.dur, t.base, t.rest, t.tuplet ?? ''])).toEqual([
      [0, 96, 96, false, ''],
      [96, 32, 48, false, 't'],
      [128, 32, 48, true, 't'],
      [160, 32, 48, false, 't'],
      [192, 192, 192, true, ''],
    ]);
  });

  it('writes a long note inside a triplet as one value', () => {
    const toks = notateBar([ev(96, 64), ev(160, 32)], 0, 384, meter, 0, [tp]).filter((t) => t.tuplet);
    expect(toks.map((t) => [t.dur, t.base])).toEqual([
      [64, 96],
      [32, 48],
    ]);
  });

  it('shows extra voices only where they have music', () => {
    const track = { events: [ev(0, 384), { ...ev(384, 192), id: 'v2', voice: 1 }], dynamics: [], slurs: [] };
    expect(notateStaff(track, 0, 384, meter).map((t) => t.voice)).toEqual([0]);
    const bar2 = notateStaff(track, 384, 384, meter);
    expect(bar2.map((t) => [t.voice, t.rest, t.fullBar ?? false])).toEqual([
      [0, true, true],
      [1, false, false],
      [1, true, false],
    ]);
  });
});

describe('ties across the beat', () => {
  it('writes an off-beat eighth that straddles a beat as two tied sixteenths', () => {
    const toks = notateBar([ev(72, 48)], 0, 384, { num: 4, den: 4 }).filter((t) => !t.rest);
    expect(toks.map((t) => [t.pos, t.dur, t.tieNext])).toEqual([
      [72, 24, true],
      [96, 24, false],
    ]);
  });
  it('keeps the off-beat quarter and the 16–8–16 figure whole', () => {
    expect(notateBar([ev(48, 96)], 0, 384, { num: 4, den: 4 }).filter((t) => !t.rest).map((t) => t.dur)).toEqual([96]);
    expect(notateBar([ev(24, 48)], 0, 384, { num: 4, den: 4 }).filter((t) => !t.rest).map((t) => t.dur)).toEqual([48]);
  });
});
