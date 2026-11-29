import { spellInKey } from '../../model/pitch';
import { barLen } from '../../model/time';
import { TPQ, val, type MeterChange } from '../../model/types';
import { bump, type RawPart, type RawScore } from './build';
import { splitHands, tidy, type Played } from './perform';

/** General MIDI program → an instrument name the matcher understands. */
const GM: [number, string][] = [
  [5, 'Piano'], [6, 'Harpsichord'], [7, 'Piano'], [8, 'Piano'], [9, 'Glockenspiel'], [11, 'Vibraphone'], [12, 'Marimba'], [13, 'Xylophone'],
  [15, 'Glockenspiel'], [23, 'Organ'], [31, 'Guitar'], [39, 'Contrabass'], [40, 'Violin'], [41, 'Viola'], [42, 'Violoncello'], [43, 'Contrabass'],
  [45, 'Violin'], [46, 'Harp'], [51, 'Violin'], [55, 'Soprano'], [56, 'Trumpet'], [57, 'Trombone'], [58, 'Tuba'], [59, 'Trumpet'],
  [63, 'Horn'], [64, 'Alto Saxophone'], [65, 'Alto Saxophone'], [67, 'Tenor Saxophone'], [68, 'Oboe'], [69, 'Oboe'], [70, 'Bassoon'], [71, 'Clarinet'],
  [72, 'Piccolo'], [73, 'Flute'], [74, 'Recorder'], [79, 'Flute'],
];
const gmName = (program: number) => GM.find(([max]) => program <= max)?.[1] ?? 'Piano';

interface Voice {
  channel: number;
  name: string;
  program: number;
  notes: Played[];
}

/** Standard MIDI File (type 0 / 1) → format-neutral score. Timing is quantised: MIDI carries no notation. */
export function parseMidi(buf: ArrayBuffer): RawScore {
  const v = new DataView(buf);
  const tag = (at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
  if (buf.byteLength < 14 || tag(0) !== 'MThd') throw new Error('That file is not a MIDI file');
  const division = v.getUint16(12);
  if (division & 0x8000) throw new Error('SMPTE-timed MIDI files are not supported');
  const scale = TPQ / division;

  const score: RawScore = { title: '', flowTitle: '', composer: '', bars: 1, meters: [], keys: [], tempos: [], parts: [], skipped: {} };
  const voices = new Map<string, Voice>();
  const meterAt: { tick: number; num: number; den: number }[] = [];
  const tempoAt: { tick: number; bpm: number }[] = [];
  let fifths: number | undefined;
  let lastTick = 0;

  let at = 8 + v.getUint32(4);
  for (let track = 0; at + 8 <= buf.byteLength; track++) {
    const end = at + 8 + v.getUint32(at + 4);
    if (tag(at) !== 'MTrk') {
      at = end;
      continue;
    }
    at += 8;
    let tick = 0;
    let status = 0;
    let trackName = '';
    const open = new Map<number, number[]>();
    const voice = (ch: number): Voice => {
      const key = `${track}:${ch}`;
      let hit = voices.get(key);
      if (!hit) voices.set(key, (hit = { channel: ch, name: trackName, program: -1, notes: [] }));
      return hit;
    };
    const varlen = () => {
      let n = 0;
      for (;;) {
        const b = v.getUint8(at++);
        n = (n << 7) | (b & 0x7f);
        if (!(b & 0x80)) return n;
      }
    };
    while (at < Math.min(end, buf.byteLength)) {
      tick += varlen() * scale;
      let b = v.getUint8(at);
      if (b & 0x80) {
        at++;
        if (b < 0xf0) status = b;
      } else b = status;
      if (b === 0xff) {
        const type = v.getUint8(at++);
        const len = varlen();
        if (type === 0x03 && !trackName) {
          trackName = new TextDecoder().decode(new Uint8Array(buf, at, len)).trim();
          for (const [k, vc] of voices) if (k.startsWith(`${track}:`) && !vc.name) vc.name = trackName;
        } else if (type === 0x51 && len === 3) {
          const us = (v.getUint8(at) << 16) | (v.getUint8(at + 1) << 8) | v.getUint8(at + 2);
          if (us) tempoAt.push({ tick, bpm: 60_000_000 / us });
        } else if (type === 0x58 && len >= 2) meterAt.push({ tick, num: v.getUint8(at), den: 2 ** v.getUint8(at + 1) });
        else if (type === 0x59 && len >= 1) fifths ??= v.getInt8(at);
        at += len;
        continue;
      }
      if (b === 0xf0 || b === 0xf7) {
        at += varlen();
        continue;
      }
      const kind = b & 0xf0;
      const ch = b & 0x0f;
      const d1 = v.getUint8(at++);
      const d2 = kind === 0xc0 || kind === 0xd0 ? 0 : v.getUint8(at++);
      if (kind === 0xc0) voice(ch).program = d1;
      else if (kind === 0x90 && d2 > 0) {
        if (ch === 9) bump(score.skipped, 'unpitched');
        else open.set((ch << 7) | d1, [...(open.get((ch << 7) | d1) ?? []), tick]);
      } else if (kind === 0x80 || kind === 0x90) {
        const start = open.get((ch << 7) | d1)?.shift();
        if (start !== undefined) {
          voice(ch).notes.push({ midi: d1, start, end: Math.max(tick, start + 1) });
          lastTick = Math.max(lastTick, tick);
        }
      }
    }
    at = end;
  }

  // meters: tick → bar index
  meterAt.sort((a, b) => a.tick - b.tick);
  if (!meterAt.length || meterAt[0].tick > 0) meterAt.unshift({ tick: 0, num: 4, den: 4 });
  let bar = 0;
  meterAt.forEach((m, i) => {
    if (i) bar += Math.max(1, Math.round((m.tick - meterAt[i - 1].tick) / barLen(meterAt[i - 1])));
    if ([1, 2, 4, 8, 16, 32].includes(m.den) && m.num > 0) score.meters = [...score.meters.filter((x) => x.bar !== bar), { bar, num: m.num, den: m.den }];
  });
  const barOf = (tick: number) => {
    let start = 0;
    let cur: MeterChange = { bar: 0, num: 4, den: 4 };
    for (let b = 0; ; b++) {
      cur = score.meters.find((x) => x.bar === b) ?? cur;
      if (tick < start + barLen(cur) - 1) return b;
      start += barLen(cur);
    }
  };
  score.bars = barOf(Math.max(0, lastTick - 1)) + 1;
  score.keys = [{ bar: 0, fifths: fifths ?? 0 }];
  // a tempo map with dozens of entries is a recorded rubato, not markings: keep the opening tempo only
  tempoAt.sort((a, b) => a.tick - b.tick);
  for (const t of tempoAt.length > 12 ? tempoAt.slice(0, 1) : tempoAt) {
    const b = barOf(t.tick);
    if (!score.tempos.some((x) => x.bar === b)) score.tempos.push({ bar: b, bpm: t.bpm });
  }

  // notation-exported files sit on the 32nd grid already; played ones get 16ths
  const all = [...voices.values()].flatMap((x) => x.notes);
  const fine = val(32);
  const exact = all.filter((n) => Math.abs(n.start - Math.round(n.start / fine) * fine) <= TPQ / 48).length >= all.length * 0.95;
  const grid = exact ? fine : val(16);
  if (!exact) bump(score.skipped, 'quantised');

  // two tracks sharing name and channel are the two staves of one keyboard part
  const groups = new Map<string, Voice[]>();
  for (const vc of voices.values()) {
    if (!vc.notes.length) continue;
    const key = `${vc.name}|${vc.channel}`;
    const g = groups.get(key);
    if (vc.name && g?.length === 1) g.push(vc);
    else groups.set(g ? `${key}|${groups.size}` : key, [vc]);
  }
  for (const group of groups.values()) {
    const [vc] = group;
    const notes = group.flatMap((x) => x.notes);
    const lo = Math.min(...notes.map((n) => n.midi));
    const hi = Math.max(...notes.map((n) => n.midi));
    // keyboard playing on one track: give it a grand staff
    const keyboard = group.length === 1 && vc.program <= 7 && /piano|keyboard|klavier|^$/i.test(vc.name) && lo < 55 && hi > 64;
    const hands = group.length === 2 ? group.map((x) => x.notes) : keyboard ? splitHands(vc.notes) : [vc.notes];
    const part: RawPart = {
      name: vc.name || (keyboard ? 'Piano' : gmName(Math.max(0, vc.program))),
      abbr: '',
      clefs: hands.length === 2 ? ['treble', 'bass'] : [(lo + hi) / 2 < 57 ? 'bass' : 'treble'],
      notes: [],
      dynamics: [],
      slurs: [],
    };
    hands.forEach((hand, staff) => {
      for (const c of tidy(hand, grid))
        part.notes.push({ staff, voice: '1', pos: c.pos, dur: c.dur, pitches: c.midis.map((m) => spellInKey(m, fifths ?? 0)), tied: false });
    });
    score.parts.push(part);
  }
  return score;
}
