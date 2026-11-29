import { describe, expect, it } from 'vitest';
import { notateStaff } from '../engine/notate';
import { demoProject } from './factory';
import { migrateProject, migrateTicks } from './migrate';
import { barMap, secondsAt } from './time';
import { TPQ, TPQ_V1, type Project } from './types';

const K = TPQ / TPQ_V1;

/** The demo as the first file format saved it: every time value in quarters of 96. */
function asV1(p: Project): Project {
  const old = structuredClone(p);
  (old as { version: number }).version = 1;
  for (const f of old.flows) {
    if (f.pickup) f.pickup /= K;
    for (const h of f.harmony ?? []) h.pos /= K;
    for (const t of Object.values(f.tracks)) {
      // version 1 and 2 kept slurs as a pair of note ids
      const notes = (sp: (typeof t.spanners)[number]) => t.events.filter((e) => (e.voice ?? 0) === (sp.voice ?? 0) && e.pos >= sp.from && e.pos < sp.to);
      (t as unknown as { slurs: unknown[] }).slurs = t.spanners.map((sp) => ({ id: sp.id, from: notes(sp)[0].id, to: notes(sp).at(-1)!.id }));
      delete (t as Partial<typeof t>).spanners;
      for (const e of t.events) [e.pos, e.dur] = [e.pos / K, e.dur / K];
      for (const d of t.dynamics) d.pos /= K;
      for (const x of t.tuplets ?? []) [x.pos, x.span] = [x.pos / K, x.span / K];
    }
  }
  return old as Project;
}

describe('project migration', () => {
  it('scales a version 1 project onto the fine grid', () => {
    const now = demoProject();
    const back = migrateProject(asV1(now));
    expect(back.version).toBe(3);
    expect(back).toEqual(now);
  });

  it('keeps notation and playback time', () => {
    const now = demoProject();
    const back = migrateProject(asV1(now));
    const f = back.flows[0];
    const bars = barMap(f);
    const key = Object.keys(f.tracks)[0];
    expect(bars.flatMap((b) => notateStaff(f.tracks[key], b.start, b.len, b.meter, b.lead))).toEqual(
      barMap(now.flows[0]).flatMap((b) => notateStaff(now.flows[0].tracks[key], b.start, b.len, b.meter, b.lead)),
    );
    expect(secondsAt(f, bars, 4 * 4 * TPQ)).toBeCloseTo(secondsAt(now.flows[0], barMap(now.flows[0]), 4 * 4 * TPQ));
  });

  it('leaves a current project alone', () => {
    const now = demoProject();
    expect(migrateProject(structuredClone(now))).toEqual(now);
    expect(migrateTicks(96, 1)).toBe(TPQ);
    expect(migrateTicks(TPQ, 2)).toBe(TPQ);
  });
});
