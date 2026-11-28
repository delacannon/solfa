/** Web MIDI input: every connected keyboard feeds one note callback. */
export type NoteHandler = (on: boolean, midi: number, velocity: number, timeMs: number) => void;

let access: MIDIAccess | null = null;
let handler: NoteHandler = () => {};
let onDevices: (names: string[]) => void = () => {};

export const midiSupported = () => typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;

function names(): string[] {
  return access ? [...access.inputs.values()].filter((i) => i.state !== 'disconnected').map((i) => i.name ?? 'MIDI keyboard') : [];
}

function bind() {
  if (!access) return;
  for (const input of access.inputs.values())
    input.onmidimessage = (e) => {
      const d = e.data;
      if (!d || d.length < 3) return;
      const kind = d[0] & 0xf0;
      if (kind === 0x90 && d[2] > 0) handler(true, d[1], d[2], e.timeStamp || performance.now());
      else if (kind === 0x80 || kind === 0x90) handler(false, d[1], 0, e.timeStamp || performance.now());
    };
  onDevices(names());
}

/** Ask for MIDI access (the browser may prompt) and start listening. Resolves with the device names. */
export async function connectMidi(onNote: NoteHandler, devices: (names: string[]) => void): Promise<string[]> {
  if (!midiSupported()) throw new Error('This browser has no MIDI support — use Chrome, Edge or Firefox');
  handler = onNote;
  onDevices = devices;
  access ??= await navigator.requestMIDIAccess();
  access.onstatechange = bind;
  bind();
  return names();
}

/** True when the user already granted MIDI access, so connecting will not prompt. */
export async function midiGranted(): Promise<boolean> {
  try {
    return (await navigator.permissions.query({ name: 'midi' as PermissionName })).state === 'granted';
  } catch {
    return false;
  }
}
