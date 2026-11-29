import { TPQ, WHOLE, type Flow } from './types';

export interface Meter {
  num: number;
  den: number;
}

export interface BarInfo {
  index: number;
  start: number;
  len: number;
  meter: Meter;
  fifths: number;
  /** meter / key differs from the previous bar (or first bar) */
  meterChange: boolean;
  keyChange: boolean;
  /** ticks missing at the front of a pickup bar (0 for a full bar): its music sits at the end of the meter */
  lead: number;
  /** number printed for this bar: a pickup bar is 0, the bar after it 1 */
  number: number;
}

export const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));

export const barLen = (m: Meter) => (WHOLE / m.den) * m.num;

const at = <T extends { bar: number }>(list: T[], bar: number): T | undefined => {
  let hit: T | undefined;
  for (const c of list) if (c.bar <= bar && (!hit || c.bar >= hit.bar)) hit = c;
  return hit;
};

export function barMap(flow: Flow): BarInfo[] {
  const out: BarInfo[] = [];
  let start = 0;
  let prevMeter: Meter | null = null;
  let prevFifths: number | null = null;
  const first = at(flow.meters, 0) ?? { num: 4, den: 4 };
  const hasPickup = !!flow.pickup && flow.pickup > 0 && flow.pickup < barLen(first);
  for (let b = 0; b < flow.bars; b++) {
    const m = at(flow.meters, b) ?? { num: 4, den: 4 };
    const fifths = at(flow.keys, b)?.fifths ?? 0;
    const meter = { num: m.num, den: m.den };
    const full = barLen(meter);
    const pickup = b === 0 && flow.pickup && flow.pickup > 0 && flow.pickup < full ? flow.pickup : 0;
    const len = pickup || full;
    out.push({
      index: b,
      start,
      len,
      meter,
      fifths,
      meterChange: !prevMeter || prevMeter.num !== meter.num || prevMeter.den !== meter.den,
      keyChange: prevFifths === null ? fifths !== 0 : prevFifths !== fifths,
      lead: full - len,
      number: b + (hasPickup ? 0 : 1),
    });
    prevMeter = meter;
    prevFifths = fifths;
    start += len;
  }
  return out;
}

export function barAt(bars: BarInfo[], pos: number): BarInfo {
  for (let i = bars.length - 1; i >= 0; i--) if (bars[i].start <= pos) return bars[i];
  return bars[0];
}

export const flowLength = (bars: BarInfo[]) => {
  const last = bars[bars.length - 1];
  return last ? last.start + last.len : 0;
};

export const tempoAtBar = (flow: Flow, bar: number) => at(flow.tempos, bar)?.bpm ?? 96;

/** Seconds from flow start for a tick position, honouring tempo changes. */
export function secondsAt(flow: Flow, bars: BarInfo[], pos: number): number {
  let t = 0;
  for (const b of bars) {
    if (b.start >= pos) break;
    const span = Math.min(pos, b.start + b.len) - b.start;
    t += (span / TPQ) * (60 / tempoAtBar(flow, b.index));
  }
  return t;
}

export function posAtSeconds(flow: Flow, bars: BarInfo[], sec: number): number {
  let t = 0;
  for (const b of bars) {
    const spt = 60 / tempoAtBar(flow, b.index) / TPQ;
    const d = b.len * spt;
    if (t + d > sec) return b.start + (sec - t) / spt;
    t += d;
  }
  return flowLength(bars);
}

/**
 * The order playback walks the flow in: straight through, taking each repeated section twice.
 * A repeat end without a start goes back to the first full bar. On the second pass the bars of a
 * first ending are skipped, so the music runs on into the second ending.
 */
export function playOrder(flow: Flow, bars: BarInfo[]): { from: number; to: number }[] {
  const rep = flow.repeats ?? [];
  const endings = flow.endings ?? [];
  const segs: { from: number; to: number }[] = [];
  const taken = new Set<number>();
  let home = bars[0]?.lead ? 1 : 0;
  let segStart = 0;
  let pass = 1;
  let lastEnd = -1;
  for (let i = 0; i < bars.length; i++) {
    // on a later pass, the bars of an earlier ending step aside
    const skip = endings.find((e) => e.pass < pass && i >= e.from && i < e.to);
    if (skip) {
      if (bars[i].start > segStart) segs.push({ from: segStart, to: bars[i].start });
      segStart = bars[Math.min(skip.to, bars.length - 1)].start;
      if (skip.to >= bars.length) segStart = flowLength(bars);
      i = skip.to - 1;
      continue;
    }
    const r = rep.find((x) => x.bar === i);
    if (r?.start) {
      home = i;
      // a start seen again on the way back to an untaken ending keeps the second pass
      if (i > lastEnd) pass = 1;
    }
    if (r?.end && !taken.has(i)) {
      taken.add(i);
      lastEnd = i;
      segs.push({ from: segStart, to: bars[i].start + bars[i].len });
      segStart = bars[Math.min(home, i)].start;
      pass = 2;
      i = Math.min(home, i) - 1;
    }
  }
  const total = flowLength(bars);
  if (segStart < total) segs.push({ from: segStart, to: total });
  const base = segs.filter((s) => s.to > s.from);

  /* D.C. / D.S.: cut at the instruction, replay from the top or the segno, honour Fine / To Coda → Coda */
  const jumps = flow.jumps ?? [];
  const jump = jumps.find((j) => j.kind.startsWith('dc') || j.kind.startsWith('ds'));
  if (!jump || jump.bar >= bars.length) return base;
  const at = (kind: string) => jumps.find((j) => j.kind === kind && j.bar < bars.length);
  const cutAt = bars[jump.bar].start + bars[jump.bar].len;
  const out: { from: number; to: number }[] = [];
  for (const s of base) {
    if (s.from >= cutAt) continue;
    out.push({ from: s.from, to: Math.min(s.to, cutAt) });
    if (s.to >= cutAt) break;
  }
  const segno = at('segno');
  const from = jump.kind.startsWith('ds') && segno ? bars[segno.bar].start : bars[bars[0]?.lead ? 1 : 0]?.start ?? 0;
  const fine = at('fine');
  const toCoda = at('toCoda');
  const coda = at('coda');
  if (jump.kind.endsWith('Coda') && toCoda && coda && coda.bar > toCoda.bar) {
    const stop = bars[toCoda.bar].start + bars[toCoda.bar].len;
    if (stop > from) out.push({ from, to: stop });
    out.push({ from: bars[coda.bar].start, to: total });
  } else {
    const stop = jump.kind.endsWith('Fine') && fine ? bars[fine.bar].start + bars[fine.bar].len : total;
    if (stop > from) out.push({ from, to: stop });
  }
  return out.filter((s) => s.to > s.from);
}
