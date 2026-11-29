import { val, type Pitch } from './types';

/** How a chord is laid out in time by the left hand. */
export type Pattern = 'block' | 'broken' | 'arp';
export const PATTERNS: [Pattern, string, string][] = [
  ['block', 'Block', 'All the notes of the chord together'],
  ['broken', 'Broken', 'Root, fifth, then the third an octave up held to the end (lullaby style)'],
  ['arp', 'Arpeggio', 'Running eighths in open position — root, fifth, seventh, third on top — and back down'],
];

const EIGHTH = val(8);
const up = (p: Pitch): Pitch => ({ ...p, octave: p.octave + 1 });

/** Lay a voiced chord (`hand`, lowest first) over `dur` ticks from `pos`. */
export function accompany(hand: Pitch[], pos: number, dur: number, pattern: Pattern): { pos: number; dur: number; pitches: Pitch[] }[] {
  const block = [{ pos, dur, pitches: hand }];
  if (pattern === 'block' || hand.length < 3 || dur < 2 * EIGHTH) return block;
  if (pattern === 'broken') {
    if (dur < 3 * EIGHTH) return block;
    return [
      { pos, dur: EIGHTH, pitches: [hand[0]] },
      { pos: pos + EIGHTH, dur: EIGHTH, pitches: [hand[2]] },
      { pos: pos + 2 * EIGHTH, dur: dur - 2 * EIGHTH, pitches: [up(hand[1])] },
    ];
  }
  // open position: root, fifth, seventh (the octave in a triad), then the third on top — and back down
  const tones = [hand[0], hand[2], hand[3] ?? up(hand[0]), up(hand[1])];
  const cycle = [0, 1, 2, 3, 2, 1];
  const out = [];
  for (let at = 0, i = 0; at < dur; at += EIGHTH, i++) out.push({ pos: pos + at, dur: Math.min(EIGHTH, dur - at), pitches: [tones[cycle[i % cycle.length]]] });
  return out;
}
