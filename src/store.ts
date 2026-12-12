import { produce } from 'immer';
import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';
import { connectMidi, midiGranted, midiSupported } from './audio/midiIn';
import { romsFromFiles, type Roms } from './audio/mt32';
import { captureSupported, startCapture, type Capture } from './audio/capture';
import * as audio from './audio/player';
import { splitHands, tidy, type Played } from './io/import/perform';
import { isProject } from './io/files';
import { migrateProject, migrateTicks } from './model/migrate';
import { SPAN_NAMES, overNotes, pruneSpanners, spanNotes } from './model/spanners';
import { PROPS, gcProps, propsOf, resetProps, writeProps, type ItemKind, type Props, type Scope } from './model/props';
import { geometry } from './ui/geoCache';
import { blankProject, defaultOpts, demoProject, harmonyExampleProject, lullabyStudyProject, quietPianoProject, twoPagePianoProject, emptyTrack, newFlow, newPlayer, partLayout, uid } from './model/factory';
import { accompany, type Pattern } from './model/accompany';
import { generateMelody, type Form, type Span } from './model/melody';
import { centre, itemLabel, parseProgression, voice as voiceChord, type Voicing } from './model/harmony';
import { instrument, kitItemOf, kitPitch } from './model/instruments';
import { clefCentre, diatonic, fromDiatonic, keyAlter, midiOf, nearest, spellInKey, transposeChromatic, transposeDiatonic } from './model/pitch';
import { barAt, barLen, barMap, flowLength, tempoAtBar } from './model/time';
import { baseClef, clefAt, plainClef, staffShift, toConcert, toWritten, writtenFifths } from './model/transpose';
import { GRID, JUMP_TEXT, NOTE_SPANS, TPQ, VOICES, WHOLE, isPlainValue, staffKey, val, type JumpKind, type Spanner, type Artic, type Ornament, type Clef, type Flow, type LayoutOptions, type Mode, type NoteEvent, type Pitch, type Player, type Project, type Sound, type Track, type Tuplet } from './model/types';

export interface Caret {
  flowId: string;
  staffKey: string;
  pos: number;
}
export type PopKind = 'dynamics' | 'meter' | 'key' | 'tempo' | 'bars' | 'lyrics' | 'tuplet' | 'lines' | 'rehearsal' | 'chord' | 'technique' | 'figure' | 'cue';

interface UIState {
  mode: Mode;
  layoutId: string;
  flowId: string;
  sel: string[];
  selDyn: string | null;
  /** selected line (slur, hairpin, octave line …) */
  selSpan: string | null;
  /** where property edits go; null = by mode (Write: global, Engrave: this layout) */
  propScope: Scope | null;
  /** a clicked empty spot: where input/popovers will act */
  spot: Caret | null;
  /** note-input caret (non-null = input active) */
  caret: Caret | null;
  lastInput: string | null;
  dur: number;
  dotted: boolean;
  chord: boolean;
  acc: number | null;
  /** voice that note input writes into, 0–3 */
  voice: number;
  /** next pitches become grace notes */
  grace: boolean;
  /** insert mode: new notes push later music right instead of overwriting */
  insert: boolean;
  /** lock-duration re-pitching: letters replace pitches of existing notes, rhythm stays */
  repitch: boolean;
  /** grace notes waiting for the note they lean on */
  pendingGrace: Pitch[][];
  clipTuplets: Tuplet[];
  /** lines copied with the notes, positions from the first copied note */
  clipSpans: Spanner[];
  /** the chord progression being sketched in the helper */
  prog: string;
  /** progressions the user saved under a name */
  progs: { name: string; text: string }[];
  popover: PopKind | null;
  palette: boolean;
  zoom: number;
  /** pages side by side, as an open book */
  spread: boolean;
  playing: boolean;
  playPos: number | null;
  /** bars (inclusive) that playback repeats; picked with Shift + click */
  loop: { flowId: string; from: number; to: number } | null;
  /** connected MIDI keyboards, null = not connected yet */
  midi: string[] | null;
  /** playback through the MT-32 emulator instead of the built-in sounds */
  mt32: 'off' | 'loading' | 'on';
  /** a video of the playback is being recorded */
  filming: boolean;
  /** study view: the score alone, full screen, with a few controls */
  study: boolean;
  /** what the study view shows: the score, or falling notes over a piano */
  studyView: 'score' | 'piano';
  /** which hand the piano view shows (staff 1 = right, staff 2 = left of a two-staff instrument) */
  studyHands: 'both' | 'left' | 'right';
  /** playback speed, 1 = as written */
  speed: number;
  /** study: a click on every beat while playing */
  click: boolean;
  /** study: with one hand shown, that hand is silent so you play it yourself over the other */
  muteHand: boolean;
  /** study: each pass of a loop is 5% faster, up to the written tempo */
  rampUp: boolean;
  /** live recording from a MIDI keyboard: 'count' during the count-in bar */
  recording: false | 'count' | 'on';
  toast: string | null;
  clipboard: NoteEvent[] | null;
}

interface State extends UIState {
  project: Project;
  past: Project[];
  future: Project[];
}

/* ───────────── persistence ───────────── */

/** What survives a reload: the project, its undo history and a few view choices. */
type Saved = Pick<State, 'project' | 'past' | 'future' | 'layoutId' | 'flowId' | 'mode' | 'zoom' | 'spread' | 'dur' | 'prog' | 'progs'>;
const SAVED: (keyof Saved)[] = ['project', 'past', 'future', 'layoutId', 'flowId', 'mode', 'zoom', 'spread', 'dur', 'prog', 'progs'];
const STORE_KEY = 'solfa.state.v1';
/** Before the persist middleware the project alone lived here. */
const OLD_KEY = 'solfa.project.v1';
/** Undo steps kept across reloads (each is a whole project in storage). */
const SAVED_STEPS = 40;

let lastSaved: Saved | null = null;
let pending: { name: string; value: StorageValue<Saved> } | null = null;
let saveTimer = 0;

function flush() {
  clearTimeout(saveTimer);
  const job = pending;
  pending = null;
  if (!job) return;
  const { state } = job.value;
  const write = (steps: number) =>
    localStorage.setItem(job.name, JSON.stringify({ ...job.value, state: { ...state, past: steps ? state.past.slice(-steps) : [], future: steps ? state.future.slice(0, steps) : [] } }));
  // storage is small: when the history does not fit, keep less of it rather than lose the project
  for (const steps of [SAVED_STEPS, 10, 0]) {
    try {
      return write(steps);
    } catch {
      /* quota — try with less history */
    }
  }
}

const storage: PersistStorage<Saved> = {
  getItem(name) {
    try {
      const raw = localStorage.getItem(name);
      if (raw) return JSON.parse(raw) as StorageValue<Saved>;
      const old = localStorage.getItem(OLD_KEY);
      if (old) return { state: { project: JSON.parse(old) } as Saved, version: 1 };
    } catch {
      /* unreadable — start fresh */
    }
    return null;
  },
  // the store changes every animation frame during playback: only write when something saved changed, and not too often
  setItem(name, value) {
    if (lastSaved && SAVED.every((k) => value.state[k] === lastSaved![k])) return;
    lastSaved = value.state;
    pending = { name, value };
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(flush, 400);
  },
  removeItem: (name) => localStorage.removeItem(name),
};
if (typeof window !== 'undefined') window.addEventListener('pagehide', flush);

const initial = demoProject();

export const useStore = create<State>()(
  persist(
    (): State => ({
  project: initial,
  past: [],
  future: [],
  mode: 'write',
  layoutId: initial.layouts[0].id,
  flowId: initial.flows[0].id,
  sel: [],
  selDyn: null,
  selSpan: null,
  propScope: null,
  spot: null,
  caret: null,
  lastInput: null,
  dur: TPQ,
  dotted: false,
  chord: false,
  acc: null,
  voice: 0,
  grace: false,
  insert: false,
  repitch: false,
  pendingGrace: [],
  clipTuplets: [],
  clipSpans: [],
  prog: 'I | [iiø/vi V/vi] → vi | [{ii/IV} V/IV] → IV iii | [ii V] →',
  progs: [],
  popover: null,
  palette: false,
  zoom: 1,
  spread: false,
  playing: false,
  playPos: null,
  loop: null,
  midi: null,
  mt32: 'off',
  filming: false,
  study: false,
  studyView: 'score',
  studyHands: 'both',
  click: false,
  muteHand: false,
  rampUp: false,
  speed: 1,
  recording: false,
  toast: null,
  clipboard: null,
    }),
    {
      name: STORE_KEY,
      version: 3,
      storage,
      // saved by an older version: every project in the history moves to the current time grid
      migrate: (saved, version) => {
        const v = (saved ?? {}) as Partial<Saved>;
        if (v.project) migrateProject(v.project);
        v.past?.forEach((p) => migrateProject(p));
        v.future?.forEach((p) => migrateProject(p));
        if (typeof v.dur === 'number') v.dur = migrateTicks(v.dur, version);
        return v as Saved;
      },
      partialize: (s): Saved => ({ project: s.project, past: s.past, future: s.future, layoutId: s.layoutId, flowId: s.flowId, mode: s.mode, zoom: s.zoom, spread: s.spread, dur: s.dur, prog: s.prog, progs: s.progs }),
      // never trust storage: a broken or foreign project falls back to the demo, stale ids to the first layout / flow
      merge: (saved, current) => {
        const v = saved as Partial<Saved> | undefined;
        if (!v || !isProject(v.project) || !v.project.flows.length || !v.project.layouts.length) return current;
        const ok = (p: unknown) => isProject(p) && p.flows.length > 0 && p.layouts.length > 0;
        return {
          ...current,
          ...v,
          project: v.project,
          past: (v.past ?? []).filter(ok),
          future: (v.future ?? []).filter(ok),
          layoutId: v.project.layouts.some((l) => l.id === v.layoutId) ? v.layoutId! : v.project.layouts[0].id,
          flowId: v.project.flows.some((f) => f.id === v.flowId) ? v.flowId! : v.project.flows[0].id,
          mode: v.mode ?? current.mode,
          zoom: typeof v.zoom === 'number' ? v.zoom : current.zoom,
          spread: !!v.spread,
          dur: typeof v.dur === 'number' ? v.dur : current.dur,
          prog: typeof v.prog === 'string' ? v.prog : current.prog,
          progs: Array.isArray(v.progs) ? v.progs.filter((x) => x && typeof x.name === 'string' && typeof x.text === 'string') : current.progs,
        };
      },
    },
  ),
);

const get = useStore.getState;
const set = useStore.setState;

/* ───────────── helpers ───────────── */

/** Change the project as one undo step; `join` folds the change into the step just made. */
function mutate(fn: (p: Project) => void, join = false) {
  set((s) => {
    const next = produce(s.project, (d) => {
      fn(d);
      // overrides of items that are gone go with them
      if (d.props) gcProps(d);
    });
    if (next === s.project) return s;
    return join && s.past.length ? { project: next, future: [] } : { project: next, past: [...s.past.slice(-199), s.project], future: [] };
  });
}
/** Change without an undo step (mixer, continuous sliders). */
function tweak(fn: (p: Project) => void) {
  set((s) => ({ project: produce(s.project, fn) }));
}

let toastTimer = 0;
export function toast(msg: string, ms = 2600) {
  set({ toast: msg });
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => set({ toast: null }), ms);
}

export const activeLayout = (s: State = get()) => s.project.layouts.find((l) => l.id === s.layoutId) ?? s.project.layouts[0];
export const activeFlow = (s: State = get()) => s.project.flows.find((f) => f.id === s.flowId) ?? s.project.flows[0];

/** Name of the custom layout the top bar's player checkboxes edit. */
const SELECTION = 'Selection';

/** The project as playback hears it: only the players of the layout on screen sound (a part, a selection); the full score plays everyone. */
const heard = (s: State = get()): Project => {
  const layout = activeLayout(s);
  if (layout.kind === 'score' || layout.playerIds.length >= s.project.players.length) return s.project;
  return { ...s.project, players: s.project.players.filter((p) => layout.playerIds.includes(p.id)) };
};

interface Located {
  flow: Flow;
  key: string;
  track: Track;
  ev: NoteEvent;
}
export function locateSpan(p: Project, id: string): { flow: Flow; key: string; track: Track; sp: Spanner } | null {
  for (const flow of p.flows)
    for (const [key, track] of Object.entries(flow.tracks)) {
      const sp = track.spanners.find((x) => x.id === id);
      if (sp) return { flow, key, track, sp };
    }
  return null;
}

/**
 * The stretch a new line covers: the selected notes of one staff; in note input, from the caret to the
 * end of its bar; else the marked bar.
 */
function spanRange(s: State): { flowId: string; staffKey: string; from: number; to: number; voice: number } | null {
  const ls = s.sel.map((id) => locate(s.project, id)).filter((x): x is Located => !!x);
  if (ls.length) {
    const on = ls.filter((l) => l.key === ls[0].key).sort((a, b) => a.ev.pos - b.ev.pos);
    return { flowId: on[0].flow.id, staffKey: on[0].key, ...overNotes(on[0].ev, on[on.length - 1].ev), voice: vOf(on[0].ev) };
  }
  const at = s.caret ?? s.spot;
  if (!at) return null;
  const bars = barMap(flowOf(s.project, at.flowId));
  if (at.pos >= flowLength(bars)) return null;
  const b = barAt(bars, at.pos);
  const from = s.caret ? at.pos : b.start;
  return { flowId: at.flowId, staffKey: at.staffKey, from, to: b.start + b.len, voice: s.caret ? s.voice : 0 };
}

/** What a property edit applies to: the selected notes, dynamic or line, with their kinds. */
export function selectedItems(s: State): { id: string; kind: ItemKind }[] {
  if (s.selSpan) {
    const at = locateSpan(s.project, s.selSpan);
    return at ? [{ id: at.sp.id, kind: at.sp.kind === 'slur' ? 'slur' : 'span' }] : [];
  }
  if (s.selDyn) return [{ id: s.selDyn, kind: 'dynamic' }];
  return s.sel.map((id) => ({ id, kind: 'note' as const }));
}

/** Where property edits go now: the chosen scope, else global in Write mode and this layout in Engrave mode. */
export const propScopeOf = (s: State): Scope => s.propScope ?? (s.mode === 'engrave' ? 'local' : 'global');

export function locate(p: Project, id: string): Located | null {
  for (const flow of p.flows)
    for (const [key, track] of Object.entries(flow.tracks)) {
      const ev = track.events.find((e) => e.id === id);
      if (ev) return { flow, key, track, ev };
    }
  return null;
}

function layoutStaves(s: State = get()): string[] {
  const l = activeLayout(s);
  return s.project.players
    .filter((p) => l.playerIds.includes(p.id))
    .flatMap((p) => instrument(p.instrumentId).staves.map((_, i) => staffKey(p.id, i)));
}

export function staffInfo(p: Project, key: string) {
  const [pid, idx] = key.split(':');
  const player = p.players.find((x) => x.id === pid);
  const ins = instrument(player?.instrumentId ?? 'piano');
  return { player, ins, clef: ins.staves[+idx] ?? 'treble' };
}

/** How a staff reads at a position in the active layout: clef, transposition, keys. */
function staffView(s: State, flow: Flow, key: string, pos: number) {
  const { ins } = staffInfo(s.project, key);
  const transposed = !!activeLayout(s).opts.transposed;
  const bars = barMap(flow);
  const bar = barAt(bars, Math.min(pos, Math.max(0, flowLength(bars) - 1)));
  const clef = clefAt(flow.tracks[key], bar.index, baseClef(ins, +key.split(':')[1], transposed));
  const shift = staffShift(ins, clef, transposed);
  return { clef, shift, bar, concert: bar.fifths, written: writtenFifths(bar.fifths, shift) };
}

/** Where commands act: caret, else first selected note, else clicked spot, else start of the flow. */
export function anchor(s: State = get()): Caret | null {
  if (s.caret) return s.caret;
  if (s.sel.length) {
    const l = locate(s.project, s.sel[0]);
    if (l) return { flowId: l.flow.id, staffKey: l.key, pos: l.ev.pos };
  }
  if (s.spot) return s.spot;
  const key = layoutStaves(s)[0];
  return key ? { flowId: activeFlow(s).id, staffKey: key, pos: 0 } : null;
}

const flowOf = (p: Project, id: string) => p.flows.find((f) => f.id === id)!;
const vOf = (e: { voice?: number }) => e.voice ?? 0;
const sortEvents = (t: Track) => t.events.sort((a, b) => a.pos - b.pos || vOf(a) - vOf(b));
/** Every tuplet of a voice around a position, outermost first. */
const tupletsAt = (t: Track | undefined, voice: number, pos: number) =>
  (t?.tuplets ?? []).filter((x) => x.voice === voice && pos >= x.pos && pos < x.pos + x.span).sort((a, b) => b.span - a.span);
/** The innermost tuplet around a position. */
const tupletAt = (t: Track | undefined, voice: number, pos: number): Tuplet | undefined => tupletsAt(t, voice, pos).at(-1);
/** How much a written value shrinks at a position: the product of every tuplet ratio around it. */
const ratioAt = (t: Track | undefined, voice: number, pos: number) => tupletsAt(t, voice, pos).reduce((r, x) => (r * x.normal) / x.actual, 1);

/** A note value as it lands at a spot: inside tuplets it shrinks by their ratios and stops at the innermost one's end. */
function effDur(t: Track | undefined, voice: number, pos: number, d: number): number {
  const tp = tupletAt(t, voice, pos);
  return tp ? Math.max(1, Math.min(Math.round(d * ratioAt(t, voice, pos)), tp.pos + tp.span - pos)) : d;
}

/** Drop tuplets that hold no notes any more. */
function pruneTuplets(t: Track) {
  if (!t.tuplets?.length) return;
  t.tuplets = t.tuplets.filter((x) => t.events.some((e) => vOf(e) === x.voice && e.pos >= x.pos && e.pos < x.pos + x.span));
}

/**
 * Insert mode: open a gap of `d` ticks in one voice at `pos` — everything of that voice from `pos`
 * on moves right, tuplets included. Other voices and staves stay put.
 */
function insertGap(flow: Flow, t: Track, voice: number, pos: number, d: number) {
  for (const e of t.events) if (vOf(e) === voice && e.pos >= pos) e.pos += d;
  for (const x of t.tuplets ?? []) if (x.voice === voice && x.pos >= pos) x.pos += d;
  const end = Math.max(0, ...t.events.map((e) => e.pos + e.dur));
  ensureLength(flow, end);
}

/** Make room in one voice. A tuplet that is only partly covered goes out whole, with its notes. */
function clearRange(t: Track, from: number, to: number, keep?: string, voice = 0) {
  const inside = (x: Tuplet, pos: number) => pos >= x.pos && pos < x.pos + x.span;
  const broken = (t.tuplets ?? []).filter((x) => x.voice === voice && x.pos < to && x.pos + x.span > from && !(from >= x.pos && to <= x.pos + x.span));
  if (broken.length) t.tuplets = t.tuplets!.filter((x) => !broken.includes(x));
  t.events = t.events.filter((e) => {
    if (e.id === keep || vOf(e) !== voice) return true;
    if (broken.some((x) => inside(x, e.pos))) return false;
    if (e.pos >= from && e.pos < to) return false;
    if (e.pos < from && e.pos + e.dur > from) e.dur = from - e.pos;
    return true;
  });
  pruneSpanners(t);
}

function ensureLength(flow: Flow, end: number) {
  let bars = barMap(flow);
  while (flowLength(bars) < end) {
    flow.bars += 1;
    bars = barMap(flow);
  }
}

function audition(key: string, ps: Pitch[]) {
  const { ins } = staffInfo(get().project, key);
  audio.blip(ps.map(midiOf), ins.sound, ins.samples);
}

const armed = (s: State = get()) => s.dur * (s.dotted ? 1.5 : 1);
const voiced = (v: number) => (v ? { voice: v } : {});

/** Targets of an edit: the selection, or the note just entered. */
function targets(s: State = get()): string[] {
  if (s.sel.length) return s.sel;
  return s.caret && s.lastInput ? [s.lastInput] : [];
}

/* ───────────── commands ───────────── */

export const cmd = {
  setMode(mode: Mode) {
    set({ mode, popover: null, caret: mode === 'write' ? get().caret : null });
  },
  setLayout(layoutId: string) {
    set({ layoutId, caret: null, spot: null });
  },
  setFlow(flowId: string) {
    set({ flowId, caret: null, sel: [], spot: null });
  },
  setZoom(z: number) {
    set({ zoom: Math.min(2.5, Math.max(0.35, Math.round(z * 100) / 100)) });
  },
  toggleSpread() {
    set((s) => ({ spread: !s.spread }));
  },
  openPopover(kind: PopKind | null) {
    if (kind && !anchor()) return;
    set({ popover: kind, palette: false });
  },
  togglePalette(open?: boolean) {
    set((s) => ({ palette: open ?? !s.palette, popover: null }));
  },

  /* selection */
  select(ids: string[], additive = false) {
    const s = get();
    const next = additive ? [...new Set(s.sel.some((x) => ids.includes(x)) ? s.sel.filter((x) => !ids.includes(x)) : [...s.sel, ...ids])] : ids;
    const first = next[0] ? locate(s.project, next[0]) : null;
    set({ sel: next, selDyn: null, selSpan: null, spot: null, caret: null, flowId: first?.flow.id ?? s.flowId });
    if (first && !additive && !s.playing) audition(first.key, first.ev.pitches);
  },
  /** Select a set of notes at once (rubber-band), without auditioning. */
  selectMany(ids: string[], additive = false) {
    const s = get();
    const next = additive ? [...new Set([...s.sel, ...ids])] : ids;
    if (!next.length) return;
    const first = locate(s.project, next[0]);
    set({ sel: next, selDyn: null, selSpan: null, spot: null, caret: null, loop: null, flowId: first?.flow.id ?? s.flowId });
  },
  selectRangeTo(id: string) {
    const s = get();
    const a = s.sel[0] ? locate(s.project, s.sel[0]) : null;
    const b = locate(s.project, id);
    if (!a || !b || a.track !== b.track) return cmd.select([id]);
    const [lo, hi] = [Math.min(a.ev.pos, b.ev.pos), Math.max(a.ev.pos, b.ev.pos)];
    set({ sel: [a.ev.id, ...a.track.events.filter((e) => e.pos >= lo && e.pos <= hi && e.id !== a.ev.id).map((e) => e.id)], caret: null });
  },
  selectDyn(id: string) {
    set({ selDyn: id, selSpan: null, sel: [], caret: null, spot: null, loop: null });
    // let the marking be heard: the note it sits on, at that loudness
    for (const f of get().project.flows)
      for (const [key, t] of Object.entries(f.tracks)) {
        const d = t.dynamics.find((x) => x.id === id);
        const ev = d && (t.events.find((e) => e.pos <= d.pos && e.pos + e.dur > d.pos) ?? t.events.find((e) => e.pos >= d.pos));
        if (!d || !ev) continue;
        const { ins } = staffInfo(get().project, key);
        audio.blip(ev.pitches.map(midiOf), ins.sound, ins.samples, 0.6, audio.VEL[d.text] ?? 0.68);
      }
  },
  setSpot(spot: Caret | null) {
    const s = get();
    if (s.caret && spot) return set({ caret: spot, flowId: spot.flowId, lastInput: null });
    set({ spot, sel: [], selDyn: null, selSpan: null, flowId: spot?.flowId ?? s.flowId, loop: null });
  },
  /** Mark a span of bars directly (rubber-band over empty bars). */
  markBars(flowId: string, staffKey: string, from: number, to: number) {
    const bars = barMap(flowOf(get().project, flowId));
    const loop = { flowId, from: Math.max(0, Math.min(from, to)), to: Math.min(bars.length - 1, Math.max(from, to)) };
    if (get().playing) cmd.stop();
    set({ loop, sel: [], selDyn: null, selSpan: null, flowId, spot: { flowId, staffKey, pos: bars[loop.from].start } });
  },
  /** Shift + click: stretch a bar range from the marked bar to this one. Playback loops over it. */
  loopTo(at: Caret) {
    const s = get();
    const bars = barMap(flowOf(s.project, at.flowId));
    const hit = barAt(bars, at.pos).index;
    const a = anchor(s);
    const origin = s.loop?.flowId === at.flowId ? (hit < s.loop.from ? s.loop.to : s.loop.from) : a && a.flowId === at.flowId ? barAt(bars, a.pos).index : hit;
    const loop = { flowId: at.flowId, from: Math.min(origin, hit), to: Math.max(origin, hit) };
    set({ loop, sel: [], selDyn: null, selSpan: null, flowId: at.flowId, spot: { flowId: at.flowId, staffKey: at.staffKey, pos: bars[loop.from].start } });
    if (s.playing) cmd.stop();
    toast(`Loop: bar${loop.from === loop.to ? ` ${loop.from + 1}` : `s ${loop.from + 1}–${loop.to + 1}`} · Space plays it round and round`, 3200);
  },
  clearLoop() {
    if (get().playing && get().loop) cmd.stop();
    set({ loop: null });
  },
  clearSelection() {
    set({ sel: [], selDyn: null, selSpan: null, spot: null, loop: null });
  },
  selectAll() {
    const s = get();
    const f = activeFlow(s);
    set({ sel: layoutStaves(s).flatMap((k) => f.tracks[k]?.events.map((e) => e.id) ?? []), caret: null });
  },
  selectStep(dir: -1 | 1, extend = false) {
    const s = get();
    const cur = s.sel.length ? locate(s.project, s.sel[extend ? s.sel.length - 1 : 0]) : null;
    if (!cur) {
      const a = anchor(s);
      const t = a && flowOf(s.project, a.flowId).tracks[a.staffKey];
      const e = t?.events.find((x) => x.pos >= (a?.pos ?? 0)) ?? t?.events[0];
      if (e) cmd.select([e.id]);
      return;
    }
    const i = cur.track.events.indexOf(cur.ev);
    const n = cur.track.events[i + dir];
    if (!n) return;
    if (extend) set({ sel: s.sel.includes(n.id) ? s.sel.slice(0, -1) : [...s.sel, n.id] });
    else cmd.select([n.id]);
  },
  selectStaff(dir: -1 | 1) {
    const s = get();
    const a = anchor(s);
    if (!a) return;
    const keys = layoutStaves(s);
    const k = keys[keys.indexOf(a.staffKey) + dir];
    if (!k) return;
    if (s.caret) return set({ caret: { ...s.caret, staffKey: k }, lastInput: null });
    const evs = flowOf(s.project, a.flowId).tracks[k]?.events ?? [];
    const e = evs.reduce<NoteEvent | null>((b, x) => (!b || Math.abs(x.pos - a.pos) < Math.abs(b.pos - a.pos) ? x : b), null);
    if (e) cmd.select([e.id]);
    else set({ spot: { ...a, staffKey: k }, sel: [] });
  },

  toggleInsert() {
    const s = get();
    set({ insert: !s.insert });
    toast(s.insert ? 'Insert off — new notes overwrite' : 'Insert on — new notes push the music right');
  },
  toggleRepitch() {
    const s = get();
    set({ repitch: !s.repitch });
    toast(s.repitch ? 'Re-pitch off' : 'Re-pitch on — letters change pitches, rhythm stays');
  },
  /* note input */
  startInput() {
    const a = anchor();
    if (!a) return;
    const from = get().sel[0] ? locate(get().project, get().sel[0]) : null;
    set({ caret: a, sel: [], selDyn: null, selSpan: null, spot: null, lastInput: null, mode: 'write', flowId: a.flowId, voice: from ? vOf(from.ev) : get().voice });
  },
  stopInput() {
    set({ insert: false, repitch: false });
    const c = get().caret;
    // a triplet opened and left empty should not stay behind as three rests
    if (c && flowOf(get().project, c.flowId).tracks[c.staffKey]?.tuplets?.length) tweak((p) => pruneTuplets(flowOf(p, c.flowId).tracks[c.staffKey]));
    set({ caret: null, lastInput: null, chord: false, acc: null, grace: false, pendingGrace: [] });
  },
  toggleInput() {
    if (get().caret) cmd.stopInput();
    else cmd.startInput();
  },
  moveCaret(dir: -1 | 1, byBar = false) {
    const s = get();
    if (!s.caret) return;
    const flow = flowOf(s.project, s.caret.flowId);
    const bars = barMap(flow);
    let pos: number;
    if (byBar) {
      const b = barAt(bars, s.caret.pos);
      pos = dir > 0 ? b.start + b.len : s.caret.pos > b.start ? b.start : (bars[b.index - 1]?.start ?? 0);
    } else {
      const t = flow.tracks[s.caret.staffKey];
      const at = s.caret.pos;
      const tp = tupletAt(t, s.voice, dir > 0 ? at : at - 1);
      if (tp) {
        // inside a tuplet the grid is the tuplet's own
        const g = Math.max(1, Math.round(armed(s) * ratioAt(t, s.voice, dir > 0 ? at : at - 1)));
        const rel = at - tp.pos;
        pos = tp.pos + Math.max(0, Math.min(tp.span, dir > 0 ? Math.floor(rel / g) * g + g : Math.ceil(rel / g) * g - g));
      } else {
        const g = Math.max(GRID, armed(s));
        pos = dir > 0 ? Math.floor(at / g) * g + g : Math.ceil(at / g) * g - g;
        const into = tupletAt(t, s.voice, pos);
        if (into && pos !== into.pos) pos = dir > 0 ? into.pos : into.pos + into.span;
      }
    }
    pos = Math.max(0, Math.min(pos, flowLength(bars) - GRID));
    set({ caret: { ...s.caret, pos }, lastInput: null });
  },
  inputPitch(step: number) {
    const s = get();
    const c = s.caret;
    if (!c) return;
    const flow0 = flowOf(s.project, c.flowId);
    const track0 = flow0.tracks[c.staffKey];
    if (!track0) return;
    const v = s.voice;
    const d = effDur(track0, v, c.pos, armed(s));
    const view = staffView(s, flow0, c.staffKey, c.pos);
    const before = [...track0.events].reverse().find((e) => e.pos <= c.pos && vOf(e) === v) ?? [...track0.events].reverse().find((e) => e.pos <= c.pos);
    // typed letters name written pitches: work on the staff as shown, store what sounds
    const ref = before ? toWritten(before.pitches[before.pitches.length - 1], view.shift, view.concert) : clefCentre(plainClef(view.clef));
    const insHere = staffInfo(s.project, c.staffKey).ins;
    // a kit staff: the letter names a staff position, snapped to the nearest kit instrument's line
    const pitch = insHere.kit?.length
      ? kitPitch(kitItemOf(insHere, nearest(step, ref, 0))!.line)
      : insHere.perc !== undefined
        ? { step: 6, alter: 0, octave: 4 }
        : toConcert(nearest(step, ref, s.acc ?? keyAlter(view.written, step)), view.shift, view.concert);
    if (s.repitch && !s.grace) {
      // lock-duration re-pitching: the letter replaces the pitches of the next note, rhythm untouched
      const target = track0.events.find((e) => vOf(e) === v && e.pos + e.dur > c.pos);
      if (!target) return;
      if (s.chord && target.pitches.some((p) => midiOf(p) === midiOf(pitch))) return;
      mutate((p) => {
        const ev = locate(p, target.id)!.ev;
        ev.pitches = s.chord ? [...ev.pitches, pitch] : [pitch];
      });
      audition(c.staffKey, [pitch]);
      set({ lastInput: target.id, acc: null, caret: s.chord ? { ...c, pos: target.pos } : { ...c, pos: target.pos + target.dur } });
      if (!s.chord) ensureCaretRoom();
      return;
    }
    const existing = track0.events.find((e) => e.pos === c.pos && vOf(e) === v);
    let id = existing?.id ?? uid('e');
    if (s.grace) {
      // grace notes lean on the note at the caret; with none there yet they wait for the next one
      if (existing) mutate((p) => void (locate(p, existing.id)!.ev.graces ??= []).push([pitch]));
      else set({ pendingGrace: [...s.pendingGrace, [pitch]] });
      audition(c.staffKey, [pitch]);
      return set({ acc: null });
    }
    if (s.chord && existing) {
      if (existing.pitches.some((p) => midiOf(p) === midiOf(pitch))) return;
      mutate((p) => {
        locate(p, existing.id)!.ev.pitches.push(pitch);
      });
    } else {
      id = uid('e');
      mutate((p) => {
        const flow = flowOf(p, c.flowId);
        ensureLength(flow, c.pos + d);
        const t = flow.tracks[c.staffKey];
        if (s.insert) insertGap(flow, t, v, c.pos, d);
        clearRange(t, c.pos, c.pos + d, undefined, v);
        t.events.push({ id, pos: c.pos, dur: d, pitches: [pitch], ...voiced(v), ...(s.pendingGrace.length ? { graces: s.pendingGrace } : {}) });
        sortEvents(t);
      });
    }
    audition(c.staffKey, [pitch]);
    set({ lastInput: id, acc: null, pendingGrace: [], caret: s.chord ? c : { ...c, pos: c.pos + d } });
    if (!s.chord) ensureCaretRoom();
  },
  /** Put a note at an exact spot and pitch (mouse entry). Same spot + same value stacks a chord. */
  placeNote(at: Caret, pitch: Pitch, value: number) {
    const s = get();
    const t0 = flowOf(s.project, at.flowId).tracks[at.staffKey];
    if (!t0) return;
    const v = s.voice;
    const d = effDur(t0, v, at.pos, value);
    const existing = t0.events.find((e) => e.pos === at.pos && e.dur === d && vOf(e) === v);
    const id = existing?.id ?? uid('e');
    if (existing?.pitches.some((p) => midiOf(p) === midiOf(pitch))) return;
    mutate((p) => {
      const flow = flowOf(p, at.flowId);
      const t = flow.tracks[at.staffKey];
      if (existing) return void locate(p, existing.id)!.ev.pitches.push(pitch);
      ensureLength(flow, at.pos + d);
      clearRange(t, at.pos, at.pos + d, undefined, v);
      t.events.push({ id, pos: at.pos, dur: d, pitches: [pitch], ...voiced(v) });
      sortEvents(t);
    });
    audition(at.staffKey, [pitch]);
    if (s.caret) {
      set({ caret: { ...at, pos: at.pos + d }, lastInput: id, acc: null, flowId: at.flowId });
      ensureCaretRoom();
    } else set({ sel: [id], selDyn: null, selSpan: null, spot: null, flowId: at.flowId });
  },
  /** Point commands at a spot: moves the caret in note input, otherwise marks the spot. */
  aim(at: Caret) {
    if (get().caret) set({ caret: at, lastInput: null, flowId: at.flowId });
    else cmd.setSpot(at);
  },
  /** Choose the voice note input writes into; with a selection, move those notes there. */
  setVoice(v: number) {
    const s = get();
    v = ((v % VOICES) + VOICES) % VOICES;
    set({ voice: v, lastInput: null });
    if (s.caret || !s.sel.length) return;
    const ls = s.sel.map((id) => locate(s.project, id)).filter((x): x is Located => !!x);
    if (ls.some((l) => tupletAt(l.track, vOf(l.ev), l.ev.pos))) return toast('Notes inside a triplet stay in their voice');
    mutate((p) => {
      for (const id of s.sel) {
        const l = locate(p, id);
        if (!l || vOf(l.ev) === v) continue;
        clearRange(l.track, l.ev.pos, l.ev.pos + l.ev.dur, l.ev.id, v);
        if (v) l.ev.voice = v;
        else delete l.ev.voice;
      }
      for (const f of p.flows) Object.values(f.tracks).forEach(sortEvents);
    });
    toast(`Moved to voice ${v + 1}`);
  },
  /** Open a triplet at the caret: three of the armed value in the time of two. */
  triplet() {
    cmd.tuplet(3, 2);
  },
  /**
   * Open a tuplet at the caret: `actual` of the armed value in the time of `normal`. Inside another
   * tuplet it nests, in that tuplet's time.
   */
  tuplet(actual: number, normal: number): boolean {
    const s = get();
    const c = s.caret;
    if (!c) return toast('Start note input first (Shift N), then press ; for a tuplet'), false;
    const flow0 = flowOf(s.project, c.flowId);
    const t0 = flow0.tracks[c.staffKey];
    if (!t0) return false;
    if (!(actual >= 2 && normal >= 1 && actual !== normal)) return toast('A tuplet needs two different numbers, as in 3:2 or 5:4'), false;
    const outer = tupletAt(t0, s.voice, c.pos);
    if (outer && tupletsAt(t0, s.voice, c.pos).length >= 2) return toast('Tuplets nest two levels deep at most'), false;
    const unit = s.dur * ratioAt(t0, s.voice, c.pos);
    const span = unit * normal;
    const bars = barMap(flow0);
    const bar = barAt(bars, Math.min(c.pos, flowLength(bars) - 1));
    const from = outer ? outer.pos : bar.start;
    const to = outer ? outer.pos + outer.span : bar.start + bar.len;
    // every value inside must land on a whole tick, and the tuplet must sit on its own grid
    const exact = [span, span / actual, (span / actual) / 4].every(Number.isInteger);
    if (!exact) return toast(`${actual}:${normal} of this value cannot be written exactly — pick another value`), false;
    if (c.pos >= flowLength(bars) || c.pos + span > to || (c.pos - from) % unit !== 0)
      return toast('A tuplet of this value does not fit here — pick a shorter value or move to a beat'), false;
    mutate((p) => {
      const t = flowOf(p, c.flowId).tracks[c.staffKey];
      if (!outer) clearRange(t, c.pos, c.pos + span, undefined, s.voice);
      else t.events = t.events.filter((e) => vOf(e) !== s.voice || e.pos + e.dur <= c.pos || e.pos >= c.pos + span);
      (t.tuplets ??= []).push({ id: uid('t'), pos: c.pos, span, voice: s.voice, actual, normal });
    });
    set({ dotted: false, lastInput: null });
    return true;
  },
  /** Remove the triplet around the selected note, with its notes. */
  removeTuplet() {
    const s = get();
    const l0 = s.sel[0] ? locate(s.project, s.sel[0]) : null;
    const tp = l0 && tupletAt(l0.track, vOf(l0.ev), l0.ev.pos);
    if (!l0 || !tp) return;
    mutate((p) => {
      const t = locate(p, l0.ev.id)!.track;
      t.events = t.events.filter((e) => !(vOf(e) === tp.voice && e.pos >= tp.pos && e.pos < tp.pos + tp.span));
      t.tuplets = (t.tuplets ?? []).filter((x) => x.id !== tp.id);
      pruneSpanners(t);
    });
    set({ sel: [], spot: { flowId: l0.flow.id, staffKey: l0.key, pos: tp.pos } });
  },
  /** Grace-note entry: pitches typed now lean on the note at the caret, or on the next one entered. */
  toggleGrace() {
    const s = get();
    if (!s.caret) return toast('Start note input first (Shift N), then press / for grace notes');
    set({ grace: !s.grace });
  },
  removeGraces() {
    const s = get();
    mutate((p) => s.sel.forEach((id) => delete locate(p, id)?.ev.graces));
  },
  /** Step input from a MIDI keyboard: the keys held together become one chord at the caret. */
  inputMidi(midis: number[]) {
    const s = get();
    const c = s.caret;
    if (!c || !midis.length) return;
    const flow0 = flowOf(s.project, c.flowId);
    if (!flow0.tracks[c.staffKey]) return;
    const v = s.voice;
    const d = effDur(flow0.tracks[c.staffKey], v, c.pos, armed(s));
    const fifths = barAt(barMap(flow0), Math.min(c.pos, Math.max(0, flowLength(barMap(flow0)) - 1))).fifths;
    const pitches = [...new Set(midis)].sort((a, b) => a - b).map((m) => spellInKey(m, fifths));
    if (s.repitch) {
      const target = flow0.tracks[c.staffKey].events.find((e) => vOf(e) === v && e.pos + e.dur > c.pos);
      if (!target) return;
      mutate((p) => {
        locate(p, target.id)!.ev.pitches = pitches;
      });
      set({ lastInput: target.id, acc: null, caret: { ...c, pos: target.pos + target.dur } });
      return ensureCaretRoom();
    }
    const id = uid('e');
    mutate((p) => {
      const flow = flowOf(p, c.flowId);
      ensureLength(flow, c.pos + d);
      const t = flow.tracks[c.staffKey];
      if (s.insert) insertGap(flow, t, v, c.pos, d);
      clearRange(t, c.pos, c.pos + d, undefined, v);
      t.events.push({ id, pos: c.pos, dur: d, pitches, ...voiced(v) });
      sortEvents(t);
    });
    set({ lastInput: id, acc: null, caret: { ...c, pos: c.pos + d } });
    ensureCaretRoom();
  },
  inputRest() {
    const s = get();
    const c = s.caret;
    if (!c) return;
    const d = effDur(flowOf(s.project, c.flowId).tracks[c.staffKey], s.voice, c.pos, armed(s));
    mutate((p) => {
      const flow = flowOf(p, c.flowId);
      ensureLength(flow, c.pos + d);
      if (s.insert) insertGap(flow, flow.tracks[c.staffKey], s.voice, c.pos, d);
      clearRange(flow.tracks[c.staffKey], c.pos, c.pos + d, undefined, s.voice);
    });
    set({ caret: { ...c, pos: c.pos + d }, lastInput: null });
    ensureCaretRoom();
  },
  backspace() {
    const s = get();
    const c = s.caret;
    if (!c) return cmd.del();
    const t = flowOf(s.project, c.flowId).tracks[c.staffKey];
    const prev = [...t.events].reverse().find((e) => e.pos < c.pos && vOf(e) === s.voice);
    if (!prev) return cmd.moveCaret(-1);
    mutate((p) => {
      const tr = flowOf(p, c.flowId).tracks[c.staffKey];
      tr.events = tr.events.filter((e) => e.id !== prev.id);
      pruneSpanners(tr);
    });
    set({ caret: { ...c, pos: prev.pos }, lastInput: null });
  },
  setDur(base: number) {
    const s = get();
    set({ dur: base });
    if (!s.caret && s.sel.length) resize(base * (s.dotted ? 1.5 : 1));
  },
  toggleDot() {
    const s = get();
    if (!s.caret && s.sel.length) {
      const l = locate(s.project, s.sel[0]);
      if (!l) return;
      const isDotted = isPlainValue(l.ev.dur / 1.5);
      resize(isDotted ? l.ev.dur / 1.5 : l.ev.dur * 1.5);
      return;
    }
    set({ dotted: !s.dotted });
  },
  toggleChord() {
    set((s) => ({ chord: !s.chord }));
  },
  setAcc(a: number) {
    const s = get();
    const ids = s.caret ? [] : s.sel;
    if (!ids.length) return set({ acc: s.acc === a ? null : a });
    mutate((p) =>
      ids.forEach((id) => {
        const l = locate(p, id);
        if (!l) return;
        const v = staffView(s, l.flow, l.key, l.ev.pos);
        l.ev.pitches = l.ev.pitches.map((x) => toConcert({ ...toWritten(x, v.shift, v.concert), alter: a }, v.shift, v.concert));
      }),
    );
    const l = locate(get().project, ids[0]);
    if (l) audition(l.key, l.ev.pitches);
  },
  /** Move the selected notes a number of staff steps (dragging a note up or down), keeping to the key. */
  moveSteps(steps: number) {
    const ids = targets();
    if (!ids.length || !steps) return;
    mutate((p) => {
      for (const id of ids) {
        const l = locate(p, id);
        if (!l) continue;
        const fifths = barAt(barMap(l.flow), l.ev.pos).fifths;
        l.ev.pitches = l.ev.pitches.map((x) => transposeDiatonic(x, steps, fifths));
      }
    });
    const l = locate(get().project, ids[0]);
    if (l) audition(l.key, l.ev.pitches);
  },
  transpose(kind: 'step' | 'octave' | 'semi', dir: -1 | 1) {
    const ids = targets();
    if (!ids.length) return;
    mutate((p) => {
      for (const id of ids) {
        const l = locate(p, id);
        if (!l) continue;
        const fifths = barAt(barMap(l.flow), l.ev.pos).fifths;
        l.ev.pitches = l.ev.pitches.map((x) =>
          kind === 'step' ? transposeDiatonic(x, dir, fifths) : kind === 'octave' ? fromDiatonic(diatonic(x) + 7 * dir, x.alter) : transposeChromatic(x, dir),
        );
      }
    });
    const l = locate(get().project, ids[0]);
    if (l) audition(l.key, l.ev.pitches);
  },
  toggleArtic(a: Artic) {
    const ids = targets();
    if (!ids.length) return;
    const on = !locate(get().project, ids[0])?.ev.artics?.includes(a);
    mutate((p) =>
      ids.forEach((id) => {
        const ev = locate(p, id)?.ev;
        if (!ev) return;
        const rest = (ev.artics ?? []).filter((x) => x !== a);
        ev.artics = on ? [...rest, a] : rest;
      }),
    );
  },
  setOrnament(o: Ornament) {
    const ids = targets();
    if (!ids.length) return false;
    const off = locate(get().project, ids[0])?.ev.ornament === o;
    mutate((p) =>
      ids.forEach((id) => {
        const ev = locate(p, id)?.ev;
        if (ev) ev.ornament = off ? undefined : o;
      }),
    );
    return true;
  },
  tie() {
    const s = get();
    if (s.caret && s.lastInput) {
      const c = s.caret;
      const l0 = locate(s.project, s.lastInput);
      if (!l0) return;
      const d = effDur(l0.track, vOf(l0.ev), c.pos, armed(s));
      if (tupletAt(l0.track, vOf(l0.ev), l0.ev.pos) !== tupletAt(l0.track, vOf(l0.ev), c.pos + d - 1)) return toast('A tie cannot leave or enter a triplet yet');
      mutate((p) => {
        const l = locate(p, s.lastInput!);
        if (!l) return;
        ensureLength(l.flow, c.pos + d);
        clearRange(l.track, l.ev.pos + l.ev.dur, c.pos + d, l.ev.id, vOf(l.ev));
        l.ev.dur = c.pos + d - l.ev.pos;
      });
      set({ caret: { ...c, pos: c.pos + d } });
      ensureCaretRoom();
      return;
    }
    const id = s.sel[0];
    if (!id) return;
    mutate((p) => {
      const l = locate(p, id);
      if (!l) return;
      const next = l.track.events.find((e) => e.pos === l.ev.pos + l.ev.dur && vOf(e) === vOf(l.ev));
      if (next && tupletAt(l.track, vOf(l.ev), l.ev.pos) !== tupletAt(l.track, vOf(l.ev), next.pos)) return;
      const same = next && next.pitches.length === l.ev.pitches.length && next.pitches.every((x) => l.ev.pitches.some((y) => midiOf(x) === midiOf(y)));
      if (!next || !same) return;
      l.ev.dur += next.dur;
      l.track.events = l.track.events.filter((e) => e !== next);
      pruneSpanners(l.track);
    });
    if (get().project === s.project) toast('Tie needs the same pitch right after');
  },
  slur() {
    const s = get();
    const ls = s.sel.map((id) => locate(s.project, id)).filter((x): x is Located => !!x);
    if (ls.length < 2 || ls.some((l) => l.key !== ls[0].key)) return toast('Select two or more notes on one staff for a slur');
    ls.sort((a, b) => a.ev.pos - b.ev.pos);
    const { from, to } = overNotes(ls[0].ev, ls[ls.length - 1].ev);
    const voice = vOf(ls[0].ev);
    mutate((p) => {
      const t = locate(p, ls[0].ev.id)!.track;
      const same = (x: Spanner) => x.kind === 'slur' && x.from === from && x.to === to && (x.voice ?? 0) === voice;
      const had = t.spanners.some(same);
      t.spanners = had ? t.spanners.filter((x) => !same(x)) : [...t.spanners, { id: uid('s'), kind: 'slur', from, to, ...voiced(voice) }];
    });
  },
  /**
   * Add a line over the selected notes — or, in note input, from the caret to the end of its bar; or over
   * the marked bar. Slurs, glissandos and trills join the notes of the voice inside that stretch.
   */
  addSpanner(spec: Omit<Spanner, 'id' | 'from' | 'to'>): boolean {
    const s = get();
    const r = spanRange(s);
    if (!r) return toast('Select notes, or start note input, to add a line'), false;
    const voice = spec.voice ?? r.voice;
    const t0 = flowOf(s.project, r.flowId).tracks[r.staffKey];
    const sp: Spanner = { ...spec, id: uid('s'), from: r.from, to: r.to, ...voiced(voice) };
    if (NOTE_SPANS.has(sp.kind)) {
      const n = spanNotes(t0, sp).length;
      if (n < (sp.kind === 'trill' ? 1 : 2)) return toast(`A ${SPAN_NAMES[sp.kind].toLowerCase()} needs ${sp.kind === 'trill' ? 'a note' : 'two notes'} to join`), false;
    }
    mutate((p) => {
      const t = flowOf(p, r.flowId).tracks[r.staffKey];
      // one octave line or pedal line at a time on a staff: a new one replaces what it overlaps
      if (sp.kind === 'ottava' || sp.kind === 'pedal') t.spanners = t.spanners.filter((x) => x.kind !== sp.kind || x.to <= sp.from || x.from >= sp.to);
      t.spanners.push(sp);
    });
    set({ selSpan: sp.id, sel: [], selDyn: null });
    return true;
  },
  /** Hairpin typed in the dynamics popover: `<`, `>`, `p<f`, `mf > pp`; the dynamics land at its ends. */
  addHairpin(cresc: boolean, start?: string, end?: string): boolean {
    const r = spanRange(get());
    if (!r) return toast('Select notes, or start note input, to add a hairpin'), false;
    if (!cmd.addSpanner({ kind: 'hairpin', cresc })) return false;
    mutate((p) => {
      const t = flowOf(p, r.flowId).tracks[r.staffKey];
      const put = (pos: number, text: string) => (t.dynamics = [...t.dynamics.filter((d) => d.pos !== pos), { id: uid('d'), pos, text }]);
      if (start) put(r.from, start);
      if (end) put(r.to, end);
    }, true);
    return true;
  },
  selectSpan(id: string) {
    set({ selSpan: id, selDyn: null, sel: [], caret: null, spot: null, loop: null });
  },
  /** Move the selected line by the armed value, or only its end (`grow`) to lengthen or shorten it. */
  moveSpan(dir: -1 | 1, grow = false) {
    const s = get();
    const at = s.selSpan ? locateSpan(s.project, s.selSpan) : null;
    if (!at) return;
    const step = armed(s) * dir;
    const total = flowLength(barMap(at.flow));
    const { from, to } = at.sp;
    const next = grow ? { from, to: Math.max(from + GRID, Math.min(total, to + step)) } : { from: from + step, to: to + step };
    if (next.from < 0 || next.to > total) return;
    mutate((p) => {
      Object.assign(locateSpan(p, at.sp.id)!.sp, next);
    });
  },
  /* item properties */
  setPropScope(scope: Scope | null) {
    set({ propScope: scope });
  },
  /** Set (undefined clears) properties of every selected item: notes, a dynamic or a line. */
  setProps(patch: Partial<Record<keyof Props, unknown>>, scope?: Scope) {
    const s = get();
    const ids = selectedItems(s).map((x) => x.id);
    if (!ids.length) return toast('Select something first');
    const where = scope ?? propScopeOf(s);
    mutate((p) => writeProps(p, ids, patch, where, s.layoutId));
  },
  resetProps() {
    const ids = selectedItems(get()).map((x) => x.id);
    if (ids.length) mutate((p) => resetProps(p, ids));
  },
  /** Flip what is selected to the other side: stems of notes, a slur's curve. */
  flip() {
    const s = get();
    const items = selectedItems(s);
    if (!items.length) return;
    const geo = geometry();
    const where = propScopeOf(s);
    mutate((p) => {
      for (const it of items) {
        const own = propsOf(s.project, s.layoutId, it.id);
        if (it.kind === 'note') {
          const drawn = geo.bars.flatMap((b) => b.tokens).find((t) => t.evId === it.id)?.up;
          const now = own.stem ?? (drawn === undefined ? 'up' : drawn ? 'up' : 'down');
          writeProps(p, [it.id], { stem: now === 'up' ? 'down' : 'up' }, where, s.layoutId);
        } else if (it.kind === 'slur') {
          const drawn = geo.spans.find((x) => x.id === it.id)?.below;
          const now = own.curve ?? (drawn ? 'down' : 'up');
          writeProps(p, [it.id], { curve: now === 'up' ? 'down' : 'up' }, where, s.layoutId);
        }
      }
    });
  },
  /** Draw the selected notes on the other staff of their instrument (cross-staff beaming). Same key again clears it. */
  crossStaff(dir: 'up' | 'down') {
    const s = get();
    const ls = s.sel.map((id) => locate(s.project, id)).filter((x): x is Located => !!x);
    if (!ls.length) return;
    const first = ls[0];
    const [pid, idx] = [first.key.slice(0, first.key.lastIndexOf(':')), Number(first.key.slice(first.key.lastIndexOf(':') + 1))];
    const player = s.project.players.find((p) => p.id === pid);
    const staves = player ? instrument(player.instrumentId).staves.length : 1;
    const tgt = dir === 'up' ? idx - 1 : idx + 1;
    if (tgt < 0 || tgt >= staves) return toast(dir === 'up' ? 'No staff above this one' : 'No staff below this one');
    const cur = propsOf(s.project, s.layoutId, first.ev.id).cross;
    const next = cur === dir ? undefined : dir;
    mutate((p) => writeProps(p, ls.map((l) => l.ev.id), { cross: next }, 'global', s.layoutId));
    toast(next ? `Drawn on the staff ${next === 'up' ? 'above' : 'below'} — beams stay with the voice` : 'Back on its own staff');
  },
  /** Engrave mode: widen or narrow the marked bar in this layout (note-spacing handle). */
  barWidth(dir: -1 | 1, coarse = false) {
    const s = get();
    const a = anchor(s);
    if (!a) return;
    const f = flowOf(s.project, a.flowId);
    const bar = barAt(barMap(f), Math.min(a.pos, flowLength(barMap(f)) - 1)).index;
    const id = `${f.id}/bar${bar}`;
    mutate((p) => {
      const cur = propsOf(p, s.layoutId, id).dx ?? 0;
      writeProps(p, [id], { dx: cur + dir * (coarse ? 20 : 6) || undefined }, 'local', s.layoutId);
    });
  },
  /** Engrave mode: move the selected items by engraving units (10 to a staff space). */
  nudge(dx: number, dy: number) {
    const s = get();
    const items = selectedItems(s).filter((x) => PROPS.some((p) => p.key === (dx ? 'dx' : 'dy') && p.kinds.includes(x.kind)));
    if (!items.length) return;
    const where = s.propScope ?? 'local';
    mutate((p) => {
      for (const it of items) {
        const own = propsOf(p, s.layoutId, it.id);
        writeProps(p, [it.id], dx ? { dx: Math.round(((own.dx ?? 0) + dx) * 10) / 10 } : { dy: Math.round(((own.dy ?? 0) + dy) * 10) / 10 }, where, s.layoutId);
      }
    });
  },
  /** Change a property of the selected line (hairpin direction, ottava size, text …). */
  editSpan(patch: Partial<Omit<Spanner, 'id'>>) {
    const id = get().selSpan;
    if (id)
      mutate((p) => {
        Object.assign(locateSpan(p, id)?.sp ?? {}, patch);
      });
  },
  del() {
    const s = get();
    if (s.selSpan) {
      mutate((p) => p.flows.forEach((f) => Object.values(f.tracks).forEach((t) => (t.spanners = t.spanners.filter((x) => x.id !== s.selSpan)))));
      return set({ selSpan: null });
    }
    if (s.selDyn) {
      mutate((p) => p.flows.forEach((f) => Object.values(f.tracks).forEach((t) => (t.dynamics = t.dynamics.filter((d) => d.id !== s.selDyn)))));
      return set({ selDyn: null, selSpan: null });
    }
    // no notes selected: Delete empties the marked bars — every staff of a Shift-click range, or the one marked bar
    if (!s.sel.length) {
      const flow0 = s.loop ? flowOf(s.project, s.loop.flowId) : s.spot ? flowOf(s.project, s.spot.flowId) : null;
      if (!flow0) return;
      const bars = barMap(flow0);
      const one = s.spot ? barAt(bars, Math.min(s.spot.pos, flowLength(bars) - 1)) : bars[0];
      const first = s.loop ? bars[Math.min(s.loop.from, bars.length - 1)] : one;
      const last = s.loop ? bars[Math.min(s.loop.to, bars.length - 1)] : one;
      const [from, to] = [first.start, last.start + last.len];
      const keys = s.loop ? layoutStaves(s) : s.spot ? [s.spot.staffKey] : [];
      let gone = 0;
      let cleared = 0;
      mutate((p) => {
        const flow = flowOf(p, flow0.id);
        for (const key of keys) {
          const t = flow.tracks[key];
          if (!t) continue;
          gone += t.events.filter((e) => e.pos >= from && e.pos < to).length;
          for (let v = 0; v < VOICES; v++) clearRange(t, from, to, undefined, v);
          pruneTuplets(t);
        }
        // the chord names and numerals over those bars go with the music
        const labels = (flow.harmony ?? []).filter((h) => h.pos >= from && h.pos < to).length;
        if (labels) {
          flow.harmony = flow.harmony!.filter((h) => h.pos < from || h.pos >= to);
          if (!flow.harmony.length) delete flow.harmony;
          cleared = labels;
        }
      });
      if (!gone && cleared) toast(`${cleared} chord label${cleared > 1 ? 's' : ''} removed`);
      if (gone) toast(`${gone} note${gone > 1 ? 's' : ''} deleted from bar${first === last ? ` ${first.index + 1}` : `s ${first.index + 1}–${last.index + 1}`}`);
      return;
    }
    const ids = new Set(s.sel);
    const first = locate(s.project, s.sel[0]);
    mutate((p) =>
      p.flows.forEach((f) => {
        const removed = Object.values(f.tracks).flatMap((t) => t.events.filter((e) => ids.has(e.id)));
        Object.values(f.tracks).forEach((t) => {
          t.events = t.events.filter((e) => !ids.has(e.id));
          pruneTuplets(t);
          pruneSpanners(t);
        });
        // a chord label whose notes were just deleted, with nothing left sounding under it, goes too
        if (f.harmony?.length && removed.length) {
          const covers = (list: NoteEvent[], pos: number) => list.some((e) => e.pos <= pos && e.pos + e.dur > pos);
          const left = Object.values(f.tracks).flatMap((t) => t.events);
          f.harmony = f.harmony.filter((h) => !covers(removed, h.pos) || covers(left, h.pos));
          if (!f.harmony.length) delete f.harmony;
        }
      }),
    );
    set({ sel: [], spot: first ? { flowId: first.flow.id, staffKey: first.key, pos: first.ev.pos } : null });
  },
  copy() {
    const s = get();
    const ls = s.sel.map((id) => locate(s.project, id)).filter((x): x is Located => !!x && x.key === locate(s.project, s.sel[0])?.key);
    if (!ls.length) return;
    const min = Math.min(...ls.map((l) => l.ev.pos));
    const tuplets = (ls[0].track.tuplets ?? []).filter((x) => ls.some((l) => vOf(l.ev) === x.voice && l.ev.pos >= x.pos && l.ev.pos < x.pos + x.span));
    const max = Math.max(...ls.map((l) => l.ev.pos + l.ev.dur));
    set({
      clipboard: ls.map((l) => ({ ...l.ev, pos: l.ev.pos - min, pitches: l.ev.pitches.map((x) => ({ ...x })) })),
      clipTuplets: tuplets.map((x) => ({ ...x, pos: x.pos - min })),
      clipSpans: ls[0].track.spanners.filter((x) => x.from >= min && x.to <= max).map((x) => ({ ...x, from: x.from - min, to: x.to - min })),
    });
    toast(`Copied ${ls.length} note${ls.length > 1 ? 's' : ''}`);
  },
  paste() {
    const s = get();
    const a = anchor(s);
    if (!a || !s.clipboard?.length) return;
    const bars0 = barMap(flowOf(s.project, a.flowId));
    const splits = s.clipTuplets.some((x) => {
      const b = barAt(bars0, a.pos + x.pos);
      return a.pos + x.pos < 0 || a.pos + x.pos + x.span > b.start + b.len;
    });
    if (splits) return toast('Pasting here would split a triplet across a barline');
    const ids: string[] = [];
    mutate((p) => {
      const flow = flowOf(p, a.flowId);
      const t = flow.tracks[a.staffKey];
      const end = Math.max(...s.clipboard!.map((e) => e.pos + e.dur));
      ensureLength(flow, a.pos + end);
      for (const v of new Set(s.clipboard!.map(vOf))) clearRange(t, a.pos, a.pos + end, undefined, v);
      for (const x of s.clipTuplets) {
        clearRange(t, a.pos + x.pos, a.pos + x.pos + x.span, undefined, x.voice);
        (t.tuplets ??= []).push({ ...x, id: uid('t'), pos: a.pos + x.pos });
      }
      for (const e of s.clipboard!) {
        const id = uid('e');
        ids.push(id);
        t.events.push({ ...e, id, pos: a.pos + e.pos, pitches: e.pitches.map((x) => ({ ...x })) });
      }
      for (const x of s.clipSpans) t.spanners.push({ ...x, id: uid('s'), from: a.pos + x.from, to: a.pos + x.to });
      sortEvents(t);
    });
    set({ sel: ids, caret: null, spot: null });
  },

  /* notations (popover targets) */
  addDynamic(text: string) {
    const a = anchor();
    if (!a) return;
    mutate((p) => {
      const t = flowOf(p, a.flowId).tracks[a.staffKey];
      t.dynamics = [...t.dynamics.filter((d) => d.pos !== a.pos), { id: uid('d'), pos: a.pos, text }];
    });
  },
  setMeter(num: number, den: number) {
    const a = anchor();
    if (!a) return;
    mutate((p) => {
      const f = flowOf(p, a.flowId);
      const bar = barAt(barMap(f), a.pos).index;
      f.meters = [...f.meters.filter((m) => m.bar !== bar), { bar, num, den }].sort((x, y) => x.bar - y.bar);
      const end = Math.max(0, ...Object.values(f.tracks).flatMap((t) => t.events.map((e) => e.pos + e.dur)));
      ensureLength(f, end);
    });
  },
  setKey(fifths: number) {
    const a = anchor();
    if (!a) return;
    mutate((p) => {
      const f = flowOf(p, a.flowId);
      const bar = barAt(barMap(f), a.pos).index;
      f.keys = [...f.keys.filter((k) => k.bar !== bar), { bar, fifths }].sort((x, y) => x.bar - y.bar);
    });
  },
  setTempo(bpm: number, text?: string) {
    const a = anchor();
    if (!a) return;
    mutate((p) => {
      const f = flowOf(p, a.flowId);
      const bar = barAt(barMap(f), a.pos).index;
      f.tempos = [...f.tempos.filter((t) => t.bar !== bar), { bar, bpm, text }].sort((x, y) => x.bar - y.bar);
    });
  },
  addBars(n: number) {
    const f0 = activeFlow();
    mutate((p) => {
      const f = flowOf(p, f0.id);
      f.bars = Math.max(1, f.bars + n);
      const len = flowLength(barMap(f));
      Object.values(f.tracks).forEach((t) => {
        t.events = t.events.filter((e) => e.pos < len);
        t.events.forEach((e) => (e.dur = Math.min(e.dur, len - e.pos)));
        t.dynamics = t.dynamics.filter((d) => d.pos < len);
      });
      f.breaks = f.breaks.filter((b) => b < f.bars);
    });
  },
  setProg(prog: string) {
    set({ prog });
  },
  /** Keep the current progression under a name (same name replaces). */
  saveProg(name: string) {
    const n = name.trim();
    const text = get().prog.trim();
    if (!n || !text) return;
    set((s) => ({ progs: [...s.progs.filter((x) => x.name !== n), { name: n, text }].sort((a, b) => a.name.localeCompare(b.name)) }));
    toast(`Saved “${n}”`);
  },
  removeProg(name: string) {
    set((s) => ({ progs: s.progs.filter((x) => x.name !== name) }));
  },
  /**
   * Lay a chord progression into the score from the bar at the anchor: its roman numerals under
   * the system, chord names above it and — if asked — the chords themselves as notes.
   * Every row starts on a barline; `per` says how long each chord lasts.
   */
  writeProgression(src: string, opts: { minor: boolean; sevenths: boolean; per: 'bar' | 'half' | 'beat' | 'row'; notes: boolean; fifths?: number; voicing?: Voicing; melody?: Form; pattern?: Pattern }) {
    const s = get();
    const a = anchor(s);
    if (!a) return;
    const flow0 = flowOf(s.project, a.flowId);
    const bars0 = barMap(flow0);
    const first = barAt(bars0, Math.min(a.pos, flowLength(bars0) - 1));
    // a key chosen in the helper that differs from the score's becomes a key change at this bar
    const fifths = opts.fifths ?? first.fifths;
    const rows = parseProgression(src, { fifths, minor: opts.minor }, opts.sevenths, opts.voicing);
    const bad = rows.flat().find((x) => x.kind === 'error');
    if (bad && bad.kind === 'error') return toast(`“${bad.text}” is not a chord I can read`, 3500);
    if (!rows.flat().some((x) => x.kind === 'chord')) return toast('Type a progression first, like  I vi IV V');
    const [pid, idx] = a.staffKey.split(':');
    const { ins } = staffInfo(s.project, a.staffKey);
    const grand = ins.staves.length === 2;
    // on a grand staff the chords go to the left hand, leaving the right free for a melody
    const key = grand ? staffKey(pid, 1) : staffKey(pid, +idx);
    // a melody goes in the right hand; on a single staff it takes the place of the block chords
    const tuneKey = !opts.melody ? null : grand ? staffKey(pid, 0) : opts.notes ? null : key;
    if (opts.melody && !tuneKey) return toast('A melody needs its own staff: use a piano, or untick “Write the chords as notes too”', 4500);
    const floor = grand ? 43 : ({ treble: 60, treble8vb: 48, alto: 53, tenor: 50, bass: 43, perc: 60 } as const)[staffView(s, flow0, key, first.start).clef];
    let count = 0;
    let end = first.start;
    // smooth voicing: every chord stays near the hand position of the one before
    let near: number | undefined;
    mutate((p) => {
      const flow = flowOf(p, a.flowId);
      const t = flow.tracks[key];
      if (!t) return;
      if (fifths !== first.fifths) flow.keys = [...flow.keys.filter((k) => k.bar !== first.index), { bar: first.index, fifths }].sort((x, y) => x.bar - y.bar);
      const added: Flow['harmony'] = [];
      const spans: Span[] = [];
      let pos = first.start;
      for (const row of rows) {
        // each row starts on a barline
        let bars = barMap(flow);
        const here = barAt(bars, Math.min(pos, flowLength(bars) - 1));
        if (pos > here.start && pos < flowLength(bars)) pos = here.start + here.len;
        row.forEach((item, i) => {
          if (item.kind !== 'chord') return;
          ensureLength(flow, pos + GRID);
          bars = barMap(flow);
          const bar = barAt(bars, pos);
          // 'row': the chords of a row share one bar equally
          const inRow = row.filter((x) => x.kind === 'chord').length;
          const unit = opts.per === 'row' ? bar.len / inRow : opts.per === 'bar' ? bar.len : opts.per === 'half' ? bar.len / 2 : WHOLE / bar.meter.den;
          const d = Math.max(GRID, Math.min(Math.round(unit / GRID) * GRID, bar.start + bar.len - pos));
          if (opts.notes) {
            const v = voiceChord(item.chord, floor, opts.voicing === 'smooth' ? near : undefined);
            near = centre(v.hand);
            clearRange(t, pos, pos + d);
            for (const n of accompany(v.hand, pos, d, opts.pattern ?? 'block')) t.events.push({ id: uid('e'), ...n });
          }
          spans.push({ pos, dur: d, pitches: item.chord.pitches, root: item.chord.root });
          added.push({ id: uid('h'), pos, roman: itemLabel(row, i), name: item.chord.optional ? `{${item.chord.name}}` : item.chord.name });
          pos += d;
          count++;
        });
      }
      end = pos;
      sortEvents(t);
      const tune = tuneKey ? flow.tracks[tuneKey] : undefined;
      if (tune && opts.melody && spans.length) {
        // fill whole bars, so the last idea can land
        const bars = barMap(flow);
        const lastBar = barAt(bars, end - 1);
        const stop = lastBar.start + lastBar.len;
        spans[spans.length - 1].dur = stop - spans[spans.length - 1].pos;
        const compound = first.meter.den === 8 && first.meter.num % 3 === 0 && first.meter.num >= 6;
        const made = generateMelody({
          form: opts.melody,
          spans,
          start: first.start,
          length: stop - first.start,
          bar: first.len,
          beat: compound ? val(8) * 3 : WHOLE / first.meter.den,
          split: compound ? 3 : 2,
          fifths,
          centre: clefCentre(staffView(s, flow0, tuneKey!, first.start).clef === 'bass' ? 'bass' : 'treble'),
        });
        clearRange(tune, first.start, stop);
        for (const n of made.notes) tune.events.push({ id: uid('e'), pos: n.pos, dur: n.dur, pitches: [n.pitch] });
        sortEvents(tune);
      }
      flow.harmony = [...(flow.harmony ?? []).filter((h) => h.pos < first.start || h.pos >= end), ...added].sort((x, y) => x.pos - y.pos);
    });
    set({ spot: { flowId: a.flowId, staffKey: a.staffKey, pos: first.start }, sel: [], caret: null });
    toast(`${count} chord${count === 1 ? '' : 's'} written from bar ${first.index + 1}`);
  },
  /** Remove the chord names and numerals of the active flow (the notes stay). */
  clearHarmony() {
    const id = activeFlow().id;
    mutate((p) => void delete flowOf(p, id).harmony);
  },
  /** Edit a flow's opening settings from Setup: length, time signature, key, tempo. */
  editFlow(id: string, patch: { bars?: number; meter?: [number, number]; fifths?: number; bpm?: number; tempoText?: string; pickup?: number }) {
    mutate((p) => {
      const f = flowOf(p, id);
      if (!f) return;
      const first = <T extends { bar: number }>(list: T[], zero: T) => [zero, ...list.filter((x) => x.bar !== 0)];
      if (patch.meter) f.meters = first(f.meters, { bar: 0, num: patch.meter[0], den: patch.meter[1] });
      if (patch.fifths !== undefined) f.keys = first(f.keys, { bar: 0, fifths: patch.fifths });
      if (patch.bpm !== undefined || patch.tempoText !== undefined) {
        const cur = f.tempos.find((t) => t.bar === 0);
        const text = patch.tempoText !== undefined ? patch.tempoText.trim() || undefined : cur?.text;
        f.tempos = first(f.tempos, { bar: 0, bpm: patch.bpm ?? cur?.bpm ?? 96, ...(text ? { text } : {}) });
      }
      if (patch.bars !== undefined) f.bars = Math.max(1, Math.min(999, Math.round(patch.bars)));
      if (patch.pickup !== undefined) {
        const full = barLen(f.meters.find((m) => m.bar === 0) ?? { num: 4, den: 4 });
        const ticks = Math.round(patch.pickup / GRID) * GRID;
        if (ticks > 0 && ticks < full) f.pickup = ticks;
        else delete f.pickup;
      }
      // shorter flow or shorter bars: music past the end goes, changes past the end too
      const len = flowLength(barMap(f));
      for (const t of Object.values(f.tracks)) {
        t.events = t.events.filter((e) => e.pos < len);
        t.events.forEach((e) => (e.dur = Math.min(e.dur, len - e.pos)));
        t.dynamics = t.dynamics.filter((d) => d.pos < len);
        // a new time signature moves the barlines: triplets that no longer fit in a bar cannot stay
        if ((patch.meter || patch.pickup !== undefined) && t.tuplets?.length) {
          const bars = barMap(f);
          const bad = t.tuplets.filter((x) => x.pos + x.span > barAt(bars, x.pos).start + barAt(bars, x.pos).len || x.pos >= len);
          t.events = t.events.filter((e) => !bad.some((x) => (e.voice ?? 0) === x.voice && e.pos >= x.pos && e.pos < x.pos + x.span));
          t.tuplets = t.tuplets.filter((x) => !bad.includes(x));
        }
        t.spanners = t.spanners.filter((x) => x.from < len).map((x) => ({ ...x, to: Math.min(x.to, len) }));
        pruneSpanners(t);
        if (t.clefs) t.clefs = t.clefs.filter((c) => c.bar < f.bars);
      }
      f.breaks = f.breaks.filter((b) => b < f.bars);
      if (f.repeats) f.repeats = f.repeats.filter((r) => r.bar < f.bars);
      if (f.harmony) f.harmony = f.harmony.filter((h) => h.pos < len);
      f.meters = f.meters.filter((m) => m.bar < f.bars);
      f.keys = f.keys.filter((k) => k.bar < f.bars);
      f.tempos = f.tempos.filter((t) => t.bar < f.bars);
    });
    fixRefs();
  },
  setLyric(text: string) {
    const ids = targets();
    if (!ids[0]) return;
    mutate((p) => {
      const ev = locate(p, ids[0])?.ev;
      if (ev) ev.lyric = text.trim() || undefined;
    });
    if (!get().caret) cmd.selectStep(1);
  },
  /** Change clef from the bar at the anchor onwards (until the next change). */
  setClef(clef: Clef) {
    const s = get();
    const a = anchor(s);
    if (!a) return;
    const flow0 = flowOf(s.project, a.flowId);
    const { ins } = staffInfo(s.project, a.staffKey);
    const base = baseClef(ins, +a.staffKey.split(':')[1], !!activeLayout(s).opts.transposed);
    const bar = barAt(barMap(flow0), Math.min(a.pos, flowLength(barMap(flow0)) - 1)).index;
    mutate((p) => {
      const t = flowOf(p, a.flowId).tracks[a.staffKey];
      if (!t) return;
      const list = [...(t.clefs ?? []).filter((c) => c.bar !== bar), { bar, clef }].sort((x, y) => x.bar - y.bar);
      // keep only entries that actually change the clef in force
      let cur = base;
      t.clefs = list.filter((c) => c.clef !== cur && ((cur = c.clef), true));
      if (!t.clefs.length) delete t.clefs;
    });
  },
  /** Repeat barline at the anchor bar: `start` on its left, `end` on its right. */
  toggleRepeat(side: 'start' | 'end') {
    const a = anchor();
    if (!a) return;
    mutate((p) => {
      const f = flowOf(p, a.flowId);
      const bars = barMap(f);
      const bar = barAt(bars, Math.min(a.pos, flowLength(bars) - 1)).index;
      const cur = f.repeats?.find((r) => r.bar === bar) ?? { bar };
      const next = { ...cur, [side]: !cur[side] };
      const rest = (f.repeats ?? []).filter((r) => r.bar !== bar);
      f.repeats = [...rest, ...(next.start || next.end ? [next] : [])].sort((x, y) => x.bar - y.bar);
      if (!f.repeats.length) delete f.repeats;
    });
  },
  /**
   * Put a 1st or 2nd ending over the marked bars (Shift+click range, or the bar at the caret / spot).
   * The same ending there again removes it.
   */
  toggleEnding(pass: 1 | 2) {
    const s = get();
    const a = anchor(s);
    if (!a) return toast('Click a bar (or Shift+click a range) first');
    const flow0 = flowOf(s.project, a.flowId);
    const bars = barMap(flow0);
    const loop = s.loop && s.loop.flowId === a.flowId ? s.loop : null;
    const from = loop ? loop.from : barAt(bars, Math.min(a.pos, flowLength(bars) - 1)).index;
    const to = (loop ? loop.to : from) + 1;
    mutate((p) => {
      const f = flowOf(p, a.flowId);
      const same = f.endings?.find((e) => e.from === from && e.to === to && e.pass === pass);
      // an ending may not overlap another: the new one pushes overlaps out
      f.endings = [...(f.endings ?? []).filter((e) => e !== same && (e.to <= from || e.from >= to)), ...(same ? [] : [{ id: uid('v'), from, to, pass }])].sort((x, y) => x.from - y.from);
      if (!f.endings.length) delete f.endings;
    });
    toast(`${pass === 1 ? '1st' : '2nd'} ending ${from === to - 1 ? `on bar ${from + 1}` : `over bars ${from + 1}–${to}`}`);
  },
  /** Place (or remove) a segno / coda / Fine / D.C. / D.S. item at the bar of the caret / spot. */
  toggleJump(kind: JumpKind) {
    const a = anchor();
    if (!a) return toast('Click a bar first');
    mutate((p) => {
      const f = flowOf(p, a.flowId);
      const bar = barAt(barMap(f), Math.min(a.pos, flowLength(barMap(f)) - 1)).index;
      const had = f.jumps?.some((j) => j.bar === bar && j.kind === kind);
      // one instruction of a kind per bar; a new D.C./D.S. replaces any other jump instruction
      const isJump = kind.startsWith('dc') || kind.startsWith('ds');
      f.jumps = [
        ...(f.jumps ?? []).filter((j) => !(j.bar === bar && j.kind === kind) && !(isJump && (j.kind.startsWith('dc') || j.kind.startsWith('ds')))),
        ...(had ? [] : [{ id: uid('j'), bar, kind }]),
      ].sort((x, y) => x.bar - y.bar);
      if (!f.jumps.length) delete f.jumps;
    });
    toast(`${JUMP_TEXT[kind]} ${kind === 'segno' || kind === 'coda' ? 'at' : 'after'} that bar`);
  },
  /** A rehearsal mark at the bar of the caret / spot; empty text removes it. */
  /** Upsert (or with empty text, remove) the playing technique at the caret / selection / spot. */
  setTechnique(text: string) {
    const a = anchor();
    if (!a) return false;
    mutate((p) => {
      const t = flowOf(p, a.flowId).tracks[a.staffKey];
      if (!t) return;
      const kept = (t.techniques ?? []).filter((q) => q.pos !== a.pos);
      t.techniques = [...kept, ...(text ? [{ id: uid('pt'), pos: a.pos, text }] : [])].sort((x, y) => x.pos - y.pos);
      if (!t.techniques.length) delete t.techniques;
    });
    return true;
  },
  /** Copy the selected notes into a new ossia staff over those bars (an alternative reading). */
  createOssia() {
    const s = get();
    const ls = s.sel.map((id) => locate(s.project, id)).filter((x): x is Located => !!x);
    if (!ls.length) return toast('Select the notes the ossia starts from');
    const key = ls[0].key;
    const flowId = ls[0].flow.id;
    const evs = ls.filter((l) => l.key === key).map((l) => l.ev);
    const bars = barMap(ls[0].flow);
    const fromBar = barAt(bars, Math.min(...evs.map((e) => e.pos))).index;
    const toBar = barAt(bars, Math.min(Math.max(...evs.map((e) => e.pos + e.dur - 1)), flowLength(bars) - 1)).index + 1;
    mutate((p) => {
      const t = flowOf(p, flowId).tracks[key];
      if (!t) return;
      const events = evs.map((e) => ({ ...e, id: uid('oe'), voice: undefined })).sort((x, y) => x.pos - y.pos);
      t.ossia = [...(t.ossia ?? []).filter((os) => os.toBar <= fromBar || os.fromBar >= toBar), { id: uid('os'), fromBar, toBar, events }].sort(
        (x, y) => x.fromBar - y.fromBar,
      );
    });
    toast('Ossia added above the staff — re-create it to change its notes');
  },
  /** Remove the ossia over the bar at the caret / selection / spot. */
  removeOssia() {
    const a = anchor();
    if (!a) return;
    mutate((p) => {
      const f = flowOf(p, a.flowId);
      const t = f.tracks[a.staffKey];
      if (!t?.ossia) return;
      const bar = barAt(barMap(f), Math.min(a.pos, flowLength(barMap(f)) - 1)).index;
      t.ossia = t.ossia.filter((os) => bar < os.fromBar || bar >= os.toBar);
      if (!t.ossia.length) delete t.ossia;
    });
  },
  /** Toggle a divisi passage over the selected bars of a section player's staff. */
  toggleDivisi() {
    const s = get();
    const a = anchor();
    if (!a) return;
    const player = s.project.players.find((p) => p.id === a.staffKey.split(':')[0]);
    if (!player?.section) return toast('Divisi needs a section player — mark it in Setup');
    const flow = flowOf(s.project, a.flowId);
    const bars = barMap(flow);
    const ls = s.sel.map((id) => locate(s.project, id)).filter((x): x is Located => !!x && x.key === a.staffKey);
    const positions = ls.length ? ls.map((l) => l.ev.pos) : [a.pos];
    const fromBar = barAt(bars, Math.min(...positions)).index;
    const toBar = barAt(bars, Math.min(Math.max(...positions), flowLength(bars) - 1)).index + 1;
    mutate((p) => {
      const t = flowOf(p, a.flowId).tracks[a.staffKey];
      if (!t) return;
      const hit = (t.divisi ?? []).filter((r) => r.fromBar < toBar && r.toBar > fromBar);
      t.divisi = hit.length ? (t.divisi ?? []).filter((r) => !hit.includes(r)) : [...(t.divisi ?? []), { id: uid('dv'), fromBar, toBar }].sort((x, y) => x.fromBar - y.fromBar);
      if (!t.divisi.length) delete t.divisi;
    });
    toast('Divisi: voice 1 = div. 1, voice 2 = div. 2 (V switches); engrave as two staves in Engrave options');
  },
  /** Upsert (or with empty text, remove) a cue from another player, covering the bar at the caret / spot. */
  setCue(text: string) {
    const s = get();
    const a = anchor();
    if (!a) return false;
    const hostId = a.staffKey.split(':')[0];
    const t0 = text.trim().toLowerCase();
    const src = t0
      ? s.project.players.find((pl) => pl.id !== hostId && (pl.name.toLowerCase().startsWith(t0) || pl.abbr.toLowerCase().startsWith(t0)))
      : undefined;
    if (t0 && !src) return false;
    mutate((p) => {
      const f = flowOf(p, a.flowId);
      const t = f.tracks[a.staffKey];
      if (!t) return;
      const bar = barAt(barMap(f), Math.min(a.pos, flowLength(barMap(f)) - 1));
      const kept = (t.cues ?? []).filter((c) => c.pos !== bar.start);
      t.cues = [
        ...kept,
        ...(src ? [{ id: uid('cu'), pos: bar.start, dur: bar.len, from: { playerId: src.id, staff: 0 }, label: src.abbr || src.name }] : []),
      ].sort((x, y) => x.pos - y.pos);
      if (!t.cues.length) delete t.cues;
    });
    return true;
  },
  /** Upsert (or with empty text, remove) the figured-bass figure at the caret / selection / spot. */
  setFigure(text: string) {
    const a = anchor();
    if (!a) return false;
    mutate((p) => {
      const t = flowOf(p, a.flowId).tracks[a.staffKey];
      if (!t) return;
      const kept = (t.figures ?? []).filter((q) => q.pos !== a.pos);
      t.figures = [...kept, ...(text ? [{ id: uid('fg'), pos: a.pos, text }] : [])].sort((x, y) => x.pos - y.pos);
      if (!t.figures.length) delete t.figures;
    });
    return true;
  },
  /** Upsert (or with empty text, remove) the chord symbol at the caret / selection / spot. */
  setChordSymbol(name: string) {
    const a = anchor();
    if (!a) return false;
    mutate((p) => {
      const f = flowOf(p, a.flowId);
      const pos = Math.min(a.pos, flowLength(barMap(f)) - 1);
      const kept = (f.harmony ?? []).filter((h) => h.pos !== pos);
      f.harmony = [...kept, ...(name ? [{ id: uid('h'), pos, roman: '', name }] : [])].sort((x, y) => x.pos - y.pos);
      if (!f.harmony.length) delete f.harmony;
    });
    return true;
  },
  setMark(label: string) {
    const a = anchor();
    if (!a) return;
    mutate((p) => {
      const f = flowOf(p, a.flowId);
      const bar = barAt(barMap(f), Math.min(a.pos, flowLength(barMap(f)) - 1)).index;
      f.marks = [...(f.marks ?? []).filter((m) => m.bar !== bar), ...(label ? [{ id: uid('m'), bar, label }] : [])].sort((x, y) => x.bar - y.bar);
      if (!f.marks.length) delete f.marks;
    });
  },
  toggleBreak() {
    const a = anchor();
    if (!a) return;
    mutate((p) => {
      const f = flowOf(p, a.flowId);
      const bar = barAt(barMap(f), a.pos).index;
      if (bar === 0) return;
      f.breaks = f.breaks.includes(bar) ? f.breaks.filter((b) => b !== bar) : [...f.breaks, bar];
    });
  },

  /* setup */
  setInfo(patch: Partial<Pick<Project, 'title' | 'subtitle' | 'composer'>>) {
    mutate((p) => void Object.assign(p, patch));
  },
  addPlayer(instrumentId: string) {
    mutate((p) => {
      const pl = newPlayer(instrumentId, p.players);
      p.players.push(pl);
      instrument(instrumentId).staves.forEach((_, i) => p.flows.forEach((f) => (f.tracks[staffKey(pl.id, i)] = emptyTrack())));
      p.layouts.filter((l) => l.kind === 'score').forEach((l) => l.playerIds.push(pl.id));
      p.layouts.push(partLayout(pl));
    });
  },
  removePlayer(id: string) {
    const s = get();
    if (s.project.players.length <= 1) return toast('A project needs at least one player');
    mutate((p) => {
      p.players = p.players.filter((x) => x.id !== id);
      p.flows.forEach((f) => Object.keys(f.tracks).forEach((k) => k.startsWith(`${id}:`) && delete f.tracks[k]));
      p.layouts = p.layouts.filter((l) => !(l.kind === 'part' && l.playerIds[0] === id));
      p.layouts.forEach((l) => (l.playerIds = l.playerIds.filter((x) => x !== id)));
    });
    const p = get().project;
    set({ sel: [], caret: null, spot: null, layoutId: p.layouts.some((l) => l.id === s.layoutId) ? s.layoutId : p.layouts[0].id });
  },
  movePlayer(id: string, dir: -1 | 1) {
    mutate((p) => {
      const i = p.players.findIndex((x) => x.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= p.players.length) return;
      [p.players[i], p.players[j]] = [p.players[j], p.players[i]];
    });
  },
  patchPlayer(id: string, patch: Partial<Player>, undoable = true) {
    (undoable ? mutate : tweak)((p) => {
      const pl = p.players.find((x) => x.id === id);
      if (!pl) return;
      Object.assign(pl, patch);
      if (patch.name) p.layouts.filter((l) => l.kind === 'part' && l.playerIds[0] === id).forEach((l) => (l.name = patch.name!));
    });
  },
  addFlow() {
    let id = '';
    mutate((p) => {
      const f = newFlow(`Flow ${p.flows.length + 1}`, p.players, 8);
      id = f.id;
      p.flows.push(f);
    });
    set({ flowId: id, sel: [], caret: null, spot: null });
  },
  duplicateFlow(id: string) {
    mutate((p) => {
      const src = p.flows.find((f) => f.id === id);
      if (!src) return;
      const copy: Flow = JSON.parse(JSON.stringify(src));
      copy.id = uid('f');
      copy.title = `${src.title || 'Flow'} copy`;
      for (const t of Object.values(copy.tracks)) {
        const map = new Map<string, string>();
        t.events.forEach((e) => {
          const n = uid('e');
          map.set(e.id, n);
          e.id = n;
        });
        t.spanners.forEach((s) => (s.id = uid('s')));
        t.dynamics.forEach((d) => (d.id = uid('d')));
      }
      p.flows.splice(p.flows.indexOf(src) + 1, 0, copy);
    });
  },
  removeFlow(id: string) {
    const s = get();
    if (s.project.flows.length <= 1) return toast('A project needs at least one flow');
    mutate((p) => void (p.flows = p.flows.filter((f) => f.id !== id)));
    set({ flowId: get().project.flows[0].id, sel: [], caret: null, spot: null });
  },
  renameFlow(id: string, title: string) {
    mutate((p) => {
      const f = p.flows.find((x) => x.id === id);
      if (f) f.title = title;
    });
  },
  addLayout() {
    let id = '';
    mutate((p) => {
      id = uid('l');
      p.layouts.push({ id, name: `Custom ${p.layouts.filter((l) => l.kind === 'custom').length + 1}`, kind: 'custom', playerIds: p.players.map((x) => x.id), opts: defaultOpts() });
    });
    set({ layoutId: id });
  },
  /**
   * Show or hide one player in what is on screen. Any mix of players lives in a custom layout called
   * "Selection" (made on first use, with the options of the layout it was picked from); one player
   * alone is that player's part, everyone is the full score.
   */
  togglePlayerShown(playerId: string) {
    const want = new Set(activeLayout().playerIds);
    if (want.has(playerId)) want.delete(playerId);
    else want.add(playerId);
    cmd.showPlayers([...want]);
  },
  /** Put exactly these players on screen (see `togglePlayerShown`). */
  showPlayers(playerIds: string[]) {
    const s = get();
    const now = activeLayout(s);
    const ids = s.project.players.map((p) => p.id).filter((id) => playerIds.includes(id));
    if (!ids.length) return;
    const ready =
      ids.length === s.project.players.length
        ? s.project.layouts.find((l) => l.kind === 'score')
        : ids.length === 1
          ? s.project.layouts.find((l) => l.kind === 'part' && l.playerIds[0] === ids[0])
          : undefined;
    if (ready) return set({ layoutId: ready.id, caret: null, spot: null });
    let id = '';
    mutate((p) => {
      let l = p.layouts.find((x) => x.kind === 'custom' && x.name === SELECTION);
      if (!l) {
        l = { id: uid('l'), name: SELECTION, kind: 'custom', playerIds: [], opts: { ...now.opts, transposed: undefined } };
        p.layouts.push(l);
      }
      l.playerIds = ids;
      id = l.id;
    });
    set({ layoutId: id, caret: null, spot: null });
  },
  removeLayout(id: string) {
    const s = get();
    if (s.project.layouts.length <= 1) return;
    mutate((p) => void (p.layouts = p.layouts.filter((l) => l.id !== id)));
    if (s.layoutId === id) set({ layoutId: get().project.layouts[0].id });
  },
  renameLayout(id: string, name: string) {
    mutate((p) => {
      const l = p.layouts.find((x) => x.id === id);
      if (l) l.name = name;
    });
  },
  toggleLayoutPlayer(layoutId: string, playerId: string) {
    mutate((p) => {
      const l = p.layouts.find((x) => x.id === layoutId);
      if (!l) return;
      l.playerIds = l.playerIds.includes(playerId) ? l.playerIds.filter((x) => x !== playerId) : [...l.playerIds, playerId];
    });
  },
  setOpt(patch: Partial<LayoutOptions>, undoable = true) {
    const id = activeLayout().id;
    (undoable ? mutate : tweak)((p) => {
      const l = p.layouts.find((x) => x.id === id);
      if (l) Object.assign(l.opts, patch);
    });
  },

  /* history & files */
  undo() {
    set((s) => (s.past.length ? { project: s.past[s.past.length - 1], past: s.past.slice(0, -1), future: [s.project, ...s.future], sel: [], selDyn: null, selSpan: null, lastInput: null } : s));
    fixRefs();
  },
  redo() {
    set((s) => (s.future.length ? { project: s.future[0], future: s.future.slice(1), past: [...s.past, s.project], sel: [], selDyn: null, selSpan: null, lastInput: null } : s));
    fixRefs();
  },
  load(project: Project) {
    if (get().recording) finishRecording();
    set({ loop: null });
    audio.stop();
    set({ project, past: [], future: [], layoutId: project.layouts[0].id, flowId: project.flows[0].id, sel: [], selDyn: null, selSpan: null, caret: null, spot: null, playing: false, playPos: null });
  },
  newProject(kind: 'blank' | 'demo' | 'quiet' | 'twopage' | 'harmony' | 'lullaby') {
    const make = { blank: blankProject, demo: demoProject, quiet: quietPianoProject, twopage: twoPagePianoProject, harmony: harmonyExampleProject, lullaby: lullabyStudyProject }[kind];
    cmd.load(make());
    toast({ blank: 'New project', demo: 'Demo project loaded', quiet: 'New from template: Quiet piano', twopage: 'New from template: Two-page piano piece', harmony: 'Example loaded: secondary ii–V progression', lullaby: 'Chord study loaded: lullaby changes — the right hand is yours' }[kind]);
  },

  /* MIDI keyboard */
  async connectMidi(quiet = false): Promise<boolean> {
    try {
      const names = await connectMidi(onMidiNote, (list) => set({ midi: list }));
      if (!quiet) toast(names.length ? `MIDI keyboard connected: ${names.join(', ')}` : 'No MIDI keyboard found — plug one in, it connects by itself', 4000);
      return names.length > 0;
    } catch (e) {
      if (!quiet) toast(e instanceof Error && /support/.test(e.message) ? e.message : 'MIDI access was not allowed', 5000);
      return false;
    }
  },
  /** Study view on / off: only the score, full screen, with play, speed, piano keys and zoom at hand. */
  toggleStudy() {
    const on = !get().study;
    if (get().caret) cmd.stopInput();
    set({ study: on, palette: false });
    if (on) void document.documentElement.requestFullscreen?.().catch(() => undefined);
    else if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  },
  setStudyView(studyView: 'score' | 'piano') {
    set({ studyView });
  },
  setStudyHands(studyHands: 'both' | 'left' | 'right') {
    set({ studyHands });
  },
  setClick(click: boolean) {
    audio.setClick(click);
    set({ click });
  },
  setMuteHand(muteHand: boolean) {
    set({ muteHand });
  },
  setRampUp(rampUp: boolean) {
    set({ rampUp });
  },
  /** Loop bars `from`–`to` (bar numbers as printed) in the study view; null clears the loop. */
  setStudyLoop(range: { from: number; to: number } | null) {
    if (get().playing) cmd.stop();
    if (!range) return set({ loop: null });
    const flow = activeFlow();
    const bars = barMap(flow);
    const index = (n: number) => Math.max(0, bars.findIndex((b) => b.number >= n));
    const from = index(Math.min(range.from, range.to));
    const last = bars.findIndex((b) => b.number >= Math.max(range.from, range.to));
    set({ loop: { flowId: flow.id, from, to: last < 0 ? bars.length - 1 : Math.max(from, last) } });
  },
  /**
   * Step through the piece chord by chord (study view): the playhead moves to the next or previous
   * chord of the hands on screen and the chord sounds. Play carries on from there.
   */
  studyStep(dir: 1 | -1, quiet = false) {
    if (get().playing) {
      audio.stop();
      set({ playing: false });
    }
    const s = get();
    const { at, sound, samples } = studyChords(s);
    const keys = [...at.keys()];
    const cur = s.playPos;
    const i = cur === null ? (dir > 0 ? 0 : -1) : dir > 0 ? keys.findIndex((p) => p > cur) : keys.findLastIndex((p) => p < cur);
    if (i < 0) return false;
    set({ playPos: keys[i] });
    fresh.clear();
    if (!quiet) audio.blip(at.get(keys[i])!, sound, samples, 0.6);
    return true;
  },
  /** Practice speed (1 = the written tempo); a piece that is playing restarts from where it is. */
  setSpeed(speed: number) {
    audio.setRate(speed);
    set({ speed });
    const s = get();
    if (!s.playing || s.loop) return;
    const at = s.playPos ?? 0;
    audio.play(heard(), heardFlow(), at, (pos) => set({ playPos: pos }), () => set({ playing: false, playPos: null }));
  },
  /** MT-32 sound on / off. The first time, the two ROM files are asked for; they stay in this browser. */
  async toggleMt32() {
    const s = get();
    if (s.mt32 === 'loading') return;
    if (s.playing) cmd.stop();
    if (s.mt32 === 'on') {
      await audio.useMt32(false);
      localStorage.removeItem(MT32_KEY);
      set({ mt32: 'off' });
      return toast('Built-in sounds');
    }
    set({ mt32: 'loading' });
    try {
      let ok = await audio.useMt32(true);
      if (!ok) {
        toast('Choose the two MT-32 ROM files (control and PCM)', 6000);
        const roms = await pickRoms();
        if (!roms) {
          set({ mt32: 'off' });
          return toast('MT-32 needs its control ROM (64 KB) and PCM ROM (512 KB) — pick both files together', 6000);
        }
        ok = await audio.useMt32(true, roms);
      }
      set({ mt32: ok ? 'on' : 'off' });
      if (ok) {
        localStorage.setItem(MT32_KEY, '1');
        toast('MT-32 sound on — playback uses the Roland MT-32 emulator');
      }
    } catch (e) {
      set({ mt32: 'off' });
      toast(e instanceof Error ? e.message : 'MT-32 could not start', 5000);
    }
  },
  /** Record a video (this tab's picture, the app's sound) of the playback; stopping playback saves it. */
  async toggleVideo() {
    if (film) return cmd.stop();
    if (!captureSupported()) return toast('This browser cannot record the tab', 4000);
    if (get().playing) cmd.stop();
    let capture: Capture;
    try {
      capture = await startCapture(audio.audioStream(), document.querySelector('.pages')?.closest('.main > *') ?? document.querySelector('.main'));
    } catch {
      return toast('Recording was not allowed');
    }
    film = capture;
    set({ filming: true });
    const title = get().project.title || 'solfa';
    const save = async () => {
      if (film !== capture) return;
      film = null;
      unwatch();
      // let the last notes ring out
      await new Promise((r) => setTimeout(r, 900));
      const blob = await capture.finish();
      set({ filming: false });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${title}.webm`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      toast(`Video saved: ${title}.webm`, 4000);
    };
    capture.onEnded = () => {
      if (get().playing) cmd.stop();
      void save();
    };
    // the browser's prompt has just closed: give the picture a moment, then play
    await new Promise((r) => setTimeout(r, 400));
    cmd.togglePlay();
    const unwatch = useStore.subscribe((now, was) => was.playing && !now.playing && void save());
  },
  /** Record live playing from the caret, with a one-bar count-in. Press again to stop and notate. */
  async toggleRecord() {
    const s = get();
    if (s.recording) return finishRecording();
    if (!s.midi?.length && !(await cmd.connectMidi())) return;
    if (get().playing) cmd.stop();
    const a = anchor();
    if (!a) return;
    const flow = flowOf(get().project, a.flowId);
    const bars = barMap(flow);
    const bar = barAt(bars, Math.min(a.pos, flowLength(bars) - 1));
    // recording always starts on a barline: the count-in is one bar
    const start = bar.start;
    const bpm = tempoAtBar(flow, bar.index);
    const beat = WHOLE / bar.meter.den;
    const beatSec = (beat / TPQ) * (60 / bpm);
    const click = audio.metronome(beatSec, bar.meter.num, bar.meter.num);
    rec = { flowId: a.flowId, staffKey: a.staffKey, start, t0: click.t0, tickMs: (beatSec * 1000) / beat, notes: [], stop: click.stop, raf: 0 };
    set({ recording: 'count', mode: 'write', caret: { ...a, pos: start }, sel: [], selDyn: null, selSpan: null, spot: null, lastInput: null, playPos: start });
    const frame = () => {
      if (!rec) return;
      const pos = rec.start + (performance.now() - rec.t0) / rec.tickMs;
      if (pos >= rec.start) set({ recording: 'on', playPos: pos });
      rec.raf = requestAnimationFrame(frame);
    };
    rec.raf = requestAnimationFrame(frame);
  },

  /* playback */
  togglePlay(fromStart = false) {
    // MT-32 sound was on last time: bring it back with the first Play (audio cannot start before a click)
    if (!mt32Restored && mt32Wanted() && get().mt32 === 'off' && !get().playing) {
      mt32Restored = true;
      return void cmd.toggleMt32().then(() => cmd.togglePlay(fromStart));
    }
    if (get().recording) return finishRecording();
    const s = get();
    if (s.playing) {
      audio.stop();
      return set({ playing: false });
    }
    const flow = activeFlow(s);
    const lp = s.loop?.flowId === flow.id ? s.loop : null;
    if (lp) {
      const bars = barMap(flow);
      const last = bars[Math.min(lp.to, bars.length - 1)];
      const from = bars[Math.min(lp.from, bars.length - 1)].start;
      const round = (again = false) => {
        // speed trainer: every further pass a little faster, up to the written tempo
        if (again && get().rampUp && get().speed < 1) {
          const speed = Math.min(1, Math.round((get().speed + 0.05) * 100) / 100);
          audio.setRate(speed);
          set({ speed });
        }
        set({ playing: true, playPos: from });
        audio.play(heard(), heardFlow(), from, (pos) => set({ playPos: pos }), () => (get().loop === lp && get().playing ? round(true) : set({ playing: false, playPos: null })), last.start + last.len);
      };
      return round();
    }
    const a = fromStart ? null : s.caret ?? (s.sel.length || s.spot ? anchor(s) : null);
    let from = a && a.flowId === flow.id ? a.pos : (s.playPos ?? 0);
    if (from >= flowLength(barMap(flow)) - 1) from = 0;
    set({ playing: true, playPos: from });
    audio.play(
      heard(s),
      heardFlow(s),
      from,
      (pos) => set({ playPos: pos }),
      () => set({ playing: false, playPos: null }),
    );
  },
  stop() {
    if (get().recording) return finishRecording();
    audio.stop();
    set({ playing: false, playPos: null });
  },
};

/* ───────────── MIDI keyboard: step input and live recording ───────────── */

interface Recording {
  flowId: string;
  staffKey: string;
  start: number;
  /** performance.now() of the first recorded beat */
  t0: number;
  tickMs: number;
  notes: (Played & { open?: boolean })[];
  stop: () => void;
  raf: number;
}
let rec: Recording | null = null;
const held = new Set<number>();
let chordBuf: number[] = [];
// leaving full screen (Esc, F11) leaves the study view with it
if (typeof document !== 'undefined') document.addEventListener('fullscreenchange', () => !document.fullscreenElement && get().study && set({ study: false }));

/** Keys pressed on the MIDI keyboard since the study playhead last moved. */
const fresh = new Set<number>();

/** Two-staff instruments have hands: the staff of the hand hidden in the study view, if any. */
const hiddenStaff = (s: State) => (s.studyHands === 'both' ? -1 : s.studyHands === 'right' ? 1 : 0);

/** The chords of the players and hands on screen in the study view, by position, with the sound to audition them. */
function studyChords(s: State) {
  const flow = activeFlow(s);
  const shown = activeLayout(s).playerIds;
  const raw = new Map<number, Set<number>>();
  let sound: Sound = 'piano';
  let samples: string | undefined = 'piano';
  let first = true;
  for (const pl of s.project.players) {
    if (!shown.includes(pl.id)) continue;
    const ins = instrument(pl.instrumentId);
    if (ins.perc !== undefined || ins.kit) continue;
    if (first) ((sound = ins.sound), (samples = ins.samples), (first = false));
    ins.staves.forEach((_, si) => {
      if (ins.staves.length === 2 && si === hiddenStaff(s)) return;
      for (const ev of flow.tracks[`${pl.id}:${si}`]?.events ?? []) {
        const set = raw.get(ev.pos) ?? new Set<number>();
        ev.pitches.forEach((p) => set.add(midiOf(p)));
        raw.set(ev.pos, set);
      }
    });
  }
  const at = new Map([...raw.entries()].sort((a, b) => a[0] - b[0]).map(([pos, ms]): [number, number[]] => [pos, [...ms]]));
  return { at, sound, samples };
}

/** The flow as it is heard: in the study view the hand you practise can be silent. */
function heardFlow(s: State = get()): Flow {
  const flow = activeFlow(s);
  if (!s.study || !s.muteHand || s.studyHands === 'both') return flow;
  const mine = s.studyHands === 'right' ? 0 : 1;
  const tracks = { ...flow.tracks };
  for (const pl of s.project.players) {
    const key = `${pl.id}:${mine}`;
    if (instrument(pl.instrumentId).staves.length === 2 && tracks[key]) tracks[key] = { ...tracks[key], events: [] };
  }
  return { ...flow, tracks };
}

const MT32_KEY = 'solfa-mt32';
/** Was MT-32 sound on last time? (It restarts with the first Play: audio needs a click first.) */
export const mt32Wanted = () => typeof localStorage !== 'undefined' && localStorage.getItem(MT32_KEY) === '1';
let film: Capture | null = null;
let mt32Restored = false;

/** The browser's file dialog for the two ROM files. */
function pickRoms(): Promise<Roms | null> {
  return new Promise((ok) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = '.rom,.ROM,.bin';
    input.onchange = () => void romsFromFiles([...(input.files ?? [])]).then(ok);
    input.addEventListener('cancel', () => ok(null));
    input.click();
  });
}

/** Recorded playing is notated in 16ths. */
const REC_GRID = val(16);

function onMidiNote(on: boolean, midi: number, _velocity: number, timeMs: number) {
  const s = get();
  // study view, not playing: the piece waits for you — play the chord under the playhead and it moves on
  if (s.study && !s.playing && !rec) {
    if (!on) return;
    const { at, sound, samples } = studyChords(s);
    audio.blip([midi], sound, samples);
    if (s.playPos === null || !at.has(s.playPos)) {
      if (!cmd.studyStep(1, true)) return;
    }
    fresh.add(midi);
    const need = at.get(get().playPos!);
    if (need?.every((m) => fresh.has(m)) && !cmd.studyStep(1, true)) {
      set({ playPos: null });
      toast('End of the piece — well played');
    }
    return;
  }
  if (on) {
    const a = anchor(s);
    if (a) {
      const { ins } = staffInfo(s.project, a.staffKey);
      audio.blip([midi], ins.sound, ins.samples);
    }
  }
  if (rec) {
    const tick = (timeMs - rec.t0) / rec.tickMs;
    if (on) rec.notes.push({ midi, start: tick, end: tick, open: true });
    else for (const n of rec.notes) if (n.open && n.midi === midi) (n.end = tick), (n.open = false);
    return;
  }
  // step input: everything pressed before all keys are released is one chord
  if (on) {
    held.add(midi);
    chordBuf.push(midi);
  } else {
    held.delete(midi);
    if (!held.size && chordBuf.length) {
      const chord = chordBuf;
      chordBuf = [];
      if (s.caret && s.mode === 'write') cmd.inputMidi(chord);
    }
  }
}

function finishRecording() {
  const r = rec;
  if (!r) return;
  rec = null;
  r.stop();
  cancelAnimationFrame(r.raf);
  held.clear();
  chordBuf = [];
  const now = (performance.now() - r.t0) / r.tickMs;
  // a note struck just before the downbeat belongs to it; earlier ones were count-in noodling
  const notes = r.notes.filter((n) => n.start > -REC_GRID / 2).map((n) => ({ midi: n.midi, start: n.start, end: n.open ? now : n.end }));
  const s = get();
  const [pid, idx] = r.staffKey.split(':');
  const grand = staffInfo(s.project, r.staffKey).ins.staves.length === 2;
  const hands: [string, Played[]][] = grand ? splitHands(notes).map((h, i) => [staffKey(pid, i), h]) : [[staffKey(pid, +idx), notes]];
  let end = r.start;
  let count = 0;
  if (notes.length)
    mutate((p) => {
      const flow = flowOf(p, r.flowId);
      const fifthsAt = (pos: number) => barAt(barMap(flow), pos).fifths;
      for (const [key, hand] of hands) {
        const t = flow.tracks[key];
        if (!t) continue;
        for (const c of tidy(hand, REC_GRID)) {
          const pos = r.start + c.pos;
          ensureLength(flow, pos + c.dur);
          clearRange(t, pos, pos + c.dur);
          t.events.push({ id: uid('e'), pos, dur: c.dur, pitches: c.midis.map((m) => spellInKey(m, fifthsAt(pos))) });
          end = Math.max(end, pos + c.dur);
          count += c.midis.length;
        }
        sortEvents(t);
      }
    });
  set({ recording: false, playPos: null, caret: { flowId: r.flowId, staffKey: r.staffKey, pos: end }, lastInput: null });
  ensureCaretRoom();
  toast(count ? `Recorded ${count} note${count > 1 ? 's' : ''} — Ctrl Z to discard` : 'Nothing recorded', 4000);
}

// reconnect silently when the browser already trusts this page with MIDI
if (midiSupported()) void midiGranted().then((ok) => ok && cmd.connectMidi(true));

function resize(d: number) {
  const s = get();
  mutate((p) => {
    for (const id of s.sel) {
      const l = locate(p, id);
      if (!l) continue;
      const max = flowLength(barMap(l.flow)) - l.ev.pos;
      l.ev.dur = Math.min(effDur(l.track, vOf(l.ev), l.ev.pos, d), max);
      clearRange(l.track, l.ev.pos + 1, l.ev.pos + l.ev.dur, l.ev.id, vOf(l.ev));
    }
  });
}

/** Keep one empty bar ahead of the caret so input never hits a wall. */
function ensureCaretRoom() {
  const s = get();
  const c = s.caret;
  if (!c) return;
  const flow = flowOf(s.project, c.flowId);
  const bars = barMap(flow);
  if (c.pos >= flowLength(bars)) tweak((p) => void (flowOf(p, c.flowId).bars += 1));
}

function fixRefs() {
  const s = get();
  const p = s.project;
  const patch: Partial<State> = {};
  if (!p.layouts.some((l) => l.id === s.layoutId)) patch.layoutId = p.layouts[0].id;
  if (!p.flows.some((f) => f.id === s.flowId)) patch.flowId = p.flows[0].id;
  const c = s.caret;
  if (c) {
    const f = p.flows.find((x) => x.id === c.flowId);
    if (!f || !f.tracks[c.staffKey]) patch.caret = null;
    else patch.caret = { ...c, pos: Math.min(c.pos, flowLength(barMap(f)) - GRID) };
  }
  patch.spot = null;
  set(patch);
}

export const meterLen = barLen;

// Development: a hot-swapped store would leave the old one alive beside it (old key handlers
// playing an old project). One store only — reload the page when this module changes.
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
