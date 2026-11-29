import { OTTAVA_TEXT } from '../model/spanners';
import type { Props } from '../model/props';
import type { Dynamic, Spanner, Track } from '../model/types';
import type { BarGeo, TokenGeo } from './layout';

/** Where a drawn piece of a spanner lies on its page, for hit-testing. */
export interface SpanGeo {
  id: string;
  flowId: string;
  staffKey: string;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** a slur drawn under its notes (for flipping) */
  below?: boolean;
}

const NS = 'http://www.w3.org/2000/svg';
const INK = '#1b1712';
const HAIRPIN = 6;

type Attrs = Record<string, string | number>;
function el(parent: Element, tag: string, attrs: Attrs, text?: string) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, typeof v === 'number' ? v.toFixed(2) : v);
  if (text !== undefined) n.textContent = text;
  parent.appendChild(n);
  return n;
}
const stroke = (g: Element, d: string, w = 1.3, dash?: string) =>
  el(g, 'path', { d, class: 'st', fill: 'none', stroke: INK, 'stroke-width': w, ...(dash ? { 'stroke-dasharray': dash } : {}) });

/**
 * One staff of one system: the bars it holds (left to right) and how to read x for a position.
 * `bars` all belong to the same staff, system and page.
 */
export interface SystemStaff {
  flowId: string;
  staffKey: string;
  page: number;
  bars: BarGeo[];
  /** x of a position inside the system */
  xAt: (pos: number) => number;
  /** lowest ink of the instrument's bottom staff (a pedal line goes under the whole grand staff) */
  floor?: number;
  /** per-item overrides */
  prop?: (id: string) => Props;
  /** baseline of the lowest lyric row on this staff in this system — hairpins and pedal lines go under it */
  textFloor?: number;
  /** the staff's ink profile, when the renderer kept one */
  sky?: { aboveAt(x0: number, x1: number): number; belowAt(x0: number, x1: number): number };
  /** where the dynamic at a position was drawn (baseline), to line hairpins up with their ends */
  dynY?: (pos: number) => number | undefined;
}

const tokensIn = (st: SystemStaff, from: number, to: number) => st.bars.flatMap((b) => b.tokens).filter((t) => !t.rest && t.pos >= from && t.pos < to);

/**
 * Draw every spanner of a track that crosses this system. A spanner running on from the previous system
 * starts at the first note column, one running on to the next stops at the last barline.
 */
export function drawSpanners(svg: SVGSVGElement, st: SystemStaff, track: Track | undefined, out: SpanGeo[]) {
  if (!track?.spanners?.length || !st.bars.length) return;
  const first = st.bars[0];
  const last = st.bars[st.bars.length - 1];
  const sysFrom = first.start;
  const sysTo = last.start + last.len;
  const top = first.top;
  const bottom = first.bottom;
  const dyns = track.dynamics ?? [];
  const multi = new Set(st.bars.flatMap((b) => b.tokens.map((t) => t.voice))).size > 1;

  /** x where a spanner ending at `to` stops: just before the note there, or before the barline. */
  const endX = (to: number) => {
    if (to >= sysTo) return last.x + last.w - 6;
    const bar = st.bars.find((b) => to > b.start && to <= b.start + b.len);
    if (bar && to === bar.start + bar.len) return bar.x + bar.w - 6;
    return st.xAt(to) - 4;
  };

  for (const sp of track.spanners) {
    if (sp.to <= sysFrom || sp.from >= sysTo) continue;
    const own = st.prop?.(sp.id) ?? {};
    if (own.hidden) continue;
    let below0: boolean | undefined;
    const starts = sp.from >= sysFrom;
    const ends = sp.to <= sysTo;
    const segFrom = Math.max(sp.from, sysFrom);
    const segTo = Math.min(sp.to, sysTo);
    let x0 = starts ? st.xAt(sp.from) : first.noteX - 4;
    let x1 = ends ? endX(sp.to) : last.x + last.w - 2;
    const g = el(svg, 'g', { class: `span span-${sp.kind}`, 'data-span': sp.id, ...(own.dx || own.dy ? { transform: `translate(${own.dx ?? 0} ${own.dy ?? 0})` } : {}) });
    const toks = tokensIn(st, segFrom, segTo).filter((t) => (sp.voice ?? 0) === t.voice || !['slur', 'gliss', 'trill'].includes(sp.kind));
    const highest = st.sky ? st.sky.aboveAt(x0, x1) : Math.min(top, ...toks.map((t) => t.y));
    const lowest = st.sky ? st.sky.belowAt(x0, x1) : Math.max(bottom, ...toks.map((t) => t.y + t.h));
    let box: [number, number, number, number] | null = null;

    switch (sp.kind) {
      case 'hairpin': {
        const dynAt = (pos: number) => dyns.some((d: Dynamic) => d.pos === pos);
        if (starts && dynAt(sp.from)) x0 += 16;
        if (ends && dynAt(sp.to)) x1 = st.xAt(sp.to) - 14;
        if (x1 - x0 < 8) x1 = x0 + 8;
        // the same line the dynamics sit on, centred on their glyphs, under any lyrics
        const marked = st.dynY?.(sp.from) ?? st.dynY?.(sp.to);
        const y = marked !== undefined ? marked - 10 : Math.max(bottom + 32, lowest + 24, (st.textFloor ?? -Infinity) + 16) - 6;
        const frac = (p: number) => (sp.to > sp.from ? (p - sp.from) / (sp.to - sp.from) : 1);
        const open = (p: number) => HAIRPIN * (sp.cresc ? frac(p) : 1 - frac(p));
        const [h0, h1] = [open(segFrom), open(segTo)];
        stroke(g, `M${x1} ${y - h1}L${x0} ${y - h0}M${x0} ${y + h0}L${x1} ${y + h1}`);
        if (sp.niente) {
          const at = sp.cresc ? (starts ? x0 - 3 : null) : ends ? x1 + 3 : null;
          if (at !== null) el(g, 'circle', { cx: at, cy: y, r: 2.6, fill: 'none', stroke: INK, 'stroke-width': 1.1, class: 'st' });
        }
        box = [x0, y - HAIRPIN, x1, y + HAIRPIN];
        break;
      }
      case 'ottava': {
        const above = (sp.octaves ?? 1) > 0;
        const y = above ? Math.min(top - 22, highest - 12) : Math.max(bottom + 30, lowest + 18);
        const label = starts ? (OTTAVA_TEXT[sp.octaves ?? 1] ?? '8va') : `(${Math.abs(sp.octaves ?? 1) === 2 ? 15 : 8})`;
        el(g, 'text', { x: x0, y: y + 5, class: 't-ottava', fill: INK }, label);
        const lx = x0 + label.length * 6.4 + 4;
        const hook = above ? 8 : -8;
        if (x1 > lx) stroke(g, `M${lx} ${y}L${x1} ${y}${ends ? `l0 ${hook}` : ''}`, 1.1, '4 3');
        box = [x0, y - 10, Math.max(x1, lx), y + 10];
        break;
      }
      case 'pedal': {
        const y = st.floor !== undefined ? st.floor + 30 : Math.max(bottom + 58, lowest + 44);
        if (starts) el(g, 'text', { x: x0, y, class: 't-pedal', fill: INK }, '');
        const lx = starts ? x0 + 30 : x0;
        if (x1 > lx) stroke(g, `M${lx} ${y}L${x1} ${y}${ends ? 'l0 -10' : ''}`, 1.2);
        box = [x0, y - 16, Math.max(x1, lx), y + 4];
        break;
      }
      case 'trill': {
        const y = Math.min(top - 18, highest - 10);
        if (starts) el(g, 'text', { x: x0 - 2, y: y + 6, class: 't-trill', fill: INK }, '');
        const lx = starts ? x0 + 18 : x0;
        if (x1 > lx + 6) {
          // a wavy line: half waves of 3 units up and down
          let d = `M${lx} ${y}`;
          for (let x = lx, up = true; x < x1; x += 3, up = !up) d += `Q${x + 1.5} ${y + (up ? -3.2 : 3.2)} ${Math.min(x + 3, x1)} ${y}`;
          stroke(g, d, 1.1);
        }
        box = [x0, y - 12, Math.max(x1, lx), y + 6];
        break;
      }
      case 'line': {
        const y = Math.min(top - 18, highest - 10);
        let lx = x0;
        if (starts && sp.text) {
          el(g, 'text', { x: x0, y: y + 4, class: 't-line', fill: INK }, sp.text);
          lx = x0 + sp.text.length * 6 + 6;
        }
        if (x1 > lx) stroke(g, `M${lx} ${y}L${x1} ${y}${ends ? 'l0 6' : ''}`, 1.1, sp.dashed ? '5 3' : undefined);
        box = [x0, y - 10, Math.max(x1, lx), y + 8];
        break;
      }
      case 'gliss': {
        const notes = toks.filter((t) => t.evId);
        const a = starts ? notes.find((t) => t.pos === sp.from) ?? notes[0] : undefined;
        const b = ends ? [...notes].reverse().find((t) => t.evId !== a?.evId) : undefined;
        const ya = a ? headY(a) : b ? headY(b) : (top + bottom) / 2;
        const yb = b ? headY(b) : ya;
        const gx0 = a ? a.x + a.w + 3 : x0;
        const gx1 = b ? b.x - 5 : x1;
        if (gx1 <= gx0) break;
        stroke(g, `M${gx0} ${ya}L${gx1} ${yb}`, 1.2);
        const angle = (Math.atan2(yb - ya, gx1 - gx0) * 180) / Math.PI;
        if (gx1 - gx0 > 40) el(g, 'text', { x: (gx0 + gx1) / 2, y: (ya + yb) / 2 - 3, class: 't-gliss', fill: INK, 'text-anchor': 'middle', transform: `rotate(${angle.toFixed(1)} ${((gx0 + gx1) / 2).toFixed(1)} ${((ya + yb) / 2).toFixed(1)})` }, 'gliss.');
        box = [gx0, Math.min(ya, yb) - 8, gx1, Math.max(ya, yb) + 4];
        break;
      }
      case 'slur': {
        const notes = toks.filter((t) => t.evId);
        if (!notes.length) break;
        const a = starts ? notes[0] : undefined;
        const b = ends ? notes[notes.length - 1] : undefined;
        if (a && b && a.evId === b.evId && starts && ends) break;
        // upper voice above, lower voice below; one voice: on the notehead side of most stems
        const below = own.curve ? own.curve === 'down' : multi ? (sp.voice ?? 0) % 2 === 1 : notes.filter((t) => t.up).length >= notes.length / 2;
        below0 = below;
        const endY = (t: TokenGeo) => (below ? (t.up === false ? t.y + t.h + 3 : (t.headBottom ?? t.y + t.h) + 6) : t.up ? t.y - 3 : (t.headTop ?? t.y) - 6);
        const sx0 = a ? a.x + a.w / 2 : x0;
        const sx1 = b ? b.x + b.w / 2 : x1;
        const y0 = a ? endY(a) : endY(notes[0]);
        const y1 = b ? endY(b) : endY(notes[notes.length - 1]);
        if (sx1 - sx0 < 4) break;
        const inner = notes.filter((t) => t !== a && t !== b && t.x > sx0 && t.x < sx1);
        const lift = Math.min(26, Math.max(7, (sx1 - sx0) * 0.1));
        const dir = below ? 1 : -1;
        const base = below ? Math.max(y0, y1) : Math.min(y0, y1);
        // the curve must clear the notes it passes over
        const clear = inner.length ? (below ? Math.max(...inner.map(endY)) + 2 : Math.min(...inner.map(endY)) - 2) : base;
        const peak = below ? Math.max(base + lift, clear) : Math.min(base - lift, clear);
        const cy = base + (peak - base) / 0.75;
        const [c1x, c2x] = [sx0 + (sx1 - sx0) * 0.25, sx0 + (sx1 - sx0) * 0.75];
        const t = 1.7 * dir;
        el(g, 'path', {
          class: 'fl',
          fill: INK,
          d: `M${sx0.toFixed(2)} ${y0.toFixed(2)}C${c1x.toFixed(2)} ${(cy + (y0 - base)).toFixed(2)} ${c2x.toFixed(2)} ${(cy + (y1 - base)).toFixed(2)} ${sx1.toFixed(2)} ${y1.toFixed(2)}C${c2x.toFixed(2)} ${(cy + (y1 - base) - t).toFixed(2)} ${c1x.toFixed(2)} ${(cy + (y0 - base) - t).toFixed(2)} ${sx0.toFixed(2)} ${y0.toFixed(2)}Z`,
        });
        box = [sx0, Math.min(y0, y1, peak) - 3, sx1, Math.max(y0, y1, peak) + 3];
        break;
      }
    }
    if (!box) {
      g.remove();
      continue;
    }
    const [bx0, by0, bx1, by1] = box;
    // a generous invisible box makes thin lines easy to click
    el(g, 'rect', { class: 'hit', x: bx0 - 2, y: by0 - 3, width: bx1 - bx0 + 4, height: by1 - by0 + 6, fill: 'transparent' });
    const [ox, oy] = [own.dx ?? 0, own.dy ?? 0];
    out.push({ id: sp.id, flowId: st.flowId, staffKey: st.staffKey, page: st.page, x: bx0 + ox, y: by0 + oy, w: bx1 - bx0, h: by1 - by0, ...(below0 !== undefined ? { below: below0 } : {}) });
  }
}

const headY = (t: TokenGeo) => ((t.headTop ?? t.y) + (t.headBottom ?? t.y + t.h)) / 2;

export type { Spanner };
