/** Generated from public/samples — sample file names per set (`Fs3` = F♯3). */
export const SAMPLE_SETS: Record<string, string[]> = {
  'bassoon': ['G2', 'A2', 'C3', 'G3', 'A3', 'C4', 'E4', 'G4', 'A4', 'C5'],
  'cello': ['C2', 'Ds2', 'G2', 'As2', 'Cs3', 'E3', 'G3', 'As3', 'Cs4', 'E4', 'G4', 'B4', 'C5'],
  'clarinet': ['D3', 'F3', 'As3', 'D4', 'F4', 'As4', 'D5', 'F5', 'As5', 'D6', 'Fs6'],
  'contrabass': ['Fs1', 'G1', 'As1', 'C2', 'D2', 'E2', 'Fs2', 'Gs2', 'A2', 'Cs3', 'E3', 'Gs3', 'B3'],
  'flute': ['C4', 'E4', 'A4', 'C5', 'E5', 'A5', 'C6', 'E6', 'A6', 'C7'],
  'french-horn': ['A1', 'C2', 'Ds2', 'G2', 'D3', 'F3', 'A3', 'C4', 'D5', 'F5'],
  'guitar-acoustic': ['D2', 'F2', 'Gs2', 'B2', 'D3', 'F3', 'Gs3', 'B3', 'D4', 'F4', 'Gs4', 'B4', 'D5'],
  'harp': ['E1', 'G1', 'B1', 'D2', 'F2', 'A2', 'C3', 'E3', 'G3', 'B3', 'D4', 'F4', 'A4', 'C5', 'E5', 'G5', 'B5', 'D6', 'F6', 'A6', 'D7', 'F7'],
  'organ': ['C1', 'Ds1', 'Fs1', 'A1', 'C2', 'Ds2', 'Fs2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4', 'C5', 'Ds5', 'Fs5', 'A5', 'C6'],
  'piano': ['A0', 'C1', 'Ds1', 'Fs1', 'A1', 'C2', 'Ds2', 'Fs2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4', 'C5', 'Ds5', 'Fs5', 'A5', 'C6', 'Ds6', 'Fs6', 'A6', 'C7', 'Ds7', 'Fs7', 'A7', 'C8'],
  'saxophone': ['Cs3', 'E3', 'G3', 'As3', 'Cs4', 'E4', 'G4', 'As4', 'Cs5', 'E5', 'G5', 'A5'],
  'trombone': ['As1', 'Cs2', 'F2', 'Gs2', 'C3', 'Ds3', 'Gs3', 'C4', 'Ds4', 'F4'],
  'trumpet': ['F3', 'A3', 'C4', 'Ds4', 'F4', 'G4', 'As4', 'D5', 'F5', 'A5', 'C6'],
  'tuba': ['F1', 'As1', 'Ds2', 'F2', 'As2', 'D3', 'F3', 'As3', 'D4'],
  'violin': ['A3', 'C4', 'E4', 'G4', 'A4', 'C5', 'E5', 'G5', 'A5', 'C6', 'E6', 'G6', 'A6', 'C7'],
  'xylophone': ['G4', 'C5', 'G5', 'C6', 'G6', 'C7', 'G7', 'C8'],
};

const SEMI: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export function sampleMidi(name: string): number {
  const m = /^([A-G])(s?)(-?\d)$/.exec(name)!;
  return (+m[3] + 1) * 12 + SEMI[m[1]] + (m[2] ? 1 : 0);
}
