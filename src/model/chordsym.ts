/** Chord symbols typed as text (`Dm7`, `F#ø`, `Bbmaj7/D`): parsing, display, MusicXML mapping. */

const STEPS = 'CDEFGAB';
const ACC: Record<string, number> = { '#': 1, '♯': 1, b: -1, '♭': -1, x: 2, '𝄪': 2, bb: -2, '𝄫': -2 };
const pretty = (alter: number) => ['𝄫', '♭', '', '♯', '𝄪'][alter + 2] ?? '';

export interface ChordSym {
  step: number;
  alter: number;
  /** quality text as shown after the root (`m7`, `maj7`, `ø`, `7sus4`, …) */
  quality: string;
  bassStep?: number;
  bassAlter?: number;
  /** normalised display name */
  name: string;
}

const QUALITY = /^(?:maj|min|dim|aug|sus|add|[mM]|[ø°º+Δ\-])?[a-z0-9ø°º+Δ#♯♭b()/ ]*$/;

/** A chord name as typed. Quality is kept nearly verbatim; accidentals are prettified. */
export function parseChordName(text: string): ChordSym | null {
  // bass-only continuation, `/Bb` — the harmony stays, only the bass moves
  const slash = /^\/([A-Ga-g])(bb|𝄫|[#♯b♭x𝄪])?$/.exec(text.trim());
  if (slash) {
    const bassStep = STEPS.indexOf(slash[1].toUpperCase());
    const bassAlter = slash[2] ? (ACC[slash[2]] ?? 0) : 0;
    return { step: bassStep, alter: bassAlter, quality: '', bassStep, bassAlter, name: `/${STEPS[bassStep]}${pretty(bassAlter)}` };
  }
  const m = /^([A-Ga-g])(bb|𝄫|[#♯b♭x𝄪])?([^/]*)(?:\/([A-Ga-g])(bb|𝄫|[#♯b♭x𝄪])?)?$/.exec(text.trim());
  if (!m) return null;
  const quality = (m[3] ?? '').trim().replace(/º/g, '°').replace(/∅/g, 'ø');
  if (quality && !QUALITY.test(quality)) return null;
  const step = STEPS.indexOf(m[1].toUpperCase());
  const alter = m[2] ? (ACC[m[2]] ?? 0) : 0;
  const bassStep = m[4] ? STEPS.indexOf(m[4].toUpperCase()) : undefined;
  const bassAlter = m[5] ? (ACC[m[5]] ?? 0) : m[4] ? 0 : undefined;
  const name = `${STEPS[step]}${pretty(alter)}${quality}${bassStep !== undefined ? `/${STEPS[bassStep]}${pretty(bassAlter ?? 0)}` : ''}`;
  return { step, alter, quality, bassStep, bassAlter, name };
}

/** quality text ↔ MusicXML harmony kind (nearest; others export as `major` with the text shown). */
const KINDS: [string, string][] = [
  ['maj13', 'major-13th'],
  ['maj11', 'major-11th'],
  ['maj9', 'major-ninth'],
  ['maj7', 'major-seventh'],
  ['Δ', 'major-seventh'],
  ['m13', 'minor-13th'],
  ['m11', 'minor-11th'],
  ['m9', 'minor-ninth'],
  ['m7b5', 'half-diminished'],
  ['m7♭5', 'half-diminished'],
  ['ø7', 'half-diminished'],
  ['ø', 'half-diminished'],
  ['m7', 'minor-seventh'],
  ['m6', 'minor-sixth'],
  ['m', 'minor'],
  ['min', 'minor'],
  ['°7', 'diminished-seventh'],
  ['dim7', 'diminished-seventh'],
  ['°', 'diminished'],
  ['dim', 'diminished'],
  ['aug', 'augmented'],
  ['+', 'augmented'],
  ['13', 'dominant-13th'],
  ['11', 'dominant-11th'],
  ['9', 'dominant-ninth'],
  ['7sus4', 'suspended-fourth'],
  ['sus4', 'suspended-fourth'],
  ['sus2', 'suspended-second'],
  ['sus', 'suspended-fourth'],
  ['7', 'dominant'],
  ['add6', 'major-sixth'],
  ['6', 'major-sixth'],
  ['', 'major'],
];

export const kindOf = (quality: string): string => KINDS.find(([q]) => q === quality)?.[1] ?? 'major';

export function qualityOf(kind: string, kindText?: string): string {
  if (kindText !== undefined) return kindText;
  const hit = KINDS.find(([, k]) => k === kind);
  return hit ? hit[0] : '';
}

const SEMIS = [0, 2, 4, 5, 7, 9, 11];
const pc = (n: number) => ((n % 12) + 12) % 12;

/** Semitones above the root of every note a quality names, ascending within one octave (root first). */
export function qualityTones(quality: string): number[] {
  let q = quality.replace(/♭/g, 'b').replace(/♯/g, '#').replace(/[\s()]/g, '');
  const take = (re: RegExp) => {
    const m = re.exec(q);
    if (m) q = q.slice(0, m.index) + q.slice(m.index + m[0].length);
    return m;
  };
  let third: number | undefined = 4;
  let fifth = 7;
  let seventh: number | undefined;
  const extra: number[] = [];
  let major = !!take(/^(maj|Maj|M(?!in)|Δ)/);
  const delta = major && quality.startsWith('Δ');
  if (!major) {
    if (take(/^(ø7?|m7b5)/)) [third, fifth, seventh] = [3, 6, 10];
    else if (take(/^(dim|°)/)) {
      [third, fifth] = [3, 6];
      if (take(/^7/)) seventh = 9;
    } else if (take(/^(aug|\+)/)) fifth = 8;
    else if (take(/^(min|m|-)/)) {
      third = 3;
      major = !!take(/^(maj|Maj|M|Δ)/);
    }
  }
  const n = take(/^(13|11|9|7|69|6)/)?.[1];
  if (n === '6' || n === '69') extra.push(9);
  if (n === '69') extra.push(2);
  if (n === '7' || n === '9' || n === '11' || n === '13') seventh = major ? 11 : 10;
  else if (delta) seventh = 11;
  if (n === '9' || n === '11' || n === '13') extra.push(2);
  if (n === '11') extra.push(5);
  if (n === '13') extra.push(9);
  const sus = take(/sus(2|4)?/);
  if (sus) third = sus[1] === '2' ? 2 : 5;
  for (let add = take(/add(2|4|6|9|11|13)/); add; add = take(/add(2|4|6|9|11|13)/)) extra.push({ 2: 2, 4: 5, 6: 9, 9: 2, 11: 5, 13: 9 }[add[1]]!);
  for (let alt = take(/([b#])(5|9|11|13)/); alt; alt = take(/([b#])(5|9|11|13)/)) {
    const d = alt[1] === 'b' ? -1 : 1;
    if (alt[2] === '5') fifth = 7 + d;
    else {
      const base = { 9: 2, 11: 5, 13: 9 }[alt[2]]!;
      const at = extra.indexOf(base);
      if (at >= 0) extra.splice(at, 1);
      extra.push(base + d);
    }
  }
  const all = [0, ...(third === undefined ? [] : [third]), fifth, ...(seventh === undefined ? [] : [seventh]), ...extra].map(pc);
  return [...new Set(all)].sort((a, b) => a - b);
}

/** The keys of a chord symbol inside one octave: pitch classes from the root up, and the bass when it is named. */
export function chordKeys(text: string): { tones: number[]; bass?: number } | null {
  const sym = parseChordName(text.replace(/[{}]/g, ''));
  if (!sym) return null;
  const bass = sym.bassStep === undefined ? undefined : pc(SEMIS[sym.bassStep] + (sym.bassAlter ?? 0));
  if (sym.name.startsWith('/')) return { tones: [], bass };
  const root = SEMIS[sym.step] + sym.alter;
  return { tones: qualityTones(sym.quality).map((t) => pc(root + t)), bass };
}

/** Right-hand fingers for a close-position chord of 1–5 notes, from the root up. */
export const CHORD_FINGERS: Record<number, number[]> = { 1: [1], 2: [1, 5], 3: [1, 3, 5], 4: [1, 2, 3, 5], 5: [1, 2, 3, 4, 5] };

const SHAPES: [string, number[]][] = [
  ['', [0, 4, 7]], ['m', [0, 3, 7]], ['°', [0, 3, 6]], ['+', [0, 4, 8]], ['sus4', [0, 5, 7]], ['sus2', [0, 2, 7]],
  ['7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]], ['m7', [0, 3, 7, 10]], ['ø7', [0, 3, 6, 10]], ['°7', [0, 3, 6, 9]], ['mMaj7', [0, 3, 7, 11]],
  ['6', [0, 4, 7, 9]], ['m6', [0, 3, 7, 9]], ['7sus4', [0, 5, 7, 10]], ['add9', [0, 2, 4, 7]], ['m(add9)', [0, 2, 3, 7]],
  ['7', [0, 4, 10]], ['maj7', [0, 4, 11]], ['m7', [0, 3, 10]],
  ['9', [0, 2, 4, 7, 10]], ['maj9', [0, 2, 4, 7, 11]], ['m9', [0, 2, 3, 7, 10]], ['6/9', [0, 2, 4, 7, 9]],
];
const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLAT_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

/**
 * The chord a set of sounding pitch classes spells, or null when they are not one. The lowest note is
 * tried as root first (C6 over C, not Am7/C); otherwise the chord is named over its bass (`C/E`).
 */
export function nameChord(pcs: number[], bass: number, flats: boolean): string | null {
  const set = [...new Set(pcs.map(pc))];
  if (set.length < 3) return null;
  const names = flats ? FLAT_NAMES : SHARP_NAMES;
  for (const root of [pc(bass), ...set.filter((p) => p !== pc(bass))]) {
    const rel = set.map((p) => pc(p - root)).sort((a, b) => a - b);
    const hit = SHAPES.find(([, shape]) => shape.length === rel.length && shape.every((v, i) => v === rel[i]));
    if (hit) return `${names[root]}${hit[0]}${root === pc(bass) ? '' : `/${names[pc(bass)]}`}`;
  }
  return null;
}
