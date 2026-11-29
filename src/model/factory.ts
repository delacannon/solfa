import { accompany, type Pattern } from './accompany';
import { itemLabel, parseProgression, voice } from './harmony';
import { instrument } from './instruments';
import {
  TPQ,
  WHOLE,
  staffKey,
  type Flow,
  type Layout,
  type LayoutOptions,
  type NoteEvent,
  type Pitch,
  type Player,
  type Project,
  type Spanner,
  type Track,
} from './types';
import { overNotes } from './spanners';

let counter = 0;
export const uid = (prefix: string) =>
  `${prefix}${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 6)}${(counter++).toString(36)}`;

export const defaultOpts = (part = false): LayoutOptions => ({
  page: 'A4',
  landscape: false,
  staffSize: part ? 7 : 6.2,
  margin: 15,
  staffGap: 6.5,
  systemGap: 9,
  spacing: 1,
  barsPerSystem: 0,
  barNumbers: true,
  ...(part ? { transposed: true } : {}),
});

export const emptyTrack = (): Track => ({ events: [], dynamics: [], spanners: [] });

const slur = (evs: NoteEvent[], a: number, b: number): Spanner => ({ id: uid('s'), kind: 'slur', ...overNotes(evs[a], evs[b]) });

export function newPlayer(instrumentId: string, existing: Player[]): Player {
  const ins = instrument(instrumentId);
  const same = existing.filter((p) => p.instrumentId === instrumentId).length;
  return {
    id: uid('p'),
    name: same ? `${ins.name} ${same + 1}` : ins.name,
    abbr: same ? `${ins.abbr} ${same + 1}` : ins.abbr,
    instrumentId,
    volume: 0.8,
    mute: false,
    solo: false,
  };
}

export function newFlow(title: string, players: Player[], bars = 8): Flow {
  const tracks: Record<string, Track> = {};
  for (const p of players) instrument(p.instrumentId).staves.forEach((_, i) => (tracks[staffKey(p.id, i)] = emptyTrack()));
  return {
    id: uid('f'),
    title,
    bars,
    meters: [{ bar: 0, num: 4, den: 4 }],
    keys: [{ bar: 0, fifths: 0 }],
    tempos: [{ bar: 0, bpm: 96 }],
    tracks,
    breaks: [],
  };
}

export const scoreLayout = (players: Player[]): Layout => ({
  id: uid('l'),
  name: 'Full score',
  kind: 'score',
  playerIds: players.map((p) => p.id),
  opts: defaultOpts(),
});

export const partLayout = (p: Player): Layout => ({
  id: uid('l'),
  name: p.name,
  kind: 'part',
  playerIds: [p.id],
  opts: defaultOpts(true),
});

export function blankProject(): Project {
  const players = [newPlayer('piano', [])];
  return {
    format: 'solfa',
    version: 3,
    title: 'Untitled',
    subtitle: '',
    composer: '',
    players,
    flows: [newFlow('', players, 16)],
    layouts: [scoreLayout(players), ...players.map(partLayout)],
  };
}

const DUR: Record<string, number> = { w: TPQ * 4, h: TPQ * 2, q: TPQ, '8': TPQ / 2, '16': TPQ / 4, '32': TPQ / 8, t8: TPQ / 3 };
const STEPS = 'CDEFGAB';

function parsePitch(s: string): Pitch {
  const m = /^([A-G])(#|b)?(\d)$/.exec(s)!;
  return { step: STEPS.indexOf(m[1]), alter: m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0, octave: +m[3] };
}

/**
 * Tiny text notation for seeding: `D5:q B3+D4:h. r:8`.
 * `~` ties values into one note (`E5:16~8`), `!` makes it staccato (`C5:8!`), `t8` is a triplet eighth.
 */
function seq(src: string): NoteEvent[] {
  const out: NoteEvent[] = [];
  let pos = 0;
  for (const tok of src.trim().split(/\s+/)) {
    if (tok === '|') continue;
    const [what, spec] = tok.split(':');
    const staccato = spec.endsWith('!');
    const dur = (staccato ? spec.slice(0, -1) : spec)
      .split('~')
      .reduce((sum, d) => sum + (d.endsWith('.') ? DUR[d.slice(0, -1)] * 1.5 : DUR[d]), 0);
    if (what !== 'r') out.push({ id: uid('e'), pos, dur, pitches: what.split('+').map(parsePitch), ...(staccato ? { artics: ['staccato' as const] } : {}) });
    pos += dur;
  }
  return out;
}

/** An original eight-bar sketch so a first-time user lands on real music. */
export function demoProject(): Project {
  const flute = newPlayer('flute', []);
  const piano = newPlayer('piano', []);
  const players = [flute, piano];
  const flow = newFlow('Aubade', players, 8);
  flow.keys = [{ bar: 0, fifths: 1 }];
  flow.tempos = [{ bar: 0, bpm: 84, text: 'Andante' }];

  const fl = flow.tracks[staffKey(flute.id, 0)];
  fl.events = seq(`
    D5:q G5:q B5:q. A5:8 | G5:h E5:q F#5:q | G5:8 A5:8 B5:q C6:q B5:8 A5:8 | A5:h. r:q |
    B5:q D6:q C6:q. B5:8 | A5:q F#5:q D5:h | E5:8 F#5:8 G5:8 A5:8 B5:q A5:q | G5:w`);
  fl.events[0].lyric = undefined;
  fl.dynamics = [
    { id: uid('d'), pos: 0, text: 'mp' },
    { id: uid('d'), pos: 4 * WHOLE, text: 'mf' },
  ];
  fl.spanners = [slur(fl.events, 6, 11), slur(fl.events, 20, 25)];
  fl.events[fl.events.length - 1].artics = ['fermata'];

  const rh = flow.tracks[staffKey(piano.id, 0)];
  rh.events = seq(`
    B3+D4+G4:h B3+D4+G4:h | B3+E4+G4:h B3+E4+G4:h | C4+E4+G4:h C4+E4+G4:h | A3+D4+F#4:h. r:q |
    B3+D4+G4:h D4+G4+B4:h | A3+D4+F#4:h A3+D4+F#4:h | C4+E4+G4:h A3+D4+F#4:h | B3+D4+G4:w`);
  rh.dynamics = [{ id: uid('d'), pos: 0, text: 'p' }];
  const lh = flow.tracks[staffKey(piano.id, 1)];
  lh.events = seq(`
    G2:q D3:q G3:h | E2:q B2:q E3:h | C3:q G3:q E3:h | D3:q A3:q D3:h |
    G2:q D3:q B3:h | D3:q A3:q F#3:h | C3:h D3:h | G2:w`);

  return {
    format: 'solfa',
    version: 3,
    title: 'Morning Sketch',
    subtitle: 'for flute and piano',
    composer: 'Solfa demo',
    players,
    flows: [flow],
    layouts: [scoreLayout(players), ...players.map(partLayout)],
  };
}

/**
 * Template: sparse, slow solo piano — open left-hand arpeggios, a melody that enters off the beat,
 * lots of air. Original material in a contemplative minimalist idiom, meant to be written over.
 */
export function quietPianoProject(): Project {
  const piano = newPlayer('piano', []);
  const players = [piano];
  const flow = newFlow('', players, 16);
  flow.tempos = [{ bar: 0, bpm: 60, text: 'Lento, with space' }];

  const rh = flow.tracks[staffKey(piano.id, 0)];
  rh.events = seq(`
    r:q E5:q A4:h | r:q D5:q B4:h | r:8 E5:8 F5:q E5:h | C5:h. r:q |
    r:q E5:q A5:h | G5:q. E5:8 D5:h | r:q C5:q F5:q E5:q | E5:w`);
  rh.dynamics = [
    { id: uid('d'), pos: TPQ, text: 'pp' },
    { id: uid('d'), pos: 4 * WHOLE + TPQ, text: 'mp' },
  ];
  rh.spanners = [slur(rh.events, 4, 7), slur(rh.events, 10, 12)];
  rh.events[rh.events.length - 1].artics = ['fermata'];

  const lh = flow.tracks[staffKey(piano.id, 1)];
  lh.events = seq(`
    F2:q C3:q G3:h | E2:q B2:q G3:h | D2:q A2:q E3:h | A2:q E3:q B3:h |
    F2:q C3:q A3:h | E2:q C3:q G3:h | D2:q A2:q F3:h | E2:h B2:h`);
  lh.dynamics = [{ id: uid('d'), pos: 0, text: 'pp' }];

  return {
    format: 'solfa',
    version: 3,
    title: 'Untitled Nocturne',
    subtitle: 'for piano',
    composer: '',
    players,
    flows: [flow],
    layouts: [{ ...scoreLayout(players), opts: { ...defaultOpts(), staffSize: 7, systemGap: 11 } }, ...players.map(partLayout)],
  };
}

/**
 * Template: a complete two-page piano piece (40 bars, A–A′–B–A″–coda) in a slow, spacious,
 * film-like minimalist idiom. Original composition — a model to study, edit or replace.
 */
export function twoPagePianoProject(): Project {
  const piano = newPlayer('piano', []);
  const players = [piano];
  const flow = newFlow('', players, 40);
  flow.keys = [{ bar: 0, fifths: -1 }];
  flow.tempos = [
    { bar: 0, bpm: 66, text: 'Calmly' },
    { bar: 37, bpm: 52, text: 'rit.' },
  ];

  const CH: Record<string, string[]> = {
    Bb9: ['Bb2', 'F3', 'A3', 'C4'],
    C6: ['C3', 'G3', 'A3', 'E4'],
    Am7: ['A2', 'E3', 'G3', 'C4'],
    Dm9: ['D3', 'A3', 'C4', 'E4'],
    Gm9: ['G2', 'D3', 'F3', 'A3'],
    C7s: ['C3', 'G3', 'Bb3', 'F4'],
    F7: ['F2', 'C3', 'E3', 'A3'],
    As: ['A2', 'E3', 'A3', 'D4'],
    Gm7: ['G2', 'D3', 'F3', 'Bb3'],
    Bb7: ['Bb2', 'F3', 'A3', 'D4'],
    C: ['C3', 'G3', 'C4', 'E4'],
  };
  const sparse = (c: string) => `${CH[c][0]}:8 ${CH[c][1]}:8 ${CH[c][2]}:q ${CH[c][3]}:h`;
  const flowing = (c: string) => {
    const [a, b, d, e] = CH[c];
    return `${a}:8 ${b}:8 ${d}:8 ${e}:8 ${d}:8 ${b}:8 ${d}:q`;
  };
  const A = ['Bb9', 'C6', 'Am7', 'Dm9', 'Gm9', 'C7s', 'F7', 'As'];
  const B = ['Gm7', 'Am7', 'Bb7', 'C', 'Gm7', 'Am7', 'Bb7', 'As'];
  const lh = flow.tracks[staffKey(piano.id, 1)];
  lh.events = seq(
    [
      ...A.map(sparse),
      ...A.map(flowing),
      ...B.map(flowing),
      ...[...A.slice(0, 7), 'Dm9'].map(sparse),
      ...['Bb9', 'C6', 'Dm9', 'Dm9', 'Bb9', 'C6', 'Dm9'].map(sparse),
      'D2+A2:w',
    ].join(' '),
  );

  const rh = flow.tracks[staffKey(piano.id, 0)];
  rh.events = seq(`
    r:q A4:q D5:h | r:q G4:q E5:h | r:8 E5:8 D5:q C5:h | A4:h. r:q |
    r:q Bb4:q D5:h | r:q C5:q F5:q E5:q | E5:h C5:h | D5:h C#5:h |
    r:q A4:q D5:q. F5:8 | E5:h r:8 G5:8 E5:q | r:8 E5:8 D5:q C5:q A4:q | A4:h. r:q |
    r:q Bb4:q D5:q. G5:8 | F5:q E5:q C5:h | r:q A4:q C5:q E5:q | E5:w |
    Bb4+D5:q. C5:8 Bb4:h | C5+E5:q. D5:8 C5:h | D5+F5:q. E5:8 D5:q A5:q | G5:h. E5:q |
    Bb4+D5:q. C5:8 Bb4:q D5:q | C5+E5:q. D5:8 C5:q E5:q | F5:q A5:q G5:q. F5:8 | E5:h. r:q |
    r:q A5:q D6:h | r:q G5:q E6:h | r:8 E6:8 D6:q C6:h | A5:h. r:q |
    r:q Bb4:q D5:h | r:q C5:q F5:q E5:q | E5:h C5:h | D5:w |
    r:q A4:q D5:h | r:h E5:h | r:q A4:q D5:h | r:h F5:h |
    r:q A4:q D5:h | r:h E5:h | D5+F5+A5:w | D4+A4+D5:w`);
  const bar = (n: number, off = 0) => (n - 1) * WHOLE + off;
  rh.dynamics = [
    { id: uid('d'), pos: bar(1, TPQ), text: 'pp' },
    { id: uid('d'), pos: bar(9, TPQ), text: 'mp' },
    { id: uid('d'), pos: bar(17), text: 'mf' },
    { id: uid('d'), pos: bar(25, TPQ), text: 'p' },
    { id: uid('d'), pos: bar(33, TPQ), text: 'pp' },
  ];
  rh.events[rh.events.length - 1].artics = ['fermata'];
  lh.events[lh.events.length - 1].artics = ['fermata'];

  return {
    format: 'solfa',
    version: 3,
    title: 'Still Water, Slow Light',
    subtitle: 'for piano',
    composer: '',
    players,
    flows: [flow],
    layouts: [{ ...scoreLayout(players), opts: { ...defaultOpts(), staffSize: 7, systemGap: 10, barsPerSystem: 4 } }, ...players.map(partLayout)],
  };
}

/**
 * An eight-bar piano example of the secondary ii–V progression (I · [ii/vi V/vi] vi · [ii/IV V/IV] IV ·
 * I · ii V/V · V) with a pickup and a repeat: the chords and their analysis laid out bar by bar.
 *
 * NOTE: the right-hand melody is transcribed, at the project owner's request, from a sheet they
 * supplied — it is not an original of this project. Replace it before publishing the app.
 */
export function harmonyExampleProject(): Project {
  const piano = newPlayer('piano', []);
  const players = [piano];
  const PICKUP = TPQ * 1.5;
  const flow = newFlow('', players, 9);
  flow.tempos = [{ bar: 0, bpm: 80 }];
  flow.pickup = PICKUP;
  flow.repeats = [
    { bar: 1, start: true },
    { bar: 8, end: true },
  ];
  flow.breaks = [4, 8];

  const rh = flow.tracks[staffKey(piano.id, 0)];
  rh.events = seq(`
    G4:8 C5:8 G5:8 |
    G5:q G5:8. G5:16~8 F5:8 E5:8 D5:8 |
    D5:8 E5:8 F5:8 E5:8~8 E5:8 D5:8 C5:8 |
    D5:8! A4:16 C5:16~q r:8 G4:8 C5:8 G5:8 |
    A5:8 G5:16 G5:16 r:8 C5:8 E5:8 G5:8 Eb5:16 D5:16 C5:8 |
    D5:8 A4:q C5:8~q G4:16 A4:16 C5:8 |
    D5:8 C5:8 G5:8 E5:8~8 E5:8 D5:8 C5:8 |
    D5:8 A4:16 C5:16 r:q D5:8 A4:16 C5:16 r:8 C5:8 |
    E5:8 D5:16 C5:16~16 E5:8 D5:16~8. r:16 G4:t8 C5:t8 G5:t8`);
  // the last beat is the pickup again, as a triplet, so the repeat lands on the downbeat
  const lead = rh.events[rh.events.length - 3];
  rh.tuplets = [{ id: uid('t'), pos: lead.pos, span: TPQ, voice: 0, actual: 3, normal: 2 }];

  const lh = flow.tracks[staffKey(piano.id, 1)];
  lh.events = seq(`
    r:8 r:q |
    C3+E3+G3:w | B2+D3+F3:h E3+G#3+B3:h | A2+C3+E3:w | G2+Bb2+D3:h C3+E3+G3:h |
    F2+A2+C3:w | G2+C3+E3:w | D3+F3+A3:h F#3+A3+D4:h | G3+C4+D4:h G3+B3+D4:h`);

  // [bar, half-bar?, chord name, function]
  const plan: [number, 0 | 1, string, string][] = [
    [1, 0, 'C', 'I'],
    [2, 0, 'B°', '[ii/vi'],
    [2, 1, '{E}', '{V/vi}]'],
    [3, 0, 'Am', 'vi'],
    [4, 0, '{Gm}', '[{ii/IV}'],
    [4, 1, 'C', 'V/IV]'],
    [5, 0, 'F', 'IV'],
    [6, 0, 'C/G', 'I'],
    [7, 0, 'Dm', 'ii'],
    [7, 1, '{D/F♯}', '{V/V}'],
    [8, 0, 'Gsus4', 'V'],
    [8, 1, 'G', ''],
  ];
  flow.harmony = plan.map(([bar, half, name, roman]) => ({ id: uid('h'), pos: PICKUP + (bar - 1) * WHOLE + half * (WHOLE / 2), name, roman }));

  return {
    format: 'solfa',
    version: 3,
    title: 'Nichijou progression',
    subtitle: 'secondary ii–V chords — transcribed example',
    composer: '',
    players,
    flows: [flow],
    layouts: [{ ...scoreLayout(players), opts: { ...defaultOpts(), staffSize: 6.6, systemGap: 11, spacing: 0.72 } }, ...players.map(partLayout)],
  };
}

/**
 * Chord study in the manner of a well-known game lullaby: 3/4 at ♩ = 85, G major turning to C,
 * slash and borrowed chords, a broken-chord left hand that opens into running eighths.
 * Only the harmony and the accompaniment texture are given — the right hand is left empty.
 */
export function lullabyStudyProject(): Project {
  const piano = newPlayer('piano', []);
  const players = [piano];
  const flow = newFlow('', players, 18);
  flow.meters = [{ bar: 0, num: 3, den: 4 }];
  flow.keys = [
    { bar: 0, fifths: 1 },
    { bar: 10, fifths: 0 },
  ];
  flow.tempos = [{ bar: 0, bpm: 85 }];
  flow.repeats = [{ bar: 0, start: true }, { bar: 7, end: true }];
  flow.breaks = [6, 12, 17];
  const BAR = TPQ * 3;
  const lh = flow.tracks[staffKey(piano.id, 1)];
  flow.tracks[staffKey(piano.id, 0)].dynamics = [{ id: uid('d'), pos: 0, text: 'mp' }];
  flow.harmony = [];
  const lay = (src: string, fromBar: number, fifths: number, pattern: Pattern) => {
    parseProgression(src, { fifths, minor: false }).forEach((row, r) => {
      const chords = row.filter((x) => x.kind === 'chord');
      const each = BAR / chords.length;
      row.forEach((item, i) => {
        if (item.kind !== 'chord') return;
        const pos = (fromBar + r) * BAR + chords.indexOf(item) * each;
        // the last chord of the piece is held, not broken
        const last = fromBar + r === 17 && chords.indexOf(item) === chords.length - 1;
        for (const n of accompany(voice(item.chord, 43).hand, pos, each, last ? 'block' : pattern)) lh.events.push({ id: uid('e'), ...n });
        flow.harmony!.push({ id: uid('h'), pos, roman: itemLabel(row, i), name: item.chord.name });
      });
    });
  };
  lay('IVmaj7 | V42 | IVmaj7 | V42 | iii7 | bIII°7 | ii7 | V | ii7 | V', 0, 1, 'broken');
  lay('IVmaj7 | iii7 | ii7 | Imaj7 | IVmaj7 | iii7 | bIII7 | ii7 V', 10, 0, 'arp');

  return {
    format: 'solfa',
    version: 3,
    title: 'Lullaby changes',
    subtitle: 'chord study — add your melody in the right hand',
    composer: '',
    players,
    flows: [flow],
    layouts: [{ ...scoreLayout(players), opts: { ...defaultOpts(), staffSize: 6.8, systemGap: 11 } }, ...players.map(partLayout)],
  };
}
