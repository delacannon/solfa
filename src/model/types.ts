/**
 * Ticks per quarter note: 2⁵·3²·5·7·11. Every value from the whole note to the 128th, every tuplet
 * built from 3, 5, 7 and 11 and two levels of nesting land on whole ticks, so time stays exact integers.
 */
export const TPQ = 110880;
export const WHOLE = TPQ * 4;
/** Ticks of a note value: `val(4)` = quarter, `val(8)` = eighth … `val(128)`. */
export const val = (n: number) => WHOLE / n;
/** A plain (undotted, untupled) note value: whole, half … 128th. */
export const isPlainValue = (d: number) => d > 0 && Number.isInteger(WHOLE / d) && Number.isInteger(Math.log2(WHOLE / d));
/** Smallest value that can be entered or notated (128th). */
export const GRID = val(128);
/** Ticks per quarter of the first file format (version 1). */
export const TPQ_V1 = 96;

import type { ProjectProps } from './props';

/** step: 0 = C … 6 = B. alter: semitone offset (-2..2). octave: scientific (C4 = middle C). */
export interface Pitch {
  step: number;
  alter: number;
  octave: number;
}

export type Artic = 'staccato' | 'accent' | 'tenuto' | 'marcato' | 'fermata';

/** Per-note ornaments; trem1–3 are single-note tremolo stroke counts. */
export type Ornament = 'mordent' | 'invMordent' | 'turn' | 'invTurn' | 'trem1' | 'trem2' | 'trem3';

export interface NoteEvent {
  id: string;
  pos: number;
  dur: number;
  pitches: Pitch[];
  artics?: Artic[];
  ornament?: Ornament;
  lyric?: string;
  /** voice on the staff, 0–3; absent = first voice */
  voice?: number;
  /** grace notes played just before this note, each one a chord of pitches */
  graces?: Pitch[][];
}

/** Voices a staff can hold. */
export const VOICES = 4;

/**
 * A tuplet region: `actual` notes in the time of `normal`. Events inside keep real ticks
 * (a triplet eighth is ⅓ of a quarter); notation scales them back up by actual / normal.
 * A region inside another region of the same voice is a nested tuplet.
 */
export interface Tuplet {
  id: string;
  pos: number;
  /** real length in ticks */
  span: number;
  voice: number;
  actual: number;
  normal: number;
}

export interface Dynamic {
  id: string;
  pos: number;
  text: string;
}

/** A playing technique: italic instruction above the staff (`pizz.`, `con sord.`, `a 2`). */
export interface Technique {
  id: string;
  pos: number;
  text: string;
}

/** A figured-bass figure under the bass staff: comma-stacked numbers with accidentals (`6,4`, `#6`, `b`). */
export interface Figure {
  id: string;
  pos: number;
  text: string;
}

/** An ossia: an alternative reading drawn on a small staff above the host for some bars. */
export interface Ossia {
  id: string;
  fromBar: number;
  /** exclusive */
  toBar: number;
  events: NoteEvent[];
}

/** A stretch of bars where a section divides; `toBar` exclusive. */
export interface DivRange {
  id: string;
  fromBar: number;
  toBar: number;
}

/** A cue: another player's music shown small on this staff while it rests (visual only). */
export interface Cue {
  id: string;
  pos: number;
  dur: number;
  from: { playerId: string; staff: number };
  label: string;
}

/** Techniques that change the sound until countermanded, and what restores them. */
export const TECH_WORDS = ['pizz.', 'arco', 'con sord.', 'senza sord.', 'sul pont.', 'sul tasto', 'ord.', 'mute', 'open', 'a 2', 'solo', 'tutti'];

/** Lines that run over a stretch of music. */
export type SpanKind = 'slur' | 'hairpin' | 'ottava' | 'pedal' | 'trill' | 'gliss' | 'line';
/** Kinds drawn from one note to another of a voice; the others run between positions. */
export const NOTE_SPANS: ReadonlySet<SpanKind> = new Set(['slur', 'gliss', 'trill']);

/**
 * A line over a stretch of one staff, held by position so editing the notes never orphans it:
 * `from` is where it starts, `to` (exclusive) where it ends. Note-attached kinds (slur, gliss,
 * trill) resolve to the first and last note of `voice` inside the range each time they are drawn.
 */
export interface Spanner {
  id: string;
  kind: SpanKind;
  from: number;
  to: number;
  voice?: number;
  /** hairpin: crescendo (opening) or diminuendo */
  cresc?: boolean;
  /** hairpin: from or to nothing (a small circle at the point) */
  niente?: boolean;
  /** ottava: octaves the music sounds away from where it is written: 1 = 8va, 2 = 15ma, -1 = 8vb, -2 = 15mb */
  octaves?: number;
  /** line: text at its start; dashed or solid */
  text?: string;
  dashed?: boolean;
}

export interface Track {
  events: NoteEvent[];
  dynamics: Dynamic[];
  spanners: Spanner[];
  tuplets?: Tuplet[];
  techniques?: Technique[];
  figures?: Figure[];
  cues?: Cue[];
  /** divisi passages of a section player's staff: voice 0 = div. 1, voice 1 = div. 2 */
  divisi?: DivRange[];
  ossia?: Ossia[];
  /** clef changes at barlines; before the first one the instrument's own clef applies */
  clefs?: ClefChange[];
}

export interface MeterChange {
  bar: number;
  num: number;
  den: number;
}
export interface KeyChange {
  bar: number;
  fifths: number;
}
export interface TempoChange {
  bar: number;
  bpm: number;
  text?: string;
}

/** A chord of the harmonic plan: its function below the system, its name above. */
export interface Harmony {
  id: string;
  pos: number;
  /** roman numeral with its brackets and arrow, `[iiø/vi` */
  roman: string;
  /** chord symbol, `Bø7` (braces when optional) */
  name: string;
}

export interface Repeat {
  bar: number;
  start?: boolean;
  end?: boolean;
}

/** A repeat ending (volta): bars [from, to) played only on that pass through the repeat. */
export interface Ending {
  id: string;
  from: number;
  to: number;
  pass: number;
}

/**
 * Repeat navigation. Markers sit at a bar: `segno` and `coda` at its start, `fine` and `toCoda`
 * at its end. A `dc*` / `ds*` instruction is read at the end of its bar: back to the top (or the
 * segno), then play to the Fine, or to the To-Coda sign and on from the Coda.
 */
export type JumpKind = 'segno' | 'coda' | 'fine' | 'toCoda' | 'dcFine' | 'dcCoda' | 'dsFine' | 'dsCoda';
export interface Jump {
  id: string;
  bar: number;
  kind: JumpKind;
}

/** What each navigation item reads as on the page. */
export const JUMP_TEXT: Record<JumpKind, string> = {
  segno: 'Segno',
  coda: 'Coda',
  fine: 'Fine',
  toCoda: 'To Coda',
  dcFine: 'D.C. al Fine',
  dcCoda: 'D.C. al Coda',
  dsFine: 'D.S. al Fine',
  dsCoda: 'D.S. al Coda',
};

/** A rehearsal mark: a boxed label at the start of a bar. */
export interface Mark {
  id: string;
  bar: number;
  label: string;
}

export interface Flow {
  id: string;
  title: string;
  bars: number;
  meters: MeterChange[];
  keys: KeyChange[];
  tempos: TempoChange[];
  /** keyed by staff key: `${playerId}:${staffIndex}` */
  tracks: Record<string, Track>;
  /** bar indices that start a new system */
  breaks: number[];
  harmony?: Harmony[];
  /** pickup (anacrusis): length in ticks of a short first bar; it is not counted in bar numbers */
  pickup?: number;
  /** repeat barlines: `start` at the left of a bar, `end` at its right */
  repeats?: Repeat[];
  /** 1st / 2nd endings over bars of a repeated span */
  endings?: Ending[];
  /** rehearsal marks */
  marks?: Mark[];
  /** segno / coda markers and D.C. / D.S. instructions */
  jumps?: Jump[];
}

/** `treble8vb`: treble clef sounding an octave lower (tenor voice). */
export type Clef = 'treble' | 'bass' | 'alto' | 'tenor' | 'treble8vb' | 'perc';

/** Sounding pitch relative to written pitch: B♭ clarinet is { chromatic: -2, diatonic: -1 }. */
export interface Interval {
  chromatic: number;
  diatonic: number;
}

export interface ClefChange {
  /** bar the new clef starts in */
  bar: number;
  clef: Clef;
}
export type Sound = 'piano' | 'strings' | 'wind' | 'brass' | 'pluck' | 'voice' | 'mallet' | 'drum';

export interface Instrument {
  id: string;
  name: string;
  abbr: string;
  family: string;
  staves: Clef[];
  /** synth patch: fallback, and decides percussive vs sustained envelopes */
  sound: Sound;
  /** sample set folder in public/samples, when recorded samples exist */
  samples?: string;
  /** transposing instrument: how far it sounds from what is written */
  transpose?: Interval;
  /** clef of the first staff when shown transposed, if it differs (bass clarinet reads treble) */
  transposedClef?: Clef;
  /** unpitched percussion: the General MIDI key it sounds as; written on the middle line */
  perc?: number;
  /** percussion kit: several unpitched instruments on one 5-line staff */
  kit?: KitItem[];
}

/** One instrument of a percussion kit: its staff position (0 = bottom line … 8 = top line) and head. */
export interface KitItem {
  name: string;
  /** General MIDI drum key */
  perc: number;
  line: number;
  head?: 'x' | 'normal';
}

export interface Player {
  id: string;
  name: string;
  abbr: string;
  instrumentId: string;
  volume: number;
  mute: boolean;
  solo: boolean;
  /** a section (Violins 1, choir sopranos) rather than one person; sections can divide (divisi) */
  section?: boolean;
}

export type PageSize = 'A4' | 'A3' | 'Letter' | 'B4';

export interface LayoutOptions {
  page: PageSize;
  landscape: boolean;
  /** staff height in mm */
  staffSize: number;
  /** page margins in mm */
  margin: number;
  /** gap between staves, in staff spaces */
  staffGap: number;
  /** gap between systems, in staff spaces */
  systemGap: number;
  /** note spacing factor, 1 = default */
  spacing: number;
  /** 0 = automatic */
  barsPerSystem: number;
  barNumbers: boolean;
  /** one octave of piano keys under the staff: chord symbols with right-hand fingers, other bars with the keys their notes use */
  keyboards?: boolean;
  /** show transposing instruments at written pitch (parts) instead of concert pitch */
  transposed?: boolean;
  /** running header on pages after the first; tokens: {title} {subtitle} {composer} {layout} {page} */
  header?: string;
  /** footer on every page, same tokens */
  footer?: string;
  /** free text frames, positioned as fractions of the page */
  frames?: TextFrame[];
  /** players of the same single-staff instrument share one staff in this layout */
  condensed?: boolean;
  /** engrave section players' divisi passages as separate div. 1 / div. 2 staves */
  divisi?: boolean;
}

/** A text frame pinned to a page of one layout. */
export interface TextFrame {
  id: string;
  /** 1-based page; 0 = every page */
  page: number;
  /** position as fractions of the page size */
  x: number;
  y: number;
  text: string;
  size: 'title' | 'text' | 'small';
  align?: 'start' | 'middle' | 'end';
}

export interface Layout {
  id: string;
  name: string;
  kind: 'score' | 'part' | 'custom';
  playerIds: string[];
  opts: LayoutOptions;
}

export interface Project {
  format: 'solfa';
  version: 3;
  title: string;
  subtitle: string;
  composer: string;
  players: Player[];
  flows: Flow[];
  layouts: Layout[];
  /** per-item overrides (stem direction, offsets …), global and per layout */
  props?: ProjectProps;
}

export type Mode = 'setup' | 'write' | 'engrave' | 'play' | 'print';

export const staffKey = (playerId: string, staff: number) => `${playerId}:${staff}`;
