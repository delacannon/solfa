import { BookOpen, Check, Circle, Command, Piano, Repeat, Minus, Play as PlayIcon, Plus, Redo2, Speaker, Square, Undo2, Video } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { barAt, barMap, tempoAtBar } from '../model/time';
import { WHOLE, type Mode } from '../model/types';
import { activeFlow, activeLayout, cmd, useStore } from '../store';
import { Editable, Kbd, Tool, durName } from './bits';
import { useKeyboard } from './keyboard';
import { KeyboardTip } from './KeyboardTip';
import { Palette } from './Palette';
import { EngraveInspector, PrintInspector, WriteInspector, WriteRail } from './panels';
import { Play } from './Play';
import { recentViews, rememberView } from './recent';
import { ScoreView } from './ScoreView';
import { Setup } from './Setup';

const MODES: { id: Mode; label: string }[] = [
  { id: 'setup', label: 'Setup' },
  { id: 'write', label: 'Write' },
  { id: 'engrave', label: 'Engrave' },
  { id: 'play', label: 'Play' },
  { id: 'print', label: 'Print' },
];

function ModeSwitch() {
  const mode = useStore((s) => s.mode);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [bar, setBar] = useState({ left: 0, width: 0 });
  useLayoutEffect(() => {
    const el = refs.current[mode];
    if (el) setBar({ left: el.offsetLeft, width: el.offsetWidth });
  }, [mode]);
  return (
    <nav className="modes" aria-label="Modes">
      {MODES.map((m, i) => (
        <button key={m.id} ref={(el) => void (refs.current[m.id] = el)} className={mode === m.id ? 'on' : ''} aria-current={mode === m.id} onClick={() => cmd.setMode(m.id)} title={`Ctrl ${i + 1}`}>
          <span className="modes-idx">0{i + 1}</span>
          <span className="modes-lbl">{m.label}</span>
        </button>
      ))}
      <span className="modes-mark" style={{ transform: `translateX(${bar.left}px)`, width: bar.width }} />
    </nav>
  );
}

function Transport() {
  const playing = useStore((s) => s.playing);
  const playPos = useStore((s) => s.playPos);
  const recording = useStore((s) => s.recording);
  const loop = useStore((s) => s.loop);
  const flow = useStore((s) => activeFlow(s));
  const bars = barMap(flow);
  const b = barAt(bars, playPos ?? 0);
  const beat = Math.floor(((playPos ?? 0) - b.start) / (WHOLE / b.meter.den)) + 1;
  return (
    <div className={`transport ${playing ? 'playing' : ''} ${recording ? 'recording' : ''}`}>
      <button
        className="rec-btn"
        aria-label={recording ? 'Stop recording' : 'Record from MIDI keyboard'}
        aria-pressed={!!recording}
        onClick={() => void cmd.toggleRecord()}
        title="Record what you play on a MIDI keyboard — one bar count-in (Shift R)"
      >
        {recording ? <Square size={11} fill="currentColor" /> : <Circle size={11} fill="currentColor" />}
      </button>
      <button className="play-btn" aria-label={playing ? 'Stop' : 'Play'} onClick={() => cmd.togglePlay()} title="Space">
        {playing ? <Square size={13} fill="currentColor" /> : <PlayIcon size={14} fill="currentColor" />}
      </button>
      <span className="transport-pos" aria-label="Position">
        {String(b.number).padStart(2, '0')}
        <i>.</i>
        {beat}
      </span>
      {loop && (
        <button className="loop-chip" onClick={cmd.clearLoop} title="Looping these bars — click to clear (Esc)">
          <Repeat size={12} /> {loop.from + 1}
          {loop.to > loop.from ? `–${loop.to + 1}` : ''}
        </button>
      )}
      <span className="transport-tempo">{recording === 'count' ? 'count-in' : recording ? 'rec' : `♩ ${tempoAtBar(flow, b.index)}`}</span>
    </div>
  );
}

function TopBar() {
  const project = useStore((s) => s.project);
  const flow = useStore((s) => activeFlow(s));
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  return (
    <header className="topbar">
      <div className="brand">
        <svg className="logo" width="26" height="26" viewBox="0 0 32 32" aria-hidden>
          <ellipse cx="13" cy="22" rx="6.4" ry="4.6" transform="rotate(-22 13 22)" />
          <rect x="18" y="4" width="1.9" height="17" />
        </svg>
        <span className="wordmark">Solfa</span>
        <span className="brand-sep" />
        <Editable className="doc-title" value={project.title} placeholder="Untitled" onCommit={(title) => cmd.setInfo({ title })} />
      </div>
      <ModeSwitch />
      <div className="top-right">
        <Transport />
        {project.flows.length > 1 && (
          <select className="select" aria-label="Flow" value={flow.id} onChange={(e) => cmd.setFlow(e.target.value)}>
            {project.flows.map((f, i) => (
              <option key={f.id} value={f.id}>
                {f.title || `Flow ${i + 1}`}
              </option>
            ))}
          </select>
        )}
        <LayoutPicker />
        <div className="top-tools">
          <Tool tip="Undo" keys="Ctrl Z" side="bottom" disabled={!canUndo} onClick={cmd.undo}>
            <Undo2 size={16} />
          </Tool>
          <Tool tip="Redo" keys="Ctrl Shift Z" side="bottom" disabled={!canRedo} onClick={cmd.redo}>
            <Redo2 size={16} />
          </Tool>
          <Tool tip="All commands" keys="Ctrl K" side="bottom" onClick={() => cmd.togglePalette()}>
            <Command size={16} />
          </Tool>
        </div>
      </div>
    </header>
  );
}

function StatusBar() {
  const mode = useStore((s) => s.mode);
  const caret = useStore((s) => s.caret);
  const sel = useStore((s) => s.sel.length);
  const dur = useStore((s) => s.dur);
  const dotted = useStore((s) => s.dotted);
  const chord = useStore((s) => s.chord);
  const acc = useStore((s) => s.acc);
  const zoom = useStore((s) => s.zoom);
  const flow = useStore((s) => activeFlow(s));
  const spread = useStore((s) => s.spread);
  const voice = useStore((s) => s.voice);
  const insert = useStore((s) => s.insert);
  const repitch = useStore((s) => s.repitch);
  const grace = useStore((s) => s.grace);
  const pendingGrace = useStore((s) => s.pendingGrace.length);
  const midi = useStore((s) => s.midi);
  const recording = useStore((s) => s.recording);
  const mt32 = useStore((s) => s.mt32);
  const filming = useStore((s) => s.filming);

  let hint: React.ReactNode;
  if (recording)
    hint = (
      <>
        <b className="live-dot" /> {recording === 'count' ? 'Count-in — play on the next downbeat' : 'Recording — play'} · <Kbd>Space</Kbd> or <Kbd>Esc</Kbd> stop and notate
      </>
    );
  else if (mode === 'write' && caret)
    hint = (
      <>
        <b className="live-dot" /> Note input{insert ? ' · INSERT' : ''}
        {repitch ? ' · RE-PITCH' : ''} — <Kbd>A–G</Kbd> pitch · <Kbd>1–8</Kbd> value · <Kbd>,</Kbd> rest · <Kbd>I</Kbd> insert · <Kbd>L</Kbd> re-pitch · <Kbd>T</Kbd> tie · <Kbd>;</Kbd> tuplet · <Kbd>/</Kbd> grace · <Kbd>V</Kbd> voice · <Kbd>Esc</Kbd> done
      </>
    );
  else if (mode === 'write' && sel)
    hint = (
      <>
        <Kbd>Alt ↑↓</Kbd> pitch · <Kbd>1–8</Kbd> value · <Kbd>Shift D</Kbd> dynamic · <Kbd>Del</Kbd> remove · <Kbd>Enter</Kbd> write from here
      </>
    );
  else if (mode === 'write')
    hint = (
      <>
        Click a note or drag a box to select, double-click a bar to write · <Kbd>Shift</Kbd>+click bars to loop or <Kbd>Del</Kbd> · <Kbd>Shift N</Kbd> note input · <Kbd>Ctrl K</Kbd> commands
      </>
    );
  else if (mode === 'setup') hint = <>Add players, split the music into flows, decide which layouts exist.</>;
  else if (mode === 'engrave')
    hint = (
      <>
        Options shape this layout only · click a bar then <Kbd>Shift S</Kbd> for a system break
      </>
    );
  else if (mode === 'play')
    hint = (
      <>
        <Kbd>Space</Kbd> play / stop · click the ruler to move the playhead · click a note to hear it
      </>
    );
  else
    hint = (
      <>
        What you see is what prints · <Kbd>Ctrl P</Kbd> print or save as PDF
      </>
    );

  return (
    <footer className="status">
      <span className="status-hint">{hint}</span>
      <span className="status-right">
        <button
          className={`view-toggle midi-chip ${midi?.length ? 'on' : ''}`}
          onClick={() => void cmd.connectMidi()}
          title={midi?.length ? `MIDI keyboard: ${midi.join(', ')} — play in note input to enter notes, Shift R to record` : 'Connect a MIDI keyboard'}
        >
          <Piano size={13} /> {midi?.length ? midi[0] : 'MIDI'}
        </button>
        <button
          className={`view-toggle midi-chip ${mt32 === 'on' ? 'on' : ''}`}
          aria-pressed={mt32 === 'on'}
          disabled={mt32 === 'loading'}
          onClick={() => void cmd.toggleMt32()}
          title={mt32 === 'on' ? 'Playback uses the Roland MT-32 emulator — click for the built-in sounds' : 'Play with the Roland MT-32 emulator instead of the built-in sounds (asks for the MT-32 ROM files once)'}
        >
          <Speaker size={13} /> {mt32 === 'loading' ? 'MT-32…' : 'MT-32'}
        </button>
        <button
          className={`view-toggle midi-chip ${filming ? 'on filming' : ''}`}
          aria-pressed={filming}
          onClick={() => void cmd.toggleVideo()}
          title={filming ? 'Stop and save the video' : 'Record a video with sound of the playback — choose this tab when the browser asks'}
        >
          <Video size={13} /> {filming ? 'Stop & save' : 'Video'}
        </button>
        {mode === 'write' && (
          <span className="status-armed">
            {durName(dur * (dotted ? 1.5 : 1))}
            {chord ? ' · chord' : ''}
            {voice ? ` · voice ${voice + 1}` : ''}
            {grace ? ` · grace${pendingGrace ? ` (${pendingGrace} waiting)` : ''}` : ''}
            {acc !== null ? ` · ${['flat', 'natural', 'sharp'][acc + 1]}` : ''}
          </span>
        )}
        <span>{flow.bars} bars</span>
        {mode !== 'setup' && mode !== 'play' && (
          <button className={`view-toggle ${spread ? 'on' : ''}`} aria-pressed={spread} onClick={cmd.toggleSpread} title="Show pages side by side">
            <BookOpen size={13} /> {spread ? 'Spread' : 'Single'}
          </button>
        )}
        {mode !== 'setup' && mode !== 'play' && (
          <span className="zoom">
            <button aria-label="Zoom out" onClick={() => cmd.setZoom(zoom / 1.15)}>
              <Minus size={13} />
            </button>
            <button className="zoom-val" onClick={() => cmd.setZoom(1)} title="Reset zoom">
              {Math.round(zoom * 100)}%
            </button>
            <button aria-label="Zoom in" onClick={() => cmd.setZoom(zoom * 1.15)}>
              <Plus size={13} />
            </button>
          </span>
        )}
        <a className="status-version" href="https://github.com/delacannon/solfa/releases" target="_blank" rel="noreferrer" title="Solfa version">
          v{__APP_VERSION__}
        </a>
      </span>
    </footer>
  );
}

export function App() {
  useKeyboard();
  const mode = useStore((s) => s.mode);
  const palette = useStore((s) => s.palette);
  const toast = useStore((s) => s.toast);
  return (
    <div className={`app mode-${mode}`}>
      <TopBar />
      <main className="main" key={mode === 'setup' || mode === 'play' ? mode : 'score'}>
        {mode === 'setup' && <Setup />}
        {mode === 'play' && <Play />}
        {mode !== 'setup' && mode !== 'play' && (
          <>
            {mode === 'write' && <WriteRail />}
            <ScoreView interactive={mode !== 'print'} guides={mode === 'engrave'} />
            {mode === 'write' && <WriteInspector />}
            {mode === 'engrave' && <EngraveInspector />}
            {mode === 'print' && <PrintInspector />}
          </>
        )}
      </main>
      <StatusBar />
      {palette && <Palette />}
      <KeyboardTip />
      <div className={`toast ${toast ? 'show' : ''}`} role="status">
        {toast}
      </div>
    </div>
  );
}

/** Which layout is on screen, and which players it shows: tick several to see just those parts together. */
function LayoutPicker() {
  const project = useStore((s) => s.project);
  const layout = useStore((s) => activeLayout(s));
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  // the view on screen when the menu closes joins the recent ones
  const key = layout.playerIds.join();
  useEffect(() => {
    if (!open) rememberView(key.split(','));
  }, [open, key]);
  const shown = new Set(layout.playerIds);
  // a mix of players is named by who is in it
  const mixed = layout.kind === 'custom' && layout.playerIds.length < project.players.length;
  // the mix the checkboxes edit is shown by its ticks, not as an entry of its own
  const whole = project.layouts.filter((l) => l.kind !== 'part' && !(l.kind === 'custom' && l.name === 'Selection'));
  const nameOf = (id: string) => project.players.find((p) => p.id === id)?.name ?? '';
  // recent mixes of this project's players (single parts and the full score are one click away already)
  const label = mixed ? layout.playerIds.map(nameOf).join(' + ') : layout.name;
  const recent = recentViews()
    .filter((ids) => ids.length > 1 && ids.length < project.players.length && ids.every(nameOf) && ids.join() !== key)
    .slice(0, 5);
  return (
    <div className="layout-picker" ref={box}>
      <button className="select" aria-label="Layout" aria-haspopup="true" aria-expanded={open} title={label} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open && (
        <div className="layout-menu">
          {whole.map((l) => (
            <button
              key={l.id}
              className={l.id === layout.id ? 'on' : ''}
              onClick={() => {
                cmd.setLayout(l.id);
                setOpen(false);
              }}
            >
              {l.name}
            </button>
          ))}
          {recent.length > 0 && <h4>Recent views</h4>}
          {recent.map((ids) => (
            <button
              key={ids.join()}
              title={ids.map(nameOf).join(' + ')}
              onClick={() => {
                cmd.showPlayers(ids);
                setOpen(false);
              }}
            >
              {ids.map(nameOf).join(' + ')}
            </button>
          ))}
          <h4>Show</h4>
          {project.players.map((p) => {
            const part = project.layouts.find((l) => l.kind === 'part' && l.playerIds[0] === p.id);
            return (
              <div className="layout-row" key={p.id}>
                <button
                  className={`tick${shown.has(p.id) ? ' on' : ''}`}
                  role="checkbox"
                  aria-checked={shown.has(p.id)}
                  aria-label={`Show ${p.name}`}
                  title="Show or hide this instrument"
                  onClick={() => cmd.togglePlayerShown(p.id)}
                >
                  {shown.has(p.id) && <Check size={12} strokeWidth={3} />}
                </button>
                <button
                  className={part?.id === layout.id ? 'on' : ''}
                  title="Show only this instrument (its part)"
                  onClick={() => {
                    if (part) cmd.setLayout(part.id);
                    setOpen(false);
                  }}
                >
                  {p.name}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
