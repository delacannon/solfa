import { newFlow, newPlayer, partLayout, scoreLayout, uid } from '../../model/factory';
import { INSTRUMENTS, instrument } from '../../model/instruments';
import { midiOf } from '../../model/pitch';
import { barAt, barLen, barMap } from '../../model/time';
import { overNotes, pruneSpanners } from '../../model/spanners';
import {
  GRID,
  VOICES,
  staffKey,
  type Artic,
  type Ornament,
  type Clef,
  type KeyChange,
  type MeterChange,
  type NoteEvent,
  type Pitch,
  type Player,
  type JumpKind,
  type Project,
  type SpanKind,
  type TempoChange,
  type Track,
  type Tuplet,
} from '../../model/types';

/** Format-neutral result of a parser. Positions and durations are ticks (may be off-grid). */
export interface RawNote {
  staff: number;
  voice: string;
  pos: number;
  dur: number;
  pitches: Pitch[];
  /** every pitch continues a tie from the previous note */
  tied: boolean;
  artics?: Artic[];
  ornament?: Ornament;
  lyric?: string;
  /** grace notes written just before this note */
  graces?: Pitch[][];
}

/** A tuplet bracket as the file states it; the builder keeps the ones the grid can hold, nested two deep. */
export interface RawTuplet {
  staff: number;
  voice: string;
  pos: number;
  span: number;
  actual: number;
  normal: number;
}

/** A position-based line as the file states it (ticks from the start of the flow). */
export interface RawSpan {
  staff: number;
  kind: 'hairpin' | 'ottava' | 'pedal' | 'line' | 'trill';
  from: number;
  to: number;
  cresc?: boolean;
  niente?: boolean;
  octaves?: number;
  text?: string;
  dashed?: boolean;
}

export interface RawPart {
  name: string;
  abbr: string;
  clefs: Clef[];
  notes: RawNote[];
  dynamics: { staff: number; pos: number; text: string }[];
  techniques?: { staff: number; pos: number; text: string }[];
  /** figured bass, attached to the part's bottom staff */
  figures?: { pos: number; text: string }[];
  slurs: [RawNote, RawNote][];
  /** glissandos and trills, from note to note */
  noteSpans?: { kind: 'gliss' | 'trill'; from: RawNote; to: RawNote }[];
  /** hairpins, octave lines, pedal and plain lines, between positions */
  spans?: RawSpan[];
  tuplets?: RawTuplet[];
  /** clef changes after the start, at barlines */
  clefChanges?: { staff: number; bar: number; clef: Clef }[];
}

export interface RawScore {
  title: string;
  flowTitle: string;
  composer: string;
  bars: number;
  meters: MeterChange[];
  keys: KeyChange[];
  tempos: TempoChange[];
  parts: RawPart[];
  /** length in ticks of a short first bar, 0 for none */
  pickup?: number;
  repeats?: { bar: number; start?: boolean; end?: boolean }[];
  endings?: { from: number; to: number; pass: number }[];
  marks?: { bar: number; label: string }[];
  jumps?: { bar: number; kind: JumpKind }[];
  harmony?: { pos: number; name: string }[];
  /** things the parser had to skip, keyed by label */
  skipped: Record<string, number>;
}

export interface Imported {
  project: Project;
  /** human-readable list of what was simplified, empty when lossless */
  notes: string[];
}

export const bump = (rec: Record<string, number>, key: string, by = 1) => (rec[key] = (rec[key] ?? 0) + by);

/** Bar start ticks for `bars` bars under the given meter changes. */
export function barStarts(meters: MeterChange[], bars: number, pickup = 0): { start: number[]; len: number[] } {
  const start: number[] = [];
  const len: number[] = [];
  let at = 0;
  let cur = { num: 4, den: 4 };
  for (let b = 0; b < bars; b++) {
    const m = meters.find((x) => x.bar === b);
    if (m) cur = { num: m.num, den: m.den };
    const l = b === 0 && pickup > 0 && pickup < barLen(cur) ? pickup : barLen(cur);
    start.push(at);
    len.push(l);
    at += l;
  }
  return { start, len };
}

const ALIASES: [RegExp, string][] = [
  [/picc/, 'piccolo'],
  [/flute|fl[öo]te|flaut/, 'flute'],
  [/oboe|english horn|cor anglais/, 'oboe'],
  [/bass clar/, 'bass-clarinet'],
  [/clar|klar/, 'clarinet'],
  [/bassoon|fagot/, 'bassoon'],
  [/alto sax/, 'alto-sax'],
  [/sax/, 'tenor-sax'],
  [/recorder|blockfl/, 'recorder'],
  [/horn|corno/, 'horn'],
  [/trumpet|tromba|trompet|cornet/, 'trumpet'],
  [/trombon|posaune/, 'trombone'],
  [/tuba/, 'tuba'],
  [/piano|klavier|keyboard|celesta/, 'piano'],
  [/organ|orgel/, 'organ'],
  [/harpsi|cembalo|clavecin/, 'harpsichord'],
  [/harp|arpa/, 'harp'],
  [/guitar|gitar/, 'guitar'],
  [/xylo/, 'xylophone'],
  [/marimba/, 'marimba'],
  [/vibra/, 'vibraphone'],
  [/glock/, 'glockenspiel'],
  [/cello|violonc/, 'cello'],
  [/contrab|double bass|kontrab/, 'contrabass'],
  [/viola|bratsche/, 'viola'],
  [/violin|geige|viol[oó]n/, 'violin'],
  [/sopran|voice|vocal|treble/, 'soprano'],
  [/\balto\b|contralto/, 'alto'],
  [/tenor/, 'tenor'],
  [/baritone|\bbass\b/, 'bass'],
];

function pickInstrument(part: RawPart): string {
  const n = part.name.toLowerCase();
  const staves = Math.min(2, Math.max(1, part.clefs.length));
  const hit = INSTRUMENTS.find((x) => x.name.toLowerCase() === n)?.id ?? ALIASES.find(([re]) => re.test(n))?.[1];
  if (hit && instrument(hit).staves.length >= staves) return hit;
  if (staves === 2) return 'piano';
  const clef = part.clefs[0] ?? 'treble';
  return clef === 'bass' || clef === 'tenor' ? 'cello' : clef === 'alto' ? 'viola' : 'violin';
}

/** Imported times are exact up to rounding of odd file divisions: land them on whole ticks. */
const snap = (v: number) => Math.round(v);

function addPitches(ev: NoteEvent, pitches: Pitch[]) {
  for (const p of pitches) if (!ev.pitches.some((q) => midiOf(q) === midiOf(p))) ev.pitches.push(p);
}

/** One staff: each voice of the file becomes a voice of the staff, chords gathered, overlaps trimmed. */
function flatten(
  notes: RawNote[],
  regions: RawTuplet[],
  fits: (pos: number, span: number) => boolean,
  made: Map<RawNote, NoteEvent>,
  skipped: Record<string, number>,
): { events: NoteEvent[]; tuplets: Tuplet[] } {
  const names = [...new Set(notes.map((n) => n.voice))].sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0) || a.localeCompare(b));
  if (names.length > VOICES) {
    bump(skipped, 'voices', names.length - VOICES);
    bump(skipped, 'dropped', notes.filter((n) => names.indexOf(n.voice) >= VOICES).length);
  }
  const events: NoteEvent[] = [];
  const tuplets: Tuplet[] = [];

  names.slice(0, VOICES).forEach((name, v) => {
    // tuplets this model can hold: any ratio landing on whole ticks, nested two deep, inside one bar
    const regs: Tuplet[] = [];
    for (const r of regions.filter((x) => x.voice === name).sort((a, b) => a.pos - b.pos || b.span - a.span)) {
      const pos = snap(r.pos);
      const span = snap(r.span);
      const parents = regs.filter((o) => o.pos <= pos && pos + span <= o.pos + o.span && o.span > span);
      const clash = regs.some((o) => o.pos < pos + span && pos < o.pos + o.span && !parents.includes(o));
      const exact = Number.isInteger(span / r.actual) && Number.isInteger(span / r.normal) && Math.abs(span - r.span) < 2;
      if (span <= 0 || r.actual === r.normal || !fits(pos, span) || clash) continue;
      if (!exact || parents.length >= 2) {
        bump(skipped, 'offgrid');
        continue;
      }
      regs.push({ id: uid('t'), pos, span, voice: v, actual: r.actual, normal: r.normal });
    }
    // the innermost region around a position
    const regionAt = (p: number) => regs.filter((r) => p >= r.pos - 2 && p < r.pos + r.span - 2).sort((a, b) => a.span - b.span)[0];

    const lane: NoteEvent[] = [];
    let prevRaw: RawNote | undefined;
    let prevReg: Tuplet | undefined;
    for (const n of notes.filter((x) => x.voice === name).sort((a, b) => a.pos - b.pos)) {
      const reg = regionAt(n.pos);
      let start: number;
      let end: number;
      if (reg) {
        start = Math.max(reg.pos, Math.min(snap(n.pos), reg.pos + reg.span - 1));
        end = Math.min(reg.pos + reg.span, Math.max(start + 1, snap(n.pos + n.dur)));
      } else {
        start = snap(n.pos);
        end = Math.max(start + GRID, snap(n.pos + n.dur));
        if (Math.abs(n.pos - start) > 1 || Math.abs(n.pos + n.dur - snap(n.pos + n.dur)) > 1) bump(skipped, 'offgrid');
        const ahead = regs.find((r) => r.pos + r.span > start && r.pos < end);
        if (ahead) {
          if (ahead.pos <= start) start = ahead.pos + ahead.span;
          else end = ahead.pos;
          if (end <= start) end = start + GRID;
        }
      }
      const prev = lane[lane.length - 1];
      // tie: grow the note it continues instead of adding a new one
      if (n.tied && prevRaw && prev && prev.pos + prev.dur === start && reg === prevReg && sameChord(prevRaw, n)) {
        prev.dur = end - prev.pos;
        made.set(n, prev);
        prevRaw = n;
        continue;
      }
      if (prev && prev.pos === start) {
        addPitches(prev, n.pitches);
        if (n.lyric && !prev.lyric) prev.lyric = n.lyric;
        made.set(n, prev);
        prevRaw = n;
        continue;
      }
      if (prev && prev.pos > start) {
        bump(skipped, 'dropped');
        continue;
      }
      if (prev && prev.pos + prev.dur > start) prev.dur = start - prev.pos;
      const ev: NoteEvent = { id: uid('e'), pos: start, dur: end - start, pitches: [] };
      addPitches(ev, n.pitches);
      if (v) ev.voice = v;
      if (n.artics?.length) ev.artics = [...new Set(n.artics)];
      if (n.ornament) ev.ornament = n.ornament;
      if (n.lyric) ev.lyric = n.lyric;
      if (n.graces?.length) ev.graces = n.graces;
      lane.push(ev);
      made.set(n, ev);
      prevRaw = n;
      prevReg = reg;
    }
    // keep only the brackets that still hold music
    tuplets.push(...regs.filter((r) => lane.some((e) => e.pos >= r.pos && e.pos < r.pos + r.span)));
    events.push(...lane);
  });
  events.sort((a, b) => a.pos - b.pos || (a.voice ?? 0) - (b.voice ?? 0));
  return { events, tuplets };
}

const sameChord = (a: RawNote, b: RawNote) =>
  a.pitches.length === b.pitches.length && a.pitches.every((p) => b.pitches.some((q) => midiOf(q) === midiOf(p)));

const LABELS: Record<string, (n: number) => string> = {
  voices: (n) => `${n} voice${n > 1 ? 's' : ''} beyond four per staff left out`,
  dropped: (n) => `${n} overlapping note${n > 1 ? 's' : ''} dropped`,
  offgrid: (n) => `${n} tuplet${n > 1 ? 's' : ''} the grid cannot hold (13 and up, or nested three deep) or notes off the grid rounded`,
  unpitched: (n) => `${n} percussion note${n > 1 ? 's' : ''} skipped`,
  quantised: () => 'timing quantised to 16ths (MIDI has no notation)',
  staves: (n) => `${n} extra staff${n > 1 ? 's' : ''} skipped`,
};

export function buildProject(raw: RawScore): Imported {
  if (!raw.parts.length) throw new Error('No parts found in that score');
  const skipped = { ...raw.skipped };
  const players: Player[] = [];
  for (const part of raw.parts) {
    const pl = newPlayer(pickInstrument(part), players);
    if (part.name && !/^(musicxml part|part[ _]?\d*)$/i.test(part.name)) pl.name = part.name;
    if (part.abbr) pl.abbr = part.abbr;
    players.push(pl);
  }

  const flow = newFlow(raw.flowTitle, players, Math.max(1, raw.bars));
  const first = <T extends { bar: number }>(list: T[], zero: T): T[] => {
    const out = new Map<number, T>();
    for (const c of [zero, ...list]) if (c.bar >= 0 && c.bar < flow.bars) out.set(c.bar, c);
    return [...out.values()].sort((a, b) => a.bar - b.bar);
  };
  flow.meters = first(raw.meters, { bar: 0, num: 4, den: 4 });
  if (raw.pickup && raw.pickup > 0 && raw.pickup < barLen(flow.meters[0])) flow.pickup = Math.round(raw.pickup / GRID) * GRID || GRID;
  const reps = new Map<number, { bar: number; start?: boolean; end?: boolean }>();
  for (const r of raw.repeats ?? []) if (r.bar >= 0 && r.bar < flow.bars) reps.set(r.bar, { ...reps.get(r.bar), ...r });
  if (reps.size) flow.repeats = [...reps.values()].sort((a, b) => a.bar - b.bar);
  const ends = (raw.endings ?? []).filter((e) => e.from >= 0 && e.from < e.to && e.to <= flow.bars && e.pass >= 1 && e.pass <= 9);
  if (ends.length) flow.endings = ends.map((e) => ({ id: uid('v'), ...e })).sort((a, b) => a.from - b.from);
  const marks = (raw.marks ?? []).filter((m) => m.bar >= 0 && m.bar < flow.bars && m.label);
  if (marks.length) flow.marks = marks.map((m) => ({ id: uid('m'), ...m })).sort((a, b) => a.bar - b.bar);
  const jumps = (raw.jumps ?? []).filter((j) => j.bar >= 0 && j.bar < flow.bars);
  if (jumps.length) flow.jumps = jumps.map((j) => ({ id: uid('j'), ...j })).sort((a, b) => a.bar - b.bar);
  const harm = (raw.harmony ?? []).filter((h) => h.pos >= 0 && h.name);
  if (harm.length) flow.harmony = harm.map((h) => ({ id: uid('h'), pos: Math.round(h.pos / GRID) * GRID, roman: '', name: h.name })).sort((a, b) => a.pos - b.pos);
  flow.keys = first(raw.keys, { bar: 0, fifths: 0 }).map((k) => ({ ...k, fifths: Math.max(-7, Math.min(7, k.fifths)) }));
  flow.tempos = first(raw.tempos, { bar: 0, bpm: 96 }).map((t) => ({ ...t, bpm: Math.max(20, Math.min(300, Math.round(t.bpm))) }));

  raw.parts.forEach((part, pi) => {
    const pl = players[pi];
    const staves = instrument(pl.instrumentId).staves.length;
    const used = new Set(part.notes.map((n) => n.staff));
    const extra = [...used].filter((s) => s >= staves).length;
    if (extra) bump(skipped, 'staves', extra);
    const made = new Map<RawNote, NoteEvent>();
    const bars = barMap(flow);
    const fits = (pos: number, span: number) => {
      const b = barAt(bars, pos);
      return pos >= b.start && pos + span <= b.start + b.len;
    };
    for (let si = 0; si < staves; si++) {
      const track: Track = flow.tracks[staffKey(pl.id, si)];
      const res = flatten(part.notes.filter((n) => n.staff === si), (part.tuplets ?? []).filter((t) => t.staff === si), fits, made, skipped);
      track.events = res.events;
      if (res.tuplets.length) track.tuplets = res.tuplets;
      // clefs: the file's opening clef when it differs from the instrument's, then its changes
      const ins = instrument(pl.instrumentId);
      const list = [
        ...(part.clefs[si] && !ins.transposedClef ? [{ bar: 0, clef: part.clefs[si] }] : []),
        ...(part.clefChanges ?? []).filter((c) => c.staff === si && c.bar > 0 && c.bar < flow.bars).map((c) => ({ bar: c.bar, clef: c.clef })),
      ].sort((a, b) => a.bar - b.bar);
      let cur = ins.staves[si];
      const clefs = list.filter((c) => c.clef !== cur && ((cur = c.clef), true));
      if (clefs.length) track.clefs = clefs;
      const seen = new Set<number>();
      for (const d of part.dynamics) {
        const pos = Math.max(0, snap(d.pos));
        if (d.staff !== si || seen.has(pos)) continue;
        seen.add(pos);
        track.dynamics.push({ id: uid('d'), pos, text: d.text });
      }
      if (si === ins.staves.length - 1) {
        const seenFig = new Set<number>();
        for (const q of part.figures ?? []) {
          const pos = Math.max(0, snap(q.pos));
          if (seenFig.has(pos)) continue;
          seenFig.add(pos);
          (track.figures ??= []).push({ id: uid('fg'), pos, text: q.text });
        }
      }
      const seenTech = new Set<number>();
      for (const q of part.techniques ?? []) {
        const pos = Math.max(0, snap(q.pos));
        if (q.staff !== si || seenTech.has(pos)) continue;
        seenTech.add(pos);
        (track.techniques ??= []).push({ id: uid('pt'), pos, text: q.text });
      }
      const noteSpan = (kind: SpanKind, a: RawNote, b: RawNote, needTwo: boolean) => {
        const from = made.get(a);
        const to = made.get(b);
        if (a.staff !== si || b.staff !== si || !from || !to || (needTwo && from === to)) return;
        const [x, y] = from.pos <= to.pos ? [from, to] : [to, from];
        track.spanners.push({ id: uid('s'), kind, ...overNotes(x, y), ...(x.voice ? { voice: x.voice } : {}) });
      };
      for (const [a, b] of part.slurs) noteSpan('slur', a, b, true);
      for (const n of part.noteSpans ?? []) noteSpan(n.kind, n.from, n.to, n.kind === 'gliss');
      for (const r of part.spans ?? []) {
        if (r.staff !== si) continue;
        const { staff: _, ...rest } = r;
        const from = Math.max(0, snap(r.from));
        const to = snap(r.to);
        if (to <= from) continue;
        track.spanners.push({ id: uid('s'), ...rest, from, to });
      }
      pruneSpanners(track);
    }
  });

  const project: Project = {
    format: 'solfa',
    version: 3,
    title: raw.title || 'Imported score',
    subtitle: '',
    composer: raw.composer,
    players,
    flows: [flow],
    layouts: [scoreLayout(players), ...players.map(partLayout)],
  };
  const notes = Object.entries(skipped)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => (LABELS[k] ?? ((x: number) => `${x} × ${k}`))(n));
  return { project, notes };
}
