import { drumKey, instrument } from '../model/instruments';
import { midiOf } from '../model/pitch';
import { levelAt } from '../model/expression';
import { barMap } from '../model/time';
import { TPQ, type Flow, type Project, type Sound } from '../model/types';

/** Ticks per quarter written to the file (MIDI cannot hold the notation grid exactly). */
const DIVISION = 960;

const PROGRAM: Record<Sound, number> = { piano: 0, strings: 48, wind: 73, brass: 60, pluck: 24, voice: 52, mallet: 12, drum: 0 };

const varlen = (n: number) => {
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
};
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const str = (s: string) => [...s].map((c) => c.charCodeAt(0) & 0x7f);

/** `t` in notation ticks; a note-off lands one file tick early so it never overlaps the next note-on. */
function chunk(events: { t: number; d: number[]; off?: boolean }[]): number[] {
  const at = (e: { t: number; off?: boolean }) => Math.max(0, Math.round((e.t * DIVISION) / TPQ) - (e.off ? 1 : 0));
  const timed = events.map((e) => ({ ...e, mt: at(e) })).sort((a, b) => a.mt - b.mt);
  const body: number[] = [];
  let last = 0;
  for (const e of timed) {
    body.push(...varlen(e.mt - last), ...e.d);
    last = e.mt;
  }
  body.push(0, 0xff, 0x2f, 0);
  return [...str('MTrk'), ...u32(body.length), ...body];
}

/** Standard MIDI File, type 1, one track per staff. */
export function toMidi(project: Project, flow: Flow): Uint8Array {
  const bars = barMap(flow);
  const meta: { t: number; d: number[] }[] = [];
  for (const b of bars) {
    if (b.meterChange) meta.push({ t: b.start, d: [0xff, 0x58, 4, b.meter.num, Math.log2(b.meter.den), 24, 8] });
    const tempo = flow.tempos.find((t) => t.bar === b.index);
    if (tempo) {
      const us = Math.round(60_000_000 / tempo.bpm);
      meta.push({ t: b.start, d: [0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255] });
    }
  }
  const tracks = [chunk(meta)];
  const channels = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];
  project.players.forEach((pl, pi) => {
    const ins = instrument(pl.instrumentId);
    // unpitched percussion goes to the General MIDI drum channel with its own key
    const channel = ins.perc !== undefined ? 9 : channels[pi % channels.length];
    ins.staves.forEach((_, si) => {
      const tr = flow.tracks[`${pl.id}:${si}`];
      const name = str(pl.name);
      const ev: { t: number; d: number[]; off?: boolean }[] = [
        { t: 0, d: [0xff, 0x03, name.length, ...name] },
        { t: 0, d: [0xc0 | channel, PROGRAM[ins.sound]] },
      ];
      for (const e of tr?.events ?? [])
        for (const p of e.pitches) {
          const m = drumKey(ins, p) ?? Math.max(0, Math.min(127, midiOf(p)));
          ev.push({ t: e.pos, d: [0x90 | channel, m, Math.max(1, Math.min(127, Math.round(levelAt(tr, e.pos) * 124)))] });
          ev.push({ t: e.pos + e.dur, d: [0x80 | channel, m, 0], off: true });
        }
      for (const sp of tr?.spanners ?? [])
        if (sp.kind === 'pedal') ev.push({ t: sp.from, d: [0xb0 | channel, 64, 127] }, { t: sp.to, d: [0xb0 | channel, 64, 0], off: true });
      tracks.push(chunk(ev));
    });
  });
  return new Uint8Array([...str('MThd'), ...u32(6), 0, 1, 0, tracks.length, DIVISION >> 8, DIVISION & 255, ...tracks.flat()]);
}
