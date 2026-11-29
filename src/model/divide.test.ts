import { describe, expect, it } from 'vitest';
import { divideProject } from './divide';
import { newFlow, newPlayer, scoreLayout } from './factory';
import { TPQ, type Project } from './types';

function sectionProject(): Project {
  const v = newPlayer('violin', []);
  v.name = 'Violins 1';
  v.abbr = 'Vln. 1';
  v.section = true;
  const players = [v];
  const flow = newFlow('', players, 4);
  const t = flow.tracks[`${v.id}:0`];
  // bar 0 unison, bars 1–2 divided, bar 3 unison again
  t.events = [
    { id: 'u0', pos: 0, dur: 4 * TPQ, pitches: [{ step: 4, alter: 0, octave: 4 }] },
    { id: 'a1', pos: 4 * TPQ, dur: 4 * TPQ, pitches: [{ step: 6, alter: 0, octave: 4 }] },
    { id: 'b1', pos: 4 * TPQ, dur: 4 * TPQ, pitches: [{ step: 4, alter: 0, octave: 4 }], voice: 1 },
    { id: 'u3', pos: 12 * TPQ, dur: 4 * TPQ, pitches: [{ step: 0, alter: 0, octave: 5 }] },
  ];
  t.divisi = [{ id: 'dv1', fromBar: 1, toBar: 3 }];
  return { format: 'solfa', version: 3, title: '', subtitle: '', composer: '', players, flows: [flow], layouts: [scoreLayout(players)] };
}

describe('divisi', () => {
  it('derives div. 1 / div. 2 staves, unison on both outside the passage', () => {
    const p = sectionProject();
    const { project, layout } = divideProject(p, { ...p.layouts[0], opts: { ...p.layouts[0].opts, divisi: true } });
    expect(project.players.map((x) => x.name)).toEqual(['Violins 1 div. 1', 'Violins 1 div. 2']);
    const ta = project.flows[0].tracks[`${project.players[0].id}:0`];
    const tb = project.flows[0].tracks[`${project.players[1].id}:0`];
    expect(ta.events.map((e) => e.id)).toEqual(['u0', 'a1', 'u3']);
    expect(tb.events.map((e) => e.id)).toEqual(['u0', 'b1', 'u3']);
    expect(tb.events.every((e) => e.voice === undefined)).toBe(true);
    // div./unis. labels come from the ranges kept on the div. 1 track
    expect(ta.divisi).toHaveLength(1);
    expect(tb.divisi).toBeUndefined();
    expect(layout.playerIds).toEqual(project.players.map((x) => x.id));
    expect(p.players).toHaveLength(1);
  });

  it('is a no-op without section flag or ranges', () => {
    const p = sectionProject();
    p.players[0].section = undefined;
    expect(divideProject(p, p.layouts[0]).project).toBe(p);
  });
});
