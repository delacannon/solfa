import type { Track } from './types';

/** Loudness of each dynamic marking, 0–1. */
export const VEL: Record<string, number> = { ppp: 0.2, pp: 0.3, p: 0.42, mp: 0.55, mf: 0.68, f: 0.82, ff: 0.95, fff: 1, sf: 0.9, sfz: 0.95, fp: 0.8, fz: 0.9 };
const DEFAULT = 0.68;
/** How far a hairpin moves the level when no dynamic marks its end. */
const SWELL = 0.22;

/**
 * Loudness at a position: the last dynamic, shaped by any hairpin that starts after it — a straight ramp
 * to the dynamic at the hairpin's end (or a step louder / softer, or to almost nothing for niente), held
 * after the hairpin until the next marking.
 */
export function levelAt(track: Track | undefined, pos: number): number {
  if (!track) return DEFAULT;
  let base = DEFAULT;
  let since = -Infinity;
  for (const d of track.dynamics) if (d.pos <= pos && d.pos >= since && VEL[d.text] !== undefined) [base, since] = [VEL[d.text], d.pos];
  const pin = (track.spanners ?? [])
    .filter((s) => s.kind === 'hairpin' && s.from <= pos && s.from >= since)
    .sort((a, b) => b.from - a.from)[0];
  if (!pin) return base;
  const marked = track.dynamics.find((d) => d.pos === pin.to && VEL[d.text] !== undefined);
  const target = marked ? VEL[marked.text] : pin.niente && !pin.cresc ? 0.1 : Math.max(0.1, Math.min(1, base + (pin.cresc ? SWELL : -SWELL)));
  if (pos >= pin.to) return target;
  const k = (pos - pin.from) / Math.max(1, pin.to - pin.from);
  return base + (target - base) * k;
}

/** Where the sustain pedal holding a note at `pos` lifts, if one is down. */
export const pedalUntil = (track: Track | undefined, pos: number): number | undefined =>
  track?.spanners?.find((s) => s.kind === 'pedal' && pos >= s.from && pos < s.to)?.to;

/** A trill over this note of `voice`. */
export const trillAt = (track: Track | undefined, pos: number, voice: number) =>
  track?.spanners?.some((s) => s.kind === 'trill' && (s.voice ?? 0) === voice && pos >= s.from && pos < s.to) ?? false;

/** The playing technique in force at a position (the last one written at or before it). */
export const techniqueAt = (track: Track | undefined, pos: number): string | undefined =>
  [...(track?.techniques ?? [])].reverse().find((t) => t.pos <= pos)?.text;
