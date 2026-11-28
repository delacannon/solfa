import { ArrowDown, ArrowUp, ClipboardPaste, Copy, CornerDownLeft, Circle, PencilLine, Play as PlayIcon, Spline, Trash2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { pitchName } from '../model/pitch';
import type { Artic, Clef, Pitch } from '../model/types';
import { cmd, locate, useStore, type Caret, type PopKind } from '../store';
import { DURS, G, Glyph, Kbd, durName } from './bits';

export type MenuTarget =
  | { kind: 'note'; evId: string; bar: number }
  | { kind: 'bar'; at: Caret; pitch: Pitch; bar: number }
  | { kind: 'page' };

export interface MenuState {
  x: number;
  y: number;
  target: MenuTarget;
}

const ARTICS: [Artic, string, string][] = [
  ['staccato', G.staccato, 'Staccato'],
  ['accent', G.accent, 'Accent'],
  ['tenuto', G.tenuto, 'Tenuto'],
  ['marcato', G.marcato, 'Marcato'],
  ['fermata', G.fermata, 'Fermata'],
];
const ACCS: [number, string, string][] = [
  [-1, G.flat, 'Flat'],
  [0, G.natural, 'Natural'],
  [1, G.sharp, 'Sharp'],
];
const CLEFS: [Clef, string, string, number][] = [
  ['treble', '\uE050', 'Treble clef', 6],
  ['treble8vb', '\uE052', 'Treble clef, octave lower', 4],
  ['alto', '\uE05C', 'Alto clef', 0],
  ['tenor', '\uE05C', 'Tenor clef', -5],
  ['bass', '\uE062', 'Bass clef', -4],
];
const NOTATIONS: [PopKind, string, string][] = [
  ['dynamics', 'Dynamics…', 'Shift D'],
  ['tempo', 'Tempo…', 'Shift T'],
  ['key', 'Key signature…', 'Shift K'],
  ['meter', 'Time signature…', 'Shift M'],
  ['bars', 'Add bars…', 'Shift B'],
];

/** Right-click menu of the score: note entry by mouse plus the commands that fit what was clicked. */
export function ContextMenu({ menu, onClose }: { menu: MenuState; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: menu.x, top: menu.y });
  const [acc, setAcc] = useState<number | null>(null);
  const project = useStore((s) => s.project);
  const sel = useStore((s) => s.sel);
  const clipboard = useStore((s) => !!s.clipboard?.length);
  const inputting = useStore((s) => !!s.caret);
  const midi = useStore((s) => !!s.midi?.length);
  const t = menu.target;

  // keep the whole menu on screen
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPlace({ left: Math.max(8, Math.min(menu.x, window.innerWidth - r.width - 8)), top: Math.max(8, Math.min(menu.y, window.innerHeight - r.height - 8)) });
  }, [menu.x, menu.y]);

  useEffect(() => {
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('wheel', away, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('wheel', away, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  const run = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const Item = ({ icon, label, keys, onClick, danger }: { icon?: ReactNode; label: string; keys?: string; onClick: () => void; danger?: boolean }) => (
    <button className={`cm-item ${danger ? 'danger' : ''}`} role="menuitem" onClick={run(onClick)}>
      <span className="cm-icon">{icon}</span>
      <span className="cm-label">{label}</span>
      {keys && <Kbd>{keys}</Kbd>}
    </button>
  );
  const notations = (kinds: PopKind[]) =>
    NOTATIONS.filter(([k]) => kinds.includes(k)).map(([k, label, keys]) => <Item key={k} label={label} keys={keys} onClick={() => cmd.openPopover(k)} />);

  let body: ReactNode;
  if (t.kind === 'note') {
    const loc = locate(project, t.evId);
    const ev = loc?.ev;
    if (!ev) return null;
    const many = sel.length > 1;
    body = (
      <>
        <header className="cm-head">
          <b>{many ? `${sel.length} notes` : ev.pitches.map(pitchName).join(' ')}</b>
          <span>
            {many ? '' : `${durName(ev.dur)} · `}bar {t.bar + 1}
          </span>
        </header>
        <div className="cm-label-row">Value</div>
        <div className="cm-row">
          {[...DURS].reverse().map((d) => (
            <button key={d.base} className={`cm-cell ${!many && (ev.dur === d.base || ev.dur === d.base * 1.5) ? 'on' : ''}`} title={d.name} onClick={run(() => cmd.setDur(d.base))}>
              <Glyph code={d.glyph} size={26} dy={d.dy} scale={0.72} />
            </button>
          ))}
          <button className={`cm-cell ${!many && DURS.some((d) => d.base * 1.5 === ev.dur) ? 'on' : ''}`} title="Dotted" onClick={run(() => cmd.toggleDot())}>
            <Glyph code={G.dot} size={26} dy={2} />
          </button>
        </div>
        <div className="cm-label-row">Accidental · articulation</div>
        <div className="cm-row">
          {ACCS.map(([a, glyph, name]) => (
            <button key={a} className={`cm-cell ${!many && ev.pitches.every((p) => p.alter === a) ? 'on' : ''}`} title={name} onClick={run(() => cmd.setAcc(a))}>
              <Glyph code={glyph} size={26} dy={4} scale={0.8} />
            </button>
          ))}
          <i className="cm-gap" />
          {ARTICS.map(([a, glyph, name]) => (
            <button key={a} className={`cm-cell ${!many && ev.artics?.includes(a) ? 'on' : ''}`} title={name} onClick={run(() => cmd.toggleArtic(a))}>
              <Glyph code={glyph} size={26} dy={a === 'fermata' ? 6 : 0} scale={0.8} />
            </button>
          ))}
        </div>
        <hr />
        <Item icon={<ArrowUp size={14} />} label="Octave up" keys="Ctrl Alt ↑" onClick={() => cmd.transpose('octave', 1)} />
        <Item icon={<ArrowDown size={14} />} label="Octave down" keys="Ctrl Alt ↓" onClick={() => cmd.transpose('octave', -1)} />
        {many && <Item icon={<Spline size={14} />} label="Slur these notes" keys="S" onClick={() => cmd.slur()} />}
        <Item label={`Move to voice ${(ev.voice ?? 0) === 0 ? 2 : 1}`} keys="V" onClick={() => cmd.setVoice((ev.voice ?? 0) === 0 ? 1 : 0)} />
        {!!ev.graces?.length && <Item label="Remove grace notes" onClick={() => cmd.removeGraces()} />}
        {loc?.track.tuplets?.some((x) => x.voice === (ev.voice ?? 0) && ev.pos >= x.pos && ev.pos < x.pos + x.span) && (
          <Item label="Remove this triplet" danger onClick={() => cmd.removeTuplet()} />
        )}
        {notations(['dynamics'])}
        <Item label="Lyric…" keys="Shift L" onClick={() => cmd.openPopover('lyrics')} />
        <hr />
        <Item icon={<PencilLine size={14} />} label="Write from here" keys="Enter" onClick={() => cmd.startInput()} />
        <Item icon={<PlayIcon size={14} />} label="Play from here" keys="Space" onClick={() => cmd.togglePlay()} />
        <hr />
        <Item icon={<Copy size={14} />} label="Copy" keys="Ctrl C" onClick={() => cmd.copy()} />
        {clipboard && <Item icon={<ClipboardPaste size={14} />} label="Paste here" keys="Ctrl V" onClick={() => cmd.paste()} />}
        <Item icon={<Trash2 size={14} />} label="Delete" keys="Del" danger onClick={() => cmd.del()} />
      </>
    );
  } else if (t.kind === 'bar') {
    const pitch = acc === null ? t.pitch : { ...t.pitch, alter: acc };
    body = (
      <>
        <header className="cm-head">
          <b>{pitchName(pitch)}</b>
          <span>bar {t.bar + 1} · add a note here</span>
        </header>
        <div className="cm-row">
          {[...DURS].reverse().map((d) => (
            <button key={d.base} className="cm-cell add" title={`Add ${d.name.toLowerCase()} note ${pitchName(pitch)}`} onClick={run(() => cmd.placeNote(t.at, pitch, d.base))}>
              <Glyph code={d.glyph} size={26} dy={d.dy} scale={0.72} />
            </button>
          ))}
          <i className="cm-gap" />
          {ACCS.map(([a, glyph, name]) => (
            <button key={a} className={`cm-cell ${acc === a ? 'on' : ''}`} title={name} aria-pressed={acc === a} onClick={() => setAcc(acc === a ? null : a)}>
              <Glyph code={glyph} size={26} dy={4} scale={0.8} />
            </button>
          ))}
        </div>
        <hr />
        {!inputting && <Item icon={<PencilLine size={14} />} label="Write from here (click or type notes)" keys="Enter" onClick={() => cmd.startInput()} />}
        {inputting && <Item label="Triplet here" keys=";" onClick={() => cmd.triplet()} />}
        {inputting && <Item label="Grace notes on / off" keys="/" onClick={() => cmd.toggleGrace()} />}
        {inputting && <Item label="Next voice" keys="V" onClick={() => cmd.setVoice(useStore.getState().voice + 1)} />}
        {inputting && <Item icon={<CornerDownLeft size={14} />} label="Finish note input" keys="Esc" onClick={() => cmd.stopInput()} />}
        <Item icon={<Circle size={12} />} label={midi ? 'Record from this bar' : 'Record from MIDI keyboard…'} keys="Shift R" onClick={() => void cmd.toggleRecord()} />
        <Item icon={<PlayIcon size={14} />} label="Play from here" keys="Space" onClick={() => cmd.togglePlay()} />
        {clipboard && <Item icon={<ClipboardPaste size={14} />} label="Paste here" keys="Ctrl V" onClick={() => cmd.paste()} />}
        <hr />
        {notations(['dynamics', 'tempo', 'key', 'meter', 'bars'])}
        {t.bar > 0 && <Item label="System break before this bar" onClick={() => cmd.toggleBreak()} />}
        <Item label="Repeat starts at this bar  𝄆" onClick={() => cmd.toggleRepeat('start')} />
        <Item label="Repeat ends after this bar  𝄇" onClick={() => cmd.toggleRepeat('end')} />
        <div className="cm-label-row">Clef from this bar</div>
        <div className="cm-row">
          {CLEFS.map(([clef, glyph, name, dy]) => (
            <button key={clef} className="cm-cell clef" title={name} onClick={run(() => cmd.setClef(clef))}>
              <Glyph code={glyph} size={30} dy={dy} scale={0.62} />
            </button>
          ))}
        </div>
      </>
    );
  } else {
    body = (
      <>
        <Item icon={<PencilLine size={14} />} label="Start note input" keys="Shift N" onClick={() => cmd.startInput()} />
        {notations(['bars'])}
        <Item label="Pages side by side" onClick={() => cmd.toggleSpread()} />
        <Item label="Command palette" keys="Ctrl K" onClick={() => cmd.togglePalette(true)} />
      </>
    );
  }

  return (
    <div className="ctx-menu" role="menu" ref={ref} style={place} onContextMenu={(e) => e.preventDefault()}>
      {body}
    </div>
  );
}
