import { Dices, Eraser, Piano, Play as PlayIcon, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as audio from '../audio/player';
import { generateProgression, type Generated } from '../model/generate';
import { INVERSION, keyTitle, noteName, parseProgression, tonicOf, voice, type Chord, type Voicing } from '../model/harmony';
import { PATTERNS, type Pattern } from '../model/accompany';
import { FORMS, type Form } from '../model/melody';
import { midiOf } from '../model/pitch';
import { barAt, barMap, tempoAtBar } from '../model/time';
import { activeFlow, activeLayout, anchor, cmd, staffInfo, useStore } from '../store';
import { useShallow } from 'zustand/react/shallow';

type Per = 'bar' | 'half' | 'beat' | 'row';
/** name, progression, and how long each chord lasts when it matters */
const PRESETS: [string, string, Per?][] = [
  ['Royal Road: IV – V – iii – vi', 'IV V iii vi'],
  ['Seal: IV – V – vi', 'IV V vi'],
  ['Nichijou — the map', 'I | [iiø/vi V/vi] → vi | [{ii/IV} V/IV] → IV iii | [ii V] →'],
  ['Nichijou — as scored, 8 bars', 'I | [ii/vi {V/vi}] | vi | [{ii/IV} V/IV] | IV | I | ii {V/V} | Vsus4 V', 'row'],
  ['Lullaby changes (3/4, slash and borrowed chords)', 'IVmaj7 | V42 | IVmaj7 | V42 | iii7 | bIII°7 | ii7 | V | bVIImaj7 | vi7 | v7 | IVmaj7 | bVIImaj7 | vi7 | bVI7 | v7 V', 'row'],
  ['Diatonic walk up: I – ii – iii – IV', 'I ii iii IV | V vi vii° I'],
  ['Diatonic walk down: IV – iii – ii – I', 'IV iii ii I | vi V IV iii'],
  ['ii – V – I', 'ii V I'],
  ['Pop: I – V – vi – IV', 'I V vi IV'],
  ['50s: I – vi – IV – V', 'I vi IV V'],
  ['Circle of fifths', 'I IV vii° iii | vi ii V I'],
  ['Minor: i – ♭VI – ♭III – ♭VII', 'i VI III VII'],
  ['Andalusian', 'i VII VI V'],
  ['12-bar blues', 'I7 I7 I7 I7 | IV7 IV7 I7 I7 | V7 IV7 I7 V7'],
];
const VOICINGS: [Voicing, string, string][] = [
  ['root', 'Root', 'Root position: the root is the lowest note'],
  ['first', '1st', 'First inversion: the 3rd in the bass (I6, C/E)'],
  ['second', '2nd', 'Second inversion: the 5th in the bass (I64, C/G)'],
  ['smooth', 'Smooth', 'Voice leading: each chord takes the inversion closest to the one before'],
];
const PER: [Per, string, string][] = [
  ['bar', '1 bar', 'Each chord lasts a bar'],
  ['half', '½ bar', 'Each chord lasts half a bar'],
  ['beat', 'beat', 'Each chord lasts a beat'],
  ['row', 'row = bar', 'Each row (between | marks) is one bar; its chords share it equally'],
];

/** Key signature a number of semitones away, spelled with the fewer accidentals. */
function shiftKey(fifths: number, semis: number): number {
  const f = fifths + semis * 7;
  return ((((f + 6) % 12) + 12) % 12) - 6 === -6 ? 6 : ((((f + 6) % 12) + 12) % 12) - 6;
}

/** Chord-progression helper: type functions (roman numerals), see and hear the chords in the key, write them into the score. */
export function Progression() {
  const text = useStore((s) => s.prog);
  const project = useStore((s) => s.project);
  const flow = useStore((s) => activeFlow(s));
  const a = useStore(useShallow((s) => anchor(s)));
  const hasLabels = !!flow.harmony?.length;
  const keyboards = useStore((s) => !!activeLayout(s).opts.keyboards);
  const [minor, setMinor] = useState(false);
  const [sevenths, setSevenths] = useState(false);
  const [per, setPer] = useState<Per>('bar');
  const [notes, setNotes] = useState(true);
  const [voicing, setVoicing] = useState<Voicing>('root');
  const [pattern, setPattern] = useState<Pattern>('block');
  const [melody, setMelody] = useState<Form | null>(null);
  const [playing, setPlaying] = useState(-1);
  // key picked here; null = follow the score
  const [pick, setPick] = useState<number | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const mine = useStore((s) => s.progs);
  const [count, setCount] = useState(8);
  const [sec, setSec] = useState<1 | 2>(1);
  const [made, setMade] = useState<Generated | null>(null);
  const generate = () => {
    const g = generateProgression({ chords: count, secondary: sec, minor });
    setMade(g);
    setPer('bar');
    cmd.setProg(g.text);
  };
  const timers = useRef<number[]>([]);

  const bars = barMap(flow);
  const bar = barAt(bars, Math.min(a?.pos ?? 0, bars[bars.length - 1].start));
  const fifths = pick ?? bar.fifths;
  const key = { fifths, minor };
  const rows = useMemo(() => parseProgression(text, { fifths, minor }, sevenths, voicing), [text, fifths, minor, sevenths, voicing]);
  const chords = rows.flat().filter((x) => x.kind === 'chord');
  const ins = a ? staffInfo(project, a.staffKey).ins : undefined;

  const sound = (c: Chord, dur = 0.9) => {
    const v = voice(c, 55);
    audio.blip([midiOf(v.bass), ...v.hand.map(midiOf)], ins?.sound ?? 'piano', ins?.samples ?? 'piano', dur, 0.55);
  };
  const stop = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setPlaying(-1);
  };
  useEffect(() => stop, []);
  const play = () => {
    if (playing >= 0) return stop();
    const beat = 60 / tempoAtBar(flow, bar.index);
    const barSec = beat * bar.meter.num * (4 / bar.meter.den);
    let at = 0;
    let i = 0;
    for (const row of rows) {
      const inRow = row.filter((x) => x.kind === 'chord').length;
      const each = per === 'row' ? barSec / inRow : per === 'bar' ? barSec : per === 'half' ? barSec / 2 : barSec / bar.meter.num;
      for (const item of row) {
        if (item.kind !== 'chord') continue;
        const n = i++;
        timers.current.push(
          window.setTimeout(() => {
            setPlaying(n);
            sound(item.chord, each * 0.95);
          }, at * 1000),
        );
        at += each;
      }
    }
    timers.current.push(window.setTimeout(stop, at * 1000));
  };

  let n = -1;
  return (
    <section className="prog">
      <h3>
        Chord progression <em>{keyTitle(key)}</em>
      </h3>
      <textarea
        className="prog-input"
        value={text}
        rows={3}
        spellCheck={false}
        aria-label="Chord progression in roman numerals"
        placeholder="I vi IV V"
        onChange={(e) => cmd.setProg(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
      />
      <div className="prog-rows">
        {rows.map((row, r) => (
          <div key={r} className={`prog-row ${r > 0 ? 'cont' : ''} ${r === rows.length - 1 && row[row.length - 1]?.kind === 'arrow' ? 'loops' : ''}`}>
            {r > 0 && (
              <span className="prog-flow" aria-hidden title="continues from the row above">
                ↳
              </span>
            )}
            {row.map((item, i) => {
              if (item.kind === 'arrow')
                return (
                  <span key={i} className="prog-arrow">
                    →
                  </span>
                );
              if (item.kind === 'error')
                return (
                  <span key={i} className="prog-bad" title="Not a chord I can read">
                    {item.text}
                  </span>
                );
              const idx = ++n;
              return (
                <span key={i} className="prog-item">
                  {item.open && <i className="prog-mark">{item.open}</i>}
                  <button
                    className={`prog-chord ${item.chord.optional ? 'optional' : ''} ${playing === idx ? 'on' : ''}`}
                    onClick={() => sound(item.chord)}
                    title={`${item.chord.name} — ${item.chord.pitches.map((p) => 'CDEFGAB'[p.step] + ['𝄫', '♭', '', '♯', '𝄪'][p.alter + 2]).join(' ')}${item.chord.inv ? ` — ${INVERSION[item.chord.inv].toLowerCase()}` : ''}${item.chord.optional ? ' (optional)' : ''}`}
                  >
                    <b>{item.chord.roman}</b>
                    <small>{item.chord.name}</small>
                  </button>
                  {item.close && <i className="prog-mark">{item.close}</i>}
                </span>
              );
            })}
          </div>
        ))}
        {rows.length > 1 && rows[rows.length - 1][rows[rows.length - 1].length - 1]?.kind === 'arrow' && (
          <p className="prog-loop">↺ back to the start</p>
        )}
        {!rows.length && <p className="readout-note">Type roman numerals: upper case major, lower case minor.</p>}
      </div>
      <div className="prog-gen">
        <div className="prog-opts">
          <span className="prog-cap">Chords</span>
          <div className="seg small" role="group" aria-label="Number of chords">
            {[8, 12, 16].map((c) => (
              <button key={c} className={count === c ? 'on' : ''} onClick={() => setCount(c)}>
                {c}
              </button>
            ))}
          </div>
          <span className="prog-cap" title="Secondary dominants: V of another chord of the key">
            V/x
          </span>
          <div className="seg small" role="group" aria-label="Secondary dominants">
            {([1, 2] as const).map((c) => (
              <button key={c} className={sec === c ? 'on' : ''} onClick={() => setSec(c)}>
                {c}
              </button>
            ))}
          </div>
        </div>
        <button className="btn wide" onClick={generate} title="A new progression: 8+ chords, a cadence, and secondary dominants">
          <Dices size={14} /> Generate a progression
        </button>
        {made && made.text === text && (
          <p className="readout-note prog-made">
            Cadence: {made.cadence} · secondary: {made.secondary.join(', ')}
          </p>
        )}
      </div>
      <div className="prog-opts">
        <div className="seg small" role="group" aria-label="Mode">
          <button className={!minor ? 'on' : ''} onClick={() => setMinor(false)}>
            Major
          </button>
          <button className={minor ? 'on' : ''} onClick={() => setMinor(true)}>
            Minor
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={sevenths} onChange={(e) => setSevenths(e.target.checked)} />
          7ths
        </label>
      </div>
      <div className="prog-opts">
        <span className="prog-cap">Key</span>
        <select className="prog-preset" value={pick === null ? 'score' : String(pick)} aria-label="Key of the progression" onChange={(e) => setPick(e.target.value === 'score' ? null : +e.target.value)}>
          <option value="score">
            Score key here — {keyTitle({ fifths: bar.fifths, minor })}
          </option>
          {[0, 1, 2, 3, 4, 5, 6, 7, -1, -2, -3, -4, -5, -6, -7].map((f) => (
            <option key={f} value={f}>
              {noteName(tonicOf({ fifths: f, minor }))} {minor ? 'minor' : 'major'} · {f === 0 ? 'no sharps or flats' : `${Math.abs(f)} ${f > 0 ? 'sharp' : 'flat'}${Math.abs(f) > 1 ? 's' : ''}`}
            </option>
          ))}
        </select>
        <button className="icon-btn" title="Down a semitone" aria-label="Key down a semitone" onClick={() => setPick(shiftKey(fifths, -1))}>
          −
        </button>
        <button className="icon-btn" title="Up a semitone" aria-label="Key up a semitone" onClick={() => setPick(shiftKey(fifths, 1))}>
          +
        </button>
      </div>
      {pick !== null && pick !== bar.fifths && <p className="readout-note prog-keynote">Writing will also change the key signature to {keyTitle(key)} from bar {bar.index + 1}.</p>}
      <div className="prog-opts">
        <span className="prog-cap">Voicing</span>
        <div className="seg small" role="group" aria-label="Chord voicing">
          {VOICINGS.map(([k, label, tip]) => (
            <button key={k} title={tip} className={voicing === k ? 'on' : ''} onClick={() => setVoicing(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="prog-opts">
        <span className="prog-cap">Each chord</span>
        <div className="seg small" role="group" aria-label="Chord length">
          {PER.map(([k, label, tip]) => (
            <button key={k} title={tip} className={per === k ? 'on' : ''} onClick={() => setPer(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="prog-opts">
        <span className="prog-cap">Left hand</span>
        <div className="seg small" role="group" aria-label="Accompaniment pattern">
          {PATTERNS.map(([k, label, tip]) => (
            <button key={k} title={tip} className={pattern === k ? 'on' : ''} onClick={() => setPattern(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="prog-opts">
        <span className="prog-cap">Melody</span>
        <div className="seg small" role="group" aria-label="Melody structure">
          <button className={melody === null ? 'on' : ''} title="Chords only" onClick={() => setMelody(null)}>
            None
          </button>
          {FORMS.map(([k, label, tip]) => (
            <button key={k} title={tip} className={melody === k ? 'on' : ''} onClick={() => setMelody(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {melody && <p className="readout-note prog-keynote">{FORMS.find((f) => f[0] === melody)?.[2]}. Written in the right hand over the chords — write again for another one.</p>}
      <label className="check prog-notes">
        <input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} />
        Write the chords as notes too
      </label>
      <div className="prog-actions">
        <button className="btn" onClick={play} disabled={!chords.length}>
          {playing >= 0 ? <Square size={12} fill="currentColor" /> : <PlayIcon size={13} fill="currentColor" />} {playing >= 0 ? 'Stop' : 'Hear it'}
        </button>
        <button className="btn primary" disabled={!chords.length} onClick={() => cmd.writeProgression(text, { minor, sevenths, per, notes, fifths, voicing, melody: melody ?? undefined, pattern })}>
          Write at bar {bar.index + 1}
        </button>
        <button
          className={`icon-btn${keyboards ? ' on' : ''}`}
          aria-pressed={keyboards}
          aria-label="Piano keys under chord symbols"
          title="Piano keys under the staff: chord symbols with right-hand fingers, other bars with the keys their notes use"
          onClick={() => cmd.setOpt({ keyboards: !keyboards || undefined })}
        >
          <Piano size={15} />
        </button>
        {hasLabels && (
          <button className="icon-btn" aria-label="Remove chord labels from the score" title="Remove chord names and numerals from the score (notes stay)" onClick={cmd.clearHarmony}>
            <Eraser size={15} />
          </button>
        )}
      </div>
      <div className="prog-opts">
        <select
          className="prog-preset"
          value=""
          aria-label="Load a progression"
          onChange={(e) => {
            const v = e.target.value;
            if (v.startsWith('del:')) cmd.removeProg(v.slice(4));
            else if (v) {
              cmd.setProg(v);
              const preset = PRESETS.find((x) => x[1] === v);
              if (preset) setPer(preset[2] ?? 'bar');
            }
          }}
        >
          <option value="">Progressions…</option>
          <optgroup label="Library">
            {PRESETS.map(([label, value]) => (
              <option key={label} value={value}>
                {label}
              </option>
            ))}
          </optgroup>
          {mine.length > 0 && (
            <optgroup label="Mine">
              {mine.map((x) => (
                <option key={x.name} value={x.text}>
                  {x.name}
                </option>
              ))}
            </optgroup>
          )}
          {mine.length > 0 && (
            <optgroup label="Remove one of mine">
              {mine.map((x) => (
                <option key={x.name} value={`del:${x.name}`}>
                  ✕ {x.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <button className="btn" onClick={() => setNaming('')} title="Keep this progression under a name">
          Save
        </button>
      </div>
      {naming !== null && (
        <input
          className="prog-input prog-name"
          autoFocus
          value={naming}
          placeholder="Name it, then Enter"
          aria-label="Name for this progression"
          onChange={(e) => setNaming(e.target.value)}
          onBlur={() => setNaming(null)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && naming.trim()) cmd.saveProg(naming);
            if (e.key === 'Enter' || e.key === 'Escape') setNaming(null);
          }}
        />
      )}
      <button className="btn wide prog-example" onClick={() => cmd.newProject('lullaby')} title="Opens a new project: 3/4, chords and left hand written, right hand empty for the melody (your current project is replaced)">
        Open the lullaby chord study
      </button>
      <button className="btn wide prog-example" onClick={() => cmd.newProject('harmony')} title="Opens a new project (your current one is replaced — save it first if you need it)">
        Open the full written example
      </button>
      <p className="readout-note prog-help">
        <b>X/Y</b> = X in the key of Y · <b>[ ]</b> a cadence aimed at what follows · <b>{'{ }'}</b> optional · <b>→</b> resolves to · <b>|</b> new row, starts on a barline (or is one bar, with <i>row = bar</i>) · <b>ø ° + 7 maj7 add6 sus4</b>, <b>b</b>/<b>#</b> before a numeral · inversions <b>I6</b> (3rd in the bass) <b>I64</b> (5th) <b>V65 V43 V42</b>, or <b>I^3 I^5</b>.
      </p>
    </section>
  );
}
