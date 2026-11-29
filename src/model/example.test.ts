// @vitest-environment jsdom
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildProject } from '../io/import/build';
import { parseMusicXml } from '../io/import/musicxml';
import { toMusicXml } from '../io/musicxml';
import { newFlow, newPlayer, scoreLayout } from './factory';
import { overNotes } from './spanners';
import { TPQ, type NoteEvent, type Pitch, type Project } from './types';

const Q = TPQ;
const B = 3 * Q; // one 3/4 bar
const P = (step: number, octave: number, alter = 0): Pitch => ({ step, alter, octave });
// step letters: C=0 D=1 E=2 F=3 G=4 A=5 B=6
let n = 0;
const ev = (pos: number, dur: number, pitches: Pitch[], extra: Partial<NoteEvent> = {}): NoteEvent => ({ id: `x${n++}`, pos, dur, pitches, ...extra });

/**
 * "Aquarelle Waltz" — an ORIGINAL demo piece exercising the published-piano-score feature set:
 * 3/4, chord symbols with extensions and slash / bass-only forms, rehearsal marks, a repeated
 * strain, pedal, trill, grace note, dynamics with hairpins, slurs and cross-bar ties.
 */
export function aquarelleWaltz(): { project: Project; xml: string } {
  const piano = newPlayer('piano', []);
  const players = [piano];
  const flow = newFlow('Aquarelle Waltz', players, 16);
  flow.meters = [{ bar: 0, num: 3, den: 4 }];
  flow.keys = [{ bar: 0, fifths: -1 }];
  flow.tempos = [{ bar: 0, bpm: 94 }];
  flow.repeats = [{ bar: 4, start: true }, { bar: 11, end: true }];
  flow.marks = [
    { id: 'mA', bar: 4, label: 'A' },
    { id: 'mB', bar: 12, label: 'B' },
  ];
  const names = ['Fmaj7', 'Dm9', 'B♭maj7(♯11)', 'C13', 'Fmaj7', 'Am7', '/B♭', 'Gm7/F', 'Dm9', 'Gm9', 'C13', 'Fmaj7', 'B♭maj7', 'Am7', 'Gm9', 'Fmaj7'];
  flow.harmony = names.map((name, i) => ({ id: `h${i}`, pos: i * B, roman: '', name }));

  const rh = flow.tracks[`${piano.id}:0`];
  const lh = flow.tracks[`${piano.id}:1`];

  // right hand: flowing 8th-note bars alternating with a sung quarter-note line
  const arp = (bar: number, tones: Pitch[]) => tones.forEach((p, i) => rh.events.push(ev(bar * B + (i * Q) / 2, Q / 2, [p])));
  const song = (bar: number, tones: Pitch[]) => tones.forEach((p, i) => rh.events.push(ev(bar * B + i * Q, Q, [p])));
  arp(0, [P(5, 4), P(0, 5), P(2, 5), P(4, 5), P(2, 5), P(0, 5)]);
  song(1, [P(3, 5), P(2, 5), P(1, 5)]);
  arp(2, [P(1, 5), P(2, 5), P(3, 5), P(5, 5), P(3, 5), P(2, 5)]);
  song(3, [P(2, 5), P(1, 5), P(6, 4, -1)]);
  arp(4, [P(0, 5), P(2, 5), P(5, 5), P(4, 5), P(2, 5), P(0, 5)]);
  song(5, [P(2, 5), P(0, 5), P(5, 4)]);
  arp(6, [P(6, 4, -1), P(1, 5), P(4, 5), P(3, 5), P(1, 5), P(6, 4, -1)]);
  song(7, [P(1, 5), P(0, 5), P(6, 4, -1)]);
  arp(8, [P(5, 4), P(1, 5), P(3, 5), P(2, 5), P(3, 5), P(5, 5)]);
  song(9, [P(6, 4, -1), P(0, 5), P(1, 5)]);
  arp(10, [P(2, 5), P(4, 5), P(5, 5), P(4, 5), P(2, 5), P(1, 5)]);
  rh.events.push(ev(11 * B, B, [P(3, 5)])); // dotted half under a trill, closing the strain
  rh.events.push(ev(12 * B, B, [P(1, 5)], { graces: [[P(0, 5)]] }));
  rh.events.push(ev(13 * B, B, [P(0, 5)]));
  rh.events.push(ev(14 * B, Q, [P(5, 4)]));
  rh.events.push(ev(14 * B + Q, Q, [P(6, 4, -1)]));
  rh.events.push(ev(14 * B + 2 * Q, Q + B, [P(0, 5)])); // ties across the barline into the last bar

  // left hand: dotted-half voicings; broken chords under B
  const hold = (bar: number, tones: Pitch[]) => lh.events.push(ev(bar * B, B, tones));
  hold(0, [P(3, 2), P(0, 3), P(2, 3)]);
  hold(1, [P(1, 2), P(5, 2), P(0, 3)]);
  hold(2, [P(6, 2, -1), P(3, 3), P(5, 3)]);
  hold(3, [P(0, 3), P(4, 3), P(6, 3, -1)]);
  hold(4, [P(3, 2), P(0, 3), P(2, 3)]);
  hold(5, [P(5, 2), P(2, 3), P(4, 3)]);
  hold(6, [P(6, 2, -1), P(3, 3), P(4, 3)]);
  hold(7, [P(3, 2), P(6, 2, -1), P(1, 3)]);
  hold(8, [P(1, 2), P(5, 2), P(0, 3)]);
  hold(9, [P(4, 2), P(1, 3), P(3, 3)]);
  hold(10, [P(0, 3), P(4, 3), P(6, 3, -1)]);
  hold(11, [P(3, 2), P(0, 3), P(5, 3)]);
  const broke = (bar: number, tones: Pitch[]) => tones.forEach((p, i) => lh.events.push(ev(bar * B + i * Q, Q, [p])));
  broke(12, [P(6, 2, -1), P(3, 3), P(1, 4)]);
  broke(13, [P(5, 2), P(2, 3), P(0, 4)]);
  broke(14, [P(4, 2), P(1, 3), P(6, 3, -1)]);
  hold(15, [P(3, 2), P(0, 3), P(3, 3)]);

  rh.events.sort((a, b) => a.pos - b.pos);
  lh.events.sort((a, b) => a.pos - b.pos);

  rh.dynamics = [
    { id: 'd0', pos: 0, text: 'p' },
    { id: 'd1', pos: 4 * B, text: 'mp' },
    { id: 'd2', pos: 12 * B, text: 'mf' },
    { id: 'd3', pos: 15 * B, text: 'pp' },
  ];
  const bar1 = rh.events.filter((e) => e.pos >= B && e.pos < 2 * B);
  rh.spanners = [
    { id: 's0', kind: 'slur', ...overNotes(bar1[0], bar1[bar1.length - 1]) },
    { id: 's1', kind: 'trill', from: 11 * B, to: 12 * B },
    { id: 's2', kind: 'hairpin', cresc: true, from: 9 * B, to: 11 * B },
    { id: 's3', kind: 'hairpin', cresc: false, from: 14 * B, to: 16 * B },
  ];
  lh.spanners = [{ id: 's4', kind: 'pedal', from: 0, to: 4 * B }];

  const project: Project = {
    format: 'solfa',
    version: 3,
    title: 'Aquarelle Waltz',
    subtitle: 'Solfa demo piece',
    composer: 'Solfa',
    players,
    flows: [flow],
    layouts: [scoreLayout(players)],
  };
  return { project, xml: toMusicXml(project, flow) };
}

describe('example piece', () => {
  it('generates examples/aquarelle-waltz.musicxml and imports back cleanly', () => {
    const { xml } = aquarelleWaltz();
    mkdirSync('examples', { recursive: true });
    writeFileSync('examples/aquarelle-waltz.musicxml', xml);
    const { project, notes } = buildProject(parseMusicXml(xml));
    expect(notes).toEqual([]);
    const f = project.flows[0];
    expect(f.bars).toBe(16);
    expect(f.meters[0]).toMatchObject({ num: 3, den: 4 });
    expect(f.keys[0].fifths).toBe(-1);
    expect(f.harmony?.length).toBe(16);
    expect(f.harmony?.[6].name).toBe('/B♭'); // bass-only continuation round-trips
    expect(f.marks?.map((m) => m.label)).toEqual(['A', 'B']);
    expect(f.repeats?.length).toBe(2);
    const keys = Object.keys(f.tracks);
    expect(f.tracks[keys[0]].spanners.map((s) => s.kind).sort()).toEqual(['hairpin', 'hairpin', 'slur', 'trill']);
    expect(f.tracks[keys[1]].spanners.map((s) => s.kind)).toEqual(['pedal']);
  });
});
