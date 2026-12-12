import { BookOpen, Check, Download, ChevronLeft, ChevronRight, Timer, VolumeX, GraduationCap, Music, PanelRight, SkipBack, X, Circle, Command, Piano, Repeat, Minus, Play as PlayIcon, Plus, Redo2, Speaker, Square, Undo2, Video } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { barAt, barMap, tempoAtBar } from '../model/time';
import { WHOLE, type Mode } from '../model/types';
import { activeFlow, activeLayout, cmd, useStore } from '../store';
import { Editable, Kbd, Tool, durName } from './bits';
import { install, useCanInstall } from './install';
import { useKeyboard } from './keyboard';
import { KeyboardTip } from './KeyboardTip';
import { Palette } from './Palette';
import { EngraveInspector, PrintInspector, WriteInspector, WriteRail } from './panels';
import { PianoRoll } from './PianoRoll';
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
    const place = () => el && setBar({ left: el.offsetLeft, width: el.offsetWidth });
    place();
    // the tabs change size with the window (and once the fonts arrive)
    window.addEventListener('resize', place);
    void document.fonts?.ready.then(place);
    return () => window.removeEventListener('resize', place);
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

function TopBar({ panel, onPanel }: { panel: boolean; onPanel?: () => void }) {
  const project = useStore((s) => s.project);
  const flow = useStore((s) => activeFlow(s));
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  return (
    <header className="topbar">
      <div className="brand">
        <svg className="logo" width="26" height="26" viewBox="0 0 32 32" aria-hidden>
          <ellipse cx="12.6" cy="22.4" rx="6.4" ry="4.6" transform="rotate(-22 12.6 22.4)" />
          <rect x="17.5" y="3.5" width="1.9" height="18" rx="0.4" />
          <path d="M19.4 3.5c0.5 5.6 8.2 6.6 6.9 14.6c-0.8-4.2-3.9-5.9-6.9-6.5z" />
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
          <Tool tip="Redo" keys="Ctrl Shift Z" side="bottom" className="tool-redo" disabled={!canRedo} onClick={cmd.redo}>
            <Redo2 size={16} />
          </Tool>
          <Tool tip="All commands" keys="Ctrl K" side="bottom" onClick={() => cmd.togglePalette()}>
            <Command size={16} />
          </Tool>
          {onPanel && (
            <Tool tip={panel ? 'Hide the side panel' : 'Show the side panel'} side="bottom" className="panel-toggle" on={panel} aria-expanded={panel} onClick={onPanel}>
              <PanelRight size={16} />
            </Tool>
          )}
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
  const canInstall = useCanInstall();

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
        {repitch ? ' · RE-PITCH' : ''} — <Kbd>A–G</Kbd> pitch · <Kbd>1–8</Kbd> value · <Kbd>,</Kbd> rest · <Kbd>I</Kbd> insert · <Kbd>L</Kbd> re-pitch · <Kbd>T</Kbd> tie · <Kbd>;</Kbd> tuplet ·{' '}
        <Kbd>/</Kbd> grace · <Kbd>V</Kbd> voice · <Kbd>Esc</Kbd> done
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
        <button className="view-toggle midi-chip" onClick={() => cmd.toggleStudy()} title="Study view: the score alone, full screen, with play, speed, piano keys and zoom">
          <GraduationCap size={13} /> Study
        </button>
        <button
          className={`view-toggle midi-chip ${mt32 === 'on' ? 'on' : ''}`}
          aria-pressed={mt32 === 'on'}
          disabled={mt32 === 'loading'}
          onClick={() => void cmd.toggleMt32()}
          title={
            mt32 === 'on'
              ? 'Playback uses the Roland MT-32 emulator — click for the built-in sounds'
              : 'Play with the Roland MT-32 emulator instead of the built-in sounds (asks for the MT-32 ROM files once)'
          }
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
        {canInstall && (
          <button className="view-toggle midi-chip install-chip" onClick={() => void install()} title="Install Solfa as an app on this device: its own window, and it opens offline">
            <Download size={13} /> Install app
          </button>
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
  const study = useStore((s) => s.study);
  const studyView = useStore((s) => s.studyView);
  // small screens: the inspector is a drawer, opened from the top bar
  const [panel, setPanel] = useState(false);
  useEffect(() => setPanel(false), [mode, study]);
  const hasPanel = mode === 'write' || mode === 'engrave' || mode === 'print';
  if (study)
    return (
      <div className="app study">
        <StudyBar />
        <StudyTools />
        <main className="main">{studyView === 'piano' ? <PianoRoll /> : <ScoreView interactive={false} guides={false} />}</main>
        {palette && <Palette />}
        <KeyboardTip />
        <div className={`toast ${toast ? 'show' : ''}`} role="status">
          {toast}
        </div>
      </div>
    );
  return (
    <div className={`app mode-${mode} ${panel ? 'panel-open' : ''}`}>
      <TopBar panel={panel} onPanel={hasPanel ? () => setPanel(!panel) : undefined} />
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
            {panel && <div className="panel-scrim" onPointerDown={() => setPanel(false)} />}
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

/** Practice aids of the study view: loop a passage, click, play one hand yourself, step chord by chord. */
function StudyTools() {
  const flow = useStore((s) => activeFlow(s));
  const loop = useStore((s) => s.loop);
  const rampUp = useStore((s) => s.rampUp);
  const click = useStore((s) => s.click);
  const muteHand = useStore((s) => s.muteHand);
  const hands = useStore((s) => s.studyHands);
  const speed = useStore((s) => s.speed);
  const midi = useStore((s) => s.midi);
  const bars = barMap(flow);
  const here = loop?.flowId === flow.id ? loop : null;
  const [from, setFrom] = useState(here ? bars[here.from].number : bars[0].number || 1);
  const [to, setTo] = useState(here ? bars[here.to].number : Math.min(bars[bars.length - 1].number, (bars[0].number || 1) + 3));
  const last = bars[bars.length - 1].number;
  const range = (a: number, b: number) => {
    setFrom(a);
    setTo(b);
    if (here) cmd.setStudyLoop({ from: a, to: b });
  };
  const first = bars[0].number;
  /** n bars starting at the from bar (pulled back when that would run off the end) */
  const span = (n: number) => {
    const a = Math.min(from, Math.max(first, last - n + 1));
    range(a, Math.min(last, a + n - 1));
  };
  return (
    <div className="study-tools">
      <span className="study-tool">
        <button className={`study-btn ${here ? 'on' : ''}`} aria-pressed={!!here} onClick={() => cmd.setStudyLoop(here ? null : { from, to })} title="Repeat a passage round and round until it sits">
          <Repeat size={14} /> Loop bars
        </button>
        {/* moving one end past the other carries the other along, so the range never turns inside out */}
        <BarField label="Loop from bar" value={from} min={first} max={last} onChange={(v) => range(v, Math.max(v, to))} />
        <span>–</span>
        <BarField label="Loop to bar" value={to} min={first} max={last} onChange={(v) => range(Math.min(from, v), v)} />
        <span className="study-group" role="group" aria-label="Loop length in bars">
          {[2, 3, 4].map((n) => (
            <button key={n} className={to - from + 1 === n ? 'on' : ''} aria-pressed={to - from + 1 === n} onClick={() => span(n)} title={`Loop ${n} bars from bar ${from}`}>
              {n}
            </button>
          ))}
          <button className={from === first && to === last ? 'on' : ''} aria-pressed={from === first && to === last} onClick={() => range(first, last)} title="The whole piece">
            All
          </button>
        </span>
        <button className={`study-btn ${rampUp ? 'on' : ''}`} aria-pressed={rampUp} disabled={!here} onClick={() => cmd.setRampUp(!rampUp)} title="Speed trainer: start slow, every pass of the loop is 5% faster until the written tempo">
          +5% each pass{rampUp ? ` · now ${Math.round(speed * 100)}%` : ''}
        </button>
      </span>
      <button className={`study-btn ${click ? 'on' : ''}`} aria-pressed={click} onClick={() => cmd.setClick(!click)} title="A click on every beat while it plays">
        <Timer size={14} /> Metronome
      </button>
      <button
        className={`study-btn ${muteHand && hands !== 'both' ? 'on' : ''}`}
        aria-pressed={muteHand}
        disabled={hands === 'both'}
        onClick={() => cmd.setMuteHand(!muteHand)}
        title={hands === 'both' ? 'Show one hand (Piano view → Left / Right) to play it yourself over the other' : `The ${hands} hand is silent: play it yourself while the other hand plays`}
      >
        <VolumeX size={14} /> Mute my hand
      </button>
      <span className="study-tool">
        <button className="study-btn" aria-label="Previous chord" title="Previous chord (←)" onClick={() => void cmd.studyStep(-1)}>
          <ChevronLeft size={15} />
        </button>
        <span className="study-hint">Step</span>
        <button className="study-btn" aria-label="Next chord" title="Next chord (→)" onClick={() => void cmd.studyStep(1)}>
          <ChevronRight size={15} />
        </button>
        <span className="study-hint">{midi?.length ? 'or play it: the piece waits for the right notes' : '← → keys · with a MIDI keyboard the piece waits for you'}</span>
      </span>
    </div>
  );
}

/**
 * A bar number that is easy to set: − and + step it, and typing is free (the box may be empty or
 * half-typed) until Enter or leaving the box, when the number is taken and kept inside the piece.
 */
function BarField({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const commit = () => {
    if (draft === null) return;
    const v = parseInt(draft, 10);
    setDraft(null);
    if (!Number.isNaN(v) && clamp(v) !== value) onChange(clamp(v));
  };
  return (
    <span className="bar-field">
      <button aria-label={`${label}: one less`} disabled={value <= min} onClick={() => onChange(clamp(value - 1))}>
        <Minus size={13} />
      </button>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label={label}
        value={draft ?? String(value)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
        onBlur={commit}
        onKeyDown={(e) => {
          // the arrows and the space bar belong to the box while typing, not to the study view
          e.stopPropagation();
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape') (setDraft(null), e.currentTarget.blur());
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') (e.preventDefault(), setDraft(null), onChange(clamp(value + (e.key === 'ArrowUp' ? 1 : -1))));
        }}
      />
      <button aria-label={`${label}: one more`} disabled={value >= max} onClick={() => onChange(clamp(value + 1))}>
        <Plus size={13} />
      </button>
    </span>
  );
}

const SPEEDS = [0.5, 0.75, 1];

/** The few controls of the study view, floating over the score. */
function StudyBar() {
  const playing = useStore((s) => s.playing);
  const playPos = useStore((s) => s.playPos);
  const speed = useStore((s) => s.speed);
  const zoom = useStore((s) => s.zoom);
  const spread = useStore((s) => s.spread);
  const mt32 = useStore((s) => s.mt32);
  const title = useStore((s) => s.project.title);
  const keyboards = useStore((s) => !!activeLayout(s).opts.keyboards);
  const view = useStore((s) => s.studyView);
  const hands = useStore((s) => s.studyHands);
  const flow = useStore((s) => activeFlow(s));
  const b = barAt(barMap(flow), playPos ?? 0);
  return (
    <header className="study-bar">
      <span className="study-title">{title}</span>
      <button className="study-btn" aria-label="Play from the start" title="Play from the start" onClick={() => (cmd.stop(), cmd.togglePlay(true))}>
        <SkipBack size={14} fill="currentColor" />
      </button>
      <button className="play-btn" aria-label={playing ? 'Stop' : 'Play'} onClick={() => cmd.togglePlay()} title="Space">
        {playing ? <Square size={13} fill="currentColor" /> : <PlayIcon size={14} fill="currentColor" />}
      </button>
      <span className="study-pos">bar {b.number}</span>
      <span className="study-group" role="group" aria-label="Speed">
        {SPEEDS.map((x) => (
          <button key={x} className={speed === x ? 'on' : ''} aria-pressed={speed === x} onClick={() => cmd.setSpeed(x)} title={x === 1 ? 'The written tempo' : `Practice at ${x * 100}% of the tempo`}>
            {x * 100}%
          </button>
        ))}
      </span>
      <span className="study-group" role="group" aria-label="View">
        <button className={view === 'score' ? 'on' : ''} aria-pressed={view === 'score'} onClick={() => cmd.setStudyView('score')} title="The score">
          <Music size={14} /> Score
        </button>
        <button className={view === 'piano' ? 'on' : ''} aria-pressed={view === 'piano'} onClick={() => cmd.setStudyView('piano')} title="Falling notes over a piano: see which keys are pressed">
          <Piano size={14} /> Piano
        </button>
      </span>
      <LayoutPicker />
      {view === 'piano' && (
        <span className="study-group" role="group" aria-label="Hands">
          {(['left', 'both', 'right'] as const).map((h) => (
            <button key={h} className={hands === h ? 'on' : ''} aria-pressed={hands === h} onClick={() => cmd.setStudyHands(h)} title={h === 'both' ? 'Show both hands' : `Show only the ${h} hand`}>
              {h === 'both' ? 'Both' : h === 'left' ? 'Left' : 'Right'}
            </button>
          ))}
        </span>
      )}
      {view === 'score' && (
        <>
          <button className={`study-btn ${keyboards ? 'on' : ''}`} aria-pressed={keyboards} onClick={() => cmd.setOpt({ keyboards: !keyboards })} title="Piano keys under the staff">
            <Piano size={14} /> Keys
          </button>
          <button className={`study-btn study-extra ${mt32 === 'on' ? 'on' : ''}`} aria-pressed={mt32 === 'on'} disabled={mt32 === 'loading'} onClick={() => void cmd.toggleMt32()} title="MT-32 sound">
            <Speaker size={14} /> MT-32
          </button>
          <button className={`study-btn study-extra ${spread ? 'on' : ''}`} aria-pressed={spread} onClick={cmd.toggleSpread} title="Pages side by side">
            <BookOpen size={14} />
          </button>
          <span className="study-group" role="group" aria-label="Zoom">
            <button aria-label="Zoom out" onClick={() => cmd.setZoom(zoom / 1.15)}>
              <Minus size={13} />
            </button>
            <button onClick={() => cmd.setZoom(1)} title="Reset zoom">
              {Math.round(zoom * 100)}%
            </button>
            <button aria-label="Zoom in" onClick={() => cmd.setZoom(zoom * 1.15)}>
              <Plus size={13} />
            </button>
          </span>
        </>
      )}
      <button className="study-btn study-close" aria-label="Leave the study view" title="Leave (Esc)" onClick={() => cmd.toggleStudy()}>
        <X size={15} />
      </button>
    </header>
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
