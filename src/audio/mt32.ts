import type { Sound } from '../model/types';
import type { Mt32Module } from './mt32emu/mt32.js';

/**
 * Roland MT-32 playback: Munt's emulator (WebAssembly) rendered into the audio graph.
 * Each of the app's sound families plays one MT-32 part with a fitting timbre; drums go to the rhythm part.
 */

/** MT-32 parts 1–8 listen on MIDI channels 2–9, rhythm on 10 (0-based here). */
const PART: Record<Sound, { ch: number; program: number }> = {
  piano: { ch: 1, program: 0 }, // Acou Piano 1
  strings: { ch: 2, program: 48 }, // Str Sect 1
  wind: { ch: 3, program: 72 }, // Flute 1
  brass: { ch: 4, program: 92 }, // Fr Horn 1
  pluck: { ch: 5, program: 59 }, // Guitar 1
  voice: { ch: 6, program: 122 }, // Chorale
  mallet: { ch: 7, program: 97 }, // Vibe 1
  drum: { ch: 9, program: -1 },
};

export interface Roms {
  control: ArrayBuffer;
  pcm: ArrayBuffer;
}

const CONTROL_SIZE = 65536;
const PCM_SIZES = [524288, 1048576]; // MT-32, CM-32L

/** Sort picked files into control and PCM ROM by size; null unless both are there. */
export async function romsFromFiles(files: File[]): Promise<Roms | null> {
  const control = files.find((f) => f.size === CONTROL_SIZE);
  const pcm = files.find((f) => PCM_SIZES.includes(f.size));
  return control && pcm ? { control: await control.arrayBuffer(), pcm: await pcm.arrayBuffer() } : null;
}

/* the ROMs stay in this browser once given */
const db = (): Promise<IDBDatabase> =>
  new Promise((ok, fail) => {
    const open = indexedDB.open('solfa-mt32', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('roms');
    open.onsuccess = () => ok(open.result);
    open.onerror = () => fail(open.error);
  });
async function stored(): Promise<Roms | null> {
  try {
    const d = await db();
    const get = (key: string) =>
      new Promise<ArrayBuffer | undefined>((ok) => {
        const r = d.transaction('roms').objectStore('roms').get(key);
        r.onsuccess = () => ok(r.result as ArrayBuffer | undefined);
        r.onerror = () => ok(undefined);
      });
    const [control, pcm] = [await get('control'), await get('pcm')];
    return control && pcm ? { control, pcm } : null;
  } catch {
    return null;
  }
}
async function store(roms: Roms) {
  try {
    const tx = (await db()).transaction('roms', 'readwrite');
    tx.objectStore('roms').put(roms.control, 'control');
    tx.objectStore('roms').put(roms.pcm, 'pcm');
  } catch {
    /* private mode: they are asked for again next time */
  }
}
/** A development server may hand the ROMs out from the machine it runs on (see vite.config.ts). */
async function served(): Promise<Roms | null> {
  const get = async (name: string, sizes: number[]) => {
    const r = await fetch(`${import.meta.env.BASE_URL}roms/${name}`);
    const buf = r.ok ? await r.arrayBuffer() : null;
    return buf && sizes.includes(buf.byteLength) ? buf : null;
  };
  try {
    const [control, pcm] = await Promise.all([get('MT32_CONTROL.ROM', [CONTROL_SIZE]), get('MT32_PCM.ROM', PCM_SIZES)]);
    return control && pcm ? { control, pcm } : null;
  } catch {
    return null;
  }
}

interface Message {
  t: number;
  msg: number;
}

let m: Mt32Module | null = null;
let node: ScriptProcessorNode | null = null;
let outPtr = 0;
let queue: Message[] = [];
const FRAMES = 1024;

export const mt32On = () => node !== null;

/**
 * Start the emulator and connect it to `dest`. Without `roms` the ones kept from last time are used.
 * Resolves false when there are no ROMs yet: ask for them and call again.
 */
export async function connectMt32(ctx: AudioContext, dest: AudioNode, roms?: Roms | null): Promise<boolean> {
  disconnectMt32();
  const use = roms ?? (await stored()) ?? (await served());
  if (!use) return false;
  if (!m) {
    const [{ default: factory }, { default: wasmUrl }] = await Promise.all([import('./mt32emu/mt32.js'), import('./mt32emu/mt32.wasm?url')]);
    m = await factory({ locateFile: () => wasmUrl });
  }
  const mod = m;
  const put = (b: ArrayBuffer) => {
    const p = mod._malloc(b.byteLength);
    mod.HEAPU8.set(new Uint8Array(b), p);
    return p;
  };
  const cp = put(use.control);
  const pp = put(use.pcm);
  const rc = mod._mt32w_open(cp, use.control.byteLength, pp, use.pcm.byteLength, ctx.sampleRate);
  mod._free(cp);
  mod._free(pp);
  if (rc !== 0) throw new Error('These files are not MT-32 ROMs the emulator knows');
  if (roms) void store(roms);
  for (const p of Object.values(PART)) if (p.program >= 0) mod._mt32w_msg(0xc0 | p.ch | (p.program << 8));
  if (!outPtr) outPtr = mod._malloc(FRAMES * 2 * 4);
  queue = [];
  const sp = ctx.createScriptProcessor(FRAMES, 0, 2);
  sp.onaudioprocess = (e) => {
    const L = e.outputBuffer.getChannelData(0);
    const R = e.outputBuffer.getChannelData(1);
    const sr = ctx.sampleRate;
    const n = L.length;
    let done = 0;
    while (done < n) {
      const now = e.playbackTime + done / sr;
      while (queue.length && queue[0].t <= now) mod._mt32w_msg(queue.shift()!.msg);
      // render up to the next message, so notes start on their sample
      const run = queue.length ? Math.min(n - done, Math.max(1, Math.ceil((queue[0].t - now) * sr))) : n - done;
      mod._mt32w_render(outPtr, run);
      const f = mod.HEAPF32.subarray(outPtr >> 2, (outPtr >> 2) + run * 2);
      for (let i = 0; i < run; i++) {
        L[done + i] = f[i * 2];
        R[done + i] = f[i * 2 + 1];
      }
      done += run;
    }
  };
  sp.connect(dest);
  node = sp;
  return true;
}

export function disconnectMt32() {
  node?.disconnect();
  if (node) node.onaudioprocess = null;
  node = null;
  queue = [];
}

function send(t: number, msg: number) {
  let i = queue.length;
  while (i > 0 && queue[i - 1].t > t) i--;
  queue.splice(i, 0, { t, msg });
}

/** One note, at audio-clock time `t0` for `dur` seconds; `vel` 0–1. */
export function mt32Note(t0: number, dur: number, midi: number, vel: number, sound: Sound) {
  if (!node) return;
  const { ch } = PART[sound];
  const key = Math.max(0, Math.min(127, Math.round(midi)));
  const v = Math.max(1, Math.min(127, Math.round(vel * 127)));
  send(t0, 0x90 | ch | (key << 8) | (v << 16));
  // drums ring out by themselves; a repeated note is released just before it is struck again
  send(t0 + (sound === 'drum' ? Math.min(dur, 0.1) : Math.max(0.03, dur - 0.004)), 0x80 | ch | (key << 8));
}

/** Silence everything now and forget what was scheduled. */
export function mt32Silence() {
  queue = [];
  if (node) m?._mt32w_reset();
}
