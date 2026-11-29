import { describe, expect, it } from 'vitest';
import { accompany } from './accompany';
import { lullabyStudyProject } from './factory';
import { parseChord, voice, noteName } from './harmony';
import { TPQ, TPQ_V1 } from './types';

const K = TPQ / TPQ_V1;

const hand = (t: string) => voice(parseChord(t, { fifths: 0, minor: false })!, 43).hand;
const show = (t: string, dur: number, p: 'block' | 'broken' | 'arp') =>
  accompany(hand(t), 0, dur * K, p)
    .map((n) => `${n.pitches.map((x) => noteName(x) + x.octave).join('+')}:${n.dur / K}`)
    .join(' ');

describe('accompany', () => {
  it('breaks a chord: root, fifth, tenth held', () => {
    expect(show('I', 288, 'broken')).toBe('C3:48 G3:48 E4:192');
  });
  it('runs eighths up and back', () => {
    expect(show('IV', 288, 'arp')).toBe('F3:48 C4:48 F4:48 A4:48 F4:48 C4:48');
    expect(show('ii7', 288, 'arp')).toBe('D3:48 A3:48 C4:48 F4:48 C4:48 A3:48');
    expect(show('I', 144, 'arp')).toBe('C3:48 G3:48 C4:48');
  });
  it('keeps short chords as blocks', () => {
    expect(show('I', 48, 'arp')).toBe('C3+E3+G3:48');
  });
});

describe('lullaby chord study', () => {
  it('has the changes, a filled left hand and an empty right hand', () => {
    const p = lullabyStudyProject();
    const flow = p.flows[0];
    expect(flow.harmony!.map((h) => h.name).join(' ')).toBe(
      'Cmaj7 D7/C Cmaj7 D7/C Bm7 B♭°7 Am7 D Am7 D Fmaj7 Em7 Dm7 Cmaj7 Fmaj7 Em7 E♭7 Dm7 G',
    );
    const [rh, lh] = Object.values(flow.tracks);
    expect(rh.events.length).toBe(0);
    const end = Math.max(...lh.events.map((e) => e.pos + e.dur));
    expect(end).toBe(18 * 288 * K);
  });
});
