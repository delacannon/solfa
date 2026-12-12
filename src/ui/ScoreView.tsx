import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { barGeoAt, computePlan, hitBar, hitToken, xAt, type BarGeo, type Geometry } from '../engine/layout';
import { fromDiatonic, keyAlter } from '../model/pitch';
import { barMap } from '../model/time';
import { plainClef, toConcert } from '../model/transpose';
import { GRID, type Clef, type Pitch } from '../model/types';
import { activeLayout, anchor, cmd, useStore, type Caret } from '../store';
import { ContextMenu, type MenuState } from './ContextMenu';
import { DURS, Glyph, Kbd } from './bits';
import { setGeometry } from './geoCache';
import { drawPageSolfa } from '../engine/render';
import { condenseProject } from '../model/condense';
import { divideProject } from '../model/divide';
import { Popover } from './Popover';

interface Mark {
  page: number;
  x: number;
  bar: BarGeo;
}

function markOf(geo: Geometry, c: Caret | null): Mark | null {
  if (!c) return null;
  const bar = barGeoAt(geo, c.flowId, c.staffKey, c.pos);
  if (bar) return { page: bar.page, x: xAt(bar, c.pos), bar };
  const last = [...geo.bars].reverse().find((b) => b.flowId === c.flowId && b.staffKey === c.staffKey);
  return last ? { page: last.page, x: last.x + last.w - 8, bar: last } : null;
}

/** Ledger lines (in half-spaces from the top line) a notehead at `step` needs. */
function ledgers(step: number): number[] {
  const out: number[] = [];
  for (let l = -2; l >= step; l -= 2) out.push(l);
  for (let l = 10; l <= step; l += 2) out.push(l);
  return out;
}

/** Diatonic index of the top staff line. */
const TOP_LINE: Record<Clef, number> = { treble: 38, bass: 26, alto: 32, tenor: 30, treble8vb: 38, perc: 38 };

interface Ghost {
  page: number;
  x: number;
  y: number;
  /** half-spaces below the top line */
  step: number;
  top: number;
}

export function ScoreView({ interactive = true, guides = false }: { interactive?: boolean; guides?: boolean }) {
  const project = useStore((s) => s.project);
  const layout = useStore((s) => activeLayout(s));
  const zoom = useStore((s) => s.zoom);
  const sel = useStore((s) => s.sel);
  const selDyn = useStore((s) => s.selDyn);
  const selSpan = useStore((s) => s.selSpan);
  const caret = useStore((s) => s.caret);
  const spot = useStore((s) => s.spot);
  const playPos = useStore((s) => s.playPos);
  const flowId = useStore((s) => s.flowId);
  const popover = useStore((s) => s.popover);
  const dur = useStore((s) => s.dur);
  const dotted = useStore((s) => s.dotted);
  const voice = useStore((s) => s.voice);
  const spread = useStore((s) => s.spread);
  const mode = useStore((s) => s.mode);
  const loop = useStore((s) => s.loop);

  const drawn = useMemo(() => {
    let d = layout.opts.condensed ? condenseProject(project, layout) : { project, layout };
    if (layout.opts.divisi) d = divideProject(d.project, d.layout);
    return d;
  }, [project, layout]);
  const plan = useMemo(() => computePlan(drawn.project, drawn.layout), [drawn]);
  const hosts = useRef<(HTMLDivElement | null)[]>([]);
  const pageEls = useRef<(HTMLDivElement | null)[]>([]);
  const wrap = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<Geometry>({ bars: [], spans: [] });
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  // rubber-band selection: press on empty paper and drag
  const drag = useRef<{ page: number; x: number; y: number; additive: boolean } | null>(null);
  const [band, setBand] = useState<{ page: number; x: number; y: number; w: number; h: number } | null>(null);
  // dragging a selected note up or down re-pitches the selection
  const lift = useRef<{ page: number; x: number; top: number; half: number; steps: number; id: string } | null>(null);
  const [lifting, setLifting] = useState(false);
  const point = (e: { clientX: number; clientY: number; currentTarget: HTMLDivElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * plan.W, y: ((e.clientY - r.top) / r.height) * plan.H };
  };

  useLayoutEffect(() => {
    const bars: BarGeo[] = [];
    const spans: Geometry['spans'] = [];
    plan.pages.forEach((_, i) => {
      const host = hosts.current[i];
      if (!host) return;
      try {
        const g = drawPageSolfa(plan, drawn.project, i, host);
        bars.push(...g.bars);
        spans.push(...g.spans);
      } catch (err) {
        console.error('engraving failed on page', i + 1, err);
      }
    });
    setGeo({ bars, spans });
    setGeometry({ bars, spans });
  }, [plan, drawn]);

  // selection colouring lives outside the engraving pass → instant
  useLayoutEffect(() => {
    const root = wrap.current;
    if (!root) return;
    root.querySelectorAll('.sel').forEach((n) => n.classList.remove('sel'));
    for (const id of sel) root.querySelectorAll(`[id^="vf-${id}_"]`).forEach((n) => n.classList.add('sel'));
    if (selDyn) root.querySelector(`[data-dyn="${selDyn}"]`)?.classList.add('sel');
    if (selSpan) root.querySelectorAll(`[data-span="${selSpan}"]`).forEach((n) => n.classList.add('sel'));
  }, [sel, selDyn, selSpan, geo]);

  const caretMark = markOf(geo, caret);
  const spotMark = markOf(geo, caret ? null : spot);
  const playMark = useMemo(() => {
    if (playPos == null) return null;
    const bar = geo.bars.find((b) => b.flowId === flowId && playPos >= b.start && playPos < b.start + b.len);
    return bar ? { page: bar.page, x: xAt(bar, playPos), bar } : null;
  }, [geo, playPos, flowId]);

  // keep caret / playhead on screen
  const follow = caretMark ? `c${caretMark.page}:${Math.round(caretMark.x)}:${caretMark.bar.top}` : playMark ? `p${playMark.page}:${playMark.bar.sysTop}` : '';
  useEffect(() => {
    if (!follow) return;
    wrap.current?.querySelector(follow[0] === 'c' ? '.caret' : '.playhead')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [follow]);

  // switching between single pages and spreads re-fits the zoom so the whole width is visible
  const firstFit = useRef(true);
  useEffect(() => {
    const w = scroller.current?.clientWidth ?? 0;
    if (!w) return;
    // the gutters around the pages shrink on small screens
    const pad = wrap.current ? parseFloat(getComputedStyle(wrap.current).paddingLeft) * 2 : 96;
    const fit = spread ? (w - pad - 24) / (2 * plan.pxW) : Math.min(1, (w - pad) / plan.pxW);
    if (firstFit.current) {
      firstFit.current = false;
      // tablets and phones open with the page fitted to the screen, not cut off
      if (w > 900 || spread || plan.pxW * useStore.getState().zoom <= w - pad) return;
    }
    cmd.setZoom(Math.min(1.2, fit));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spread]);

  // turning a phone or tablet re-fits the page to the new width
  useEffect(() => {
    const mq = matchMedia('(orientation: portrait)');
    const turn = () => {
      const w = scroller.current?.clientWidth ?? 0;
      if (!w || w > 900 || useStore.getState().spread) return;
      const pad = wrap.current ? parseFloat(getComputedStyle(wrap.current).paddingLeft) * 2 : 96;
      cmd.setZoom(Math.min(1, (w - pad) / plan.pxW));
    };
    mq.addEventListener('change', turn);
    return () => mq.removeEventListener('change', turn);
  }, [plan.pxW]);

  // ctrl/⌘ + wheel zoom
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      cmd.setZoom(useStore.getState().zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // exact paper size for the browser's PDF printer
  useEffect(() => {
    const st = document.createElement('style');
    st.textContent = `@page { size: ${plan.mmW}mm ${plan.mmH}mm; margin: 0 }`;
    document.head.appendChild(st);
    return () => st.remove();
  }, [plan.mmW, plan.mmH]);

  /** What is under the pointer: a note, or a rhythmic spot and pitch on a staff. */
  const probe = (e: { clientX: number; clientY: number; currentTarget: HTMLDivElement }, page: number, step: number) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * plan.W;
    const y = ((e.clientY - r.top) / r.height) * plan.H;
    const tok = hitToken(geo, page, x, y);
    const bar = hitBar(geo, page, x, y);
    if (!bar) return { tok, bar: undefined };
    // candidate spots: the rhythmic grid of the armed value, plus every note already there
    let pos = bar.start;
    let best = Infinity;
    // inside a tuplet only its own notes and rests are valid spots
    const voice = useStore.getState().voice;
    const regions = bar.tuplets.filter((t) => t.voice === voice);
    const spots = bar.tokens.filter((t) => !t.fullBar && (!t.rest || t.voice === voice)).map((t) => t.pos);
    for (let p = bar.start; p < bar.start + bar.len; p += step) if (!regions.some((t) => p > t.pos && p < t.pos + t.span)) spots.push(p);
    for (const p of spots) {
      const d = Math.abs(xAt(bar, p) - x);
      if (d < best) [best, pos] = [d, p];
    }
    const s = useStore.getState();
    const half = Math.max(-14, Math.min(22, Math.round((y - bar.top) / 5)));
    const flow = s.project.flows.find((f) => f.id === bar.flowId);
    const fifths = flow ? (barMap(flow)[bar.bar]?.fifths ?? 0) : 0;
    // the staff shows written pitch: read it there, then convert to what sounds
    const base = fromDiatonic(TOP_LINE[plainClef(bar.clef)] - half, 0);
    const pitch: Pitch = toConcert({ ...base, alter: s.acc ?? keyAlter(bar.fifths, base.step) }, bar.shift, fifths);
    const onStaff = y > bar.top - 75 && y < bar.bottom + 75;
    return { tok, bar, pos, pitch, half, onStaff, at: { flowId: bar.flowId, staffKey: bar.staffKey, pos } satisfies Caret };
  };

  const onDown = (e: PointerEvent<HTMLDivElement>, page: number) => {
    if (!interactive || e.button !== 0) return;
    // the paper is not focusable: without this, keys pressed next (Delete!) would still go to a text box or menu used a moment ago
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(focused.tagName)) focused.blur();
    const s = useStore.getState();
    const step = Math.max(GRID, s.dur * (s.dotted ? 1.5 : 1));
    const hit = probe(e, page, step);
    // a dynamic's text box is tall and can lie over the staff below: a note under the pointer wins
    const dyn = (e.target as Element).closest('[data-dyn]');
    if (dyn && !hit.tok?.evId && !s.caret) return cmd.selectDyn(dyn.getAttribute('data-dyn')!);
    // a line (slur, hairpin, octave line …): a note under the pointer wins here too
    const span = (e.target as Element).closest('[data-span]');
    if (span && !hit.tok?.evId && !s.caret) return cmd.selectSpan(span.getAttribute('data-span')!);
    // a chord name or numeral: mark its bar, so Delete removes it
    const label = (e.target as Element).closest('[data-harmony]');
    if (label && !hit.tok?.evId && !s.caret) {
      const id = label.getAttribute('data-harmony');
      for (const f of s.project.flows) {
        const h = f.harmony?.find((x) => x.id === id);
        const g = h && geo.bars.find((b) => b.page === page && b.flowId === f.id && h.pos >= b.start && h.pos < b.start + b.len);
        if (h && g) return e.shiftKey ? cmd.loopTo({ flowId: f.id, staffKey: g.staffKey, pos: g.start }) : cmd.setSpot({ flowId: f.id, staffKey: g.staffKey, pos: g.start });
      }
    }
    // note input: a click on the staff writes the note under the pointer
    if (s.caret && s.mode === 'write') {
      if (hit.bar && hit.onStaff) cmd.placeNote(hit.at, hit.pitch, step);
      return;
    }
    // Shift + click with a bar marked (no notes selected) stretches a loop range over bars
    // (Shift + click on a note while notes are selected still extends the note selection)
    if (e.shiftKey && hit.bar && !(hit.tok?.evId && s.sel.length)) return cmd.loopTo(hit.at);
    if (!hit.tok?.evId) {
      drag.current = { page, ...point(e), additive: e.ctrlKey || e.metaKey };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (hit.tok?.evId) {
      if (e.shiftKey) cmd.selectRangeTo(hit.tok.evId);
      else if (e.ctrlKey || e.metaKey) cmd.select([hit.tok.evId], true);
      else {
        // press on a note: select it (a note already in the selection keeps the others), then it can be dragged up or down
        if (!s.sel.includes(hit.tok.evId)) cmd.select([hit.tok.evId], false);
        if (s.mode === 'write' && hit.bar && !hit.tok.rest) {
          lift.current = { page, x: hit.tok.x, top: hit.bar.top, half: hit.half ?? 0, steps: 0, id: hit.tok.evId };
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      }
      return;
    }
    if (!hit.bar) return cmd.setSpot(null);
    cmd.setSpot(hit.at);
  };

  const onMove = (e: PointerEvent<HTMLDivElement>, page: number) => {
    const d = drag.current;
    if (d && d.page === page) {
      const p = point(e);
      // a few pixels of slack so a plain click stays a click
      if (band || Math.hypot(p.x - d.x, p.y - d.y) > 8) setBand({ page, x: Math.min(d.x, p.x), y: Math.min(d.y, p.y), w: Math.abs(p.x - d.x), h: Math.abs(p.y - d.y) });
      return;
    }
    const l = lift.current;
    if (l && l.page === page) {
      const half = Math.max(-14, Math.min(22, Math.round((point(e).y - l.top) / 5)));
      if (half === l.half - l.steps) return;
      l.steps = l.half - half;
      setLifting(l.steps !== 0);
      setGhost(l.steps ? { page, x: l.x, y: l.top + half * 5, step: half, top: l.top } : null);
      return;
    }
    const s = useStore.getState();
    if (!interactive || !s.caret || s.mode !== 'write') return ghost && setGhost(null);
    const hit = probe(e, page, Math.max(GRID, s.dur * (s.dotted ? 1.5 : 1)));
    if (!hit.bar || !hit.onStaff) return ghost && setGhost(null);
    const next = { page, x: xAt(hit.bar, hit.pos), y: hit.bar.top + hit.half * 5, step: hit.half, top: hit.bar.top };
    if (!ghost || ghost.page !== page || ghost.x !== next.x || ghost.y !== next.y) setGhost(next);
  };

  const onUp = () => {
    const l = lift.current;
    if (l) {
      lift.current = null;
      setLifting(false);
      setGhost(null);
      if (l.steps) cmd.moveSteps(l.steps);
      // a plain click on one note of a larger selection narrows it to that note
      else if (useStore.getState().sel.length > 1) cmd.select([l.id], false);
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (!band || !d) return;
    const ids = new Set<string>();
    for (const b of geo.bars)
      if (b.page === band.page)
        for (const t of b.tokens)
          if (t.evId && !t.rest && t.x + t.w >= band.x && t.x <= band.x + band.w && t.y + t.h >= band.y && t.y <= band.y + band.h) ids.add(t.evId);
    // a box with no notes in it marks the bars it crosses (then Delete clears their chord labels)
    const hitBars = geo.bars.filter((b) => b.page === band.page && b.x + b.w > band.x && b.x < band.x + band.w && b.sysBottom + 60 > band.y && b.sysTop - 40 < band.y + band.h);
    setBand(null);
    if (ids.size) cmd.selectMany([...ids], d.additive);
    else if (hitBars.length) {
      const flowId = hitBars[0].flowId;
      const same = hitBars.filter((b) => b.flowId === flowId);
      cmd.markBars(flowId, same[0].staffKey, Math.min(...same.map((b) => b.bar)), Math.max(...same.map((b) => b.bar)));
    }
  };

  const onMenu = (e: React.MouseEvent<HTMLDivElement>, page: number) => {
    e.preventDefault();
    const s = useStore.getState();
    if (!interactive || s.mode !== 'write') return;
    const hit = probe(e, page, Math.max(GRID, s.dur * (s.dotted ? 1.5 : 1)));
    const at = { x: e.clientX, y: e.clientY };
    if (hit.tok?.evId && !s.caret) {
      if (!s.sel.includes(hit.tok.evId)) cmd.select([hit.tok.evId]);
      return setMenu({ ...at, target: { kind: 'note', evId: hit.tok.evId, bar: hit.bar?.bar ?? 0 } });
    }
    if (!hit.bar || !hit.onStaff) return setMenu({ ...at, target: { kind: 'page' } });
    cmd.aim(hit.at);
    setMenu({ ...at, target: { kind: 'bar', at: hit.at, pitch: hit.pitch, bar: hit.bar.bar } });
  };

  // popover position (px inside the pages wrapper)
  let pop: { left: number; top: number } | null = null;
  if (popover) {
    const m = markOf(geo, anchor());
    const el = m && pageEls.current[m.page];
    if (m && el) pop = { left: el.offsetLeft + (m.x / plan.W) * el.offsetWidth, top: el.offsetTop + ((m.bar.top - 30) / plan.H) * el.offsetHeight };
    else pop = { left: (wrap.current?.offsetWidth ?? 600) / 2, top: 120 };
    // the popover grows upwards from its anchor: keep it inside the scroll area near the top of page 1
    pop.top = Math.max(pop.top, 128);
  }

  const closeMenu = useCallback(() => setMenu(null), []);
  const armed = DURS.find((d) => d.base === dur);
  const breaks = project.flows.flatMap((f) => f.breaks.map((b) => `${f.id}:${b}`));

  return (
    <div className={`desk ${caret && mode === 'write' ? 'inputting' : ''}`} ref={scroller}>
      {interactive && mode === 'write' && plan.staves.length > 0 && (
        <div className="input-bar-wrap">
          {caret ? (
            <div className="input-bar on" role="status">
              <b className="input-dot" />
              <strong>Note input ON</strong>
              <span>
                type <Kbd>A</Kbd>–<Kbd>G</Kbd> or click the staff
              </span>
              <button onClick={cmd.stopInput}>
                Stop <Kbd>Esc</Kbd>
              </button>
            </div>
          ) : (
            <button className="input-bar" onClick={cmd.startInput} title="Start writing notes at the selected spot">
              <b className="input-dot" />
              Note input off
              <span>
                start <Kbd>Shift N</Kbd>
              </span>
            </button>
          )}
        </div>
      )}
      <div className={`pages ${spread && plan.pages.length > 1 ? 'spread' : ''}`} ref={wrap}>
        {plan.pages.map((_, i) => (
          <div
            key={i}
            className={`page ${interactive ? 'live' : ''} ${caret ? 'inputting' : ''}`}
            ref={(el) => void (pageEls.current[i] = el)}
            style={{ width: plan.pxW * zoom, height: plan.pxH * zoom, ['--mmw' as string]: `${plan.mmW}mm`, ['--mmh' as string]: `${plan.mmH}mm`, animationDelay: `${i * 70}ms` }}
            onPointerDown={(e) => onDown(e, i)}
            onDoubleClick={() => {
              const s = useStore.getState();
              if (interactive && s.mode === 'write' && !s.caret && s.spot) cmd.startInput();
            }}
            onPointerMove={(e) => onMove(e, i)}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onPointerLeave={() => ghost && !lift.current && setGhost(null)}
            onContextMenu={(e) => onMenu(e, i)}
          >
            <div className="page-ink" ref={(el) => void (hosts.current[i] = el)} />
            <svg className="page-overlay" viewBox={`0 0 ${plan.W} ${plan.H}`}>
              {guides && (
                <>
                  <rect className="guide" x={plan.margin} y={plan.margin} width={plan.W - 2 * plan.margin} height={plan.H - 2 * plan.margin} />
                  {geo.bars
                    .filter((b) => b.page === i && b.top === b.sysTop && breaks.includes(`${b.flowId}:${b.bar}`))
                    .map((b) => (
                      <g key={`${b.flowId}${b.bar}`} className="break-flag" transform={`translate(${b.x - 4} ${b.sysTop - 30})`}>
                        <path d="M0 0h26v16H8l-8 7z" />
                        <text x="13" y="12" textAnchor="middle">
                          ↵
                        </text>
                      </g>
                    ))}
                </>
              )}
              {loop &&
                geo.bars
                  .filter((b) => b.page === i && b.flowId === loop.flowId && b.top === b.sysTop && b.bar >= loop.from && b.bar <= loop.to)
                  .map((b) => (
                    <g key={`loop${b.bar}`} className="loop-mark">
                      <rect x={b.x} y={b.sysTop - 10} width={b.w} height={b.sysBottom - b.sysTop + 20} />
                      <line x1={b.x} x2={b.x + b.w} y1={b.sysTop - 10} y2={b.sysTop - 10} />
                      {b.bar === loop.from && <path d={`M${b.x} ${b.sysTop - 10}v${b.sysBottom - b.sysTop + 20}M${b.x} ${b.sysTop - 10}l9 0l-9 9z`} />}
                      {b.bar === loop.to && <path d={`M${b.x + b.w} ${b.sysTop - 10}v${b.sysBottom - b.sysTop + 20}M${b.x + b.w} ${b.sysTop - 10}l-9 0l9 9z`} />}
                    </g>
                  ))}
              {spotMark?.page === i && interactive && !loop && (
                <g className="spot">
                  <rect x={spotMark.bar.x} y={spotMark.bar.top - 6} width={spotMark.bar.w} height={52} rx={4} />
                  <line x1={spotMark.x - 5} x2={spotMark.x - 5} y1={spotMark.bar.top - 6} y2={spotMark.bar.bottom + 6} />
                </g>
              )}
              {caretMark?.page === i && (
                <g className="caret" transform={`translate(${caretMark.x - 5} 0)`}>
                  <line y1={caretMark.bar.top - 22} y2={caretMark.bar.bottom + 22} />
                  <g transform={`translate(0 ${caretMark.bar.top - 22})`}>
                    <rect x={-1} y={-30} width={dotted ? 40 : 32} height={30} rx={5} />
                    <text x={15} y={-6} textAnchor="middle" className="caret-glyph">
                      {armed?.glyph}
                      {dotted ? ' ' : ''}
                    </text>
                    {voice > 0 && (
                      <text x={dotted ? 46 : 38} y={-9} className="caret-voice">
                        v{voice + 1}
                      </text>
                    )}
                  </g>
                </g>
              )}
              {band?.page === i && <rect className="band" x={band.x} y={band.y} width={band.w} height={band.h} rx={3} />}
              {ghost?.page === i && (caret || lifting) && (
                <g className="ghost">
                  {ledgers(ghost.step).map((l) => (
                    <line key={l} x1={ghost.x - 5} x2={ghost.x + 17} y1={ghost.top + l * 5} y2={ghost.top + l * 5} />
                  ))}
                  <ellipse cx={ghost.x + 6} cy={ghost.y} rx={6.6} ry={4.7} transform={`rotate(-20 ${ghost.x + 6} ${ghost.y})`} />
                </g>
              )}
              {playMark?.page === i && (
                <g className="playhead" transform={`translate(${playMark.x - 3} 0)`}>
                  <line y1={playMark.bar.sysTop - 16} y2={playMark.bar.sysBottom + 16} />
                  <path d={`M-6 ${playMark.bar.sysTop - 24}h12l-6 9z`} />
                </g>
              )}
            </svg>
          </div>
        ))}
        {!plan.staves.length && (
          <div className="empty-layout">
            <Glyph code={''} size={56} />
            <p>This layout has no players.</p>
            <button className="btn" onClick={() => cmd.setMode('setup')}>
              Assign players in Setup
            </button>
          </div>
        )}
        {menu && <ContextMenu key={`${menu.x}:${menu.y}`} menu={menu} onClose={closeMenu} />}
        {pop && <Popover key={popover} kind={popover!} left={pop.left} top={pop.top} />}
      </div>
    </div>
  );
}
