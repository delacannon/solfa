import { download, pickFile, slug } from '../io/files';
import { IMPORT_ACCEPT, importFile } from '../io/import';
import { toMidi } from '../io/midi';
import { toMusicXml } from '../io/musicxml';
import { activeFlow, cmd, toast, useStore } from '../store';

const project = () => useStore.getState().project;

export const file = {
  save() {
    download(`${slug(project().title)}.solfa`, JSON.stringify(project(), null, 1), 'application/json');
    toast('Project saved to your downloads');
  },
  async open() {
    await file.load(await pickFile(IMPORT_ACCEPT));
  },
  /** Open a Solfa project, or import MusicXML / MuseScore. */
  /** Open a score that ships with the app (public/scores). */
  async library(path: string) {
    const r = await fetch(`${import.meta.env.BASE_URL}${path}`);
    if (!r.ok) return toast('That score could not be fetched');
    await file.load(new File([await r.blob()], path.split('/').pop() ?? 'score.solfa'));
  },
  async load(f: File) {
    try {
      const { project: p, notes } = await importFile(f);
      cmd.load(p);
      cmd.setMode('write');
      toast(notes.length ? `Imported “${p.title}” — ${notes.join(' · ')}` : /\.(solfa|json)$/i.test(f.name) ? 'Project opened' : `Imported “${p.title}”`, notes.length ? 9000 : undefined);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not open that file', 6000);
    }
  },
  musicXml() {
    download(`${slug(project().title)}.musicxml`, toMusicXml(project(), activeFlow()), 'application/vnd.recordare.musicxml+xml');
    toast('MusicXML exported');
  },
  midi() {
    download(`${slug(project().title)}.mid`, toMidi(project(), activeFlow()) as BlobPart, 'audio/midi');
    toast('MIDI exported');
  },
  print() {
    cmd.setMode('print');
    setTimeout(() => window.print(), 250);
  },
};
