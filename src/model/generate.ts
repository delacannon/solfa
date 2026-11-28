/**
 * Chord-progression generator.
 *
 * Recipe: N chords (8 or more) that walk through the key by function, at least one cadence
 * (always the close; a second one at the half-way point in longer progressions) and one or two
 * secondary dominants, each written `[V/x] → x` in front of the chord it tonicises.
 */

export interface GenOptions {
  /** number of chords, 8 or more */
  chords: number;
  /** how many secondary dominants */
  secondary: 1 | 2;
  minor: boolean;
  /** random source in [0, 1) — injectable for tests */
  rand?: () => number;
}

export interface Generated {
  /** progression in the helper's notation, four chords to a row */
  text: string;
  /** name of the closing cadence */
  cadence: string;
  /** the secondary dominants used: `V/vi` … */
  secondary: string[];
}

interface Cadence {
  name: string;
  /** chords inside the bracket */
  lead: string[];
  /** where it lands; empty = left open, resolving back to the start */
  goal: string;
}

interface Mode {
  tonic: string;
  /** where each chord likes to go next (repeats weigh more) */
  next: Record<string, string[]>;
  /** chords a secondary dominant may aim at */
  targets: string[];
  cadences: Cadence[];
}

const MAJOR: Mode = {
  tonic: 'I',
  next: {
    I: ['IV', 'V', 'vi', 'ii', 'iii', 'IV', 'vi'],
    ii: ['V', 'V', 'iii', 'vii°'],
    iii: ['vi', 'vi', 'IV', 'ii'],
    IV: ['V', 'I', 'ii', 'iii', 'V'],
    V: ['vi', 'I', 'iii', 'IV'],
    vi: ['ii', 'IV', 'iii', 'V', 'ii'],
    'vii°': ['iii', 'I'],
  },
  targets: ['ii', 'iii', 'IV', 'V', 'vi'],
  cadences: [
    { name: 'authentic (ii – V – I)', lead: ['ii', 'V'], goal: 'I' },
    { name: 'authentic (IV – V – I)', lead: ['IV', 'V'], goal: 'I' },
    { name: 'half — turns back to the start', lead: ['ii', 'V'], goal: '' },
    { name: 'plagal (IV – I)', lead: ['IV'], goal: 'I' },
    { name: 'deceptive (V – vi)', lead: ['V'], goal: 'vi' },
  ],
};

const MINOR: Mode = {
  tonic: 'i',
  next: {
    i: ['iv', 'VI', 'VII', 'III', 'v', 'iv', 'VI'],
    'ii°': ['V', 'V', 'v'],
    III: ['VI', 'iv', 'VII', 'VI'],
    iv: ['V', 'i', 'VII', 'ii°', 'v'],
    v: ['VI', 'i', 'iv'],
    V: ['i', 'VI'],
    VI: ['iv', 'ii°', 'III', 'VII', 'iv'],
    VII: ['III', 'i', 'VI', 'III'],
  },
  targets: ['iv', 'v', 'V', 'VII'],
  cadences: [
    { name: 'authentic (ii° – V – i)', lead: ['ii°', 'V'], goal: 'i' },
    { name: 'authentic (iv – V – i)', lead: ['iv', 'V'], goal: 'i' },
    { name: 'half — turns back to the start', lead: ['iv', 'V'], goal: '' },
    { name: 'plagal (iv – i)', lead: ['iv'], goal: 'i' },
    { name: 'deceptive (V – VI)', lead: ['V'], goal: 'VI' },
  ],
};

interface Slot {
  chord: string;
  /** opens / closes a cadence bracket */
  open?: boolean;
  close?: boolean;
  /** an arrow follows */
  arrow?: boolean;
  /** part of a cadence: not to be replaced */
  fixed?: boolean;
}

export const MIN_CHORDS = 8;

export function generateProgression(opts: GenOptions): Generated {
  const rand = opts.rand ?? Math.random;
  const pick = <T>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
  const mode = opts.minor ? MINOR : MAJOR;
  const total = Math.max(MIN_CHORDS, Math.round(opts.chords));

  for (let attempt = 0; attempt < 200; attempt++) {
    const cad = pick(mode.cadences);
    const tail: Slot[] = [
      ...cad.lead.map((chord, i): Slot => ({ chord, fixed: true, open: i === 0, close: i === cad.lead.length - 1, arrow: i === cad.lead.length - 1 })),
      ...(cad.goal ? [{ chord: cad.goal, fixed: true }] : []),
    ];
    // the walk: start on the tonic, follow the function table, never repeat a chord back to back
    const body: Slot[] = [{ chord: mode.tonic, fixed: true }];
    while (body.length < total - tail.length) {
      const from = body[body.length - 1].chord;
      const options = (mode.next[from] ?? [mode.tonic]).filter((c) => c !== from);
      body.push({ chord: pick(options) });
    }
    if (body[body.length - 1].chord === tail[0].chord) continue;
    const slots = [...body, ...tail];

    // long progressions breathe at the half-way point: a half cadence there
    const mid = Math.floor(total / 2);
    if (total >= 12 && !slots[mid - 1].fixed && !slots[mid].fixed) {
      const dominant = 'V';
      if (slots[mid - 2]?.chord !== dominant && slots[mid].chord !== dominant) {
        slots[mid - 1] = { chord: dominant, fixed: true, open: true, close: true, arrow: true };
      }
    }

    // secondary dominants: replace the chord in front of a target with the target's own V
    const spots: number[] = [];
    for (let i = 1; i < slots.length - 1; i++) if (!slots[i].fixed && mode.targets.includes(slots[i + 1].chord)) spots.push(i);
    const chosen: number[] = [];
    while (chosen.length < opts.secondary && spots.length) {
      const at = spots.splice(Math.floor(rand() * spots.length), 1)[0];
      // keep them apart, and aim each at a different chord
      if (chosen.some((c) => Math.abs(c - at) < 2 || slots[c + 1].chord === slots[at + 1].chord)) continue;
      chosen.push(at);
    }
    if (chosen.length < opts.secondary) continue;
    const secondary: string[] = [];
    for (const at of chosen.sort((a, b) => a - b)) {
      const name = `V/${slots[at + 1].chord}`;
      secondary.push(name);
      slots[at] = { chord: name, open: true, close: true, arrow: true };
    }

    const words = slots.map((s) => `${s.open ? '[' : ''}${s.chord}${s.close ? ']' : ''}${s.arrow ? ' →' : ''}`);
    const rows: string[] = [];
    for (let i = 0; i < words.length; i += 4) rows.push(words.slice(i, i + 4).join(' '));
    return { text: rows.join(' | '), cadence: cad.name, secondary };
  }
  // the table always allows a solution; this is only a safety net
  return opts.minor
    ? { text: 'i VI [V/iv] → iv | VII III [iv V] → i', cadence: MINOR.cadences[1].name, secondary: ['V/iv'] }
    : { text: 'I vi [V/ii] → ii | V iii [IV V] → I', cadence: MAJOR.cadences[1].name, secondary: ['V/ii'] };
}
