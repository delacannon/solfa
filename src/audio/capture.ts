/** Video of this tab with the app's own sound, as one WebM file. */
export interface Capture {
  /** Stop and get the file. */
  finish(): Promise<Blob>;
  /** Called when the browser's own "stop sharing" ends it. */
  onEnded: (() => void) | null;
}

interface CropTrack extends MediaStreamTrack {
  cropTo?(target: unknown): Promise<void>;
}

export const captureSupported = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;

/** Ask to record this tab (the browser shows its prompt); `crop` limits the picture to one element where supported. */
export async function startCapture(sound: MediaStream, crop?: Element | null): Promise<Capture> {
  const screen = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 30 },
    audio: false,
    // Chromium: offer this tab first
    ...({ preferCurrentTab: true, selfBrowserSurface: 'include' } as object),
  });
  const video = screen.getVideoTracks()[0] as CropTrack;
  const CropTarget = (window as unknown as { CropTarget?: { fromElement(el: Element): Promise<unknown> } }).CropTarget;
  if (crop && CropTarget && video.cropTo && video.getSettings().displaySurface === 'browser') {
    try {
      await video.cropTo(await CropTarget.fromElement(crop));
    } catch {
      /* another tab or a window was picked: record it whole */
    }
  }
  const stream = new MediaStream([video, ...sound.getAudioTracks()]);
  const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 192_000 });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise<Blob>((ok) => (rec.onstop = () => ok(new Blob(parts, { type: 'video/webm' }))));
  rec.start(500);
  const capture: Capture = {
    onEnded: null,
    finish() {
      if (rec.state !== 'inactive') rec.stop();
      screen.getTracks().forEach((t) => t.stop());
      return done;
    },
  };
  video.addEventListener('ended', () => capture.onEnded?.());
  return capture;
}
