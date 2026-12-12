import { useEffect, useMemo, useRef } from 'react';
import { instrument } from '../model/instruments';
import { midiOf } from '../model/pitch';
import { barMap, flowLength, secondsAt } from '../model/time';
import { activeFlow, activeLayout, useStore } from '../store';

interface Fall {
  from: number; // seconds, at the written tempo
  to: number;
  midi: number;
  hue: number; // index into COLORS
}

/** Right hand, left hand, then further parts. */
const COLORS = ['#ff6a3d', '#4da3ff', '#58c98b', '#d9a441', '#c07bff', '#ff7fb0'];
/** Seconds of music (at the written tempo) visible above the keyboard. */
const WINDOW = 3.2;
const BLACK = [1, 3, 6, 8, 10];
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
/** narrowest white key that still reads, px: below it the keyboard scrolls sideways */
const MIN_KEY = 15;
const isBlack = (m: number) => BLACK.includes(((m % 12) + 12) % 12);

/**
 * The piece as falling notes over a piano: each note drops onto its key and lights it while it sounds.
 * Shows the players of the layout on screen; drums are left out. The keyboard keeps its range when a hand is hidden.
 */
export function PianoRoll() {
  const project = useStore((s) => s.project);
  const flow = useStore((s) => activeFlow(s));
  const shown = useStore((s) => activeLayout(s).playerIds);
  const hands = useStore((s) => s.studyHands);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const { falls, lo, hi, bars } = useMemo(() => {
    const bars = barMap(flow);
    const falls: Fall[] = [];
    const range: number[] = [];
    let hue = 0;
    for (const pl of project.players) {
      if (!shown.includes(pl.id)) continue;
      const ins = instrument(pl.instrumentId);
      if (ins.perc !== undefined || ins.kit) continue;
      ins.staves.forEach((_, si) => {
        const tr = flow.tracks[`${pl.id}:${si}`];
        const mine = hue++ % COLORS.length;
        for (const ev of tr?.events ?? []) for (const p of ev.pitches) range.push(midiOf(p));
        // one hand only: the upper staff of a two-staff instrument is the right hand, the lower the left
        if (ins.staves.length === 2 && hands !== 'both' && (hands === 'right') !== (si === 0)) return;
        for (const ev of tr?.events ?? []) {
          const from = secondsAt(flow, bars, ev.pos);
          const to = secondsAt(flow, bars, ev.pos + ev.dur);
          for (const p of ev.pitches) falls.push({ from, to, midi: midiOf(p), hue: mine });
        }
      });
    }
    falls.sort((a, b) => a.from - b.from);
    // whole octaves around what is played, never fewer than four
    let lo = Math.floor(Math.min(48, ...range) / 12) * 12;
    let hi = Math.ceil((Math.max(84, ...range) + 1) / 12) * 12;
    lo = Math.max(12, lo);
    hi = Math.min(120, hi);
    return { falls, lo, hi, bars };
  }, [project, flow, shown, hands]);

  useEffect(() => {
    const cv = canvas.current;
    const box = scroller.current;
    if (!cv || !box) return;
    // narrow screens: the keyboard is wider than the screen, and the view follows the notes
    let aim = -1;
    const draw = () => {
      const { playPos } = useStore.getState();
      const dpr = window.devicePixelRatio || 1;
      const W = cv.clientWidth;
      const H = cv.clientHeight;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
        cv.width = Math.round(W * dpr);
        cv.height = Math.round(H * dpr);
      }
      const g = cv.getContext('2d');
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = '#14110d';
      g.fillRect(0, 0, W, H);

      const whites: number[] = [];
      for (let m = lo; m < hi; m++) if (!isBlack(m)) whites.push(m);
      const kw = W / whites.length;
      const kh = Math.min(170, Math.max(H < 420 ? 60 : 90, H * 0.2));
      const top = H - kh;
      const bw = kw * 0.6;
      const xOf = (m: number) => (isBlack(m) ? (whites.indexOf(m - 1) + 1) * kw - bw / 2 : whites.indexOf(m) * kw);
      const wOf = (m: number) => (isBlack(m) ? bw : kw);
      const now = secondsAt(flow, bars, Math.min(playPos ?? 0, flowLength(bars)));
      const yOf = (t: number) => top - ((t - now) / WINDOW) * top;

      // octave guides and bar lines
      g.strokeStyle = 'rgba(255,255,255,0.06)';
      g.lineWidth = 1;
      for (const m of whites) {
        if (m % 12 !== 0) continue;
        const x = Math.round(xOf(m)) + 0.5;
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, top);
        g.stroke();
      }
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.font = '11px system-ui, sans-serif';
      for (const b of bars) {
        const t = secondsAt(flow, bars, b.start);
        if (t < now || t > now + WINDOW) continue;
        const y = Math.round(yOf(t)) + 0.5;
        g.strokeStyle = 'rgba(255,255,255,0.13)';
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(W, y);
        g.stroke();
        g.fillText(String(b.number), box.scrollLeft + 6, y - 4);
      }

      // falling notes
      const down = new Map<number, number>();
      let left = Infinity;
      let right = -Infinity;
      for (const f of falls) {
        if (f.from > now + WINDOW) break;
        if (f.to < now) continue;
        left = Math.min(left, xOf(f.midi));
        right = Math.max(right, xOf(f.midi) + wOf(f.midi));
        if (f.from <= now) down.set(f.midi, f.hue);
        const x = xOf(f.midi) + 1;
        const w = wOf(f.midi) - 2;
        const y1 = yOf(f.to);
        const y2 = Math.min(top, yOf(f.from));
        const h = Math.max(4, y2 - y1 - 2);
        g.fillStyle = COLORS[f.hue];
        g.globalAlpha = isBlack(f.midi) ? 0.8 : 1;
        g.beginPath();
        g.roundRect(x, y2 - h, w, h, Math.min(5, w / 2));
        g.fill();
        g.globalAlpha = 1;
        if (w >= 15 && h >= 16) {
          g.fillStyle = 'rgba(0,0,0,0.75)';
          g.font = `600 ${Math.min(12, w * 0.5)}px system-ui, sans-serif`;
          g.textAlign = 'center';
          g.fillText(NAMES[((f.midi % 12) + 12) % 12], x + w / 2, y2 - 5);
          g.textAlign = 'left';
        }
      }

      // the keyboard, pressed keys in their part's colour
      g.fillStyle = '#e2421f';
      g.fillRect(0, top - 3, W, 3);
      for (const m of whites) {
        const x = xOf(m);
        g.fillStyle = down.has(m) ? COLORS[down.get(m)!] : '#f6f0e2';
        g.fillRect(x + 0.5, top, kw - 1, kh);
        // every key says its note; C also says its octave. Keys too thin for a letter keep only the Cs.
        const isC = m % 12 === 0;
        if (isC || kw >= 11) {
          const wide = kw >= 20;
          g.fillStyle = down.has(m) ? 'rgba(0,0,0,0.85)' : isC ? 'rgba(0,0,0,0.7)' : 'rgba(0,0,0,0.45)';
          g.font = `${isC || down.has(m) ? 600 : 500} ${Math.min(13, Math.max(8, kw * 0.55))}px system-ui, sans-serif`;
          g.textAlign = 'center';
          const name = NAMES[((m % 12) + 12) % 12];
          g.fillText(isC && (wide || kw < 11) ? `C${m / 12 - 1}` : name, x + kw / 2, H - 7);
          g.textAlign = 'left';
        }
      }
      for (let m = lo; m < hi; m++) {
        if (!isBlack(m)) continue;
        g.fillStyle = down.has(m) ? COLORS[down.get(m)!] : '#17130f';
        g.fillRect(xOf(m), top, bw, kh * 0.62);
        if (down.has(m)) {
          g.strokeStyle = '#17130f';
          g.strokeRect(xOf(m) + 0.5, top + 0.5, bw - 1, kh * 0.62 - 1);
        }
        if (bw >= 15) {
          g.fillStyle = down.has(m) ? 'rgba(0,0,0,0.85)' : 'rgba(255,255,255,0.6)';
          g.font = `500 ${Math.min(11, bw * 0.5)}px system-ui, sans-serif`;
          g.textAlign = 'center';
          g.fillText(NAMES[((m % 12) + 12) % 12], xOf(m) + bw / 2, top + kh * 0.62 - 6);
          g.textAlign = 'left';
        }
      }

      // keep the notes on screen when the keyboard does not fit
      const view = box.clientWidth;
      if (W > view + 1 && right > left && (left < box.scrollLeft || right > box.scrollLeft + view)) {
        const to = Math.max(0, Math.min(W - view, (left + right) / 2 - view / 2));
        if (Math.abs(to - aim) > kw) {
          box.scrollTo({ left: to, behavior: aim < 0 ? 'auto' : 'smooth' });
          aim = to;
        }
      }
    };
    draw();
    const unsub = useStore.subscribe((now, was) => now.playPos !== was.playPos && draw());
    const size = new ResizeObserver(draw);
    size.observe(cv);
    // bar numbers stay at the left edge of what is on screen
    box.addEventListener('scroll', draw, { passive: true });
    return () => {
      unsub();
      size.disconnect();
      box.removeEventListener('scroll', draw);
    };
  }, [falls, lo, hi, bars, flow]);

  let keys = 0;
  for (let m = lo; m < hi; m++) if (!isBlack(m)) keys++;
  return (
    <div className="piano-wrap" ref={scroller}>
      <canvas className="piano-roll" ref={canvas} style={{ minWidth: keys * MIN_KEY }} aria-label="Falling notes over a piano keyboard" />
    </div>
  );
}
