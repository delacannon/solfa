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
