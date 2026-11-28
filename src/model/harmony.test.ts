import { describe, expect, it } from 'vitest';
import { itemLabel, noteName, parseChord, parseProgression, voice } from './harmony';

const C = { fifths: 0, minor: false };
const chord = (t: string, key = C, sevenths = false) => {
  const c = parseChord(t, key, sevenths);
  return c ? `${c.name}: ${c.pitches.map(noteName).join(' ')}` : null;
};

describe('roman numeral chords', () => {
  it('reads diatonic chords in C major', () => {
    expect(chord('I')).toBe('C: C E G');
    expect(chord('ii')).toBe('Dm: D F A');
    expect(chord('iii')).toBe('Em: E G B');
    expect(chord('IV')).toBe('F: F A C');
    expect(chord('V7')).toBe('G7: G B D F');
    expect(chord('vi')).toBe('Am: A C E');
    expect(chord('vii°')).toBe('B°: B D F');
  });

  it('reads secondary functions in the key of their target', () => {
    expect(chord('iiø/vi')).toBe('Bø7: B D F A');
    expect(chord('V/vi')).toBe('E: E G♯ B');
    expect(chord('v/vi')).toBe('Em: E G B');
    expect(chord('ii/IV')).toBe('Gm: G B♭ D');
    expect(chord('V/IV')).toBe('C: C E G');
    expect(chord('V7/V')).toBe('D7: D F♯ A C');
    expect(chord('ii/V/vi')).toBe('F♯m: F♯ A C♯');
  });

  it('follows the key and its mode', () => {
    expect(chord('ii', { fifths: -3, minor: false })).toBe('Fm: F A♭ C');
    expect(chord('V/vi', { fifths: 2, minor: false })).toBe('F♯: F♯ A♯ C♯');
    expect(chord('i', { fifths: 0, minor: true })).toBe('Am: A C E');
    expect(chord('III', { fifths: 0, minor: true })).toBe('C: C E G');
    expect(chord('bVII')).toBe('B♭: B♭ D F');
    expect(chord('bII', { fifths: 0, minor: true })).toBe('B♭: B♭ D F');
  });

  it('adds sevenths on request', () => {
    expect(chord('I', C, true)).toBe('Cmaj7: C E G B');
    expect(chord('ii', C, true)).toBe('Dm7: D F A C');
    expect(chord('V', C, true)).toBe('G7: G B D F');
    expect(chord('V/vi', C, true)).toBe('E7: E G♯ B D');
  });

  it('rejects what it cannot read', () => {
    expect(chord('H')).toBeNull();
    expect(chord('ii13x')).toBeNull();
  });
});

describe('progressions', () => {
  it('keeps brackets, optional chords and arrows', () => {
    const rows = parseProgression('I | [iiø/vi V/vi] → vi | [{ii/IV} V/IV] -> IV iii | [ii V] →', C);
    expect(rows.map((r) => r.map((x) => (x.kind === 'chord' ? x.chord.name : x.kind === 'arrow' ? '→' : `?${x.text}`)).join(' '))).toEqual([
      'C',
      'Bø7 E → Am',
      'Gm C → F Em',
      'Dm G →',
    ]);
    expect(rows[1].map((_, i) => itemLabel(rows[1], i))).toEqual(['[iiø/vi', 'V/vi] →', '', 'vi']);
    const opt = rows[2][0];
    expect(opt.kind === 'chord' && [opt.chord.optional, opt.open, opt.close]).toEqual([true, '[{', '}']);
    expect(rows[2].filter((x) => x.kind === 'chord' && x.chord.optional).length).toBe(1);
  });

  it('flags unknown words without losing the rest', () => {
    const [row] = parseProgression('I foo V', C);
    expect(row.map((x) => x.kind)).toEqual(['chord', 'error', 'chord']);
  });
});

describe('library progressions', () => {
  const names = (src: string, fifths = 0) => parseProgression(src, { fifths, minor: false }).map((r) => r.map((x) => (x.kind === 'chord' ? x.chord.name : '?')).join(' '));
  it('spells the royal road, seal and walk progressions', () => {
    expect(names('IV V iii vi')).toEqual(['F G Em Am']);
    expect(names('IV V vi')).toEqual(['F G Am']);
    expect(names('I | [ii/vi {V/vi}] | vi | [{ii/IV} V/IV] | IV | I | ii {V/V} | Vsus4 V')).toEqual(['C', 'B° E', 'Am', 'Gm C', 'F', 'C', 'Dm D', 'Gsus4 G']);
    expect(names('ii', 0).length && parseProgression('ii', { fifths: 0, minor: true })[0].map((x) => (x.kind === 'chord' ? x.chord.name : ''))).toEqual(['B°']);
    expect(names('I ii iii IV | V vi vii° I')).toEqual(['C Dm Em F', 'G Am B° C']);
    expect(names('IVmaj7 V7 iii7 vi', 3)).toEqual(['Dmaj7 E7 C♯m7 F♯m']);
    expect(names('bVI bVII I', -3)).toEqual(['C♭ D♭ E♭']);
  });
});

describe('inversions and voicing', () => {
  const low = (t: string, sevenths = false) => {
    const c = parseChord(t, C, sevenths)!;
    return `${c.roman} ${c.name} ${voice(c, 48).hand.map((p) => noteName(p) + p.octave).join(' ')}`;
  };
  it('reads figured bass', () => {
    expect(low('I6')).toBe('I6 C/E E3 G3 C4');
    expect(low('I64')).toBe('I64 C/G G3 C4 E4');
    expect(low('V65')).toBe('V65 G7/B B3 D4 F4 G4');
    expect(low('V43')).toBe('V43 G7/D D3 F3 G3 B3');
    expect(low('V42')).toBe('V42 G7/F F3 G3 B3 D4');
    expect(low('vii°6')).toBe('vii°6 B°/D D3 F3 B3');
    expect(low('V6/vi')).toBe('V6/vi E/G♯ G♯3 B3 E4');
  });
  it('reads the tone in the bass', () => {
    expect(low('I^3')).toBe('I6 C/E E3 G3 C4');
    expect(low('Imaj7^5')).toBe('Imaj7^5 Cmaj7/G G3 B3 C4 E4');
    expect(parseChord('I^7', C)).toBeNull();
  });
  it('keeps the added sixth as add6', () => {
    expect(chord('Iadd6')).toBe('C6: C E G A');
  });
  it('applies a voicing to chords without a typed inversion', () => {
    const names = (v: 'root' | 'first' | 'second' | 'smooth', src = 'I IV V64 I') =>
      parseProgression(src, C, false, v)
        .flat()
        .map((x) => (x.kind === 'chord' ? x.chord.name : ''))
        .join(' ');
    expect(names('root')).toBe('C F G/D C');
    expect(names('first')).toBe('C/E F/A G/D C/E');
    expect(names('second')).toBe('C/G F/C G/D C/G');
    // smooth: C stays, F and G turn so the hand barely moves
    expect(names('smooth', 'I IV V I')).toBe('C F/C G/B C');
  });
});
