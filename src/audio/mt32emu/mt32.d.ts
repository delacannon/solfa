export interface Mt32Module {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  UTF8ToString(ptr: number): string;
  _malloc(n: number): number;
  _free(p: number): void;
  _mt32w_open(ctrl: number, ctrlLen: number, pcm: number, pcmLen: number, sr: number): number;
  _mt32w_msg(msg: number): void;
  _mt32w_sysex(p: number, len: number): void;
  _mt32w_render(out: number, frames: number): void;
  _mt32w_reverse_stereo(on: number): void;
  _mt32w_reset(): void;
  _mt32w_lcd(): number;
}
declare const factory: (opts?: object) => Promise<Mt32Module>;
export default factory;
