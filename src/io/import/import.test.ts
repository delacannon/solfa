// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { demoProject, harmonyExampleProject, twoPagePianoProject } from '../../model/factory';
import { barMap, flowLength, playOrder } from '../../model/time';
import { computePlan } from '../../engine/layout';
import { instrument } from '../../model/instruments';
import { midiOf } from '../../model/pitch';
import { TPQ, TPQ_V1, type Flow, type Project } from '../../model/types';

/** Expected ticks below are written in quarters of 96 and scaled to the real grid. */
const K = TPQ / TPQ_V1;
const u = (n: number) => n / K;
const T = (n: number) => n * K;
import { toMidi } from '../midi';
import { toMusicXml } from '../musicxml';
import { clefAt, staffShift, toConcert, toWritten, writtenFifths } from '../../model/transpose';
import { buildProject } from './build';
import { overNotes } from '../../model/spanners';
import { importBytes } from './index';
import { parseMscx } from './mscx';
import { parseMusicXml } from './musicxml';
import { tidy } from './perform';

/** Music content of a flow, independent of ids. */
function content(p: Project, f: Flow) {
  return p.players.map((pl) =>
    instrument(pl.instrumentId).staves.map((_, si) => {
      const t = f.tracks[`${pl.id}:${si}`];
      return {
        events: t.events.map((e) => [u(e.pos), u(e.dur), e.pitches.map((x) => `${x.step}/${x.alter}/${x.octave}`).sort(), e.artics ?? [], e.lyric ?? '']),
        dynamics: t.dynamics.map((d) => [u(d.pos), d.text]).sort(),
        spanners: t.spanners.map((s) => [s.kind, s.from, s.to, s.voice ?? 0, s.cresc ?? null, s.octaves ?? null, s.text ?? null]).sort(),
      };
    }),
  );
}

describe('MusicXML import', () => {
  it.each([
    ['demo', demoProject],
    ['two-page piano', twoPagePianoProject],
  ])('round-trips the %s project through export', (_, make) => {
    const src = make();
    const { project, notes } = buildProject(parseMusicXml(toMusicXml(src, src.flows[0])));
    const [a, b] = [src.flows[0], project.flows[0]];
    expect(notes).toEqual([]);
    expect(project.title).toBe(src.title);
    expect(project.composer).toBe(src.composer);
    expect(project.players.map((p) => [p.name, p.instrumentId])).toEqual(src.players.map((p) => [p.name, p.instrumentId]));
    expect([b.bars, b.meters, b.keys, b.tempos]).toEqual([a.bars, a.meters, a.keys, a.tempos]);
    expect(content(project, b)).toEqual(content(src, a));
  });

  const wrap = (body: string, attrs = '<divisions>2</divisions><time><beats>3</beats><beat-type>4</beat-type></time>') =>
    `<score-partwise><part-list><score-part id="P1"><part-name>Clarinet in B♭</part-name></score-part></part-list><part id="P1">
     <measure number="0" implicit="yes"><attributes>${attrs}</attributes>${body}</measure>
     <measure number="1"><note><rest measure="yes"/><duration>6</duration></note></measure></part></score-partwise>`;
  const note = (step: string, oct: number, dur: number, extra = '') =>
    `<note>${extra.includes('<chord/>') ? '<chord/>' : ''}<pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>${dur}</duration>${extra.replace('<chord/>', '')}</note>`;

  it('reads a short first measure as a pickup bar and scales divisions', () => {
    const { project } = buildProject(parseMusicXml(wrap(note('G', 4, 2))));
    const [ev] = Object.values(project.flows[0].tracks)[0].events;
    expect([ev.pos, ev.dur, project.flows[0].pickup!].map(u)).toEqual([0, 96, 96]);
    expect(project.flows[0].meters).toEqual([{ bar: 0, num: 3, den: 4 }]);
    expect(project.players[0].instrumentId).toBe('clarinet');
  });

  it('joins tied notes and builds chords', () => {
    const body =
      note('C', 4, 2, '<tie type="start"/>') + note('E', 4, 2, '<chord/><tie type="start"/>') +
      note('C', 4, 2, '<tie type="stop"/>') + note('E', 4, 2, '<chord/><tie type="stop"/>') + note('D', 4, 2);
    const { project } = buildProject(parseMusicXml(wrap(body)));
    const evs = Object.values(project.flows[0].tracks)[0].events;
    expect(evs.map((e) => [u(e.pos), u(e.dur), e.pitches.map(midiOf)])).toEqual([
      [0, 192, [60, 64]],
      [192, 96, [62]],
    ]);
  });

  it('converts transposing parts to concert pitch', () => {
    const attrs = '<divisions>1</divisions><key><fifths>2</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>';
    const { project } = buildProject(parseMusicXml(wrap(note('D', 4, 3), attrs)));
    const [ev] = Object.values(project.flows[0].tracks)[0].events;
    expect(ev.pitches).toEqual([{ step: 0, alter: 0, octave: 4 }]);
    expect(project.flows[0].keys).toEqual([{ bar: 0, fifths: 0 }]);
  });

  it('keeps voices apart', () => {
    const body = note('G', 4, 2, '<voice>1</voice>') + note('A', 4, 2, '<voice>1</voice>') + note('B', 4, 2, '<voice>1</voice>') +
      '<backup><duration>6</duration></backup>' + note('C', 4, 6, '<voice>2</voice>');
    const { project, notes } = buildProject(parseMusicXml(wrap(body)));
    const evs = Object.values(project.flows[0].tracks)[0].events;
    expect(evs.map((e) => [e.voice ?? 0, u(e.pos), u(e.dur), e.pitches.map(midiOf)])).toEqual([
      [0, 0, 96, [67]],
      [1, 0, 288, [60]],
      [0, 96, 96, [69]],
      [0, 192, 96, [71]],
    ]);
    expect(notes).toEqual([]);
  });

  it('reads triplets and grace notes', () => {
    const tm = '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
    const attrs = '<divisions>6</divisions><time><beats>2</beats><beat-type>4</beat-type></time>';
    const body =
      note('C', 5, 2, tm + '<notations><tuplet type="start"/></notations>') + note('D', 5, 2, tm) + note('E', 5, 2, tm + '<notations><tuplet type="stop"/></notations>') +
      '<note><grace slash="yes"/><pitch><step>A</step><octave>5</octave></pitch><type>eighth</type></note>' + note('G', 5, 6);
    const { project, notes } = buildProject(parseMusicXml(wrap(body, attrs).replace('<duration>6</duration></note></measure></part>', '<duration>12</duration></note></measure></part>')));
    const t = Object.values(project.flows[0].tracks)[0];
    expect(notes).toEqual([]);
    expect(t.tuplets?.map((x) => [u(x.pos), u(x.span), x.voice, x.actual, x.normal])).toEqual([[0, 96, 0, 3, 2]]);
    expect(t.events.map((e) => [u(e.pos), u(e.dur), e.pitches.map(midiOf), e.graces?.map((g) => g.map(midiOf))])).toEqual([
      [0, 32, [72], undefined],
      [32, 32, [74], undefined],
      [64, 32, [76], undefined],
      [96, 96, [79], [[81]]],
    ]);
  });

  it('round-trips voices, triplets and grace notes through export', () => {
    const src = demoProject();
    const f = src.flows[0];
    const t = f.tracks[`${src.players[0].id}:0`];
    t.events = [
      { id: 'a', pos: 0, dur: T(32), pitches: [{ step: 0, alter: 0, octave: 5 }] },
      { id: 'b', pos: T(32), dur: T(64), pitches: [{ step: 1, alter: 0, octave: 5 }] },
      { id: 'c', pos: T(96), dur: T(96), pitches: [{ step: 2, alter: 0, octave: 5 }], graces: [[{ step: 3, alter: 1, octave: 5 }]] },
      { id: 'd', pos: 0, dur: T(384), pitches: [{ step: 0, alter: 0, octave: 4 }], voice: 1 },
    ];
    t.tuplets = [{ id: 't', pos: 0, span: T(96), voice: 0, actual: 3, normal: 2 }];
    t.spanners = [];
    t.dynamics = [];
    const { project, notes } = buildProject(parseMusicXml(toMusicXml(src, f)));
    const back = project.flows[0].tracks[`${project.players[0].id}:0`];
    const shape = (x: typeof t) => x.events.map((e) => [e.voice ?? 0, u(e.pos), u(e.dur), e.pitches.map(midiOf), e.graces?.map((g) => g.map(midiOf))]).sort();
    expect(notes).toEqual([]);
    expect(shape(back)).toEqual(shape(t));
    expect(back.tuplets?.map((x) => [u(x.pos), u(x.span), x.voice])).toEqual([[0, 96, 0]]);
  });

  it('round-trips quintuplets, septuplets and nested tuplets exactly', () => {
    const src = demoProject();
    const f = src.flows[0];
    const t = f.tracks[`${src.players[0].id}:0`];
    const q = TPQ;
    const C = (i: number) => [{ step: i % 7, alter: 0, octave: 5 }];
    const unit = (2 * q) / 5;
    const trip = (2 * unit) / 3;
    t.events = [
      // bar 1: five sixteenths in a quarter, then seven eighths over a half (after a quarter)
      ...[0, 1, 2, 3, 4].map((i) => ({ id: `q${i}`, pos: (i * q) / 5, dur: q / 5, pitches: C(i) })),
      ...Array.from({ length: 7 }, (_, i) => ({ id: `s${i}`, pos: 2 * q + (i * 2 * q) / 7, dur: (2 * q) / 7, pitches: C(i) })),
      // bar 2: a quintuplet of eighths over a half whose first two eighths are a triplet
      ...[0, 1, 2].map((i) => ({ id: `t${i}`, pos: 4 * q + i * trip, dur: trip, pitches: C(i) })),
      ...[2, 3, 4].map((i) => ({ id: `u${i}`, pos: 4 * q + i * unit, dur: unit, pitches: C(i) })),
    ];
    t.tuplets = [
      { id: 'a', pos: 0, span: q, voice: 0, actual: 5, normal: 4 },
      { id: 'b', pos: 2 * q, span: 2 * q, voice: 0, actual: 7, normal: 4 },
      { id: 'c', pos: 4 * q, span: 2 * q, voice: 0, actual: 5, normal: 4 },
      { id: 'd', pos: 4 * q, span: 2 * unit, voice: 0, actual: 3, normal: 2 },
    ];
    t.spanners = [];
    t.dynamics = [];
    const xml = toMusicXml(src, f);
    expect(xml).toContain('<actual-notes>15</actual-notes><normal-notes>8</normal-notes>');
    const { project, notes } = buildProject(parseMusicXml(xml));
    const back = project.flows[0].tracks[`${project.players[0].id}:0`];
    expect(notes).toEqual([]);
    expect(back.events.map((e) => [e.pos, e.dur])).toEqual(t.events.map((e) => [e.pos, e.dur]));
    const shape = (x: typeof t) => (x.tuplets ?? []).map((r) => [r.pos, r.span, r.actual, r.normal]).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    expect(shape(back)).toEqual(shape(t));
  });

  it('round-trips hairpins, octave lines, pedal, trills, glissandos and lines', () => {
    const src = demoProject();
    const f = src.flows[0];
    const t = f.tracks[`${src.players[0].id}:0`];
    const q = TPQ;
    t.spanners = [
      { id: 'h', kind: 'hairpin', cresc: true, from: 0, to: 3 * q },
      { id: 'd', kind: 'hairpin', cresc: false, niente: true, from: 4 * q, to: 8 * q },
      { id: 'o', kind: 'ottava', octaves: 1, from: 8 * q, to: 12 * q },
      { id: 'b', kind: 'ottava', octaves: -2, from: 12 * q, to: 14 * q },
      { id: 'p', kind: 'pedal', from: 0, to: 6 * q },
      { id: 'l', kind: 'line', text: 'rit.', dashed: true, from: 16 * q, to: 20 * q },
      { id: 's', kind: 'slur', ...overNotes(t.events[0], t.events[2]) },
      { id: 'g', kind: 'gliss', ...overNotes(t.events[3], t.events[4]) },
      { id: 'tr', kind: 'trill', ...overNotes(t.events[5], t.events[5]) },
    ];
    const { project, notes } = buildProject(parseMusicXml(toMusicXml(src, f)));
    expect(notes).toEqual([]);
    const back = project.flows[0].tracks[`${project.players[0].id}:0`];
    const shape = (x: typeof t) => x.spanners.map(({ id: _, ...rest }) => rest).sort((a, b) => a.from - b.from || a.kind.localeCompare(b.kind));
    expect(shape(back)).toEqual(shape(t));
  });

  it('round-trips chord symbols through MusicXML harmony', () => {
    const src = demoProject();
    const f = src.flows[0];
    const q = TPQ;
    f.harmony = [
      { id: 'h1', pos: 0, roman: '', name: 'C' },
      { id: 'h2', pos: 2 * q, roman: '', name: 'Dm7' },
      { id: 'h3', pos: 4 * q, roman: '', name: 'G7/B' },
      { id: 'h4', pos: 6 * q, roman: '', name: 'F♯ø' },
      { id: 'h5', pos: 8 * q, roman: '', name: 'B♭maj7' },
    ];
    const { project } = buildProject(parseMusicXml(toMusicXml(src, f)));
    expect(project.flows[0].harmony?.map((h) => [h.pos, h.name])).toEqual(f.harmony.map((h) => [h.pos, h.name]));
  });

  it('round-trips playing techniques through MusicXML directions', () => {
    const src = demoProject();
    const f = src.flows[0];
    const t = f.tracks[`${src.players[0].id}:0`];
    t.techniques = [
      { id: 'q1', pos: 0, text: 'pizz.' },
      { id: 'q2', pos: 8 * TPQ, text: 'arco' },
    ];
    const { project } = buildProject(parseMusicXml(toMusicXml(src, f)));
    const back = project.flows[0].tracks[`${project.players[0].id}:0`];
    expect(back.techniques?.map((q) => [q.pos, q.text])).toEqual([
      [0, 'pizz.'],
      [8 * TPQ, 'arco'],
    ]);
  });

  it('round-trips figured bass through MusicXML', () => {
    const src = demoProject();
    const f = src.flows[0];
    const t = f.tracks[`${src.players[0].id}:0`];
    t.figures = [
      { id: 'f1', pos: 0, text: '6,4' },
      { id: 'f2', pos: 4 * TPQ, text: '♯6' },
      { id: 'f3', pos: 8 * TPQ, text: '7' },
    ];
    const { project } = buildProject(parseMusicXml(toMusicXml(src, f)));
    const back = project.flows[0].tracks[`${project.players[0].id}:0`];
    expect(back.figures?.map((q) => [q.pos, q.text])).toEqual([
      [0, '6,4'],
      [4 * TPQ, '♯6'],
      [8 * TPQ, '7'],
    ]);
  });

  it('round-trips ornaments and single-note tremolos through MusicXML', () => {
    const src = demoProject();
    const f = src.flows[0];
    const t = f.tracks[`${src.players[0].id}:0`];
    t.events[0].ornament = 'mordent';
    t.events[1].ornament = 'invMordent';
    t.events[2].ornament = 'turn';
    t.events[3].ornament = 'invTurn';
    t.events[4].ornament = 'trem2';
    const { project, notes } = buildProject(parseMusicXml(toMusicXml(src, f)));
    expect(notes).toEqual([]);
    const back = project.flows[0].tracks[`${project.players[0].id}:0`];
    expect(back.events.slice(0, 5).map((e) => e.ornament)).toEqual(['mordent', 'invMordent', 'turn', 'invTurn', 'trem2']);
  });

  it('rejects files that are not scores', async () => {
    await expect(importBytes('x.xml', new TextEncoder().encode('<html/>').buffer as ArrayBuffer)).rejects.toThrow(/Unsupported/);
  });
});

describe('MuseScore import', () => {
  const mscx = `<museScore version="4.20"><Score>
    <metaTag name="workTitle">Etude</metaTag><metaTag name="composer">Anon</metaTag>
    <Part><Staff id="1"/><Staff id="2"><defaultClef>F</defaultClef></Staff><trackName>Piano</trackName>
      <Instrument id="piano"><longName>Piano</longName><shortName>Pno.</shortName><clef staff="2">F</clef></Instrument></Part>
    <Staff id="1"><Measure><voice>
        <KeySig><concertKey>-1</concertKey></KeySig><TimeSig><sigN>3</sigN><sigD>4</sigD></TimeSig>
        <Tempo><tempo>1.1</tempo><text>Lento</text></Tempo><Dynamic><subtype>mp</subtype></Dynamic>
        <Chord><dots>1</dots><durationType>quarter</durationType><Note><Spanner type="Tie"><Tie/><next/></Spanner><pitch>70</pitch><tpc>12</tpc></Note></Chord>
        <Chord><durationType>eighth</durationType><Note><Spanner type="Tie"><prev/></Spanner><pitch>70</pitch><tpc>12</tpc></Note></Chord>
        <Rest><durationType>quarter</durationType></Rest>
      </voice></Measure>
      <Measure><voice><Rest><durationType>measure</durationType><duration>3/4</duration></Rest></voice></Measure></Staff>
    <Staff id="2"><Measure><voice>
        <Chord><durationType>half</durationType><Note><pitch>41</pitch><tpc>13</tpc></Note><Note><pitch>48</pitch><tpc>14</tpc></Note></Chord>
        <Chord><durationType>quarter</durationType><Articulation><subtype>articStaccatoAbove</subtype></Articulation><Note><pitch>54</pitch><tpc>20</tpc></Note></Chord>
      </voice></Measure>
      <Measure><voice><location><fractions>1/2</fractions></location><Chord><durationType>quarter</durationType><Note><pitch>41</pitch><tpc>13</tpc></Note></Chord></voice></Measure></Staff>
  </Score></museScore>`;

  it('reads notes, ties, keys, tempo and dynamics', () => {
    const { project, notes } = buildProject(parseMscx(mscx));
    const f = project.flows[0];
    const [pl] = project.players;
    expect(notes).toEqual([]);
    expect([project.title, project.composer, pl.name, pl.instrumentId]).toEqual(['Etude', 'Anon', 'Piano', 'piano']);
    expect([f.bars, f.meters, f.keys, f.tempos]).toEqual([2, [{ bar: 0, num: 3, den: 4 }], [{ bar: 0, fifths: -1 }], [{ bar: 0, bpm: 66, text: 'Lento' }]]);
    const rh = f.tracks[`${pl.id}:0`];
    const lh = f.tracks[`${pl.id}:1`];
    expect(rh.events.map((e) => [u(e.pos), u(e.dur), e.pitches])).toEqual([[0, 192, [{ step: 6, alter: -1, octave: 4 }]]]);
    expect(rh.dynamics.map((d) => [u(d.pos), d.text])).toEqual([[0, 'mp']]);
    expect(lh.events.map((e) => [u(e.pos), u(e.dur), e.pitches.map(midiOf), e.artics])).toEqual([
      [0, 192, [41, 48], undefined],
      [192, 96, [54], ['staccato']],
      [480, 96, [41], undefined],
    ]);
    expect(lh.events[1].pitches[0]).toEqual({ step: 3, alter: 1, octave: 3 });
  });
});

describe('endings, marks and multi-bar rests', () => {
  it('plays a first ending once and runs into the second', () => {
    const f = demoProject().flows[0];
    const q = TPQ;
    f.repeats = [{ bar: 0, start: true }, { bar: 3, end: true }];
    f.endings = [
      { id: 'v1', from: 2, to: 4, pass: 1 },
      { id: 'v2', from: 4, to: 5, pass: 2 },
    ];
    const bars = barMap(f);
    // bars: 0 1 [2 3] :| back, 0 1, skip 2-3, land on 4...
    expect(playOrder(f, bars)).toEqual([
      { from: 0, to: 16 * q },
      { from: 0, to: 8 * q },
      { from: 16 * q, to: flowLength(bars) },
    ]);
  });

  it('plays D.S. al Coda: cut at the jump, back to the segno, To Coda, then the coda', () => {
    const f = demoProject().flows[0];
    const q = TPQ;
    f.jumps = [
      { id: 's', bar: 1, kind: 'segno' },
      { id: 't', bar: 3, kind: 'toCoda' },
      { id: 'j', bar: 5, kind: 'dsCoda' },
      { id: 'c', bar: 6, kind: 'coda' },
    ];
    const bars = barMap(f);
    expect(playOrder(f, bars)).toEqual([
      { from: 0, to: 24 * q },
      { from: 4 * q, to: 16 * q },
      { from: 24 * q, to: flowLength(bars) },
    ]);
  });

  it('plays D.C. al Fine', () => {
    const f = demoProject().flows[0];
    const q = TPQ;
    f.jumps = [
      { id: 'f', bar: 2, kind: 'fine' },
      { id: 'j', bar: 5, kind: 'dcFine' },
    ];
    expect(playOrder(f, barMap(f))).toEqual([
      { from: 0, to: 24 * q },
      { from: 0, to: 12 * q },
    ]);
  });

  it('round-trips jumps through MusicXML', () => {
    const src = demoProject();
    const f = src.flows[0];
    f.jumps = [
      { id: 's', bar: 1, kind: 'segno' },
      { id: 't', bar: 3, kind: 'toCoda' },
      { id: 'j', bar: 5, kind: 'dsCoda' },
      { id: 'c', bar: 6, kind: 'coda' },
      { id: 'e', bar: 7, kind: 'fine' },
    ];
    const { project } = buildProject(parseMusicXml(toMusicXml(src, f)));
    expect(project.flows[0].jumps?.map((j) => [j.bar, j.kind])).toEqual(f.jumps.map((j) => [j.bar, j.kind]));
  });

  it('round-trips endings and rehearsal marks through MusicXML', () => {
    const src = demoProject();
    const f = src.flows[0];
    f.repeats = [{ bar: 0, start: true }, { bar: 3, end: true }];
    f.endings = [
      { id: 'a', from: 2, to: 4, pass: 1 },
      { id: 'b', from: 4, to: 6, pass: 2 },
    ];
    f.marks = [
      { id: 'm1', bar: 0, label: 'A' },
      { id: 'm2', bar: 4, label: 'B' },
    ];
    const { project } = buildProject(parseMusicXml(toMusicXml(src, f)));
    const g = project.flows[0];
    expect(g.endings?.map((e) => [e.from, e.to, e.pass])).toEqual([[2, 4, 1], [4, 6, 2]]);
    expect(g.marks?.map((m) => [m.bar, m.label])).toEqual([[0, 'A'], [4, 'B']]);
  });

  it('collapses silent bars of a part into one multi-bar rest', () => {
    const p = demoProject();
    const f = p.flows[0];
    const fl = `${p.players[0].id}:0`;
    // flute silent after bar 2: clear events from bar 3 on
    const q = TPQ;
    f.tracks[fl].events = f.tracks[fl].events.filter((e) => e.pos < 8 * q);
    f.tracks[fl].spanners = [];
    f.tracks[fl].dynamics = f.tracks[fl].dynamics.filter((d) => d.pos < 8 * q);
    const part = p.layouts.find((l) => l.kind === 'part' && l.playerIds[0] === p.players[0].id)!;
    const plan = computePlan(p, part);
    const bars = plan.pages.flatMap((pg) => pg.systems.flatMap((sy) => sy.bars));
    const multi = bars.find((b) => b.multi);
    expect(multi?.multi).toBe(6);
    expect(bars.length).toBe(3);
    // the full score keeps every bar
    const score = computePlan(p, p.layouts[0]);
    expect(score.pages.flatMap((pg) => pg.systems.flatMap((sy) => sy.bars)).every((b) => !b.multi)).toBe(true);
  });
});

describe('insert mode', () => {
  it('opens a gap in one voice only, growing the flow when needed', async () => {
    const { useStore, cmd } = await import('../../store');
    cmd.newProject('demo');
    const s0 = useStore.getState();
    const f = s0.project.flows[0];
    const key = Object.keys(f.tracks)[0];
    const before = f.tracks[key].events.map((e) => [e.id, e.pos]);
    const q = TPQ;
    useStore.setState({ caret: { flowId: f.id, staffKey: key, pos: 0 }, mode: 'write', voice: 0, dur: q, dotted: false, insert: true });
    cmd.inputPitch(0);
    const t = useStore.getState().project.flows[0].tracks[key];
    const moved = new Map(t.events.map((e) => [e.id, e.pos]));
    for (const [id, pos] of before) expect(moved.get(id as string)).toBe((pos as number) + q);
    expect(t.events.find((e) => e.pos === 0)?.dur).toBe(q);
  });
});

describe('re-pitch mode', () => {
  it('replaces pitches one note at a time, keeping every duration', async () => {
    const { useStore, cmd } = await import('../../store');
    cmd.newProject('demo');
    const s0 = useStore.getState();
    const f = s0.project.flows[0];
    const key = Object.keys(f.tracks)[0];
    const firstTwo = f.tracks[key].events.filter((e) => (e.voice ?? 0) === 0).slice(0, 2);
    const shape = firstTwo.map((e) => [e.id, e.pos, e.dur]);
    useStore.setState({ caret: { flowId: f.id, staffKey: key, pos: firstTwo[0].pos }, mode: 'write', voice: 0, dur: TPQ, dotted: false, repitch: true });
    cmd.inputPitch(0); // C
    cmd.inputPitch(4); // G
    const t = useStore.getState().project.flows[0].tracks[key];
    const after = shape.map(([id]) => t.events.find((e) => e.id === id)!);
    expect(after.map((e) => [e.id, e.pos, e.dur])).toEqual(shape);
    expect(after[0].pitches.map((p) => p.step)).toEqual([0]);
    expect(after[1].pitches.map((p) => p.step)).toEqual([4]);
    expect(t.events.length).toBe(f.tracks[key].events.length);
  });
});

describe('percussion kits', () => {
  it('snaps stored pitches to kit items and round-trips positions through MusicXML', async () => {
    const { instrument, kitItemOf, kitPitch } = await import('../../model/instruments');
    const kit = instrument('drumset');
    expect(kitItemOf(kit, kitPitch(4))?.name).toBe('Snare');
    expect(kitItemOf(kit, kitPitch(8))?.name).toBe('Hi-Hat');
    const src = demoProject();
    src.players[0].instrumentId = 'drumset';
    const f = src.flows[0];
    const t = f.tracks[`${src.players[0].id}:0`];
    t.events = [
      { id: 'k1', pos: 0, dur: TPQ, pitches: [kitPitch(1)] },
      { id: 'k2', pos: TPQ, dur: TPQ, pitches: [kitPitch(4)] },
      { id: 'k3', pos: 2 * TPQ, dur: TPQ, pitches: [kitPitch(8)] },
    ];
    t.spanners = [];
    const { project } = buildProject(parseMusicXml(toMusicXml(src, f)));
    const back = project.flows[0].tracks[`${project.players[0].id}:0`];
    const lines = back.events.slice(0, 3).map((e) => e.pitches[0].octave * 7 + e.pitches[0].step - 30);
    expect(lines).toEqual([1, 4, 8]);
  });
});

describe('ossia', () => {
  it('copies the selection into an ossia over those bars; removable at the bar', async () => {
    const { useStore, cmd } = await import('../../store');
    cmd.newProject('demo');
    const s0 = useStore.getState();
    const f = s0.project.flows[0];
    const key = Object.keys(f.tracks)[0];
    const evs = f.tracks[key].events.filter((e) => (e.voice ?? 0) === 0 && e.pos < 8 * TPQ);
    useStore.setState({ sel: evs.map((e) => e.id), mode: 'write' });
    cmd.createOssia();
    let t = useStore.getState().project.flows[0].tracks[key];
    expect(t.ossia).toHaveLength(1);
    expect(t.ossia![0].fromBar).toBe(0);
    expect(t.ossia![0].events).toHaveLength(evs.length);
    expect(t.ossia![0].events.every((e) => !evs.some((x) => x.id === e.id))).toBe(true);
    useStore.setState({ sel: [], spot: { flowId: f.id, staffKey: key, pos: 0 } });
    cmd.removeOssia();
    t = useStore.getState().project.flows[0].tracks[key];
    expect(t.ossia).toBeUndefined();
  });
});

describe('cues', () => {
  it('covers the bar at the spot and empty text removes it', async () => {
    const { useStore, cmd } = await import('../../store');
    cmd.newProject('demo');
    const s0 = useStore.getState();
    const f = s0.project.flows[0];
    const fluteKey = Object.keys(f.tracks)[0];
    const piano = s0.project.players[1];
    useStore.setState({ spot: { flowId: f.id, staffKey: fluteKey, pos: 5 * TPQ }, sel: [] });
    expect(cmd.setCue(piano.name)).toBe(true);
    let t = useStore.getState().project.flows[0].tracks[fluteKey];
    expect(t.cues).toHaveLength(1);
    expect(t.cues![0]).toMatchObject({ pos: 4 * TPQ, dur: 4 * TPQ, from: { playerId: piano.id, staff: 0 } });
    expect(cmd.setCue('')).toBe(true);
    t = useStore.getState().project.flows[0].tracks[fluteKey];
    expect(t.cues).toBeUndefined();
  });
});

describe('MuseScore lines', () => {
  it('reads hairpins and octave lines', () => {
    const xml = `<museScore version="4.20"><Score>
      <Part><Staff id="1"/><trackName>Flute</trackName><Instrument id="flute"><longName>Flute</longName></Instrument></Part>
      <Staff id="1"><Measure><voice>
        <TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>
        <Spanner type="HairPin"><HairPin><subtype>0</subtype></HairPin><next><location><fractions>1/2</fractions></location></next></Spanner>
        <Spanner type="Ottava"><Ottava><subtype>8va</subtype></Ottava><next><location><measures>1</measures></location></next></Spanner>
        <Chord><durationType>quarter</durationType><Note><pitch>72</pitch><tpc>14</tpc></Note></Chord>
        <Chord><durationType>quarter</durationType><Note><pitch>74</pitch><tpc>16</tpc></Note></Chord>
        <Spanner type="HairPin"><prev><location><fractions>-1/2</fractions></location></prev></Spanner>
        <Rest><durationType>half</durationType></Rest>
        <Spanner type="Ottava"><prev><location><measures>-1</measures></location></prev></Spanner>
      </voice></Measure></Staff>
    </Score></museScore>`;
    const { project } = buildProject(parseMscx(xml));
    const t = Object.values(project.flows[0].tracks)[0];
    expect(t.spanners.map((s) => [s.kind, u(s.from), u(s.to), s.cresc ?? null, s.octaves ?? null])).toEqual([
      ['hairpin', 0, 192, true, null],
      ['ottava', 0, 384, null, 1],
    ]);
  });
});

describe('MIDI import', () => {
  it('round-trips exported notes, meter and tempo', async () => {
    const src = twoPagePianoProject();
    const bytes = toMidi(src, src.flows[0]);
    const { project } = await importBytes('still.mid', bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const [a, b] = [src.flows[0], project.flows[0]];
    const flat = (f: Flow) => Object.values(f.tracks).map((t) => t.events.map((e) => [u(e.pos), u(e.dur), e.pitches.map(midiOf).sort()]));
    expect(project.players.map((p) => p.instrumentId)).toEqual(['piano']);
    expect([b.bars, b.meters, b.tempos.map((t) => [t.bar, t.bpm])]).toEqual([a.bars, a.meters, a.tempos.map((t) => [t.bar, t.bpm])]);
    expect(flat(b).filter((t) => t.length)).toEqual(flat(a).filter((t) => t.length));
  });

  it('turns loose playing into clean values', () => {
    // a rolled C major chord a hair early, then two slightly detached quarter notes
    const played = [
      { midi: 60, start: -4, end: 90 }, { midi: 64, start: 2, end: 88 }, { midi: 67, start: 7, end: 91 },
      { midi: 72, start: 99, end: 170 }, { midi: 74, start: 190, end: 290 },
    ];
    expect(tidy(played, 24)).toEqual([
      { pos: 0, dur: 96, midis: [60, 64, 67] },
      { pos: 96, dur: 96, midis: [72] },
      { pos: 192, dur: 96, midis: [74] },
    ]);
  });
});

describe('transposition and clefs', () => {
  const bflat = { chromatic: -2, diatonic: -1 };
  const C4 = { step: 0, alter: 0, octave: 4 };

  it('writes a B♭ instrument a tone higher, in a key two sharps up', () => {
    expect(toWritten(C4, bflat, 0)).toEqual({ step: 1, alter: 0, octave: 4 });
    expect(toWritten({ step: 6, alter: -1, octave: 3 }, bflat, -2)).toEqual({ step: 0, alter: 0, octave: 4 });
    expect(writtenFifths(0, bflat)).toBe(2);
    expect(writtenFifths(-2, bflat)).toBe(0);
    expect(toConcert(toWritten({ step: 3, alter: 1, octave: 5 }, bflat, 3), bflat, 3)).toEqual({ step: 3, alter: 1, octave: 5 });
  });

  it('wraps an extreme key enharmonically and keeps the sound', () => {
    // concert B major on a B♭ instrument: C♯ major is read as D♭ major
    expect(writtenFifths(6, bflat)).toBe(-4);
    const w = toWritten({ step: 3, alter: 1, octave: 4 }, bflat, 6);
    expect(midiOf(w)).toBe(68);
    expect(w.alter).toBe(-1);
  });

  it('applies octave transposition in concert scores only for octave instruments', () => {
    expect(staffShift(instrument('contrabass'), 'bass', false)).toEqual({ chromatic: -12, diatonic: -7 });
    expect(staffShift(instrument('clarinet'), 'treble', false)).toBeNull();
    expect(staffShift(instrument('clarinet'), 'treble', true)).toEqual(bflat);
    expect(staffShift(instrument('tenor'), 'treble8vb', false)).toEqual({ chromatic: -12, diatonic: -7 });
  });

  it('round-trips clef changes and octave clefs through MusicXML', () => {
    const src = demoProject();
    const f = src.flows[0];
    f.tracks[`${src.players[0].id}:0`].clefs = [{ bar: 2, clef: 'alto' }, { bar: 5, clef: 'treble8vb' }];
    const { project } = buildProject(parseMusicXml(toMusicXml(src, f)));
    expect(project.flows[0].tracks[`${project.players[0].id}:0`].clefs).toEqual([{ bar: 2, clef: 'alto' }, { bar: 5, clef: 'treble8vb' }]);
    expect(clefAt(project.flows[0].tracks[`${project.players[0].id}:0`], 3, 'treble')).toBe('alto');
  });
});

describe('pickup bars and repeats', () => {
  it('round-trips a pickup and repeat barlines through MusicXML', () => {
    const src = harmonyExampleProject();
    const f = src.flows[0];
    const { project } = buildProject(parseMusicXml(toMusicXml(src, f)));
    const g = project.flows[0];
    expect([g.pickup, g.bars, g.repeats]).toEqual([f.pickup, f.bars, f.repeats]);
    expect(Object.values(g.tracks).map((t) => t.events.map((e) => [u(e.pos), u(e.dur)]))).toEqual(Object.values(f.tracks).map((t) => t.events.map((e) => [u(e.pos), u(e.dur)])));
  });

  it('numbers bars after the pickup and plays repeats twice', () => {
    const f = harmonyExampleProject().flows[0];
    const bars = barMap(f);
    expect(bars.slice(0, 3).map((b) => [b.number, u(b.start), u(b.len), u(b.lead)])).toEqual([
      [0, 0, 144, 240],
      [1, 144, 384, 0],
      [2, 528, 384, 0],
    ]);
    const end = flowLength(bars);
    expect(playOrder(f, bars)).toEqual([
      { from: 0, to: end },
      { from: T(144), to: end },
    ]);
  });
});
