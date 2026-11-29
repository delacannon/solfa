import { NOTE_SPANS, type NoteEvent, type SpanKind, type Spanner, type Track } from './types';

const vOf = (e: { voice?: number }) => e.voice ?? 0;

/** The notes a note-attached spanner joins: every note of its voice starting inside its range. */
export const spanNotes = (track: Track | undefined, sp: Spanner): NoteEvent[] =>
  (track?.events ?? []).filter((e) => vOf(e) === (sp.voice ?? 0) && e.pos >= sp.from && e.pos < sp.to).sort((a, b) => a.pos - b.pos);

/** Fewest notes a kind needs to make sense. */
const NEEDS: Partial<Record<SpanKind, number>> = { slur: 2, gliss: 2, trill: 1 };

/** A spanner over the span of two notes, end of the last one exclusive. */
export const overNotes = (first: NoteEvent, last: NoteEvent) => ({ from: first.pos, to: Math.max(first.pos + first.dur, last.pos + last.dur) });

/** Drop spanners that no longer hold anything: an empty range, or too few notes left for a slur, gliss or trill. */
export function pruneSpanners(t: Track) {
  if (!t.spanners?.length) return;
  t.spanners = t.spanners.filter((s) => s.to > s.from && (!NOTE_SPANS.has(s.kind) || spanNotes(t, s).length >= (NEEDS[s.kind] ?? 1)));
}

/** Octaves an ottava line moves the written music at a position (0 outside every ottava). */
export const ottavaAt = (track: Track | undefined, pos: number): number =>
  track?.spanners?.find((s) => s.kind === 'ottava' && pos >= s.from && pos < s.to)?.octaves ?? 0;

/** How each ottava reads on the page. */
export const OTTAVA_TEXT: Record<number, string> = { 1: '8va', 2: '15ma', [-1]: '8vb', [-2]: '15mb' };

export const SPAN_NAMES: Record<SpanKind, string> = {
  slur: 'Slur',
  hairpin: 'Hairpin',
  ottava: 'Octave line',
  pedal: 'Pedal line',
  trill: 'Trill',
  gliss: 'Glissando',
  line: 'Line',
};

/** Human name of one spanner: "Crescendo hairpin", "8va line" … */
export function spanLabel(s: Spanner): string {
  if (s.kind === 'hairpin') return s.cresc ? 'Crescendo hairpin' : 'Diminuendo hairpin';
  if (s.kind === 'ottava') return `${OTTAVA_TEXT[s.octaves ?? 1] ?? '8va'} line`;
  if (s.kind === 'line' && s.text) return `Line “${s.text}”`;
  return SPAN_NAMES[s.kind];
}

/**
 * Text a spanner is typed as in the lines popover, and back. `<` `>` hairpins, `8va` `8vb` `15ma` `15mb`,
 * `ped`, `tr`, `gliss`, `line` or `line text` / `--text` for a dashed line.
 */
export function parseSpan(text: string): Omit<Spanner, 'id' | 'from' | 'to'> | null {
  const t = text.trim();
  if (t === '<' || t === 'cresc') return { kind: 'hairpin', cresc: true };
  if (t === '>' || t === 'dim' || t === 'decresc') return { kind: 'hairpin', cresc: false };
  if (t === 'o<') return { kind: 'hairpin', cresc: true, niente: true };
  if (t === '>o') return { kind: 'hairpin', cresc: false, niente: true };
  const ott = Object.entries(OTTAVA_TEXT).find(([, v]) => v === t || (t === '8' && v === '8va') || (t === '15' && v === '15ma'));
  if (ott) return { kind: 'ottava', octaves: +ott[0] };
  if (/^(ped|pedal)$/i.test(t)) return { kind: 'pedal' };
  if (/^(tr|trill)$/i.test(t)) return { kind: 'trill' };
  if (/^(gliss|glissando)$/i.test(t)) return { kind: 'gliss' };
  if (t === 'slur') return { kind: 'slur' };
  const line = /^(line|--)\s*(.*)$/i.exec(t);
  if (line) return { kind: 'line', ...(line[2] ? { text: line[2] } : {}), ...(line[1] === '--' ? { dashed: true } : {}) };
  return null;
}
