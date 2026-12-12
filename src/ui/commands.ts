import { activeLayout, cmd, locateSpan, toast, useStore, type PopKind } from '../store';
import type { Artic, Mode, Ornament } from '../model/types';
import { ORNAMENT_LABEL } from '../model/ornaments';
import { file } from './actions';
import { DURS } from './bits';
import { install } from './install';
import { KIZUATO } from './library';

export interface Command {
  id: string;
  title: string;
  group: string;
  keys?: string;
  run: () => void;
}

const MODES: Mode[] = ['setup', 'write', 'engrave', 'play', 'print'];
const POPS: [PopKind, string, string][] = [
  ['dynamics', 'Add dynamic…', 'Shift D'],
  ['meter', 'Change time signature…', 'Shift M'],
  ['key', 'Change key signature…', 'Shift K'],
  ['tempo', 'Change tempo…', 'Shift T'],
  ['bars', 'Add or remove bars…', 'Shift B'],
  ['lyrics', 'Add lyric…', 'Shift L'],
  ['chord', 'Add chord symbol…', 'Shift Q'],
  ['technique', 'Add playing technique…', 'Shift P'],
  ['figure', 'Add figured bass…', 'Shift G'],
  ['cue', 'Add cue from another player…', 'Shift U'],
];
const ARTICS: [Artic, string][] = [
  ['staccato', ']'],
  ['accent', '['],
  ['tenuto', "'"],
  ['marcato', '\\'],
  ['fermata', ''],
];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const write = (fn: () => void) => () => {
  if (useStore.getState().mode !== 'write') cmd.setMode('write');
  fn();
};

export function commands(): Command[] {
  const s = useStore.getState();
  return [
    ...MODES.map((m, i) => ({ id: `mode.${m}`, title: `Go to ${cap(m)} mode`, group: 'Modes', keys: `Ctrl ${i + 1}`, run: () => cmd.setMode(m) })),
    { id: 'input', title: s.caret ? 'Stop note input' : 'Start note input', group: 'Write', keys: 'Shift N', run: write(cmd.toggleInput) },
    ...DURS.map((d) => ({ id: `dur.${d.base}`, title: `${d.name} note`, group: 'Write', keys: d.key, run: write(() => cmd.setDur(d.base)) })),
    { id: 'dot', title: 'Toggle rhythm dot', group: 'Write', keys: '.', run: write(cmd.toggleDot) },
    { id: 'chord', title: 'Toggle chord mode', group: 'Write', keys: 'Q', run: write(cmd.toggleChord) },
    { id: 'tie', title: 'Tie', group: 'Write', keys: 'T', run: write(cmd.tie) },
    { id: 'slur', title: 'Slur selected notes', group: 'Write', keys: 'S', run: write(cmd.slur) },
    ...ARTICS.map(([a, k]) => ({ id: `artic.${a}`, title: `Toggle ${a}`, group: 'Write', keys: k || undefined, run: write(() => cmd.toggleArtic(a)) })),
    ...(Object.keys(ORNAMENT_LABEL) as Ornament[]).map((o) => ({ id: `orn.${o}`, title: `Toggle ${ORNAMENT_LABEL[o].toLowerCase()}`, group: 'Notations', run: write(() => void cmd.setOrnament(o)) })),
    ...POPS.map(([k, title, keys]) => ({ id: `pop.${k}`, title, group: 'Notations', keys, run: write(() => cmd.openPopover(k)) })),
    { id: 'break', title: 'Toggle system break at selection', group: 'Engrave', keys: 'Shift S', run: cmd.toggleBreak },
    { id: 'play', title: s.playing ? 'Stop playback' : 'Play from selection', group: 'Playback', keys: 'Space', run: () => cmd.togglePlay() },
    { id: 'play.start', title: 'Play from the beginning', group: 'Playback', keys: 'Shift Space', run: () => cmd.togglePlay(true) },
    { id: 'undo', title: 'Undo', group: 'Edit', keys: 'Ctrl Z', run: cmd.undo },
    { id: 'redo', title: 'Redo', group: 'Edit', keys: 'Ctrl Shift Z', run: cmd.redo },
    { id: 'selall', title: 'Select all notes in flow', group: 'Edit', keys: 'Ctrl A', run: cmd.selectAll },
    { id: 'view.spread', title: s.spread ? 'Show single pages' : 'Show pages side by side (spread)', group: 'View', run: cmd.toggleSpread },
    { id: 'zoom.in', title: 'Zoom in', group: 'View', keys: 'Ctrl =', run: () => cmd.setZoom(useStore.getState().zoom * 1.15) },
    { id: 'zoom.out', title: 'Zoom out', group: 'View', keys: 'Ctrl -', run: () => cmd.setZoom(useStore.getState().zoom / 1.15) },
    { id: 'zoom.reset', title: 'Zoom to 100 %', group: 'View', keys: 'Ctrl 0', run: () => cmd.setZoom(1) },
    ...s.project.layouts.map((l) => ({ id: `layout.${l.id}`, title: `Show layout: ${l.name}`, group: 'Layouts', run: () => cmd.setLayout(l.id) })),
    ...s.project.flows.map((f, i) => ({ id: `flow.${f.id}`, title: `Go to flow: ${f.title || `Flow ${i + 1}`}`, group: 'Flows', run: () => cmd.setFlow(f.id) })),
    { id: 'write.triplet', title: 'Triplet at the caret', group: 'Write', run: write(() => cmd.triplet()) },
    { id: 'write.tuplet', title: 'Tuplet at the caret… (3:2, 5:4, 7:4)', group: 'Write', keys: ';', run: write(() => cmd.openPopover('tuplet')) },
    { id: 'write.insert', title: 'Insert mode on / off (push music right)', group: 'Write', keys: 'I', run: write(() => cmd.toggleInsert()) },
    { id: 'write.repitch', title: 'Re-pitch mode on / off (letters change pitches, rhythm stays)', group: 'Write', keys: 'L', run: write(() => cmd.toggleRepitch()) },
    { id: 'write.grace', title: 'Grace notes on / off', group: 'Write', keys: '/', run: write(() => cmd.toggleGrace()) },
    ...[0, 1, 2, 3].map((v) => ({ id: `write.voice${v}`, title: `Voice ${v + 1} — write into it, or move the selection there`, group: 'Write', run: write(() => cmd.setVoice(v)) })),
    ...(['treble', 'bass', 'alto', 'tenor', 'treble8vb'] as const).map((c) => ({ id: `write.clef.${c}`, title: `Clef from this bar: ${c === 'treble8vb' ? 'treble, octave lower' : c}`, group: 'Notations', run: write(() => cmd.setClef(c)) })),
    { id: 'write.lines', title: 'Lines… (8va, pedal, trill, gliss, hairpin, line)', group: 'Notations', keys: 'Shift O', run: write(() => cmd.openPopover('lines')) },
    ...(
      [
        ['cresc', 'Crescendo hairpin over the selection', { kind: 'hairpin', cresc: true }],
        ['dim', 'Diminuendo hairpin over the selection', { kind: 'hairpin', cresc: false }],
        ['8va', 'Octave line 8va (written an octave lower)', { kind: 'ottava', octaves: 1 }],
        ['8vb', 'Octave line 8vb (written an octave higher)', { kind: 'ottava', octaves: -1 }],
        ['15ma', 'Octave line 15ma', { kind: 'ottava', octaves: 2 }],
        ['ped', 'Pedal line over the selection', { kind: 'pedal' }],
        ['tr', 'Trill over the selection', { kind: 'trill' }],
        ['gliss', 'Glissando between the selected notes', { kind: 'gliss' }],
        ['line', 'Plain line over the selection', { kind: 'line' }],
      ] as const
    ).map(([id, title, spec]) => ({ id: `write.span.${id}`, title, group: 'Notations', run: write(() => cmd.addSpanner(spec)) })),
    { id: 'write.cross.up', title: 'Cross-staff: draw on the staff above (N)', group: 'Notations', run: write(() => cmd.crossStaff('up')) },
    { id: 'write.cross.down', title: 'Cross-staff: draw on the staff below (M)', group: 'Notations', run: write(() => cmd.crossStaff('down')) },
    { id: 'write.divisi', title: 'Divide section here (divisi) / remove division', group: 'Notations', run: write(() => cmd.toggleDivisi()) },
    { id: 'write.ossia', title: 'Create ossia from selection', group: 'Notations', run: write(() => cmd.createOssia()) },
    { id: 'write.ossia.remove', title: 'Remove ossia here', group: 'Notations', run: write(() => cmd.removeOssia()) },
    { id: 'write.span.flip', title: 'Selected hairpin: crescendo ↔ diminuendo', group: 'Notations', run: () => flipHairpin() },
    { id: 'write.mark', title: 'Rehearsal mark at this bar…', group: 'Notations', keys: 'Shift A', run: write(() => cmd.openPopover('rehearsal')) },
    { id: 'write.ending1', title: '1st ending over the marked bars (on / off)', group: 'Notations', run: write(() => cmd.toggleEnding(1)) },
    { id: 'write.ending2', title: '2nd ending over the marked bars (on / off)', group: 'Notations', run: write(() => cmd.toggleEnding(2)) },
    ...(
      [
        ['segno', 'Segno sign at this bar'],
        ['coda', 'Coda sign at this bar'],
        ['fine', 'Fine after this bar'],
        ['toCoda', 'To Coda after this bar'],
        ['dcFine', 'D.C. al Fine after this bar'],
        ['dcCoda', 'D.C. al Coda after this bar'],
        ['dsFine', 'D.S. al Fine after this bar'],
        ['dsCoda', 'D.S. al Coda after this bar'],
      ] as const
    ).map(([kind, title]) => ({ id: `write.jump.${kind}`, title: `${title} (on / off)`, group: 'Notations', run: write(() => cmd.toggleJump(kind)) })),
    { id: 'write.repeat.start', title: 'Repeat barline: start at this bar (on / off)', group: 'Notations', run: write(() => cmd.toggleRepeat('start')) },
    { id: 'write.repeat.end', title: 'Repeat barline: end after this bar (on / off)', group: 'Notations', run: write(() => cmd.toggleRepeat('end')) },
    { id: 'view.keyboards', title: 'Piano keys under the staff: show / hide (this layout)', group: 'View', run: () => cmd.setOpt({ keyboards: !activeLayout().opts.keyboards || undefined }) },
    { id: 'view.transposed', title: 'Concert pitch / transposed pitch (this layout)', group: 'View', run: () => cmd.setOpt({ transposed: !activeLayout().opts.transposed }) },
    { id: 'midi.connect', title: 'Connect MIDI keyboard', group: 'Write', run: () => void cmd.connectMidi() },
    { id: 'view.study', title: 'Study view: the score alone, full screen (Esc leaves)', group: 'View', run: () => cmd.toggleStudy() },
    { id: 'audio.mt32', title: 'MT-32 sound: on / off (Roland MT-32 emulator instead of the built-in sounds)', group: 'Playback', run: () => void cmd.toggleMt32() },
    { id: 'audio.video', title: 'Record a video with sound of the playback (start / stop and save)', group: 'Playback', run: () => void cmd.toggleVideo() },
    { id: 'midi.record', title: 'Record from MIDI keyboard (live playing → notation)', group: 'Write', keys: 'Shift R', run: () => void cmd.toggleRecord() },
    { id: 'file.new', title: 'New blank project', group: 'File', run: () => cmd.newProject('blank') },
    { id: 'file.quiet', title: 'New from template: Quiet piano (sparse, slow, minimalist)', group: 'File', run: () => cmd.newProject('quiet') },
    { id: 'file.harmony', title: 'New from example: chord progression with analysis (secondary ii–V, piano, 9 bars)', group: 'File', run: () => cmd.newProject('harmony') },
    { id: 'file.lullaby', title: 'New from example: lullaby chord study (3/4, slash chords, broken-chord left hand, 18 bars)', group: 'File', run: () => cmd.newProject('lullaby') },
    { id: 'file.twopage', title: 'New from template: Two-page piano piece (slow, cinematic, 40 bars)', group: 'File', run: () => cmd.newProject('twopage') },
    { id: 'file.demo', title: 'Load the demo project', group: 'File', run: () => cmd.newProject('demo') },
    { id: 'file.open', title: 'Open / import file… (Solfa, MusicXML, MuseScore, MIDI)', group: 'File', keys: 'Ctrl O', run: () => void file.open() },
    { id: 'file.save', title: 'Save project file', group: 'File', keys: 'Ctrl S', run: file.save },
    { id: 'file.xml', title: 'Export MusicXML', group: 'File', run: file.musicXml },
    { id: 'file.midi', title: 'Export MIDI', group: 'File', run: file.midi },
    { id: 'file.print', title: 'Print / save as PDF', group: 'File', keys: 'Ctrl P', run: file.print },
    {
      id: 'app.install',
      title: 'Install Solfa as an app (own window, works offline)',
      group: 'File',
      run: () => void install().then((ok) => !ok && toast('Use your browser\u2019s install button (address bar or menu) — or Solfa is already installed', 6000)),
    },
    // the built-in score library
    { id: 'library.menyspreu', title: 'Open Menyspreu — piano (3/4, broken chords, 16 bars)', group: 'Library', run: () => void file.library('scores/menyspreu.solfa') },
    ...KIZUATO.map((x) => ({
      id: `library.kizuato.${x.file}`,
      title: `Open 痕 Kizuato ${String(x.n).padStart(2, '0')} · ${x.title} (${x.romaji}) — ${x.kind}`,
      group: 'Library',
      run: () => void file.library(`scores/kizuato/${x.file}`),
    })),
  ];
}

function flipHairpin() {
  const s = useStore.getState();
  const at = s.selSpan ? locateSpan(s.project, s.selSpan) : null;
  if (at?.sp.kind === 'hairpin') cmd.editSpan({ cresc: !at.sp.cresc });
}
