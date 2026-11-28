/** Minimal ZIP reader (stored + deflate), enough for .mxl and .mscz containers. */
export interface ZipEntry {
  name: string;
  read(): Promise<Uint8Array>;
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;

export function zipEntries(buf: ArrayBuffer): ZipEntry[] {
  const view = new DataView(buf);
  let end = buf.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== EOCD) end--;
  if (end < 0) throw new Error('Not a zip archive');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const utf8 = new TextDecoder();
  const out: ZipEntry[] = [];
  for (let i = 0; i < count && view.getUint32(at, true) === CENTRAL; i++) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = utf8.decode(new Uint8Array(buf, at + 46, nameLen));
    out.push({
      name,
      async read() {
        const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        const data = new Uint8Array(buf, start, size);
        if (method === 0) return data;
        if (method !== 8) throw new Error(`Unsupported zip compression in ${name}`);
        const inflate = new DecompressionStream('deflate-raw');
        const writer = inflate.writable.getWriter();
        void writer.write(data as BufferSource).catch(() => {});
        void writer.close().catch(() => {});
        return new Uint8Array(await new Response(inflate.readable).arrayBuffer());
      },
    });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** Decode XML bytes, honouring a UTF-16 byte-order mark. */
export function decodeText(bytes: Uint8Array): string {
  const enc = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(enc).decode(bytes);
}
