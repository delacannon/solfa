import { GRID, WHOLE, val, type NoteEvent, type Track, type Tuplet } from '../model/types';
import type { Meter } from '../model/time';

export interface Token {
  evId: string | null;
  /** absolute position in the flow */
  pos: number;
  dur: number;
  rest: boolean;
  /** undotted base value in ticks (`val(1)` = whole … `val(128)`) */
  base: number;
  dots: Dots;
  tiePrev: boolean;
  tieNext: boolean;
  /** first token of its event */
  first: boolean;
  fullBar?: boolean;
  voice: number;
  /** id of the innermost tuplet this token sits in; `base` / `dots` are then the written (scaled) value */
  tuplet?: string;
  /** every tuplet around this token, outermost first (nested tuplets) */
  tuplets?: string[];
}

export type Dots = 0 | 1 | 2;
const DOT: Record<Dots, number> = { 0: 1, 1: 1.5, 2: 1.75 };

interface Piece {
  pos: number;
  dur: number;
  base: number;
  dots: Dots;
}

const BASES = [1, 2, 4, 8, 16, 32, 64, 128].map(val);
/** dotted quarter: the beat of compound meters */
const DQ = val(8) * 3;
const isCompound = (m: Meter) => m.den === 8 && m.num % 3 === 0 && m.num >= 6;

/** Split [start,end) (bar-relative ticks) into notatable values following metric conventions. */
export function splitSpan(start: number, end: number, meter: Meter, rest: boolean): Piece[] {
  const out: Piece[] = [];
  const compound = isCompound(meter);
  const beat = compound ? DQ : WHOLE / meter.den;
  const mid = (!compound && meter.num === 4 && meter.den === 4) || (meter.num === 2 && meter.den === 2) ? val(2) : 0;
  let p = start;
  let guard = 0;
  while (p < end && guard++ < 512) {
    let piece: Piece | null = null;
    if (compound) {
      const g = Math.floor(p / DQ) * DQ;
      const rel = p - g;
      if (rel === 0) {
        for (const d of [DQ * 4, DQ * 2, DQ]) {
          if (p + d <= end && (d === DQ || !rest)) {
            piece = { pos: p, dur: d, base: d / 1.5, dots: 1 };
            break;
          }
        }
      }
      if (!piece) {
        const lim = Math.min(end, g + DQ);
        piece = pick(rel, lim - g, rest, val(8), 0);
        piece.pos += g;
      }
    } else {
      piece = pick(p, end, rest, beat, mid);
    }
    out.push(piece);
    p += piece.dur;
  }
  return out;
}

function pick(p: number, end: number, rest: boolean, beat: number, mid: number): Piece {
  const left = end - p;
  for (const base of BASES) {
    for (const dots of [2, 1, 0] as const) {
      const d = base * DOT[dots];
      if (d > left) continue;
      const aligned = p % base === 0;
      const crossesMid = mid > 0 && p < mid && p + d > mid && p !== 0;
      if (rest) {
        if (dots || !aligned) continue;
        if (mid > 0 && p < mid && p + d > mid && d < WHOLE) continue;
      } else if (dots === 2) {
        // double dots only from the start of their own span, never hiding the half bar
        if (base < val(16) || p % (base * 4) !== 0 || crossesMid) continue;
      } else if (dots) {
        if (!(p % (base * 2) === 0 || (aligned && base >= beat))) continue;
        if (crossesMid) continue;
      } else if (aligned) {
        if (crossesMid) continue;
      } else {
        // syncopation: only as one exact value
        const sync = base <= val(2) && base >= val(16) && p % (base / 2) === 0 && d === left;
        if (!sync) continue;
        if (crossesMid && !(p === beat && d === 2 * beat)) continue;
        // an off-beat value shorter than the beat may not hide a beat: write it as two tied notes
        if (d < beat && Math.floor(p / beat) !== Math.floor((p + d - 1) / beat)) continue;
      }
      return { pos: p, dur: d, base, dots };
    }
  }
  return { pos: p, dur: Math.min(GRID, left), base: GRID, dots: 0 };
}

/** Notate the events of one voice inside [from, to) of a bar, rests included. */
function notateSpan(events: NoteEvent[], barStart: number, from: number, to: number, meter: Meter, voice: number, out: Token[]): boolean {
  let cursor = from;
  let any = false;
  const rests = (end: number) => {
    if (end <= cursor) return;
    for (const pc of splitSpan(cursor - barStart, end - barStart, meter, true))
      out.push({ evId: null, pos: barStart + pc.pos, dur: pc.dur, rest: true, base: pc.base, dots: pc.dots, tiePrev: false, tieNext: false, first: false, voice });
  };
  for (const ev of events) {
    const s = Math.max(ev.pos, from, cursor);
    const e = Math.min(ev.pos + ev.dur, to);
    if (e <= s) continue;
    any = true;
    rests(s);
    const pieces = splitSpan(s - barStart, e - barStart, meter, false);
    pieces.forEach((pc, i) =>
      out.push({
        evId: ev.id,
        pos: barStart + pc.pos,
        dur: pc.dur,
        rest: false,
        base: pc.base,
        dots: pc.dots,
        tiePrev: i > 0 || ev.pos < s,
        tieNext: i < pieces.length - 1 || ev.pos + ev.dur > e,
        first: i === 0 && ev.pos >= from,
        voice,
      }),
    );
    cursor = e;
  }
  rests(to);
  return any;
}

const inside = (o: Tuplet, t: Tuplet) => o !== t && o.pos <= t.pos && t.pos + t.span <= o.pos + o.span && o.span > t.span;

/** Notate [from, to) of one voice: tuplets at the top level of the span, plain music between them. */
function notateRegion(events: NoteEvent[], tuplets: Tuplet[], barStart: number, from: number, to: number, meter: Meter, voice: number, out: Token[]): boolean {
  const here = tuplets.filter((t) => t.pos >= from && t.pos + t.span <= to);
  const top = here.filter((t) => !here.some((o) => inside(o, t))).sort((a, b) => a.pos - b.pos);
  let any = top.length > 0;
  let cursor = from;
  for (const tp of top) {
    if (tp.pos < cursor) continue;
    if (tp.pos > cursor) any = notateSpan(events, barStart, cursor, tp.pos, meter, voice, out) || any;
    notateTuplet(events, here, tp, voice, out);
    cursor = tp.pos + tp.span;
  }
  if (cursor < to) any = notateSpan(events, barStart, cursor, to, meter, voice, out) || any;
  return any;
}

/**
 * Notate a tuplet: its inside is a small bar of `actual` units, written at scaled-up values.
 * Tuplets inside it are notated the same way, one level down.
 */
function notateTuplet(events: NoteEvent[], tuplets: Tuplet[], tp: Tuplet, voice: number, out: Token[]) {
  const k = tp.actual / tp.normal;
  const span = Math.round(tp.span * k);
  const unit = span / tp.actual;
  const inner: Meter = { num: tp.actual, den: WHOLE / unit };
  const scale = (x: number) => Math.round((x - tp.pos) * k);
  const scaled = events
    .filter((e) => e.pos < tp.pos + tp.span && e.pos + e.dur > tp.pos)
    .map((e) => ({ ...e, pos: scale(e.pos), dur: Math.round(e.dur * k) }));
  const nested = tuplets.filter((t) => inside(tp, t)).map((t) => ({ ...t, pos: scale(t.pos), span: Math.round(t.span * k) }));
  const toks: Token[] = [];
  notateRegion(scaled, nested, 0, 0, span, inner, voice, toks);
  for (const t of toks) {
    const pos = tp.pos + Math.round(t.pos / k);
    const end = tp.pos + Math.round((t.pos + t.dur) / k);
    out.push({ ...t, pos, dur: end - pos, tuplet: t.tuplet ?? tp.id, tuplets: [tp.id, ...(t.tuplets ?? [])] });
  }
}

/**
 * Notate one bar of one voice. `events` must be sorted by position; events may start before
 * the bar or continue past it — the pieces inside the bar are tied accordingly.
 */
export function notateBar(events: NoteEvent[], barStart: number, len: number, meter: Meter, voice = 0, tuplets: Tuplet[] = [], lead = 0): Token[] {
  // a pickup bar is the tail of a full bar: beam and split it as such, then keep only the tail
  if (lead > 0) {
    const all = notateBar(events, barStart - lead, len + lead, meter, voice, tuplets);
    if (all.length === 1 && all[0].fullBar) {
      const rests: Token[] = [];
      notateSpan([], barStart - lead, barStart, barStart + len, meter, voice, rests);
      return rests;
    }
    const out: Token[] = [];
    for (const t of all) {
      if (t.pos >= barStart) out.push(t);
      else if (t.pos + t.dur > barStart) notateSpan([], barStart - lead, barStart, t.pos + t.dur, meter, voice, out);
    }
    return out;
  }
  const tokens: Token[] = [];
  const any = notateRegion(events, tuplets, barStart, barStart, barStart + len, meter, voice, tokens);
  if (!any)
    return [{ evId: null, pos: barStart, dur: len, rest: true, base: WHOLE, dots: 0, tiePrev: false, tieNext: false, first: false, fullBar: true, voice }];
  return tokens;
}

export const voiceOf = (e: { voice?: number }) => e.voice ?? 0;

/**
 * Notate one bar of a staff, every voice. The first voice always shows (a bar rest when empty);
 * further voices appear only in the bars where they have music.
 */
export function notateStaff(track: Track | undefined, barStart: number, len: number, meter: Meter, lead = 0): Token[] {
  const events = track?.events ?? [];
  const tuplets = track?.tuplets ?? [];
  const barEnd = barStart + len;
  const used = new Set<number>([0]);
  for (const e of events) if (e.pos < barEnd && e.pos + e.dur > barStart) used.add(voiceOf(e));
  for (const t of tuplets) if (t.pos < barEnd && t.pos + t.span > barStart) used.add(t.voice);
  return [...used]
    .sort((a, b) => a - b)
    .flatMap((v) =>
      notateBar(
        events.filter((e) => voiceOf(e) === v),
        barStart,
        len,
        meter,
        v,
        tuplets.filter((t) => t.voice === v),
        lead,
      ),
    );
}

export const VEX_DUR: Record<number, string> = Object.fromEntries([1, 2, 4, 8, 16, 32, 64, 128].map((n) => [val(n), n === 1 ? 'w' : n === 2 ? 'h' : n === 4 ? 'q' : String(n)]));
