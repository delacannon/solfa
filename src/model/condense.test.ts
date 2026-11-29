import { describe, expect, it } from 'vitest';
import { condenseProject } from './condense';
import { newFlow, newPlayer, scoreLayout } from './factory';
import { TPQ, type Project } from './types';

function duoProject(): Project {
  const a = newPlayer('flute', []);
  const b = newPlayer('flute', [a]);
  const c = newPlayer('cello', [a, b]);
  a.name = 'Flute 1';
  b.name = 'Flute 2';
  const players = [a, b, c];
  const flow = newFlow('', players, 4);
  flow.tracks[`${a.id}:0`].events = [{ id: 'a1', pos: 0, dur: TPQ, pitches: [{ step: 4, alter: 0, octave: 5 }] }];
  flow.tracks[`${b.id}:0`].events = [{ id: 'b1', pos: 0, dur: TPQ, pitches: [{ step: 0, alter: 0, octave: 5 }] }];
  flow.tracks[`${b.id}:0`].spanners = [{ id: 'sb', kind: 'slur', from: 0, to: TPQ * 2 }];
  return { format: 'solfa', version: 3, title: '', subtitle: '', composer: '', players, flows: [flow], layouts: [scoreLayout(players)] };
}

describe('condensing', () => {
  it('merges pairs of identical single-staff instruments into voices of one staff', () => {
    const p = duoProject();
    const { project, layout } = condenseProject(p, p.layouts[0]);
    expect(project.players.map((x) => x.name)).toEqual(['Flute 1.2', 'Violoncello']);
    const key = `${project.players[0].id}:0`;
    const t = project.flows[0].tracks[key];
    expect(t.events.map((e) => [e.id, e.voice])).toEqual([
      ['a1', 0],
      ['b1', 1],
    ]);
    expect(t.spanners.map((s) => [s.id, s.voice])).toEqual([['sb', 1]]);
    expect(layout.playerIds).toEqual(project.players.map((x) => x.id));
    // the real project is untouched
    expect(p.players).toHaveLength(3);
  });

  it('leaves unpaired and multi-staff players alone', () => {
    const p = duoProject();
    p.players[1].instrumentId = 'oboe';
    const { project } = condenseProject(p, p.layouts[0]);
    expect(project).toBe(p);
  });
});
