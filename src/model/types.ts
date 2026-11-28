/** Ticks per quarter note. 32nd = 12. */
export const TPQ = 96;
export const WHOLE = TPQ * 4;
/** Smallest rhythmic grid supported (32nd). */
export const GRID = 12;

/** step: 0 = C … 6 = B. alter: semitone offset (-2..2). octave: scientific (C4 = middle C). */
export interface Pitch {
  step: number;
  alter: number;
  octave: number;
}

export type Artic = 'staccato' | 'accent' | 'tenuto' | 'marcato' | 'fermata';

export interface NoteEvent {
  id: string;
  pos: number;
  dur: number;
  pitches: Pitch[];
  artics?: Artic[];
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
 * (a triplet eighth is 32); notation scales them back up by actual / normal.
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

export interface Slur {
  id: string;
  from: string;
  to: string;
}

export interface Track {
  events: NoteEvent[];
  dynamics: Dynamic[];
  slurs: Slur[];
  tuplets?: Tuplet[];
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
}

/** `treble8vb`: treble clef sounding an octave lower (tenor voice). */
export type Clef = 'treble' | 'bass' | 'alto' | 'tenor' | 'treble8vb';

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
export type Sound = 'piano' | 'strings' | 'wind' | 'brass' | 'pluck' | 'voice' | 'mallet';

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
}

export interface Player {
  id: string;
  name: string;
  abbr: string;
  instrumentId: string;
  volume: number;
  mute: boolean;
  solo: boolean;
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
  /** show transposing instruments at written pitch (parts) instead of concert pitch */
  transposed?: boolean;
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
  version: 1;
  title: string;
  subtitle: string;
  composer: string;
  players: Player[];
  flows: Flow[];
  layouts: Layout[];
}

export type Mode = 'setup' | 'write' | 'engrave' | 'play' | 'print';

export const staffKey = (playerId: string, staff: number) => `${playerId}:${staff}`;
