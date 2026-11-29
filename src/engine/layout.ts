import {
  Accidental,
  Annotation,
  Articulation,
  BarlineType,
  Beam,
  Dot,
  Formatter,
  Fraction,
  GraceNote,
  GraceNoteGroup,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  StaveTie,
  Tuplet as VexTuplet,
  Voice,
  VoiceMode,
} from 'vexflow';
import { instrument } from '../model/instruments';
import { accText, keyAlter, keyName, sortPitches, vexKey } from '../model/pitch';
import { barMap, type BarInfo } from '../model/time';
import { baseClef, clefAt, plainClef, staffShift, toWritten, writtenFifths } from '../model/transpose';
import { WHOLE, staffKey, val, type Artic, type Clef, type Flow, type Instrument, type Interval, type Layout, type NoteEvent, type PageSize, type Project } from '../model/types';
import { VEX_DUR, notateStaff, type Token } from './notate';
import { drawSpanners, type SpanGeo } from './spanners';
import { ottavaAt } from '../model/spanners';
import { propReader } from '../model/props';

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
      let extra = cols.get(t.pos - info.start) ?? 0;
      const ev = t.evId ? evs.get(t.evId) : undefined;
      if (ev) {
        if (ev.pitches.some((p) => p.alter !== keyAlter(info.fifths, p.step))) extra = Math.max(extra, 7);
        if (ev.lyric && t.first) extra = Math.max(extra, ev.lyric.length * 3.2);
        if (ev.pitches.length > 2) extra = Math.max(extra, 3);
        if (ev.graces?.length && t.first) extra += 6 + ev.graces.length * 11;
      }
      cols.set(t.pos - info.start, extra);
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
const CLEF_TOP: Record<Clef, number> = { treble: 38, bass: 26, alto: 32, tenor: 30, treble8vb: 38 };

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
    systems.forEach((sysBars, si) => {
      // vertical spacing follows the ink: staves with ledger lines, lyrics or dynamics get more room
      const from = sysBars[0].info.start;
      const to = sysBars[sysBars.length - 1].info.start + sysBars[sysBars.length - 1].info.len;
      const ext = staves.map((st) => inkExtents(flow, st, from, to, !!o.transposed));
      const tops: number[] = [0];
      for (let i = 1; i < staves.length; i++) {
        const want = (ext[i - 1]?.below ?? 0) + (ext[i]?.above ?? 0) + 14;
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
      y += sysH + sysGap + harm * 24 + Math.max(0, (ext[ext.length - 1]?.below ?? 0) - 24);
    });
    y += 20;
  });

  return { pages, W, H, mmW, mmH, pxW, pxH, margin, staffDist, barNumbers: o.barNumbers, transposed: !!o.transposed, staves, layoutId: layout.id };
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

/* ───────────────────────── drawing ───────────────────────── */

/** A tuplet whose ratio reads unambiguously from its number alone (3:2, 5:4, 6:4, 7:4, 9:8 …). */
const isPow2Ratio = (tp: { actual: number; normal: number }) => tp.normal === 2 ** Math.floor(Math.log2(tp.actual)) || (tp.actual === 2 && tp.normal === 3);

const NS = 'http://www.w3.org/2000/svg';
const ARTIC: Record<Artic, string> = { staccato: 'a.', accent: 'a>', tenuto: 'a-', marcato: 'a^', fermata: 'a@a' };
const DYN: Record<string, string> = { p: '', m: '', f: '', r: '', s: '', z: '', n: '' };
export const dynGlyphs = (text: string) => [...text].map((c) => DYN[c] ?? '').join('');
const INK = '#1b1712';

function text(svg: SVGSVGElement, x: number, y: number, str: string, cls: string, anchor = 'start', data?: Record<string, string>) {
  const el = document.createElementNS(NS, 'text');
  el.setAttribute('x', x.toFixed(2));
  el.setAttribute('y', y.toFixed(2));
  el.setAttribute('class', cls);
  el.setAttribute('text-anchor', anchor);
  el.setAttribute('fill', INK);
  if (data) for (const [k, v] of Object.entries(data)) el.setAttribute(`data-${k}`, v);
  el.textContent = str;
  svg.appendChild(el);
  return el;
}

function tempoMark(svg: SVGSVGElement, x: number, y: number, label: string | undefined, bpm: number) {
  const el = text(svg, x, y, '', 't-tempo');
  const add = (s: string, cls: string, dy = 0) => {
    const ts = document.createElementNS(NS, 'tspan');
    ts.setAttribute('class', cls);
    if (dy) ts.setAttribute('dy', String(dy));
    ts.textContent = s;
    el.appendChild(ts);
  };
  if (label) add(`${label}  `, 't-tempo-word');
  add('', 't-tempo-note');
  add(` = ${bpm}`, 't-tempo-num');
}

export function drawPage(plan: Plan, project: Project, pageIdx: number, host: HTMLElement): Geometry {
  host.innerHTML = '';
  const geo: Geometry = { bars: [], spans: [] };
  // per-item overrides of this layout
  const prop = propReader(project, plan.layoutId);
  const page = plan.pages[pageIdx];
  if (!page) return geo;
  const renderer = new Renderer(host as HTMLDivElement, Renderer.Backends.SVG);
  renderer.resize(plan.W, plan.H);
  const ctx = renderer.getContext();
  const svg = host.querySelector('svg') as SVGSVGElement;
  svg.setAttribute('viewBox', `0 0 ${plan.W} ${plan.H}`);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  // the renderer sizes its host in px and disables pointer events; the page owns both
  host.style.width = '';
  host.style.height = '';
  svg.setAttribute('pointer-events', 'auto');
  svg.style.width = '100%';
  svg.style.height = '100%';
  svg.style.display = 'block';
  ctx.setFillStyle(INK);
  ctx.setStrokeStyle(INK);

  for (const t of page.texts) text(svg, t.x, t.y, t.text, t.cls, t.anchor);

  const refs = plan.staves;
  for (const sys of page.systems) {
    const flow = project.flows[sys.flowIdx];
    drawSystem(sys, flow);
  }
  return geo;

  function drawSystem(sys: SystemPlan, flow: Flow) {
    const tracks = refs.map((r) => flow.tracks[r.key]);
    const allBars = barMap(flow);
    const evMaps = tracks.map((t) => new Map((t?.events ?? []).map((e) => [e.id, e])));
    const pendingTie = new Map<string, StaveNote>();
    const sysNotes: { note: StaveNote; ev: NoteEvent }[][] = refs.map(() => []);
    const staffTop = (i: number) => sys.y + (sys.tops?.[i] ?? i * plan.staffDist);
    const sysBottom = staffTop(refs.length - 1) + 40;
    let firstStaves: Stave[] = [];

    sys.bars.forEach((bar, bi) => {
      const { info } = bar;
      // each staff has its own clef and, when transposed, its own key
      const clefs = refs.map((r, si) => clefAt(tracks[si], info.index, r.clef));
      const shifts = refs.map((r, si) => staffShift(r.ins, clefs[si], plan.transposed));
      const fifths = shifts.map((sh) => writtenFifths(info.fifths, sh));
      const keys = fifths.map(keyName);
      const staves = refs.map((r, si) => {
        const st = new Stave(bar.x, staffTop(si) - 40, bar.w);
        const octave = clefs[si] === 'treble8vb' ? '8vb' : undefined;
        if (bar.first) {
          st.addClef(plainClef(clefs[si]), 'default', octave);
          if (fifths[si] !== 0) st.addKeySignature(keys[si]);
        } else {
          if (clefs[si] !== clefAt(tracks[si], info.index - 1, r.clef)) st.addClef(plainClef(clefs[si]), 'small', octave);
          if (bar.showKey) st.addKeySignature(keys[si], keyName(writtenFifths(bar.prevFifths, shifts[si])));
        }
        if (bar.showTime) st.addTimeSignature(`${info.meter.num}/${info.meter.den}`);
        if (bar.last) st.setEndBarType(BarlineType.END);
        const rep = flow.repeats?.find((x) => x.bar === info.index);
        if (rep?.start) st.setBegBarType(BarlineType.REPEAT_BEGIN);
        if (rep?.end) st.setEndBarType(BarlineType.REPEAT_END);
        return st;
      });
      const noteX = Math.max(...staves.map((s) => s.getNoteStartX())) + (bar.first || bar.showTime || bar.showKey ? 4 : 0);
      staves.forEach((s) => s.setNoteStartX(noteX).setContext(ctx).draw());
      if (bi === 0) firstStaves = staves;

      // barlines through multi-staff instruments
      refs.forEach((r, si) => {
        if (r.staff !== 0 || r.nStaves < 2) return;
        const a = staves[si];
        const b = staves[si + r.nStaves - 1];
        const rep = flow.repeats?.find((x) => x.bar === info.index);
        new StaveConnector(a, b).setType(rep?.end || bar.last ? 'boldDoubleRight' : 'singleRight').setContext(ctx).draw();
        if (rep?.start && !bar.first) new StaveConnector(a, b).setType('boldDoubleLeft').setContext(ctx).draw();
      });

      const beams: Beam[] = [];
      const staveVoices: Voice[][] = [];
      const brackets: VexTuplet[] = [];
      const made: { note: StaveNote; tok: Token }[][] = [];
      const beamGroups = Beam.getDefaultBeamGroups(`${info.meter.num}/${info.meter.den}`);
      /**
       * Beam groups for one voice of this bar. In 2/4 and 4/4 a half-bar made of four plain eighth
       * notes is beamed as one group, and so is a 3/4 bar of six; everything else beams by the beat.
       * A pickup bar is one group.
       */
      const groupsFor = (list: { tok: Token }[]) => {
        if (info.lead) return [new Fraction(Math.max(1, Math.round(info.len / val(128))), 128)];
        // 3/4: a bar of six plain eighths runs under one beam
        if (info.meter.num === 3 && info.meter.den === 4 && list.length === 6 && list.every((x) => !x.tok.rest && x.tok.base === val(8) && !x.tok.dots && !x.tok.tuplet))
          return [new Fraction(3, 4)];
        if (info.meter.den !== 4 || info.meter.num % 2) return beamGroups;
        const out: Fraction[] = [];
        const half = val(2);
        for (let h = 0; h < info.len; h += half) {
          const inHalf = list.filter((x) => x.tok.pos - info.start >= h && x.tok.pos - info.start < h + half);
          const four = inHalf.length === 4 && inHalf.every((x) => !x.tok.rest && x.tok.base === val(8) && !x.tok.dots && !x.tok.tuplet);
          out.push(...(four ? [new Fraction(2, 4)] : [new Fraction(1, 4), new Fraction(1, 4)]));
        }
        return out;
      };
      // steps that carried an accidental foreign to the key in the previous bar, per player (any staff, any octave)
      const altered = (playerId: string) => {
        const out = new Map<number, number>();
        if (info.index === 0) return out;
        const from = allBars[info.index - 1].start;
        refs.forEach((r, i) => {
          if (r.playerId !== playerId) return;
          for (const e of tracks[i]?.events ?? []) {
            if (e.pos < from || e.pos >= info.start) continue;
            for (const p of e.pitches) {
              const w = toWritten(p, shifts[i], info.fifths);
              if (w.alter !== keyAlter(fifths[i], w.step)) out.set(w.step, w.alter);
            }
          }
        });
        return out;
      };
      refs.forEach((_r, si) => {
        const row: { note: StaveNote; tok: Token }[] = [];
        const byVoice = new Map<number, { note: StaveNote; tok: Token }[]>();
        const tuplets = new Map((tracks[si]?.tuplets ?? []).map((t) => [t.id, t]));
        // two or more voices in a bar: odd ones stem up, even ones down, rests move out of the way
        const multi = new Set(bar.tokens[si].map((t) => t.voice)).size > 1;
        for (const tok of bar.tokens[si]) {
          const dur = VEX_DUR[tok.base] + 'd'.repeat(tok.dots) + (tok.rest ? 'r' : '');
          const ev = tok.evId ? evMaps[si].get(tok.evId) : undefined;
          const own = ev ? prop(ev.id) : undefined;
          const stem = own?.stem ? (own.stem === 'up' ? 1 : -1) : multi ? (tok.voice % 2 === 0 ? 1 : -1) : 0;
          let note: StaveNote;
          if (!ev) {
            note = new StaveNote({ keys: [!multi ? 'b/4' : stem > 0 ? 'f/5' : 'e/4'], duration: dur, alignCenter: !!tok.fullBar });
          } else {
            const clef = plainClef(clefs[si]);
            // an octave line moves what is written, never what sounds
            const ott = ottavaAt(tracks[si], tok.pos);
            const keys = sortPitches(ev.pitches).map((p) => {
              const w = toWritten(p, shifts[si], info.fifths);
              return vexKey(ott ? { ...w, octave: w.octave - ott } : w);
            });
            note = new StaveNote(stem ? { keys, duration: dur, clef, stemDirection: stem } : { keys, duration: dur, clef, autoStem: true });
            note.setAttribute('id', `${ev.id}_${tok.pos}`);
            if (own?.dx) note.setXShift(own.dx);
            if (own?.hidden) {
              note.setStyle({ fillStyle: 'transparent', strokeStyle: 'transparent' });
              note.setLedgerLineStyle({ strokeStyle: 'transparent' });
            }
            const up = note.getStemDirection() > 0;
            for (const a of ev.artics ?? []) {
              if (a === 'fermata' ? !tok.tieNext : tok.first)
                note.addModifier(new Articulation(ARTIC[a]).setPosition(a === 'fermata' || !up ? 3 : 4));
            }
            if (ev.lyric && tok.first) {
              const an = new Annotation(ev.lyric).setVerticalJustification(Annotation.VerticalJustify.BOTTOM);
              an.setFont('Academico', 13);
              note.addModifier(an);
            }
            if (ev.graces?.length && tok.first) {
              const graces = ev.graces.map((chord) => {
                const ps = sortPitches(chord).map((p) => toWritten(p, shifts[si], info.fifths));
                const g = new GraceNote({ keys: ps.map(vexKey), duration: '8', slash: ev.graces!.length === 1, clef: plainClef(clefs[si]) });
                ps.forEach((p, i) => p.alter !== keyAlter(fifths[si], p.step) && g.addModifier(new Accidental(accText(p.alter) || 'n'), i));
                return g;
              });
              const group = new GraceNoteGroup(graces, false);
              if (graces.length > 1) group.beamNotes();
              note.addModifier(group, 0);
            }
            sysNotes[si].push({ note, ev });
          }
          for (let k = 0; k < tok.dots; k++) Dot.buildAndAttach([note], { all: true });
          row.push({ note, tok });
          byVoice.set(tok.voice, [...(byVoice.get(tok.voice) ?? []), { note, tok }]);
        }
        made.push(row);
        const vs: Voice[] = [];
        for (const [v, list] of byVoice) {
          const voice = new Voice({ numBeats: info.meter.num, beatValue: info.meter.den }).setMode(VoiceMode.SOFT);
          voice.addTickables(list.map((x) => x.note));
          vs.push(voice);
          // tuplet brackets: one per run of tokens sharing a tuplet, innermost level first (nested tuplets)
          const levelOf = (tk: Token, lv: number) => (tk.tuplets ?? (tk.tuplet ? [tk.tuplet] : []))[lv];
          for (let lv = Math.max(0, ...list.map((x) => (x.tok.tuplets ?? (x.tok.tuplet ? [1] : [])).length)) - 1; lv >= 0; lv--)
            for (let i = 0; i < list.length; ) {
              const id = levelOf(list[i].tok, lv);
              let j = i + 1;
              while (id && j < list.length && levelOf(list[j].tok, lv) === id) j++;
              const tp = id ? tuplets.get(id) : undefined;
              if (tp) {
                const notes = list.slice(i, j).map((x) => x.note);
                const below = multi ? v % 2 === 1 : notes.filter((n) => !n.isRest() && n.getStemDirection() < 0).length > notes.length / 2;
                brackets.push(new VexTuplet(notes, { numNotes: tp.actual, notesOccupied: tp.normal, location: below ? -1 : 1, ratioed: !isPow2Ratio(tp) }));
              }
              i = j;
            }
          // beam properties: `break` starts a new group at a note, `none` leaves a note out
          const beamOf = (x: { tok: Token }) => (x.tok.evId ? prop(x.tok.evId).beam : undefined);
          const runs: { note: StaveNote; tok: Token }[][] = [[]];
          for (const x of list.filter((y) => !y.tok.rest || y.tok.base < val(4))) {
            const b = beamOf(x);
            if ((b === 'break' || b === 'none') && runs[runs.length - 1].length) runs.push([]);
            if (b !== 'none') runs[runs.length - 1].push(x);
            if (b === 'none') runs.push([]);
          }
          for (const run of runs) {
            if (run.length < 2) continue;
            const made0 = Beam.generateBeams(
              run.map((x) => x.note),
              multi ? { groups: groupsFor(list), stemDirection: v % 2 === 0 ? 1 : -1 } : { groups: groupsFor(list) },
            );
            // a stem direction set on any note of a beamed group turns the whole group
            for (const b of made0) {
              const ns = b.getNotes() as StaveNote[];
              const forced = run.find((x) => ns.includes(x.note) && x.tok.evId && prop(x.tok.evId).stem);
              if (!forced) {
                beams.push(b);
                continue;
              }
              const dir = prop(forced.tok.evId!).stem === 'up' ? 1 : -1;
              ns.forEach((n) => n.setStemDirection(dir));
              beams.push(new Beam(ns));
            }
          }
        }
        Accidental.applyAccidentals(vs, keys[si]);
        // courtesy accidentals: a note back in the key right after a bar that altered it (in either hand) gets its sign once
        const before = altered(refs[si].playerId);
        if (before.size) {
          const done = new Set<string>();
          for (const { note, tok } of row) {
            const ev = tok.evId ? evMaps[si].get(tok.evId) : undefined;
            if (!ev || tok.tiePrev) continue;
            sortPitches(ev.pitches).forEach((p, i) => {
              const w = toWritten(p, shifts[si], info.fifths);
              const id = `${w.step}/${w.octave}`;
              const was = before.get(w.step);
              if (was === undefined || done.has(id)) return;
              done.add(id);
              const shown = note.getModifiers().some((m) => m.getCategory() === 'Accidental' && m.getIndex() === i);
              if (was !== w.alter && w.alter === keyAlter(fifths[si], w.step) && !shown) note.addModifier(new Accidental(accText(w.alter) || 'n'), i);
            });
          }
        }
        staveVoices.push(vs);
      });

      const fmt = new Formatter();
      staveVoices.forEach((vs) => fmt.joinVoices(vs));
      fmt.format(staveVoices.flat(), Math.max(30, bar.x + bar.w - noteX - 16));
      staveVoices.forEach((vs, si) => vs.forEach((v) => v.draw(ctx, staves[si])));
      beams.forEach((b) => b.setContext(ctx).draw());
      brackets.forEach((t) => t.setContext(ctx).draw());

      refs.forEach((r, si) => {
        // ties
        for (const { note, tok } of made[si]) {
          if (tok.rest) continue;
          const tieKey = `${si}:${tok.voice}`;
          if (tok.tiePrev) {
            const tie = new StaveTie({ firstNote: pendingTie.get(tieKey) ?? null, lastNote: note });
            const side = tok.evId ? prop(tok.evId).tie : undefined;
            if (side) tie.setDirection(side === 'up' ? -1 : 1);
            if (!(tok.evId && prop(tok.evId).hidden)) tie.setContext(ctx).draw();
            pendingTie.delete(tieKey);
          }
          if (tok.tieNext) pendingTie.set(tieKey, note);
        }
        // geometry
        const tokens: TokenGeo[] = made[si].map(({ note, tok }) => {
          const bb = note.getBoundingBox();
          const ys = tok.rest ? [] : note.getYs();
          return {
            ...(tok.rest ? {} : { up: note.getStemDirection() > 0, headTop: Math.min(...ys), headBottom: Math.max(...ys) }),
            evId: tok.evId,
            flowId: flow.id,
            staffKey: r.key,
            pos: tok.pos,
            dur: tok.dur,
            rest: tok.rest,
            fullBar: !!tok.fullBar,
            voice: tok.voice,
            x: note.getAbsoluteX(),
            y: bb.getY(),
            w: Math.max(12, note.getGlyphWidth?.() ?? 12),
            h: bb.getH(),
            page: pageIdx,
          };
        });
        const g: BarGeo = {
          flowId: flow.id,
          staffKey: r.key,
          bar: info.index,
          start: info.start,
          len: info.len,
          x: bar.x,
          w: bar.w,
          noteX,
          top: staffTop(si),
          bottom: staffTop(si) + 40,
          sysTop: sys.y,
          sysBottom,
          page: pageIdx,
          tokens,
          clef: clefs[si],
          shift: shifts[si],
          fifths: fifths[si],
          tuplets: (tracks[si]?.tuplets ?? []).filter((t) => t.pos >= info.start && t.pos < info.start + info.len).map((t) => ({ pos: t.pos, span: t.span, voice: t.voice })),
        };
        geo.bars.push(g);
        // dynamics
        for (const d of tracks[si]?.dynamics ?? []) {
          if (d.pos < info.start || d.pos >= info.start + info.len) continue;
          const low = tokens.reduce((m, t) => (Math.abs(t.pos - d.pos) < val(8) ? Math.max(m, t.y + t.h) : m), g.bottom);
          const own = prop(d.id);
          if (own.hidden) continue;
          text(svg, xAt(g, d.pos) + 4 + (own.dx ?? 0), Math.max(g.bottom + 32, low + 24) + (own.dy ?? 0), dynGlyphs(d.text), 't-dyn', 'middle', { dyn: d.id });
        }
      });

      // tempo & bar number
      const tempo = flow.tempos.find((t) => t.bar === info.index);
      if (tempo) tempoMark(svg, bar.first ? bar.x + 4 : noteX - 6, sys.y - (flow.harmony?.length ? 48 : 26), tempo.text, tempo.bpm);
      if (bar.first && info.index > 0 && plan.barNumbers) text(svg, bar.x + 16, sys.y - 16, String(info.number), 't-barno');
    });

    // harmony: chord symbol above the system, function (roman numeral) below it
    for (const h of flow.harmony ?? []) {
      const g = geo.bars.find((b) => b.page === pageIdx && b.flowId === flow.id && b.staffKey === refs[0].key && b.sysTop === sys.y && h.pos >= b.start && h.pos < b.start + b.len);
      if (!g) continue;
      const x = xAt(g, h.pos) + 2;
      text(svg, x, sys.y - 18, h.name, 't-chord', 'start', { harmony: h.id });
      text(svg, x, sysBottom + 50, h.roman, 't-roman', 'start', { harmony: h.id });
    }

    // dangling ties continue on the next system
    pendingTie.forEach((n) => new StaveTie({ firstNote: n, lastNote: null }).setContext(ctx).draw());

    // slurs, hairpins, octave lines and the other spanners: drawn from the geometry, not by the glyph renderer
    refs.forEach((r, si) => {
      const bars = geo.bars.filter((b) => b.page === pageIdx && b.flowId === flow.id && b.staffKey === r.key && b.sysTop === sys.y).sort((a, b) => a.x - b.x);
      const at = (pos: number) => {
        const bar = bars.find((b) => pos >= b.start && pos < b.start + b.len) ?? bars[bars.length - 1];
        return xAt(bar, pos);
      };
      // the instrument's bottom staff in this system, and the lowest ink on it
      const lowKey = refs[si + r.nStaves - 1 - r.staff]?.key;
      const low = r.nStaves > 1 ? geo.bars.filter((b) => b.page === pageIdx && b.flowId === flow.id && b.staffKey === lowKey && b.sysTop === sys.y) : [];
      const floor = low.length ? Math.max(low[0].bottom + 8, ...low.flatMap((b) => b.tokens.map((t) => t.y + t.h))) : undefined;
      try {
        drawSpanners(svg, { flowId: flow.id, staffKey: r.key, page: pageIdx, bars, xAt: at, floor, prop }, tracks[si], geo.spans);
      } catch (err) {
        /* a line must never break the page */
        console.error(err);
      }
    });

    // system start: line, braces, bracket, names
    if (firstStaves.length > 1) {
      new StaveConnector(firstStaves[0], firstStaves[firstStaves.length - 1]).setType('singleLeft').setContext(ctx).draw();
      const players = new Set(refs.map((r) => r.playerId));
      if (players.size > 1)
        new StaveConnector(firstStaves[0], firstStaves[firstStaves.length - 1]).setType('bracket').setContext(ctx).draw();
    }
    refs.forEach((r, si) => {
      if (r.staff !== 0) return;
      const midY = (staffTop(si) + staffTop(si + r.nStaves - 1) + 40) / 2;
      let off = 14;
      if (r.nStaves > 1) {
        new StaveConnector(firstStaves[si], firstStaves[si + r.nStaves - 1]).setType('brace').setContext(ctx).draw();
        off = 28;
      }
      const multi = new Set(refs.map((x) => x.playerId)).size > 1;
      if (multi) text(svg, sys.x - off - (multi ? 6 : 0), midY + 5, sys.firstOfFlow ? r.label : r.abbr, 't-staff', 'end');
    });
  }
}
