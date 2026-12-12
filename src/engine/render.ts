/**
 * Solfa's own engraving renderer: SMuFL glyphs straight to SVG, no VexFlow. Same `Plan` in,
 * same `Geometry` out, so the UI (selection, caret, playhead, menus) cannot tell the difference.
 */
import { CHORD_FINGERS, chordKeys, nameChord } from '../model/chordsym';
import { tremStrokes } from '../model/ornaments';
import { kitItemOf } from '../model/instruments';
import { propReader } from '../model/props';
import { keyAlter, midiOf, sortPitches } from '../model/pitch';
import { ottavaAt } from '../model/spanners';
import { barMap } from '../model/time';
import { clefAt, staffShift, toWritten, writtenFifths } from '../model/transpose';
import { JUMP_TEXT, WHOLE, val, type Artic, type Clef, type Cue, type Flow, type Ossia, type NoteEvent, type Pitch, type Project } from '../model/types';
import { dynGlyphs, xAt, type BarGeo, type Geometry, type Plan, type TokenGeo } from './layout';
import type { Token } from './notate';
import { drawSpanners } from './spanners';
import { ACCIDENTAL, FLAG_FOR, GLYPH, HEAD_FOR, REST_FOR, RULE, gw } from './smufl';
import { Skyline, colExtra } from './spacing';

const NS = 'http://www.w3.org/2000/svg';
const INK = '#1b1712';

/* ───────── svg helpers ───────── */

type Attrs = Record<string, string | number | undefined>;
function el(parent: Element, tag: string, attrs: Attrs): SVGElement {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) n.setAttribute(k, typeof v === 'number' ? v.toFixed(2) : v);
  parent.appendChild(n);
  return n;
}
function txt(parent: Element, x: number, y: number, s: string, cls: string, anchor = 'start', data?: Record<string, string>) {
  const n = el(parent, 'text', { x, y, class: cls, 'text-anchor': anchor, fill: INK });
  if (data) for (const [k, v] of Object.entries(data)) n.setAttribute(`data-${k}`, v);
  n.textContent = s;
  return n;
}
/** A music glyph: 40px Bravura text, registered on the staff grid. */
const glyph = (parent: Element, x: number, y: number, g: string, data?: Record<string, string>) => txt(parent, x, y, g, 'mus', 'start', data);
const line = (parent: Element, x1: number, y1: number, x2: number, y2: number, w: number) =>
  el(parent, 'line', { x1, y1, x2, y2, stroke: INK, 'stroke-width': w });
const rect = (parent: Element, x: number, y: number, w: number, h: number) => el(parent, 'rect', { x, y, width: w, height: h, fill: INK });

/* ───────── chord keyboards ───────── */

const KEY_W = 13;
const KEY_H = 42;
const BLACK_W = 8;
const BLACK_H = 26;
const DOT = 4.9;
const WHITE_PC = [0, 2, 4, 5, 7, 9, 11];
/** black keys: pitch class → the white key (0–6) it sits to the right of */
const BLACK_AFTER: Record<number, number> = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5 };
const PRESSED = '#e2421f';

const KEYBOARD_W = 7 * KEY_W;

interface KeyboardSpec {
  /** pressed keys as semitones above the keyboard's first C, each with the number shown on it */
  keys: { at: number; n?: number }[];
  /** how many octaves are drawn (default 1) */
  octaves?: number;
  /** left hand's key of a slash chord (semitones above the first C): a ring */
  bass?: number;
  /** names written under each octave's C key (`C3`, `C4` …) */
  cNames?: string[];
  /** chord name, right-aligned under the keys */
  name?: string;
}

/** Piano keys from a C upwards with some of them pressed; `scale` shrinks the diagram into a narrow space. */
function keyboard(parent: Element, x0: number, y0: number, spec: KeyboardSpec, scale = 1) {
  const g = el(parent, 'g', { class: 'kbd', transform: `translate(${x0.toFixed(2)} ${y0.toFixed(2)}) scale(${scale.toFixed(3)})` });
  const octaves = spec.octaves ?? 1;
  const pressed = new Set(spec.keys.map((k) => k.at));
  const centre = (at: number) => {
    const o = Math.floor(at / 12) * KEYBOARD_W;
    const p = at % 12;
    return p in BLACK_AFTER ? { cx: o + (BLACK_AFTER[p] + 1) * KEY_W, cy: BLACK_H - DOT - 2 } : { cx: o + (WHITE_PC.indexOf(p) + 0.5) * KEY_W, cy: KEY_H - DOT - 2.5 };
  };
  for (let o = 0; o < octaves; o++) {
    const x = o * KEYBOARD_W;
    for (let i = 0; i < 7; i++)
      el(g, 'rect', { x: x + i * KEY_W, y: 0, width: KEY_W, height: KEY_H, fill: pressed.has(o * 12 + WHITE_PC[i]) ? '#ffd9cf' : '#fffdf7', stroke: INK, 'stroke-width': 0.8 });
    for (const after of Object.values(BLACK_AFTER)) el(g, 'rect', { x: x + (after + 1) * KEY_W - BLACK_W / 2, y: 0, width: BLACK_W, height: BLACK_H, fill: INK });
    // each octave starts at a heavier line with its C named underneath
    if (o) el(g, 'line', { x1: x, y1: 0, x2: x, y2: KEY_H + 3, stroke: INK, 'stroke-width': 1.6 });
    if (spec.cNames?.[o]) el(g, 'text', { x: x + 1, y: KEY_H + 9.5, class: 't-octave-key', fill: INK }).textContent = spec.cNames[o];
  }
  for (const k of spec.keys) {
    const { cx, cy } = centre(k.at);
    el(g, 'circle', { cx, cy, r: DOT, fill: PRESSED, stroke: '#fffdf7', 'stroke-width': 0.8 });
    if (k.n !== undefined) el(g, 'text', { x: cx, y: cy + 2.9, class: k.n > 9 ? 't-finger-key small' : 't-finger-key', 'text-anchor': 'middle', fill: '#fff' }).textContent = String(k.n);
  }
  if (spec.bass !== undefined) {
    const { cx, cy } = centre(spec.bass);
    const tone = pressed.has(spec.bass);
    el(g, 'circle', { cx, cy, r: tone ? DOT + 1.9 : DOT - 0.6, fill: tone ? 'none' : '#fffdf7', stroke: tone ? INK : PRESSED, 'stroke-width': 1.3 });
  }
  if (spec.name) el(g, 'text', { x: octaves * KEYBOARD_W, y: KEY_H + 9.5, class: 't-chord-key', 'text-anchor': 'end', fill: INK }).textContent = spec.name;
}

/* ───────── pitch → staff position ───────── */

/** Diatonic index of the written pitch (C0 = 0). */
const dia = (p: { step: number; octave: number }) => p.octave * 7 + p.step;
/** Diatonic index sitting on each clef's top line. */
const TOP: Record<Clef, number> = { treble: 38, bass: 26, alto: 32, tenor: 30, treble8vb: 38, perc: 38 };
/** y (engraving units from the staff's top line) of a written pitch. */
const yOf = (clef: Clef, p: { step: number; octave: number }) => (TOP[clef] - dia(p)) * 5;

/** Key signature accidental columns, as diatonic indices on the treble staff. */
const SHARPS_TREBLE = [38, 35, 39, 36, 33, 37, 34];
const FLATS_TREBLE = [34, 37, 33, 36, 32, 35, 31];
const CLEF_KEY_OFFSET: Record<Clef, number> = { treble: 0, treble8vb: 0, bass: -12, alto: -7, tenor: -9, perc: 0 };
const TENOR_SHARPS = [24, 28, 25, 29, 26, 30, 27];
function keySigSlots(clef: Clef, fifths: number): { d: number; alter: number }[] {
  const n = Math.min(7, Math.abs(fifths));
  const table = fifths > 0 ? (clef === 'tenor' ? TENOR_SHARPS : SHARPS_TREBLE.map((d) => d + CLEF_KEY_OFFSET[clef])) : FLATS_TREBLE.map((d) => d + CLEF_KEY_OFFSET[clef]);
  return table.slice(0, n).map((d) => ({ d, alter: Math.sign(fifths) }));
}

const CLEF_GLYPH: Record<Clef, [string, number]> = {
  treble: [GLYPH.gClef, 30],
  treble8vb: [GLYPH.gClef8vb, 30],
  bass: [GLYPH.fClef, 10],
  alto: [GLYPH.cClef, 20],
  tenor: [GLYPH.cClef, 10],
  perc: ['\ue069', 20],
};

const ARTIC_GLYPH: Record<Artic, [string, string]> = {
  staccato: [GLYPH.staccatoAbove, GLYPH.staccatoBelow],
  accent: [GLYPH.accentAbove, GLYPH.accentBelow],
  tenuto: [GLYPH.tenutoAbove, GLYPH.tenutoBelow],
  marcato: [GLYPH.marcatoAbove, GLYPH.marcatoBelow],
  fermata: [GLYPH.fermataAbove, GLYPH.fermataAbove],
};

const TUPLET_DIGITS = ['', '', '', '', '', '', '', '', '', ''];
const tupletNum = (n: number) => String(n).split('').map((c) => TUPLET_DIGITS[+c]).join('');

/* ───────── laid-out notes ───────── */

interface Laid {
  tok: Token;
  ev?: NoteEvent;
  /** written noteheads, lowest y (highest pitch) first */
  heads: { y: number; flip: boolean; p: Pitch }[];
  x: number;
  headW: number;
  up: boolean;
  /** top line of the staff the note is drawn on (another staff when cross-staff) */
  top: number;
  /** y of the stem tip (set by beaming) */
  tip?: number;
  stemX?: number;
  beamed: boolean;
}

/* ───────── the renderer ───────── */

export function drawPageSolfa(plan: Plan, project: Project, pageIdx: number, host: HTMLElement): Geometry {
  host.innerHTML = '';
  const geo: Geometry = { bars: [], spans: [] };
  const page = plan.pages[pageIdx];
  if (!page) return geo;
  const svg = document.createElementNS(NS, 'svg') as SVGSVGElement;
  svg.setAttribute('viewBox', `0 0 ${plan.W} ${plan.H}`);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.setAttribute('pointer-events', 'auto');
  svg.style.display = 'block';
  svg.classList.add('solfa-ink');
  host.appendChild(svg);
  const prop = propReader(project, plan.layoutId);

  for (const t of page.texts) txt(svg, t.x, t.y, t.text, t.cls, t.anchor);

  const refs = plan.staves;
  for (const sys of page.systems) drawSystem(sys, project.flows[sys.flowIdx]);
  return geo;

  function drawSystem(sys: Plan['pages'][number]['systems'][number], flow: Flow) {
    const tracks = refs.map((r) => flow.tracks[r.key]);
    const allBars = barMap(flow);
    const evMaps = tracks.map((t) => new Map((t?.events ?? []).map((e) => [e.id, e])));
    const staffTop = (i: number) => sys.y + (sys.tops?.[i] ?? i * plan.staffDist);
    const sysBottom = staffTop(refs.length - 1) + 40;
    const pendingTie = new Map<string, Laid>();
    /** the ink profile of each staff across the system */
    const shelves = refs.map((_, si) => new Skyline(staffTop(si), staffTop(si) + 40));
    /** lyrics and dynamics wait until the system's ink is complete, then sit under it */
    const lyricQ: { si: number; x: number; text: string }[] = [];
    const dynQ: { si: number; gBar: BarGeo; d: { id: string; pos: number; text: string }; dx: number; dy: number }[] = [];
    const techQ: { si: number; gBar: BarGeo; t: { id: string; pos: number; text: string }; dx: number; dy: number }[] = [];
    const figQ: { si: number; gBar: BarGeo; f: { id: string; pos: number; text: string }; dx: number; dy: number }[] = [];
    const cueQ: { si: number; gBar: BarGeo; c: Cue; from: number; to: number }[] = [];
    const ossiaQ: { si: number; gBar: BarGeo; o: Ossia }[] = [];

    sys.bars.forEach((bar) => {
      const { info } = bar;
      const clefs = refs.map((r, si) => clefAt(tracks[si], info.index, r.clef));
      const shifts = refs.map((r, si) => staffShift(r.ins, clefs[si], plan.transposed));
      const fifths = shifts.map((sh) => writtenFifths(info.fifths, sh));
      const rep = flow.repeats?.find((x) => x.bar === info.index);

      /* staff lines */
      refs.forEach((_r, si) => {
        for (let l = 0; l <= 4; l++) line(svg, bar.x, staffTop(si) + l * 10, bar.x + bar.w, staffTop(si) + l * 10, RULE.staffLine);
      });

      /* barlines (right edge; grand staves joined) */
      refs.forEach((r, si) => {
        if (r.staff !== 0) return;
        const y0 = staffTop(si);
        const y1 = staffTop(si + r.nStaves - 1) + 40;
        const xR = bar.x + bar.w;
        if (bar.last || rep?.end) {
          rect(svg, xR - RULE.thickBarline, y0, RULE.thickBarline, y1 - y0);
          line(svg, xR - RULE.thickBarline - 4, y0, xR - RULE.thickBarline - 4, y1, RULE.barline);
          if (rep?.end && !bar.last)
            refs.forEach((_q, sj) => {
              if (sj < si || sj >= si + r.nStaves) return;
              el(svg, 'circle', { cx: xR - RULE.thickBarline - 9, cy: staffTop(sj) + 15, r: 2, fill: INK });
              el(svg, 'circle', { cx: xR - RULE.thickBarline - 9, cy: staffTop(sj) + 25, r: 2, fill: INK });
            });
        } else line(svg, xR, y0, xR, y1, RULE.barline);
        if (rep?.start) {
          rect(svg, bar.x, y0, RULE.thickBarline, y1 - y0);
          line(svg, bar.x + RULE.thickBarline + 3, y0, bar.x + RULE.thickBarline + 3, y1, RULE.barline);
          refs.forEach((_q, sj) => {
            if (sj < si || sj >= si + r.nStaves) return;
            el(svg, 'circle', { cx: bar.x + RULE.thickBarline + 8, cy: staffTop(sj) + 15, r: 2, fill: INK });
            el(svg, 'circle', { cx: bar.x + RULE.thickBarline + 8, cy: staffTop(sj) + 25, r: 2, fill: INK });
          });
        }
      });

      /* clef, key, time */
      let headerX = bar.x + (rep?.start ? 12 : 0) + 6;
      const clefChanged = (si: number) => info.index > 0 && clefs[si] !== clefAt(tracks[si], info.index - 1, refs[si].clef);
      if (bar.first || clefs.some((_, si) => clefChanged(si))) {
        refs.forEach((_r, si) => {
          if (!bar.first && !clefChanged(si)) return;
          const [g, cy] = CLEF_GLYPH[clefs[si]];
          const small = !bar.first;
          const t = glyph(svg, headerX, staffTop(si) + cy, g);
          if (small) t.setAttribute('class', 'mus small');
        });
        headerX += Math.max(...clefs.map(([, _]) => 0), gw(GLYPH.gClef)) + 6;
      }
      const drawKey = bar.first ? refs.some((_, si) => fifths[si] !== 0) : bar.showKey;
      if (drawKey) {
        let wmax = 0;
        refs.forEach((_r, si) => {
          if (clefs[si] === 'perc') return;
          let x = headerX;
          const prev = bar.first ? 0 : writtenFifths(bar.prevFifths, shifts[si]);
          const now = fifths[si];
          // cancel what is leaving, then state the new key
          if (!bar.first && prev && (Math.sign(prev) !== Math.sign(now) || Math.abs(now) < Math.abs(prev))) {
            const gone = Math.sign(now) === Math.sign(prev) ? keySigSlots(clefs[si], prev).slice(Math.abs(now)) : keySigSlots(clefs[si], prev);
            for (const slot of gone) {
              glyph(svg, x, staffTop(si) + (TOP[clefs[si]] - slot.d) * 5, GLYPH.natural);
              x += gw(GLYPH.natural) + 1.5;
            }
            x += 3;
          }
          for (const slot of keySigSlots(clefs[si], now)) {
            const g = slot.alter > 0 ? GLYPH.sharp : GLYPH.flat;
            glyph(svg, x, staffTop(si) + (TOP[clefs[si]] - slot.d) * 5, g);
            x += gw(g) + 1.5;
          }
          wmax = Math.max(wmax, x - headerX);
        });
        headerX += wmax + 8;
      }
      if (bar.showTime) {
        const numS = String(info.meter.num).split('').map((c) => GLYPH.timeDigits[+c]).join('');
        const denS = String(info.meter.den).split('').map((c) => GLYPH.timeDigits[+c]).join('');
        const wN = gw(numS);
        const wD = gw(denS);
        const wT = Math.max(wN, wD);
        refs.forEach((_r, si) => {
          glyph(svg, headerX + (wT - wN) / 2, staffTop(si) + 10, numS);
          glyph(svg, headerX + (wT - wD) / 2, staffTop(si) + 30, denS);
        });
        headerX += wT + 8;
      }
      const noteX = Math.max(headerX + 4, bar.x + bar.pad * 0.9);

      /* a multi-bar rest: the H-bar and its count stand for the whole silent stretch */
      if (bar.multi) {
        refs.forEach((r, si) => {
          const top = staffTop(si);
          const hx0 = noteX + 4;
          const hx1 = bar.x + bar.w - 12;
          rect(svg, hx0, top + 16, hx1 - hx0, 8);
          line(svg, hx0, top + 10, hx0, top + 30, RULE.barline);
          line(svg, hx1, top + 10, hx1, top + 30, RULE.barline);
          const label = String(bar.multi).split('').map((c) => GLYPH.timeDigits[+c]).join('');
          glyph(svg, (hx0 + hx1) / 2 - gw(label) / 2, top - 8, label);
          shelves[si].add(hx0, hx1, top - 24, top + 30);
          geo.bars.push({
            flowId: flow.id,
            staffKey: r.key,
            bar: info.index,
            start: info.start,
            len: info.len,
            x: bar.x,
            w: bar.w,
            noteX,
            top,
            bottom: top + 40,
            sysTop: sys.y,
            sysBottom,
            page: pageIdx,
            tokens: [{ evId: null, flowId: flow.id, staffKey: r.key, pos: info.start, dur: info.len, rest: true, fullBar: true, voice: 0, x: (hx0 + hx1) / 2, y: top + 10, w: 20, h: 20, page: pageIdx }],
            clef: clefs[si],
            shift: shifts[si],
            fifths: fifths[si],
            tuplets: [],
          });
        });
        if (bar.first && info.index > 0 && plan.barNumbers) txt(svg, bar.x + 16, sys.y - 16, String(info.number), 't-barno');
        return;
      }

      /* rhythmic columns shared by the staves of this bar */
      const cols = new Map<number, number>();
      bar.tokens.forEach((staffToks, si) =>
        staffToks.forEach((t) => {
          if (t.fullBar) return;
          const ev = t.evId ? evMaps[si].get(t.evId) : undefined;
          const extra = ev ? colExtra(ev, info.fifths, t.first) : 0;
          cols.set(t.pos, Math.max(cols.get(t.pos) ?? 0, extra));
        }),
      );
      const order = [...cols.keys()].sort((a, b) => a - b);
      const natural = order.map((c, i) => {
        const gap = (order[i + 1] ?? info.start + info.len) - c;
        return Math.max(20, 19 * Math.pow(gap / val(16), 0.55)) + (cols.get(c) ?? 0);
      });
      const avail = bar.x + bar.w - 10 - noteX;
      const scale = natural.length ? Math.max(0.5, avail / natural.reduce((a, b) => a + b, 0)) : 1;
      const colX = new Map<number, number>();
      {
        let x = noteX;
        order.forEach((c, i) => {
          colX.set(c, x + (cols.get(c) ?? 0) * scale);
          x += natural[i] * scale;
        });
      }

      /* notes, staff by staff */
      refs.forEach((r, si) => {
        const clef = clefs[si];
        const track = tracks[si];
        const multi = new Set(bar.tokens[si].map((t) => t.voice)).size > 1;
        const laids: Laid[] = [];
        const tupletsById = new Map((track?.tuplets ?? []).map((t) => [t.id, t]));

        /* accidental state through the bar: key signature, then what has sounded */
        const state = new Map<string, number>();
        const shown = new Set<string>();
        const keyAlterOf = (step: number) => keyAlter(fifths[si], step);
        // steps altered in the previous bar (courtesy naturals), per player
        const before = new Map<number, number>();
        if (info.index > 0) {
          const from = allBars[info.index - 1].start;
          refs.forEach((q, qi) => {
            if (q.playerId !== r.playerId) return;
            for (const e of tracks[qi]?.events ?? []) {
              if (e.pos < from || e.pos >= info.start) continue;
              for (const p of e.pitches) {
                const w = toWritten(p, shifts[qi], info.fifths);
                if (w.alter !== keyAlter(writtenFifths(info.fifths, shifts[qi]), w.step)) before.set(w.step, w.alter);
              }
            }
          });
        }

        // a bar wholly given to a cue keeps its rests off the staff
        const cueHere = (track?.cues ?? []).some(
          (c) =>
            c.pos < info.start + info.len &&
            c.pos + c.dur > info.start &&
            !(track?.events ?? []).some((e) => e.pos < Math.min(c.pos + c.dur, info.start + info.len) && e.pos + e.dur > Math.max(c.pos, info.start)) &&
            (flow.tracks[`${c.from.playerId}:${c.from.staff}`]?.events ?? []).some((e) => (e.voice ?? 0) === 0 && e.pos >= Math.max(c.pos, info.start) && e.pos < Math.min(c.pos + c.dur, info.start + info.len)),
        );
        for (const tok of bar.tokens[si]) {
          const ev = tok.evId ? evMaps[si].get(tok.evId) : undefined;
          const x = tok.fullBar ? noteX + (bar.x + bar.w - noteX) / 2 - 6 : (colX.get(tok.pos) ?? noteX);
          if (!ev) {
            if (tok.fullBar && cueHere) continue;
            /* rest */
            const g = tok.fullBar ? GLYPH.restWhole : REST_FOR(tok.base);
            const baseY = staffTop(si) + (tok.fullBar || tok.base >= val(1) ? 10 : 20);
            const off = multi ? (tok.voice % 2 === 0 ? -10 : 15) : 0;
            const t = glyph(svg, x, baseY + off, g);
            if (multi) t.setAttribute('opacity', '0.92');
            for (let k = 0; k < tok.dots; k++) glyph(svg, x + gw(g) + 3 + k * 6, staffTop(si) + 15 + off, GLYPH.dot);
            laids.push({ tok, heads: [], x, headW: gw(g), up: true, top: staffTop(si), beamed: false });
            continue;
          }
          const own = prop(ev.id);
          // cross-staff: drawn on the neighbouring staff of the same instrument, beamed with its own voice
          const home = si - r.staff;
          const want = own.cross === 'up' ? si - 1 : own.cross === 'down' ? si + 1 : si;
          const di = own.cross && want >= home && want < home + r.nStaves ? want : si;
          const dTop = staffTop(di);
          const dClef = clefs[di];
          const ott = ottavaAt(track, tok.pos);
          const written = sortPitches(ev.pitches).map((p) => {
            const w = toWritten(p, shifts[si], info.fifths);
            return { ...w, octave: w.octave - ott, src: p };
          });
          // unpitched percussion sits on the middle line — unless a kit maps staff positions
          const ys =
            r.ins.perc !== undefined && !r.ins.kit ? written.map(() => dTop + 20) : written.map((w) => dTop + yOf(dClef, w));
          const up = own.stem ? own.stem === 'up' : multi ? tok.voice % 2 === 0 : r.ins.kit ? true : (ys[0] + ys[ys.length - 1]) / 2 > dTop + 20;
          const headG = HEAD_FOR(tok.base);
          const headW = gw(headG);

          /* seconds flip to the other side of the stem */
          const heads = written.map((w, i) => ({ y: ys[i], flip: false, p: w as Pitch }));
          const sorted = [...heads].sort((a, b) => (up ? b.y - a.y : a.y - b.y));
          for (let i = 1; i < sorted.length; i++) if (Math.abs(sorted[i].y - sorted[i - 1].y) <= 5 && !sorted[i - 1].flip) sorted[i].flip = true;

          /* accidentals: compare with the running state (never on unpitched staves) */
          const accs: { g: string; y: number }[] = [];
          for (const h of r.ins.perc !== undefined ? [] : heads) {
            const w = h.p;
            const id = `${w.step}/${w.octave}`;
            const cur = state.has(id) ? state.get(id)! : keyAlterOf(w.step);
            let need = w.alter !== cur && !tok.tiePrev;
            // courtesy: back in the key right after a bar that altered this step
            if (!need && !tok.tiePrev && before.has(w.step) && before.get(w.step) !== w.alter && w.alter === keyAlterOf(w.step) && !shown.has(id)) need = true;
            if (need) {
              accs.push({ g: ACCIDENTAL[w.alter] ?? GLYPH.natural, y: h.y });
              shown.add(id);
            }
            state.set(id, w.alter);
          }
          let accX = x - 3;
          for (const a of accs.sort((p, q) => p.y - q.y)) {
            accX -= gw(a.g) + 1.5;
          }
          {
            let ax = accX;
            for (const a of accs.sort((p, q) => p.y - q.y)) {
              glyph(svg, ax, a.y, a.g);
              ax += gw(a.g) + 1.5;
            }
          }

          /* ledger lines */
          const top = dTop;
          for (const h of heads) {
            const rel = h.y - top;
            const hx = x + (h.flip ? (up ? headW : -headW) : 0);
            if (rel < -5) for (let yy = -10; yy >= rel; yy -= 10) line(svg, hx - 4, top + yy, hx + headW + 4, top + yy, RULE.ledger);
            if (rel > 45) for (let yy = 50; yy <= rel; yy += 10) line(svg, hx - 4, top + yy, hx + headW + 4, top + yy, RULE.ledger);
          }

          /* heads */
          const g = el(svg, 'g', { class: 'note', id: `vf-${ev.id}_${tok.pos}` });
          if (own.hidden) g.setAttribute('opacity', '0');
          for (const h of heads) {
            const hx = x + (h.flip ? (up ? headW - RULE.stem : -(headW - RULE.stem)) : 0);
            const kitHead = r.ins.kit ? kitItemOf(r.ins, h.p)?.head : undefined;
            glyph(g, hx, h.y, kitHead === 'x' ? '' : headG);
          }
          /* dots */
          const dotX = x + headW + (heads.some((h) => h.flip && up) ? headW : 0) + 3;
          for (let k = 0; k < tok.dots; k++)
            for (const h of new Set(heads.map((hh) => Math.floor((hh.y - top) / 10) * 10 + 5))) glyph(g, dotX + k * 6, top + (h as number), GLYPH.dot);

          /* grace notes */
          if (ev.graces?.length && tok.first) {
            let gx = accX - ev.graces.length * 13 - 2;
            for (const chord of ev.graces) {
              const ps = sortPitches(chord).map((p) => toWritten(p, shifts[si], info.fifths));
              const gys = ps.map((w) => top + yOf(clef, w));
              for (const gy of gys) txt(svg, gx, gy, GLYPH.headBlack, 'mus grace');
              const gy0 = Math.min(...gys);
              line(svg, gx + headW * 0.65 - 0.5, gy0 - 22, gx + headW * 0.65 - 0.5, Math.max(...gys), RULE.stem * 0.8);
              if (ev.graces.length === 1) line(svg, gx - 2, gy0 - 12, gx + headW * 0.65 + 4, gy0 - 18, 1);
              gx += 13;
            }
          }

          laids.push({ tok, ev, heads, x, headW, up, top: dTop, beamed: false });
        }

        /* stems, flags, beams per voice */
        const byVoice = new Map<number, Laid[]>();
        for (const l of laids) byVoice.set(l.tok.voice, [...(byVoice.get(l.tok.voice) ?? []), l]);
        for (const [v, list] of byVoice) {
          const notes = list.filter((l) => l.ev);
          /* beam groups */
          const bound = beamBounds(info.start, info.len, info.meter.num, info.meter.den, !!info.lead);
          const groups: Laid[][] = [];
          let cur: Laid[] = [];
          let curBound = -1;
          for (const l of notes) {
            const bIdx = bound.findIndex((b, i) => l.tok.pos >= b && l.tok.pos < (bound[i + 1] ?? Infinity));
            const beamable = l.tok.base < val(4) && !(l.ev && prop(l.ev.id).beam === 'none');
            if (!beamable || bIdx !== curBound || (l.ev && prop(l.ev.id).beam === 'break')) {
              if (cur.length > 1) groups.push(cur);
              cur = [];
              curBound = bIdx;
            }
            if (beamable) cur.push(l);
            else curBound = -2;
          }
          if (cur.length > 1) groups.push(cur);

          /* wider conventional groups: six plain eighths fill a 3/4 bar; four fill a half of 4/4 (2/4, 2/2) */
          const plain8 = (l: Laid) => !!l.ev && l.tok.base === val(8) && !l.tok.dots && !l.tok.tuplet;
          const merge = (from: number, to: number) => {
            const inside = groups.filter((grp) => grp[0].tok.pos >= from && grp[0].tok.pos < to);
            const toks = notes.filter((l) => l.tok.pos >= from && l.tok.pos < to);
            if (inside.length < 2 || !toks.every(plain8) || toks.length !== inside.reduce((a, g) => a + g.length, 0)) return;
            const joined = inside.flat();
            groups.splice(groups.indexOf(inside[0]), inside.length, joined);
          };
          if (!info.lead && info.meter.num === 3 && info.meter.den === 4) merge(info.start, info.start + info.len);
          if (!info.lead && info.meter.den <= 4 && info.meter.num % 2 === 0)
            for (let h = 0; h < info.len; h += val(2)) merge(info.start + h, info.start + h + val(2));
          const grouped = new Set(groups.flat());
          const forcedDir = multi ? (v % 2 === 0 ? true : false) : undefined;

          for (const l of notes) {
            if (l.tok.base >= val(1)) continue; // whole notes have no stem
            const up = forcedDir ?? l.up;
            const sx = up ? l.x + l.headW - RULE.stem / 2 : l.x + RULE.stem / 2;
            l.stemX = sx;
            if (grouped.has(l)) continue;
            const yNear = up ? Math.max(...l.heads.map((h) => h.y)) : Math.min(...l.heads.map((h) => h.y));
            const yFar = up ? Math.min(...l.heads.map((h) => h.y)) : Math.max(...l.heads.map((h) => h.y));
            let tip = yFar + (up ? -RULE.stemLen : RULE.stemLen);
            // a stem reaches the middle line when the note is far outside
            const mid = staffTop(si) + 20;
            if (up && tip > mid && yFar < staffTop(si) - 10) tip = mid;
            if (!up && tip < mid && yFar > staffTop(si) + 50) tip = mid;
            line(svg, sx, yNear + (up ? -2 : 2), sx, tip, RULE.stem);
            l.tip = tip;
            if (l.tok.base <= val(8)) glyph(svg, sx - (up ? 0 : 0), tip, FLAG_FOR(l.tok.base, up));
          }

          for (const grp of groups) {
            /* a group spanning two staves (cross-staff): flat beam in the gap, stems reach it from both sides */
            const mixed = new Set(grp.map((l) => l.top)).size > 1;
            const up = forcedDir ?? grp.filter((l) => l.up).length >= grp.length / 2;
            const first = grp[0];
            const last = grp[grp.length - 1];
            let y0: number;
            let y1: number;
            if (mixed) {
              const hi = Math.min(...grp.map((l) => l.top));
              const lo = Math.max(...grp.map((l) => l.top));
              y0 = y1 = (hi + 40 + lo) / 2;
              grp.forEach((l) => {
                l.up = Math.min(...l.heads.map((h) => h.y)) > y0;
                l.stemX = l.up ? l.x + l.headW - RULE.stem / 2 : l.x + RULE.stem / 2;
                l.beamed = true;
              });
            } else {
              grp.forEach((l) => {
                l.up = up;
                l.stemX = up ? l.x + l.headW - RULE.stem / 2 : l.x + RULE.stem / 2;
                l.beamed = true;
              });
              const far = (l: Laid) => (up ? Math.min(...l.heads.map((h) => h.y)) : Math.max(...l.heads.map((h) => h.y)));
              y0 = far(first) + (up ? -RULE.stemLen : RULE.stemLen);
              y1 = far(last) + (up ? -RULE.stemLen : RULE.stemLen);
              // clamp the slant and keep every stem long enough
              const slant = Math.max(-10, Math.min(10, y1 - y0));
              y1 = y0 + slant;
              for (const l of grp) {
                const t = y0 + ((l.stemX! - first.stemX!) / Math.max(1, last.stemX! - first.stemX!)) * (y1 - y0);
                const need = far(l) + (up ? -28 : 28);
                const over = up ? t - need : need - t;
                if (over > 0) {
                  y0 += up ? -over : over;
                  y1 += up ? -over : over;
                }
              }
            }
            const beamY = (xq: number) => y0 + ((xq - first.stemX!) / Math.max(1, last.stemX! - first.stemX!)) * (y1 - y0);
            for (const l of grp) {
              const lUp = mixed ? l.up : up;
              const yNear = lUp ? Math.max(...l.heads.map((h) => h.y)) : Math.min(...l.heads.map((h) => h.y));
              line(svg, l.stemX!, yNear + (lUp ? -2 : 2), l.stemX!, beamY(l.stemX!), RULE.stem);
              l.tip = beamY(l.stemX!);
            }
            /* primary + secondary beams */
            const level = (b: number) => (b <= val(128) ? 5 : b <= val(64) ? 4 : b <= val(32) ? 3 : b <= val(16) ? 2 : 1);
            const maxLevel = Math.max(...grp.map((l) => level(l.tok.base)));
            for (let lv = 1; lv <= maxLevel; lv++) {
              let i = 0;
              while (i < grp.length) {
                if (level(grp[i].tok.base) < lv) {
                  i++;
                  continue;
                }
                let j = i;
                while (j + 1 < grp.length && level(grp[j + 1].tok.base) >= lv) j++;
                const off = (lv - 1) * (RULE.beam + RULE.beamGap) * (up ? 1 : -1);
                if (j > i) beamRect(svg, grp[i].stemX!, beamY(grp[i].stemX!) + off, grp[j].stemX!, beamY(grp[j].stemX!) + off, up);
                else {
                  // a lone note at this level gets a stub toward its neighbour
                  const dir = i === 0 ? 1 : -1;
                  const x0 = grp[i].stemX!;
                  const x1 = x0 + dir * 8;
                  beamRect(svg, Math.min(x0, x1), beamY(Math.min(x0, x1)) + off, Math.max(x0, x1), beamY(Math.max(x0, x1)) + off, up);
                }
                i = j + 1;
              }
            }
          }

          /* tuplet brackets, innermost first */
          const levels = (tk: Token) => tk.tuplets ?? (tk.tuplet ? [tk.tuplet] : []);
          const voiceAll = list;
          for (let lv = Math.max(0, ...voiceAll.map((l) => levels(l.tok).length)) - 1; lv >= 0; lv--)
            for (let i = 0; i < voiceAll.length; ) {
              const id = levels(voiceAll[i].tok)[lv];
              let j = i + 1;
              while (id && j < voiceAll.length && levels(voiceAll[j].tok)[lv] === id) j++;
              const tp = id ? tupletsById.get(id) : undefined;
              if (tp) {
                const seg = voiceAll.slice(i, j);
                const below = multi ? v % 2 === 1 : seg.filter((l) => !l.up && l.ev).length > seg.filter((l) => l.ev).length / 2;
                const ys2 = seg.flatMap((l) => [...l.heads.map((h) => h.y), ...(l.tip !== undefined ? [l.tip] : [])]);
                const yB = below ? Math.max(staffTop(si) + 50, ...ys2.map((yy) => yy + 8)) : Math.min(staffTop(si) - 10, ...ys2.map((yy) => yy - 8));
                const x0 = seg[0].x - 2;
                const x1 = seg[seg.length - 1].x + seg[seg.length - 1].headW + 2;
                const label = tupletNum(tp.actual) + (isPlainRatio(tp) ? '' : '' + tupletNum(tp.normal));
                const lw = gw(label);
                const cx = (x0 + x1) / 2;
                const hook = below ? -5 : 5;
                line(svg, x0, yB - hook, x0, yB, 1.2);
                line(svg, x0, yB, cx - lw / 2 - 4, yB, 1.2);
                line(svg, cx + lw / 2 + 4, yB, x1, yB, 1.2);
                line(svg, x1, yB, x1, yB - hook, 1.2);
                glyph(svg, cx - lw / 2, yB + 5, label);
                shelves[si].add(x0, x1, yB - 8, yB + 8);
              }
              i = j;
            }
        }

        /* articulations; lyrics queue for the end of the system */
        for (const l of laids) {
          if (!l.ev || !l.tok.first) continue;
          const top = l.top;
          for (const a of l.ev.artics ?? []) {
            if (a === 'fermata') {
              if (!l.tok.tieNext) {
                const y = Math.min(top - 12, Math.min(...l.heads.map((h) => h.y)) - 15);
                glyph(svg, l.x - 2, y, GLYPH.fermataAbove);
                shelves[si].add(l.x - 4, l.x + 12, y - 12, y);
              }
              continue;
            }
            const aboveNote = !l.up;
            const yHead = aboveNote ? Math.min(...l.heads.map((h) => h.y)) : Math.max(...l.heads.map((h) => h.y));
            const yA = aboveNote ? Math.min(yHead - 12, top - 8) : Math.max(yHead + 15, top + 52);
            glyph(svg, l.x + l.headW / 2 - gw(ARTIC_GLYPH[a][0]) / 2, yA, ARTIC_GLYPH[a][aboveNote ? 0 : 1]);
            shelves[si].add(l.x - 2, l.x + l.headW + 2, yA - 10, yA + 2);
          }
          if (l.ev.ornament) {
            const o = l.ev.ornament;
            const n = tremStrokes(o);
            if (n) {
              /* tremolo strokes across the stem (or over the head when stemless) */
              const sx = l.stemX ?? l.x + l.headW / 2;
              const headY = l.up ? Math.min(...l.heads.map((h) => h.y)) : Math.max(...l.heads.map((h) => h.y));
              const dir = l.up ? -1 : 1;
              const start = l.tip !== undefined ? headY + dir * (l.beamed || l.tok.base <= val(8) ? 20 : 14) : headY + dir * 14;
              for (let k = 0; k < n; k++) {
                const y = start + dir * k * 7;
                el(svg, 'path', { d: `M${(sx - 6).toFixed(2)} ${(y + 2.5).toFixed(2)}L${(sx + 6).toFixed(2)} ${(y - 2.5).toFixed(2)}l0 -4L${(sx - 6).toFixed(2)} ${(y - 1.5).toFixed(2)}Z`, fill: INK });
              }
            } else {
              const g = o === 'mordent' ? GLYPH.mordent : o === 'invMordent' ? GLYPH.shortTrill : o === 'turn' ? GLYPH.turn : GLYPH.turnInverted;
              const yTopHead = Math.min(...l.heads.map((h) => h.y), l.up && l.tip !== undefined ? l.tip : Infinity);
              const y = Math.min(top - 10, yTopHead - 12);
              const w = gw(g);
              glyph(svg, l.x + l.headW / 2 - w / 2, y, g);
              shelves[si].add(l.x - 2, l.x + l.headW + 2, y - 12, y + 2);
            }
          }
          if (l.ev.lyric) lyricQ.push({ si, x: l.x + l.headW / 2, text: l.ev.lyric });
        }

        /* ties */
        for (const l of laids) {
          if (l.tok.rest || !l.ev) continue;
          const key = `${si}:${l.tok.voice}`;
          if (l.tok.tiePrev) {
            const from = pendingTie.get(key);
            const side = prop(l.ev.id).tie;
            drawTie(svg, from ?? null, l, side, bar.x);
            pendingTie.delete(key);
          }
          if (l.tok.tieNext) pendingTie.set(key, l);
        }

        /* geometry */
        const tokens: TokenGeo[] = laids.map((l) => {
          const ys2 = l.heads.length ? l.heads.map((h) => h.y) : [staffTop(si) + 20];
          const yTop = Math.min(...ys2, l.tip ?? Infinity) - 6;
          const yBot = Math.max(...ys2, l.tip ?? -Infinity) + 6;
          return {
            evId: l.tok.evId,
            flowId: flow.id,
            staffKey: r.key,
            pos: l.tok.pos,
            dur: l.tok.dur,
            rest: l.tok.rest,
            fullBar: !!l.tok.fullBar,
            voice: l.tok.voice,
            x: l.x,
            y: yTop,
            w: Math.max(12, l.headW),
            h: yBot - yTop,
            page: pageIdx,
            ...(l.ev ? { up: l.up, headTop: Math.min(...ys2), headBottom: Math.max(...ys2) } : {}),
          };
        });
        const gBar: BarGeo = {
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
          clef,
          shift: shifts[si],
          fifths: fifths[si],
          tuplets: (track?.tuplets ?? []).filter((t) => t.pos >= info.start && t.pos < info.start + info.len).map((t) => ({ pos: t.pos, span: t.span, voice: t.voice })),
        };
        geo.bars.push(gBar);
        for (const t of tokens) shelves[si].add(t.x - 4, t.x + t.w + 4, t.y, t.y + t.h);

        /* dynamics: queued, placed from the finished skyline */
        for (const d of track?.dynamics ?? []) {
          if (d.pos < info.start || d.pos >= info.start + info.len) continue;
          const own = prop(d.id);
          if (own.hidden) continue;
          dynQ.push({ si, gBar, d, dx: own.dx ?? 0, dy: own.dy ?? 0 });
        }

        /* playing techniques: queued, placed above the finished skyline */
        for (const q of track?.techniques ?? []) {
          if (q.pos < info.start || q.pos >= info.start + info.len) continue;
          const own = prop(q.id);
          if (own.hidden) continue;
          techQ.push({ si, gBar, t: q, dx: own.dx ?? 0, dy: own.dy ?? 0 });
        }
        for (const q of track?.figures ?? []) {
          if (q.pos < info.start || q.pos >= info.start + info.len) continue;
          const own = prop(q.id);
          if (own.hidden) continue;
          figQ.push({ si, gBar, f: q, dx: own.dx ?? 0, dy: own.dy ?? 0 });
        }

        /* ossia bars queue for the end of the system */
        for (const os of track?.ossia ?? []) {
          if (info.index >= os.fromBar && info.index < os.toBar && os.events.length && !prop(os.id).hidden)
            ossiaQ.push({ si, gBar, o: os });
        }

        /* divisi boundaries read as div. / unis. labels */
        for (const r of track?.divisi ?? []) {
          if (r.fromBar === info.index) techQ.push({ si, gBar, t: { id: `${r.id}~s`, pos: info.start, text: 'div.' }, dx: 0, dy: 0 });
          if (r.toBar === info.index) techQ.push({ si, gBar, t: { id: `${r.id}~e`, pos: info.start, text: 'unis.' }, dx: 0, dy: 0 });
        }

        /* cues: the source player's bar, small, while this staff rests */
        for (const c of track?.cues ?? []) {
          const from = Math.max(c.pos, info.start);
          const to = Math.min(c.pos + c.dur, info.start + info.len);
          if (to <= from || prop(c.id).hidden) continue;
          const busy = (track?.events ?? []).some((e) => e.pos < to && e.pos + e.dur > from);
          if (!busy) cueQ.push({ si, gBar, c, from, to });
        }
      });

      /* tempo & bar number */
      const tempo = flow.tempos.find((t) => t.bar === info.index);
      if (tempo) {
        const tx0 = bar.first ? bar.x + 4 : noteX - 6;
        const tempoY = Math.min(sys.y - (flow.harmony?.length ? 48 : 26), shelves[0].aboveAt(tx0, tx0 + 150) - 8);
        const t = txt(svg, tx0, tempoY, '', 't-tempo');
        const add = (s: string, cls: string) => {
          const ts = document.createElementNS(NS, 'tspan');
          ts.setAttribute('class', cls);
          ts.textContent = s;
          t.appendChild(ts);
        };
        if (tempo.text) add(`${tempo.text}  `, 't-tempo-word');
        add('', 't-tempo-note');
        add(` = ${tempo.bpm}`, 't-tempo-num');
        shelves[0].add(tx0, tx0 + (tempo.text?.length ?? 0) * 9 + 70, tempoY - 14, tempoY + 4);
      }
      if (bar.first && info.index > 0 && plan.barNumbers) txt(svg, bar.x + 16, sys.y - 16, String(info.number), 't-barno');
    });

    /* 1st / 2nd endings: a bracket over the top staff */
    const topBars = () => geo.bars.filter((b) => b.page === pageIdx && b.flowId === flow.id && b.staffKey === refs[0].key && b.sysTop === sys.y);
    for (const e of flow.endings ?? []) {
      const inSys = topBars().filter((b) => b.bar >= e.from && b.bar < e.to);
      if (!inSys.length) continue;
      const x0 = inSys[0].x + (inSys[0].bar === e.from ? 2 : 0);
      const closed = e.pass === 1 && inSys[inSys.length - 1].bar === e.to - 1;
      const x1 = inSys[inSys.length - 1].x + inSys[inSys.length - 1].w - 2;
      const y = Math.min(sys.y - 26, shelves[0].aboveAt(x0, x1) - 14);
      if (inSys[0].bar === e.from) line(svg, x0, y, x0, y + 14, 1.3);
      line(svg, x0, y, x1, y, 1.3);
      if (closed) line(svg, x1, y, x1, y + 14, 1.3);
      if (inSys[0].bar === e.from) txt(svg, x0 + 6, y + 13, `${e.pass}.`, 't-ending');
      shelves[0].add(x0, x1, y - 4, y + 15);
    }

    /* rehearsal marks: a boxed label at the bar's start */
    for (const m of flow.marks ?? []) {
      const b = topBars().find((q) => q.bar === m.bar);
      if (!b) continue;
      const w = Math.max(20, m.label.length * 11 + 10);
      const y = Math.min(sys.y - 28, shelves[0].aboveAt(b.x - 2, b.x + w) - 16);
      el(svg, 'rect', { x: b.x - 1, y: y - 15, width: w, height: 21, fill: 'none', stroke: INK, 'stroke-width': 1.4, rx: 2 });
      txt(svg, b.x - 1 + w / 2, y + 1, m.label, 't-mark', 'middle');
      shelves[0].add(b.x - 2, b.x + w, y - 17, y + 6);
    }

    /* segno, coda, Fine, D.C. / D.S.: signs at bar starts, instructions right-aligned at bar ends */
    for (const j of flow.jumps ?? []) {
      const b = topBars().find((q) => q.bar === j.bar);
      if (!b) continue;
      const sign = j.kind === 'segno' ? '\ue047' : j.kind === 'coda' ? '\ue048' : null;
      if (sign) {
        const y = Math.min(sys.y - 26, shelves[0].aboveAt(b.x - 2, b.x + 24) - 12);
        glyph(svg, b.x + 2, y, sign);
        shelves[0].add(b.x - 2, b.x + 24, y - 20, y + 4);
      } else {
        const label = JUMP_TEXT[j.kind];
        const xr = b.x + b.w - 4;
        const wGuess = label.length * 7.5;
        const y = Math.min(sys.y - 24, shelves[0].aboveAt(xr - wGuess, xr) - 10);
        txt(svg, xr, y, label, 't-jump', 'end');
        shelves[0].add(xr - wGuess, xr, y - 14, y + 4);
      }
    }

    /* lyrics: one row per staff, under the system's whole ink profile */
    const x0all = sys.bars[0]?.x ?? sys.x;
    const x1all = sys.bars.length ? sys.bars[sys.bars.length - 1].x + sys.bars[sys.bars.length - 1].w : sys.x;
    const lyricFloor = new Map<string, number>();
    for (const si of new Set(lyricQ.map((q) => q.si))) {
      const base = shelves[si].belowAt(x0all, x1all) + 16;
      for (const q of lyricQ) if (q.si === si) txt(svg, q.x, base, q.text, 't-lyric', 'middle');
      shelves[si].add(x0all, x1all, base - 10, base + 4);
      lyricFloor.set(refs[si].key, base);
    }

    /* dynamics: under the local ink (and any lyric row) */
    const dynRow = new Map<string, number>();
    for (const q of dynQ) {
      const x = xAt(q.gBar, q.d.pos) + 4;
      const y = Math.max(q.gBar.bottom + 32, shelves[q.si].belowAt(x - 16, x + 16) + 22) + q.dy;
      txt(svg, x + q.dx, y, dynGlyphs(q.d.text), 't-dyn', 'middle', { dyn: q.d.id });
      shelves[q.si].add(x - 12, x + 12, y - 12, y + 4);
      dynRow.set(`${refs[q.si].key}@${q.d.pos}`, y);
    }

    /* playing techniques: italic, above the staff's ink */
    for (const q of techQ) {
      const x = xAt(q.gBar, q.t.pos) + 2;
      const w = q.t.text.length * 7;
      const y = Math.min(q.gBar.top - 14, shelves[q.si].aboveAt(x - 4, x + w) - 8) + q.dy;
      txt(svg, x + q.dx, y, q.t.text, 't-tech', 'start', { tech: q.t.id });
      shelves[q.si].add(x - 4, x + w, y - 12, y + 3);
    }

    /* ossia: a small staff above the host with the alternative reading */
    for (const oid of new Set(ossiaQ.map((q) => `${q.o.id}@${q.si}`))) {
      const group = ossiaQ.filter((q) => `${q.o.id}@${q.si}` === oid);
      const { si, o } = group[0];
      const x0 = Math.min(...group.map((q) => q.gBar.x));
      const x1 = Math.max(...group.map((q) => q.gBar.x + q.gBar.w));
      const sp = 7; // small staff: 7 units between lines
      const yBot = Math.min(staffTop(si) - 16, shelves[si].aboveAt(x0, x1) - 10);
      const yTop = yBot - 4 * sp;
      for (let i = 0; i < 5; i++) line(svg, x0, yTop + i * sp, x1, yTop + i * sp, RULE.staffLine * 0.8);
      line(svg, x0, yTop, x0, yBot, RULE.barline);
      line(svg, x1, yTop, x1, yBot, RULE.barline);
      txt(svg, x0, yTop - 5, 'ossia', 't-tech', 'start', { ossia: o.id });
      const clef = group[0].gBar.clef;
      for (const q of group) {
        const evs = o.events.filter((e) => e.pos >= q.gBar.start && e.pos < q.gBar.start + q.gBar.len);
        for (const ev of evs) {
          const x = xAt(q.gBar, ev.pos) + 2;
          const ys = sortPitches(ev.pitches).map((p) => yTop + (yOf(clef, toWritten(p, q.gBar.shift, q.gBar.fifths)) * sp) / 10);
          for (const y of ys) {
            for (let ly = -sp; ly >= y - yTop + sp / 2; ly -= sp) line(svg, x - 3, yTop + ly, x + 10, yTop + ly, RULE.ledger * 0.8);
            for (let ly = 5 * sp; ly <= y - yTop - sp / 2; ly += sp) line(svg, x - 3, yTop + ly, x + 10, yTop + ly, RULE.ledger * 0.8);
            txt(svg, x, y, ev.dur >= val(1) ? GLYPH.headWhole : ev.dur >= val(2) ? GLYPH.headHalf : GLYPH.headBlack, 'mus grace');
          }
          if (ev.dur < val(1)) line(svg, x + 7, Math.min(...ys) - 18, x + 7, Math.max(...ys), RULE.stem * 0.8);
          shelves[si].add(x - 2, x + 10, Math.min(...ys) - 20, Math.max(...ys) + 4);
        }
      }
      shelves[si].add(x0, x1, yTop - 18, yBot + 4);
    }

    /* cues: source notes drawn grace-size on the resting staff */
    for (const q of cueQ) {
      const srcTrack = flow.tracks[`${q.c.from.playerId}:${q.c.from.staff}`];
      const evs = (srcTrack?.events ?? []).filter((e) => (e.voice ?? 0) === 0 && e.pos >= q.from && e.pos < q.to);
      if (!evs.length) continue;
      const g = q.gBar;
      if (q.c.pos >= g.start) {
        const lx = xAt(g, q.from) - 2;
        const ly = Math.min(g.top - 12, shelves[q.si].aboveAt(lx, lx + 40) - 6);
        txt(svg, lx, ly, q.c.label, 't-tech', 'start', { cue: q.c.id });
        shelves[q.si].add(lx - 2, lx + q.c.label.length * 7, ly - 12, ly + 2);
      }
      for (const ev of evs) {
        const x = xAt(g, ev.pos) + 2;
        const ys = sortPitches(ev.pitches).map((p) => g.top + yOf(g.clef, toWritten(p, g.shift, g.fifths)));
        for (const y of ys) txt(svg, x, y, ev.dur >= val(1) ? GLYPH.headWhole : ev.dur >= val(2) ? GLYPH.headHalf : GLYPH.headBlack, 'mus grace');
        if (ev.dur < val(1)) {
          const yTop = Math.min(...ys);
          line(svg, x + 7, yTop - 20, x + 7, Math.max(...ys), RULE.stem * 0.8);
        }
        shelves[q.si].add(x - 2, x + 10, Math.min(...ys) - 22, Math.max(...ys) + 4);
      }
    }

    /* figured bass: stacked numerals under the staff's ink */
    for (const q of figQ) {
      const x = xAt(q.gBar, q.f.pos) + 4;
      const rows = q.f.text.split(',').map((r) => r.replace(/#/g, '♯').replace(/b/g, '♭').replace(/n/g, '♮'));
      const y0 = Math.max(q.gBar.bottom + 24, shelves[q.si].belowAt(x - 8, x + 12) + 16) + q.dy;
      rows.forEach((r, i) => txt(svg, x + q.dx, y0 + i * 13, r, 't-fig', 'middle', { fig: q.f.id }));
      shelves[q.si].add(x - 8, x + 12, y0 - 11, y0 + rows.length * 13);
    }

    /* harmony labels */
    for (const h of flow.harmony ?? []) {
      const g = geo.bars.find((b) => b.page === pageIdx && b.flowId === flow.id && b.staffKey === refs[0].key && b.sysTop === sys.y && h.pos >= b.start && h.pos < b.start + b.len);
      if (!g) continue;
      const x = xAt(g, h.pos) + 2;
      txt(svg, x, sys.y - 18, h.name, 't-chord', 'start', { harmony: h.id });
      txt(svg, x, sysBottom + 50, h.roman, 't-roman', 'start', { harmony: h.id });
      const chord = plan.keyboards ? chordKeys(h.name) : null;
      if (chord) {
        // a chord symbol names no octave: one octave, right-hand fingers from the root
        const fingers = CHORD_FINGERS[chord.tones.length];
        keyboard(svg, x, sysBottom + 60, { keys: chord.tones.map((at, i) => ({ at, n: fingers?.[i] })), bass: chord.bass });
      }
    }
    /* every pitched staff shows, just below it, the keys of each bar without a chord symbol (a piano: one row per hand) */
    if (plan.keyboards) {
      const sysBars = geo.bars.filter((b) => b.page === pageIdx && b.flowId === flow.id && b.staffKey === refs[0].key && b.sysTop === sys.y);
      const labelled = !!flow.harmony?.length;
      const x0 = sysBars[0]?.x ?? 0;
      const x1 = sysBars.length ? sysBars[sysBars.length - 1].x + sysBars[sysBars.length - 1].w : 0;
      refs.forEach((bottom, bi) => {
        if (bottom.ins.perc !== undefined || bottom.ins.kit) return;
        const y = bi === refs.length - 1 && labelled ? sysBottom + 60 : Math.max(staffTop(bi) + 62, shelves[bi].belowAt(x0, x1) + 10);
        for (const g of sysBars) {
          if (flow.harmony?.some((h) => h.pos >= g.start && h.pos < g.start + g.len)) continue;
          // One keyboard per chord: repeated strikes of the same chord share one, a new chord gets its own.
          // Single notes (a melody, an arpeggio) are gathered per half bar in 4/4 and 6/8, per bar otherwise.
          const m = allBars[g.bar]?.meter;
          const halves = m && g.len === (WHOLE * m.num) / m.den && ((m.den === 4 && m.num % 2 === 0 && m.num >= 4) || (m.den === 8 && m.num % 6 === 0));
          const mid = halves ? g.start + g.len / 2 : Infinity;
          const groups: { at: number; chord: string; midis: number[] }[] = [];
          const evs = (flow.tracks[bottom.key]?.events ?? []).filter((ev) => ev.pitches.length && ev.pos + ev.dur > g.start && ev.pos < g.start + g.len).sort((x, y) => x.pos - y.pos);
          for (const ev of evs) {
            const at = Math.max(ev.pos, g.start); // a note tied over the barline is held from the bar's start
            const midis = ev.pitches.map(midiOf).sort((x, y) => x - y);
            const chord = midis.length > 1 ? midis.join() : '';
            const cur = groups[groups.length - 1];
            if (cur && cur.chord === chord && (chord || cur.at < mid === at < mid)) {
              if (!chord) cur.midis.push(...midis);
            } else groups.push({ at, chord, midis: [...midis] });
          }
          // the keys where they really are on the instrument: from the C below the lowest note to the B above
          // the highest, every octave's C named (C4 = middle C), numbered in the order they are played
          const specs = groups.map((gr) => {
            const hit = [...new Set(gr.midis)];
            const lo = Math.floor(Math.min(...hit) / 12);
            const octaves = Math.floor(Math.max(...hit) / 12) - lo + 1;
            const spec: KeyboardSpec = {
              keys: hit.map((k, n) => ({ at: k - lo * 12, n: n + 1 })),
              octaves,
              cNames: Array.from({ length: octaves }, (_, o) => `C${lo + o - 1}`),
              name: nameChord(hit, Math.min(...hit), g.fifths < 0) ?? undefined,
            };
            return { spec, at: gr.at, octaves };
          });
          // one size for the whole bar; each diagram starts under its first note when the bar has the room,
          // and is pushed left only as far as the ones after it need
          const GAP = 6;
          const left = g.x + 4;
          const right = g.x + g.w - 4;
          const units = specs.reduce((a, x) => a + x.octaves, 0);
          const scale = Math.max(0.3, Math.min(1, (right - left - GAP * (specs.length - 1)) / (units * KEYBOARD_W)));
          let after = 0; // width the diagrams still to come need
          const need = specs.map((x) => x.octaves * KEYBOARD_W * scale + GAP);
          const tail = need.map((_, i) => need.slice(i).reduce((a, b) => a + b, 0) - GAP);
          let x = left;
          specs.forEach((sp, i) => {
            after = tail[i];
            x = Math.max(left, Math.min(Math.max(x, i ? xAt(g, sp.at) - 8 : left), right - after));
            keyboard(svg, x, y, sp.spec, scale);
            x += need[i];
          });
        }
      });
    }

    /* dangling ties run to the barline */
    pendingTie.forEach((l) => drawTie(svg, l, null, undefined, sys.bars[sys.bars.length - 1].x + sys.bars[sys.bars.length - 1].w));

    /* system left line, braces, bracket, names */
    const x0 = sys.bars[0]?.x ?? sys.x;
    if (refs.length > 1) {
      line(svg, x0, staffTop(0), x0, sysBottom, RULE.barline);
      if (new Set(refs.map((r) => r.playerId)).size > 1) {
        rect(svg, x0 - 8, staffTop(0) - 3, 3, sysBottom - staffTop(0) + 6);
        txt(svg, x0 - 8, staffTop(0) - 3, '', 'mus');
        txt(svg, x0 - 8, sysBottom + 3, '', 'mus');
      }
    }
    refs.forEach((r, si) => {
      if (r.staff !== 0) return;
      const midY = (staffTop(si) + staffTop(si + r.nStaves - 1) + 40) / 2;
      let off = 14;
      if (r.nStaves > 1) {
        // the brace glyph spans one staff from its baseline: stretch it over the whole group
        const yBot = staffTop(si + r.nStaves - 1) + 40;
        const h = yBot - staffTop(si);
        const t = txt(svg, 0, 0, GLYPH.brace, 'mus brace');
        const sx = Math.min(2.4, Math.max(1.4, h / 60));
        t.setAttribute('transform', `translate(${(x0 - 4 - 4 * sx).toFixed(2)} ${yBot.toFixed(2)}) scale(${sx.toFixed(2)} ${(h / 40).toFixed(3)})`);
        off = 28;
      }
      const multi = new Set(refs.map((x) => x.playerId)).size > 1;
      if (multi) txt(svg, x0 - off - 6, midY + 5, sys.firstOfFlow ? r.label : r.abbr, 't-staff', 'end');
    });

    /* spanners */
    refs.forEach((r, si) => {
      const bars = geo.bars.filter((b) => b.page === pageIdx && b.flowId === flow.id && b.staffKey === r.key && b.sysTop === sys.y).sort((a, b) => a.x - b.x);
      if (!bars.length) return;
      const at = (pos: number) => {
        const b = bars.find((q) => pos >= q.start && pos < q.start + q.len) ?? bars[bars.length - 1];
        return xAt(b, pos);
      };
      const lowKey = refs[si + r.nStaves - 1 - r.staff]?.key;
      const low = r.nStaves > 1 ? geo.bars.filter((b) => b.page === pageIdx && b.flowId === flow.id && b.staffKey === lowKey && b.sysTop === sys.y) : [];
      const floor = low.length ? Math.max(low[0].bottom + 8, ...low.flatMap((b) => b.tokens.map((t) => t.y + t.h))) : undefined;
      try {
        const dynY = (pos: number) => dynRow.get(`${r.key}@${pos}`);
        drawSpanners(svg, { flowId: flow.id, staffKey: r.key, page: pageIdx, bars, xAt: at, floor, prop, textFloor: lyricFloor.get(r.key), sky: shelves[si], dynY }, tracks[si], geo.spans);
      } catch (err) {
        console.error(err);
      }
    });
  }
}

/* ───────── pieces ───────── */

const isPlainRatio = (tp: { actual: number; normal: number }) => tp.normal === 2 ** Math.floor(Math.log2(tp.actual)) || (tp.actual === 2 && tp.normal === 3);

/** Beam group boundaries of a bar, in absolute ticks. */
function beamBounds(start: number, len: number, num: number, den: number, pickup: boolean): number[] {
  if (pickup) return [start];
  const out: number[] = [];
  const compound = den === 8 && num % 3 === 0 && num >= 6;
  const step = compound ? val(8) * 3 : val(den);
  for (let p = 0; p < len; p += step) out.push(start + p);
  return out;
}

function beamRect(svg: SVGSVGElement, x0: number, y0: number, x1: number, y1: number, up: boolean) {
  const t = RULE.beam * (up ? 1 : -1);
  el(svg, 'path', { d: `M${x0.toFixed(2)} ${y0.toFixed(2)}L${x1.toFixed(2)} ${y1.toFixed(2)}l0 ${t}L${x0.toFixed(2)} ${(y0 + t).toFixed(2)}Z`, fill: INK });
}

/** A tie between two laid notes (either side may be missing at a system break). */
function drawTie(svg: SVGSVGElement, a: Laid | null, b: Laid | null, side: 'up' | 'down' | undefined, edgeX: number) {
  const ref = a ?? b;
  if (!ref) return;
  const up = side ? side === 'up' : !ref.up;
  const y = up ? Math.min(...ref.heads.map((h) => h.y)) - 7 : Math.max(...ref.heads.map((h) => h.y)) + 7;
  const x0 = a ? a.x + a.headW + 2 : Math.max(edgeX, (b ? b.x : 0) - 30);
  const x1 = b ? b.x - 2 : edgeX + 0;
  if (x1 - x0 < 3) return;
  const lift = (up ? -1 : 1) * Math.min(9, Math.max(4, (x1 - x0) * 0.12));
  const mid = (x0 + x1) / 2;
  el(svg, 'path', {
    d: `M${x0.toFixed(2)} ${y.toFixed(2)}Q${mid.toFixed(2)} ${(y + lift * 1.6).toFixed(2)} ${x1.toFixed(2)} ${y.toFixed(2)}Q${mid.toFixed(2)} ${(y + lift * 1.6 - (up ? -1.6 : 1.6)).toFixed(2)} ${x0.toFixed(2)} ${y.toFixed(2)}Z`,
    fill: INK,
  });
}
