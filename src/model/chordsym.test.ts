import { describe, expect, it } from 'vitest';
import { chordKeys, nameChord, qualityTones } from './chordsym';

describe('chord symbol → keys', () => {
  it('reads triads, sevenths and extensions as semitones above the root', () => {
    expect(qualityTones('')).toEqual([0, 4, 7]);
    expect(qualityTones('m')).toEqual([0, 3, 7]);
    expect(qualityTones('maj7')).toEqual([0, 4, 7, 11]);
    expect(qualityTones('m7')).toEqual([0, 3, 7, 10]);
    expect(qualityTones('7')).toEqual([0, 4, 7, 10]);
    expect(qualityTones('ø7')).toEqual([0, 3, 6, 10]);
    expect(qualityTones('m7♭5')).toEqual([0, 3, 6, 10]);
    expect(qualityTones('°7')).toEqual([0, 3, 6, 9]);
    expect(qualityTones('dim')).toEqual([0, 3, 6]);
    expect(qualityTones('+')).toEqual([0, 4, 8]);
    expect(qualityTones('sus4')).toEqual([0, 5, 7]);
    expect(qualityTones('7sus4')).toEqual([0, 5, 7, 10]);
    expect(qualityTones('6')).toEqual([0, 4, 7, 9]);
    expect(qualityTones('m9')).toEqual([0, 2, 3, 7, 10]);
    expect(qualityTones('13')).toEqual([0, 2, 4, 7, 9, 10]);
    expect(qualityTones('maj7(♯11)')).toEqual([0, 4, 6, 7, 11]);
    expect(qualityTones('7♭9')).toEqual([0, 1, 4, 7, 10]);
    expect(qualityTones('mMaj7')).toEqual([0, 3, 7, 11]);
    expect(qualityTones('add9')).toEqual([0, 2, 4, 7]);
  });

  it('places a symbol inside one octave, bass apart', () => {
    expect(chordKeys('Cmaj7')).toEqual({ tones: [0, 4, 7, 11], bass: undefined });
    expect(chordKeys('D7/C')).toEqual({ tones: [2, 6, 9, 0], bass: 0 });
    expect(chordKeys('B♭°7')).toEqual({ tones: [10, 1, 4, 7], bass: undefined });
    expect(chordKeys('{Em}')).toEqual({ tones: [4, 7, 11], bass: undefined });
    expect(chordKeys('/B♭')).toEqual({ tones: [], bass: 10 });
    expect(chordKeys('H7')).toBeNull();
  });

  it('names the chord a set of sounding notes spells', () => {
    expect(nameChord([0, 4, 7], 0, false)).toBe('C');
    expect(nameChord([4, 7, 0], 4, false)).toBe('C/E');
    expect(nameChord([1, 5, 8, 0], 1, true)).toBe('D♭maj7');
    expect(nameChord([9, 0, 4, 7], 9, false)).toBe('Am7');
    expect(nameChord([0, 4, 7, 9], 0, false)).toBe('C6');
    expect(nameChord([0, 1, 2], 0, false)).toBeNull();
    expect(nameChord([0, 7], 0, false)).toBeNull();
  });
});
