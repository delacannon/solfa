import { migrateProject } from '../../model/migrate';
import { isProject } from '../files';
import { decodeText, zipEntries, type ZipEntry } from '../zip';
import { buildProject, type Imported } from './build';
import { parseMscx } from './mscx';
import { parseMusicXml } from './musicxml';
import { parseMidi } from './smf';

export const IMPORT_ACCEPT = '.solfa,.json,.musicxml,.xml,.mxl,.mscz,.mscx,.mid,.midi';

const depth = (e: ZipEntry) => e.name.split('/').length;

/** The score inside a compressed container (.mxl / .mscz). */
async function rootFile(buf: ArrayBuffer): Promise<string> {
  const entries = zipEntries(buf);
  const score = (e: ZipEntry) => /\.(mscx|musicxml|xml)$/i.test(e.name) && !e.name.startsWith('META-INF/');
  const container = entries.find((e) => e.name === 'META-INF/container.xml');
  // the container may list style sheets and settings before the score itself
  const listed = container ? [...decodeText(await container.read()).matchAll(/full-path="([^"]+)"/g)].map((m) => m[1]) : [];
  const pick =
    listed.map((path) => entries.find((e) => e.name === path)).find((e) => e && score(e)) ??
    entries.filter(score).sort((a, b) => depth(a) - depth(b))[0];
  if (!pick) throw new Error('No score found inside that archive');
  return decodeText(await pick.read());
}

/** Any supported file → project. Solfa projects load as they are; other formats are converted. */
export async function importBytes(name: string, buf: ArrayBuffer): Promise<Imported> {
  const bytes = new Uint8Array(buf);
  if (bytes[0] === 0x4d && bytes[1] === 0x54 && bytes[2] === 0x68 && bytes[3] === 0x64) {
    const midi = buildProject(parseMidi(buf));
    midi.project.title = name.replace(/\.[^.]+$/, '') || 'Imported score';
    return midi;
  }
  const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const text = zipped ? await rootFile(buf) : decodeText(bytes);
  const head = text.slice(0, 4000);
  let out: Imported;
  if (/^\s*\{/.test(head)) {
    const data: unknown = JSON.parse(text);
    if (!isProject(data)) throw new Error('Not a Solfa project');
    return { project: migrateProject(data), notes: [] };
  } else if (/<museScore[\s>]/.test(head)) out = buildProject(parseMscx(text));
  else if (/<score-(partwise|timewise)[\s>]/.test(head)) out = buildProject(parseMusicXml(text));
  else throw new Error('Unsupported file — open .solfa, MusicXML (.musicxml .xml .mxl) MuseScore (.mscz .mscx) or MIDI (.mid)');
  if (!out.project.title || out.project.title === 'Imported score') out.project.title = name.replace(/\.[^.]+$/, '') || 'Imported score';
  return out;
}

export const importFile = async (file: File): Promise<Imported> => importBytes(file.name, await file.arrayBuffer());
