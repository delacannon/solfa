import { instrument } from '../model/instruments';
import { colExtra } from './spacing';
import { propsOf } from '../model/props';
import { barAt, barMap, type BarInfo } from '../model/time';
import { baseClef, staffShift, toWritten, writtenFifths } from '../model/transpose';
import { WHOLE, staffKey, val, type Clef, type Flow, type Instrument, type Interval, type Layout, type NoteEvent, type PageSize, type Project } from '../model/types';
import { notateStaff, type Token } from './notate';
import type { SpanGeo } from './spanners';

/** Height kept under a system for the chord keyboards (see `keyboard` in render.ts). */
const KEYBOARD_ROOM = 50;

/* ───────────────────────── plan ───────────────────────── */

export interface StaffRef {
  key: string;
  playerId: string;
  staff: number;
  nStaves: number;
  /** clef the staff starts with in this layout */
  clef: Clef;
  ins: Instrument;
  label: string;
  abbr: string;
}

interface BarPlan {
  info: BarInfo;
  tokens: Token[][];
  natural: number;
  pad: number;
  x: number;
  w: number;
  first: boolean;
  last: boolean;
  showTime: boolean;
  showKey: boolean;
  prevFifths: number;
  /** a multi-bar rest standing for this many empty bars (parts) */
  multi?: number;
}

interface SystemPlan {
  flowIdx: number;
  bars: BarPlan[];
  x: number;
  y: number;
  firstOfFlow: boolean;
  /** top of each staff, relative to `y` (vertical spacing follows the ink) */
  tops: number[];
}

interface TextItem {
  x: number;
  y: number;
  text: string;
  cls: string;
  anchor?: 'start' | 'middle' | 'end';
}

interface PagePlan {
  systems: SystemPlan[];
  texts: TextItem[];
}

export interface Plan {
  pages: PagePlan[];
  /** page size in engraving units (1 staff space = 10) */
  W: number;
  H: number;
  /** page size in mm and CSS px at 100 % */
  mmW: number;
  mmH: number;
  pxW: number;
  pxH: number;
  margin: number;
  staffDist: number;
  barNumbers: boolean;
  keyboards: boolean;
  transposed: boolean;
  staves: StaffRef[];
  /** layout whose local properties apply */
  layoutId: string;
}

export const PAGES: Record<PageSize, [number, number]> = {
  A4: [210, 297],
  A3: [297, 420],
  Letter: [215.9, 279.4],
  B4: [250, 353],
};
const MM = 96 / 25.4;

export function staffRefs(project: Project, layout: Layout): StaffRef[] {
  const out: StaffRef[] = [];
  for (const p of project.players) {
    if (!layout.playerIds.includes(p.id)) continue;
    const ins = instrument(p.instrumentId);
    ins.staves.forEach((_, i) =>
      out.push({ key: staffKey(p.id, i), playerId: p.id, staff: i, nStaves: ins.staves.length, clef: baseClef(ins, i, !!layout.opts.transposed), ins, label: p.name, abbr: p.abbr }),
    );
  }
  return out;
}

function naturalWidth(tokens: Token[][], info: BarInfo, spacing: number, evs: Map<string, NoteEvent>): number {
  const cols = new Map<number, number>();
  for (const staff of tokens)
    for (const t of staff) {
      if (t.fullBar) continue;
      const ev = t.evId ? evs.get(t.evId) : undefined;
      const extra = ev ? colExtra(ev, info.fifths, t.first) : 0;
      cols.set(t.pos - info.start, Math.max(cols.get(t.pos - info.start) ?? 0, extra));
    }
  if (!cols.size) return 70 * spacing;
  const xs = [...cols.keys()].sort((a, b) => a - b);
  let w = 0;
  xs.forEach((c, i) => {
    const gap = (xs[i + 1] ?? info.len) - c;
    w += Math.max(20, 19 * Math.pow(gap / val(16), 0.55)) + (cols.get(c) ?? 0);
  });
  return w * spacing;
}


/** Diatonic index sitting on each clef's top line (written pitch C0 = 0). */
const CLEF_TOP: Record<Clef, number> = { treble: 38, bass: 26, alto: 32, tenor: 30, treble8vb: 38, perc: 38 };

/**
 * Rough ink extents of one staff over a range of bars, in units beyond the staff's own 40:
 * ledger excursions with stem room, lyric and dynamic rows. Drives vertical spacing — close is enough.
 */
function inkExtents(flow: Flow, st: StaffRef, from: number, to: number, transposed: boolean): { above: number; below: number } {
  const track = flow.tracks[st.key];
  let above = 0;
  let below = 0;
  let lyric = false;
  const clef = baseClef(st.ins, st.staff, transposed);
  const shift = staffShift(st.ins, clef, transposed);
  for (const e of track?.events ?? []) {
    if (e.pos + e.dur <= from || e.pos >= to) continue;
    for (const p of e.pitches) {
      const w = toWritten(p, shift, 0);
      const y = (CLEF_TOP[clef] - (w.octave * 7 + w.step)) * 5;
      above = Math.max(above, -y + (e.dur < WHOLE ? 16 : 6));
      below = Math.max(below, y - 40 + (e.dur < WHOLE ? 16 : 6));
    }
    if (e.lyric) lyric = true;
  }
  const dyn = (track?.dynamics ?? []).some((d) => d.pos >= from && d.pos < to) || (track?.spanners ?? []).some((s) => s.kind === 'hairpin' && s.from < to && s.to > from);
  below += lyric ? 34 : 0;
  below += dyn ? 30 : 0;
  const ott = (track?.spanners ?? []).some((s) => s.kind === 'ottava' && (s.octaves ?? 1) > 0 && s.from < to && s.to > from);
  if (ott) above += 16;
  if ((track?.ossia ?? []).some((os) => os.events.some((e) => e.pos < to && e.pos + e.dur > from))) above += 55;
  return { above, below };
}

export function computePlan(project: Project, layout: Layout): Plan {
  const o = layout.opts;
  let [mmW, mmH] = PAGES[o.page];
  if (o.landscape) [mmW, mmH] = [mmH, mmW];
  const pxW = mmW * MM;
  const pxH = mmH * MM;
  const scale = (o.staffSize * MM) / 40;
  const W = pxW / scale;
  const H = pxH / scale;
  const margin = (o.margin * MM) / scale;
  const staves = staffRefs(project, layout);
  const staffDist = 40 + o.staffGap * 10;
  const sysGap = o.systemGap * 10;
  const isPart = layout.playerIds.length <= 1;
  const longest = (k: 'label' | 'abbr') => staves.reduce((m, s) => Math.max(m, s[k].length), 0);
  const nameIndent = isPart ? 0 : Math.max(56, longest('label') * 8 + 34);
  const abbrIndent = isPart ? 0 : longest('abbr') * 7.5 + 30;

  const pages: PagePlan[] = [{ systems: [], texts: [] }];
  let page = pages[0];
  let y = margin;

  if (project.title) {
    page.texts.push({ x: W / 2, y: y + 40, text: project.title, cls: 't-title', anchor: 'middle' });
    if (project.subtitle) page.texts.push({ x: W / 2, y: y + 68, text: project.subtitle, cls: 't-sub', anchor: 'middle' });
    if (project.composer) page.texts.push({ x: W - margin, y: y + 92, text: project.composer, cls: 't-composer', anchor: 'end' });
    if (isPart && staves[0]) page.texts.push({ x: margin, y: y + 92, text: staves[0].label, cls: 't-part' });
    y += 112;
  }

  const newPage = () => {
    page = { systems: [], texts: [] };
    pages.push(page);
    page.texts.push({ x: W / 2, y: H - margin * 0.45, text: String(pages.length), cls: 't-pageno', anchor: 'middle' });
    y = margin + 24;
  };

  project.flows.forEach((flow, flowIdx) => {
    if (!staves.length) return;
    const bars = barMap(flow);
    const sorted = staves.map((s) => flow.tracks[s.key]?.events ?? []);
    const evs = new Map<string, NoteEvent>();
    sorted.forEach((l) => l.forEach((e) => evs.set(e.id, e)));

    const plans: BarPlan[] = bars.map((info, i) => {
      const tokens = staves.map((st) => notateStaff(flow.tracks[st.key], info.start, info.len, info.meter, info.lead));
      return {
        info,
        tokens,
        natural: naturalWidth(tokens, info, o.spacing, evs),
        pad: 0,
        x: 0,
        w: 0,
        first: false,
        last: i === bars.length - 1,
        showTime: info.meterChange,
        showKey: info.keyChange && i > 0,
        prevFifths: i > 0 ? bars[i - 1].fifths : 0,
      };
    });
    // parts: runs of two or more silent bars collapse into one multi-bar rest
    if (isPart) {
      const busy = new Set<number>([0, ...flow.breaks]);
      for (const st of staves)
        for (const e of flow.tracks[st.key]?.events ?? []) {
          const a = barAt(bars, e.pos).index;
          const b = barAt(bars, Math.max(e.pos, e.pos + e.dur - 1)).index;
          for (let i = a; i <= b; i++) busy.add(i);
        }
      for (const st of staves) for (const c of flow.tracks[st.key]?.clefs ?? []) busy.add(c.bar);
      for (const list of [flow.meters, flow.keys, flow.tempos]) for (const c of list) busy.add(c.bar);
      for (const r of flow.repeats ?? []) busy.add(r.bar);
      for (const e of flow.endings ?? []) for (let i = e.from; i < e.to; i++) busy.add(i);
      for (const m of flow.marks ?? []) busy.add(m.bar);
      for (const h of flow.harmony ?? []) busy.add(barAt(bars, h.pos).index);
      for (let i = 0; i < plans.length; ) {
        let j = i;
        while (j < plans.length && !busy.has(plans[j].info.index) && !(j > i && flow.breaks.includes(plans[j].info.index))) j++;
        const count = j - i;
        if (count >= 2) {
          const first = plans[i];
          const len = plans.slice(i, j).reduce((a, b) => a + b.info.len, 0);
          const info = { ...first.info, len };
          const merged: BarPlan = {
            ...first,
            info,
            multi: count,
            natural: (60 + Math.min(40, count * 4)) * o.spacing,
            last: plans[j - 1].last,
            tokens: staves.map(() => [{ evId: null, pos: info.start, dur: len, rest: true, base: WHOLE, dots: 0 as const, tiePrev: false, tieNext: false, first: false, fullBar: true, voice: 0 }]),
          };
          plans.splice(i, count, merged);
          i++;
        } else i = Math.max(j, i + 1);
      }
    }
    // note-spacing handles: a per-bar width nudge saved as a layout-local property on the bar
    for (const b of plans) {
      const dx = propsOf(project, layout.id, `${flow.id}/bar${b.info.index}`).dx ?? 0;
      if (dx) b.natural = Math.max(30, b.natural + dx);
    }
    const widest = (fifths: number) =>
      Math.max(...staves.map((st) => Math.abs(writtenFifths(fifths, staffShift(st.ins, st.clef, !!o.transposed)))));
    const clefBars = new Set(staves.flatMap((st) => (flow.tracks[st.key]?.clefs ?? []).map((c) => c.bar)));
    const padOf = (b: BarPlan, first: boolean) => {
      let p = 22;
      const k = widest(b.info.fifths);
      if (first) p += 34 + (k ? k * 10 + 10 : 0);
      else if (b.showKey) p += Math.max(k, widest(b.prevFifths)) * 10 + 14;
      if (!first && clefBars.has(b.info.index)) p += 22;
      const rep = flow.repeats?.find((x) => x.bar === b.info.index);
      if (rep?.start) p += 14;
      if (rep?.end) p += 12;
      if (b.showTime) p += 30;
      return p;
    };

    // casting off
    const systems: BarPlan[][] = [];
    let cur: BarPlan[] = [];
    let total = 0;
    const availOf = (n: number) => W - 2 * margin - (n === 0 ? nameIndent : abbrIndent);
    for (const b of plans) {
      const forced = flow.breaks.includes(b.info.index) || (o.barsPerSystem > 0 && cur.length >= o.barsPerSystem);
      const w = b.natural + padOf(b, cur.length === 0);
      const overflow = o.barsPerSystem > 0 ? false : total + w > availOf(systems.length);
      if (cur.length && (forced || overflow)) {
        systems.push(cur);
        cur = [];
        total = 0;
      }
      b.first = cur.length === 0;
      b.pad = padOf(b, b.first);
      total += b.natural + b.pad;
      cur.push(b);
    }
    if (cur.length) systems.push(cur);

    const sysHBase = Math.max(0, staves.length - 1) * staffDist + 40;
    if (flow.title && (project.flows.length > 1 || flow.title !== project.title)) {
      if (y + 50 + sysHBase > H - margin) newPage();
      page.texts.push({ x: margin, y: y + 26, text: flow.title, cls: 't-flow' });
      y += 44;
    }

    // chord names above and roman numerals below need their own room
    const harm = flow.harmony?.length ? 1 : 0;
    const keys = o.keyboards ? KEYBOARD_ROOM + (harm ? 0 : 24) : 0;
    systems.forEach((sysBars, si) => {
      // vertical spacing follows the ink: staves with ledger lines, lyrics or dynamics get more room
      const from = sysBars[0].info.start;
      const to = sysBars[sysBars.length - 1].info.start + sysBars[sysBars.length - 1].info.len;
      const ext = staves.map((st) => inkExtents(flow, st, from, to, !!o.transposed));
      const tops: number[] = [0];
      for (let i = 1; i < staves.length; i++) {
        // keyboards sit under every pitched staff
        const above = staves[i - 1];
        const kbd = o.keyboards && above.ins.perc === undefined && !above.ins.kit ? KEYBOARD_ROOM + 24 : 0;
        const want = (ext[i - 1]?.below ?? 0) + (ext[i]?.above ?? 0) + 14 + kbd;
        tops.push(tops[i - 1] + 40 + Math.max(staffDist - 40, want));
      }
      const sysH = (tops[tops.length - 1] ?? 0) + 40;
      const headroom = (si === 0 ? 34 : 22) + harm * 20 + Math.max(0, (ext[0]?.above ?? 0) - 14);
      if (y + headroom + sysH > H - margin && page.systems.length) newPage();
      y += headroom;
      const indent = si === 0 ? nameIndent : abbrIndent;
      const avail = W - 2 * margin - indent;
      const natural = sysBars.reduce((a, b) => a + b.natural + b.pad, 0);
      let extra = avail - natural;
      const isLast = si === systems.length - 1;
      if (isLast && natural < avail * 0.62) extra = Math.min(extra, natural * 0.12);
      const notes = sysBars.reduce((a, b) => a + b.natural, 0);
      let x = margin + indent;
      for (const b of sysBars) {
        b.x = x;
        b.w = b.natural + b.pad + (extra * b.natural) / notes;
        x += b.w;
      }
      page.systems.push({ flowIdx, bars: sysBars, x: margin + indent, y, firstOfFlow: si === 0, tops });
      y += sysH + sysGap + harm * 24 + keys + Math.max(0, (ext[ext.length - 1]?.below ?? 0) - 24);
    });
    y += 20;
  });

  // master-page furniture: running header, footer, free text frames
  const token = (s: string, page: number) =>
    s
      .replace(/\{title\}/g, project.title)
      .replace(/\{subtitle\}/g, project.subtitle)
      .replace(/\{composer\}/g, project.composer)
      .replace(/\{layout\}/g, layout.name)
      .replace(/\{page\}/g, String(page));
  pages.forEach((pg, i) => {
    if (o.header && i > 0) pg.texts.push({ x: W / 2, y: margin * 0.55 + 10, text: token(o.header, i + 1), cls: 't-header', anchor: 'middle' });
    if (o.footer) pg.texts.push({ x: margin, y: H - margin * 0.45, text: token(o.footer, i + 1), cls: 't-footer' });
    for (const fr of o.frames ?? []) {
      if (fr.page !== 0 && fr.page !== i + 1) continue;
      pg.texts.push({ x: fr.x * W, y: fr.y * H, text: token(fr.text, i + 1), cls: `t-frame-${fr.size}`, anchor: fr.align ?? 'middle' });
    }
  });

  return { pages, W, H, mmW, mmH, pxW, pxH, margin, staffDist, barNumbers: o.barNumbers, keyboards: !!o.keyboards, transposed: !!o.transposed, staves, layoutId: layout.id };
}

/* ───────────────────────── geometry ───────────────────────── */

export interface TokenGeo {
  evId: string | null;
  flowId: string;
  staffKey: string;
  pos: number;
  dur: number;
  rest: boolean;
  fullBar: boolean;
  voice: number;
  x: number;
  y: number;
  w: number;
  h: number;
  page: number;
  /** stem direction of a note (undefined for rests and whole notes without a stem) */
  up?: boolean;
  /** highest and lowest notehead centre */
  headTop?: number;
  headBottom?: number;
}

export interface BarGeo {
  flowId: string;
  staffKey: string;
  bar: number;
  start: number;
  len: number;
  x: number;
  w: number;
  noteX: number;
  top: number;
  bottom: number;
  sysTop: number;
  sysBottom: number;
  page: number;
  tokens: TokenGeo[];
  /** clef and written key of this staff in this bar; `shift` maps what is written to what sounds */
  clef: Clef;
  shift: Interval | null;
  fifths: number;
  /** tuplet regions inside this bar, any voice */
  tuplets: { pos: number; span: number; voice: number }[];
}

export interface Geometry {
  bars: BarGeo[];
  /** drawn pieces of slurs, hairpins and other lines */
  spans: SpanGeo[];
}

export function barGeoAt(geo: Geometry, flowId: string, key: string, pos: number): BarGeo | undefined {
  return geo.bars.find((b) => b.flowId === flowId && b.staffKey === key && pos >= b.start && pos < b.start + b.len);
}

/** x coordinate of a rhythmic position, interpolated between engraved tokens. */
export function xAt(bar: BarGeo, pos: number): number {
  const end = bar.x + bar.w - 8;
  // one column per rhythmic position, whichever voice owns it
  const seen = new Set<number>();
  const ts = bar.tokens
    .filter((t) => !t.fullBar)
    .sort((a, b) => a.pos - b.pos)
    .filter((t) => !seen.has(t.pos) && !!seen.add(t.pos));
  if (!ts.length) return bar.noteX + ((end - bar.noteX) * (pos - bar.start)) / bar.len;
  if (pos < ts[0].pos) return bar.noteX + ((ts[0].x - bar.noteX) * (pos - bar.start)) / Math.max(1, ts[0].pos - bar.start);
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    const next = ts[i + 1]?.pos ?? bar.start + bar.len;
    if (pos >= t.pos && pos < next) {
      const nx = ts[i + 1]?.x ?? end;
      return t.x + ((nx - t.x) * (pos - t.pos)) / (next - t.pos);
    }
  }
  return bar.noteX;
}

export function hitToken(geo: Geometry, page: number, x: number, y: number): TokenGeo | undefined {
  let best: TokenGeo | undefined;
  let bestD = Infinity;
  for (const b of geo.bars) {
    if (b.page !== page || x < b.x - 6 || x > b.x + b.w + 6) continue;
    for (const t of b.tokens) {
      if (t.rest) continue;
      const pad = 5;
      if (x >= t.x - pad && x <= t.x + t.w + pad && y >= t.y - pad && y <= t.y + t.h + pad) {
        const d = Math.abs(x - (t.x + t.w / 2));
        if (d < bestD) [best, bestD] = [t, d];
      }
    }
  }
  return best;
}

export function hitBar(geo: Geometry, page: number, x: number, y: number): BarGeo | undefined {
  let best: BarGeo | undefined;
  let bestD = Infinity;
  for (const b of geo.bars) {
    if (b.page !== page || x < b.x || x > b.x + b.w) continue;
    if (y < b.sysTop - 40 || y > b.sysBottom + 40) continue;
    const d = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0;
    if (d < bestD) [best, bestD] = [b, d];
  }
  return best;
}

/* ───────────────────────── dynamics glyphs ───────────────────────── */

const DYN: Record<string, string> = { p: '\ue520', m: '\ue521', f: '\ue522', r: '\ue523', s: '\ue524', z: '\ue525', n: '\ue526' };
export const dynGlyphs = (text: string) => [...text].map((c) => DYN[c] ?? '').join('');
