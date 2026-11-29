import type { Ornament } from './types';

/** Popover words for per-note ornaments (the lines popover routes these to the selection). */
export function parseOrnament(text: string): Ornament | null {
  const t = text.trim().toLowerCase();
  if (t === 'mord' || t === 'mordent') return 'mordent';
  if (t === 'invmord' || t === 'inverted mordent' || t === 'pralltriller' || t === 'prall') return 'invMordent';
  if (t === 'turn') return 'turn';
  if (t === 'invturn' || t === 'inverted turn') return 'invTurn';
  const m = /^trem(?:olo)?\s*([1-3])?$/.exec(t);
  if (m) return `trem${m[1] ?? '3'}` as Ornament;
  return null;
}

export const ORNAMENT_LABEL: Record<Ornament, string> = {
  mordent: 'Mordent',
  invMordent: 'Inverted mordent',
  turn: 'Turn',
  invTurn: 'Inverted turn',
  trem1: 'Tremolo (8ths)',
  trem2: 'Tremolo (16ths)',
  trem3: 'Tremolo (32nds)',
};

/** Tremolo stroke count, 0 for other ornaments. */
export const tremStrokes = (o: Ornament | undefined): number => (o && o.startsWith('trem') ? +o.slice(4) : 0);
