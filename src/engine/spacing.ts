import { keyAlter } from '../model/pitch';
import type { NoteEvent } from '../model/types';
import { ACCIDENTAL, GLYPH, gw } from './smufl';

/**
 * Width a note asks for in front of its column: accidentals at their measured glyph widths,
 * grace notes, lyric overhang, chord flips. Shared by casting-off and the renderer, so the
 * room promised while spacing is the room used while drawing.
 */
export function colExtra(ev: NoteEvent, fifths: number, first: boolean): number {
  let extra = 0;
  const accs = ev.pitches.filter((p) => p.alter !== keyAlter(fifths, p.step));
  if (accs.length) extra = Math.max(extra, accs.reduce((a, p) => a + gw(ACCIDENTAL[p.alter] ?? GLYPH.natural) + 1.5, 3));
  if (ev.pitches.length > 2) extra = Math.max(extra, 4);
  if (ev.lyric && first) extra = Math.max(extra, ev.lyric.length * 3.3);
  if (ev.graces?.length && first) extra = Math.max(extra, 6 + ev.graces.length * 13);
  return extra;
}

interface Seg {
  x0: number;
  x1: number;
  y: number;
}

/**
 * The ink profile of one staff over one system: what has been drawn, and how far it reaches.
 * `below` grows downward (larger y), `above` upward (smaller y). Floating objects — lyrics,
 * dynamics, hairpins, octave lines — ask it where they can sit without touching anything.
 */
export class Skyline {
  private above: Seg[] = [];
  private below: Seg[] = [];

  constructor(
    /** the staff's own top line */
    public readonly top: number,
    /** the staff's bottom line */
    public readonly bottom: number,
  ) {}

  /** Declare drawn ink spanning [x0, x1] from y0 down to y1. */
  add(x0: number, x1: number, y0: number, y1: number) {
    const [a, b] = y0 <= y1 ? [y0, y1] : [y1, y0];
    if (a < this.top) this.above.push({ x0, x1, y: a });
    if (b > this.bottom) this.below.push({ x0, x1, y: b });
  }

  /** Lowest ink over [x0, x1] (≥ the staff's bottom line). */
  belowAt(x0: number, x1: number): number {
    let y = this.bottom;
    for (const s of this.below) if (s.x1 >= x0 && s.x0 <= x1 && s.y > y) y = s.y;
    return y;
  }

  /** Highest ink over [x0, x1] (≤ the staff's top line). */
  aboveAt(x0: number, x1: number): number {
    let y = this.top;
    for (const s of this.above) if (s.x1 >= x0 && s.x0 <= x1 && s.y < y) y = s.y;
    return y;
  }
}
