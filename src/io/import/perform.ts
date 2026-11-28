/** A note as performed: free timing, in ticks. */
export interface Played {
  midi: number;
  start: number;
  end: number;
}

export interface Chord {
  pos: number;
  dur: number;
  midis: number[];
}

/**
 * Performance → notation: snap onsets to a grid, gather near-simultaneous notes into chords,
 * and stretch each chord to the next onset when the gap is a grid step or less (played legato
 * or slightly detached reads as full values, not a litter of tiny rests).
 */
export function tidy(notes: Played[], grid: number): Chord[] {
  const snap = (v: number) => Math.round(v / grid) * grid;
  const at = new Map<number, { end: number; midis: Set<number> }>();
  for (const n of notes) {
    const pos = Math.max(0, snap(n.start));
    const slot = at.get(pos) ?? { end: 0, midis: new Set<number>() };
    slot.midis.add(n.midi);
    slot.end = Math.max(slot.end, n.end);
    at.set(pos, slot);
  }
  const sorted = [...at.entries()].sort((a, b) => a[0] - b[0]);
  return sorted.map(([pos, slot], i) => {
    const next = sorted[i + 1]?.[0];
    let end = Math.max(pos + grid, snap(slot.end));
    if (next !== undefined && (end > next || next - end <= grid)) end = next;
    return { pos, dur: end - pos, midis: [...slot.midis].sort((a, b) => a - b) };
  });
}

/** Split two-hand playing at a key (default middle C): [right, left]. */
export const splitHands = (notes: Played[], at = 60): [Played[], Played[]] => [notes.filter((n) => n.midi >= at), notes.filter((n) => n.midi < at)];
