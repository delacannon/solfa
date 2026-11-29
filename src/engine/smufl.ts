/**
 * SMuFL glyphs and metrics for the Solfa renderer. One staff space = 10 engraving units
 * (the Bravura font draws on a 4-space em, so 40px type puts glyphs exactly on this grid).
 */

export const SIZE = 40;

export const GLYPH = {
  gClef: '',
  gClef8vb: '',
  fClef: '',
  cClef: '',
  headWhole: '',
  headHalf: '',
  headBlack: '',
  dot: '',
  flat: '',
  natural: '',
  sharp: '',
  dblSharp: '',
  dblFlat: '',
  restWhole: '',
  restHalf: '',
  restQuarter: '',
  rest8: '',
  rest16: '',
  rest32: '',
  rest64: '',
  rest128: '',
  flag8Up: '',
  flag8Down: '',
  flag16Up: '',
  flag16Down: '',
  flag32Up: '',
  flag32Down: '',
  flag64Up: '',
  flag64Down: '',
  flag128Up: '',
  flag128Down: '',
  accentAbove: '',
  accentBelow: '',
  staccatoAbove: '',
  staccatoBelow: '',
  tenutoAbove: '',
  tenutoBelow: '',
  marcatoAbove: '',
  marcatoBelow: '',
  fermataAbove: '',
  mordent: '\ue56d',
  shortTrill: '\ue56c',
  turn: '\ue567',
  turnInverted: '\ue568',
  brace: '',
  timeDigits: ['', '', '', '', '', '', '', '', '', ''],
} as const;

export const ACCIDENTAL: Record<number, string> = { [-2]: GLYPH.dblFlat, [-1]: GLYPH.flat, 0: GLYPH.natural, 1: GLYPH.sharp, 2: GLYPH.dblSharp };

import { val } from '../model/types';

export const HEAD_FOR = (base: number) => (base >= val(1) ? GLYPH.headWhole : base >= val(2) ? GLYPH.headHalf : GLYPH.headBlack);
export const REST_FOR = (base: number) =>
  base >= val(1) ? GLYPH.restWhole : base >= val(2) ? GLYPH.restHalf : base >= val(4) ? GLYPH.restQuarter : base >= val(8) ? GLYPH.rest8 : base >= val(16) ? GLYPH.rest16 : base >= val(32) ? GLYPH.rest32 : base >= val(64) ? GLYPH.rest64 : GLYPH.rest128;
export const FLAG_FOR = (base: number, up: boolean) =>
  base >= val(8) ? (up ? GLYPH.flag8Up : GLYPH.flag8Down) : base >= val(16) ? (up ? GLYPH.flag16Up : GLYPH.flag16Down) : base >= val(32) ? (up ? GLYPH.flag32Up : GLYPH.flag32Down) : base >= val(64) ? (up ? GLYPH.flag64Up : GLYPH.flag64Down) : up ? GLYPH.flag128Up : GLYPH.flag128Down;

/** Engraving line weights, in engraving units (SMuFL defaults for Bravura). */
export const RULE = {
  staffLine: 1.3,
  stem: 1.2,
  barline: 1.6,
  thickBarline: 5,
  ledger: 1.6,
  beam: 5,
  beamGap: 2.5,
  stemLen: 35,
};

let ctx: CanvasRenderingContext2D | null | undefined;

/** Advance width of glyphs at staff scale, measured from the loaded font (fallbacks for tests). */
export function glyphWidth(text: string): number {
  if (ctx === undefined) {
    try {
      ctx = document.createElement('canvas').getContext('2d');
    } catch {
      ctx = null;
    }
  }
  if (ctx) {
    ctx.font = `${SIZE}px Bravura`;
    const w = ctx.measureText(text).width;
    if (w > 0) return w;
  }
  return text.length * 10;
}

const cache = new Map<string, number>();
export const gw = (g: string) => {
  let w = cache.get(g);
  if (w === undefined) cache.set(g, (w = glyphWidth(g)));
  return w;
};
