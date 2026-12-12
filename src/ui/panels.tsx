import { OTTAVA_TEXT, spanLabel } from '../model/spanners';
import { PROPS, commonProps, type ItemKind } from '../model/props';
import { CornerDownLeft, Download, FileDown, FileMusic, FolderOpen, Printer, Spline, Link2 } from 'lucide-react';
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { PAGES, dynGlyphs } from '../engine/layout';
import { describeDynamic } from '../model/dynamics';
import { keyLabel, pitchName, sortPitches } from '../model/pitch';
import { barAt, barMap, tempoAtBar } from '../model/time';
import { TPQ, type Artic, type Dynamic, type LayoutOptions, type PageSize, type TextFrame } from '../model/types';
import { activeFlow, activeLayout, anchor, cmd, locate, locateSpan, propScopeOf, selectedItems, staffInfo, useStore, type PopKind } from '../store';
import { file } from './actions';
import { DURS, Field, G, Glyph, Kbd, Tool, durName } from './bits';
import { Progression } from './Progression';

/* ───────────── Write: tool rail ───────────── */

const ARTICS: { a: Artic; glyph: string; keys?: string; dy: number }[] = [
  { a: 'staccato', glyph: G.staccato, keys: ']', dy: -4 },
  { a: 'accent', glyph: G.accent, keys: '[', dy: 0 },
  { a: 'tenuto', glyph: G.tenuto, keys: "'", dy: -4 },
  { a: 'marcato', glyph: G.marcato, keys: '\\', dy: 2 },
  { a: 'fermata', glyph: G.fermata, dy: 4 },
];

export function WriteRail() {
  const dur = useStore((s) => s.dur);
  const dotted = useStore((s) => s.dotted);
  const chord = useStore((s) => s.chord);
  const acc = useStore((s) => s.acc);
  const caret = useStore((s) => !!s.caret);
  const sel = useStore((s) => s.sel);
  const project = useStore((s) => s.project);
  const inputVoice = useStore((s) => s.voice);
  const grace = useStore((s) => s.grace);
  const first = sel[0] ? locate(project, sel[0])?.ev : undefined;
  const voice = !caret && first ? (first.voice ?? 0) : inputVoice;
  const selAlter = !caret && first ? first.pitches[0]?.alter : null;
  const artics = first?.artics ?? [];

  return (
    <aside className="rail" aria-label="Note tools">
      <Tool tip={caret ? 'Stop note input' : 'Start note input'} keys="Shift N" on={caret} className="tool-input" onClick={cmd.toggleInput}>
        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden>
          <path d="M11 2v18M7 2h8M7 20h8" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        </svg>
      </Tool>
      <div className="rail-sep" />
      {[...DURS].reverse().map((d) => (
        <Tool key={d.base} tip={`${d.name} note`} keys={d.key} on={dur === d.base} onClick={() => cmd.setDur(d.base)}>
          <Glyph code={d.glyph} dy={d.dy} />
        </Tool>
      ))}
      <div className="rail-sep" />
      <Tool tip="Rhythm dot" keys="." on={dotted} onClick={cmd.toggleDot}>
        <Glyph code={G.n4 + ' ' + G.dot} dy={9} scale={0.85} />
      </Tool>
      <Tool tip="Rest" keys="," disabled={!caret} onClick={cmd.inputRest}>
        <Glyph code={G.rest} dy={-2} />
      </Tool>
      <Tool tip="Chord mode — stack pitches" keys="Q" on={chord} onClick={cmd.toggleChord}>
        <svg width="26" height="26" viewBox="0 0 40 40" aria-hidden>
          {[10, 20, 30].map((y) => (
            <text key={y} x="20" y={y + 4} textAnchor="middle" fontFamily="Bravura" fontSize="26" fill="currentColor">
              {G.head}
            </text>
          ))}
        </svg>
      </Tool>
      <Tool tip="Triplet — three in the time of two" keys=";" disabled={!caret} onClick={cmd.triplet}>
        <span className="tool-text">3</span>
      </Tool>
      <Tool tip="Grace notes — lean on the note at the caret" keys="/" on={grace} disabled={!caret} onClick={cmd.toggleGrace}>
        <Glyph code={G.n8} dy={9} scale={0.62} />
      </Tool>
      <Tool
        tip={caret ? `Voice ${voice + 1} — next voice on this staff` : sel.length ? `Voice ${voice + 1} — move selection to next voice` : `Voice ${voice + 1}`}
        keys="V"
        on={voice > 0}
        onClick={() => cmd.setVoice(voice + 1)}
      >
        <span className="tool-text voice">
          <i>v</i>
          {voice + 1}
        </span>
      </Tool>
      <div className="rail-sep" />
      {(
        [
          [-1, G.flat, 'Flat', '-'],
          [0, G.natural, 'Natural', '0'],
          [1, G.sharp, 'Sharp', '='],
        ] as const
      ).map(([a, g, name, key]) => (
        <Tool key={name} tip={name} keys={key} on={caret ? acc === a : selAlter === a && a !== 0} onClick={() => cmd.setAcc(a)}>
          <Glyph code={g} dy={-2} scale={1.1} />
        </Tool>
      ))}
      <div className="rail-sep" />
      <Tool tip="Tie" keys="T" onClick={cmd.tie}>
        <Link2 size={18} strokeWidth={1.7} />
      </Tool>
      <Tool tip="Slur over selection" keys="S" onClick={cmd.slur}>
        <Spline size={18} strokeWidth={1.7} />
      </Tool>
      <div className="rail-sep" />
      {ARTICS.map((x) => (
        <Tool key={x.a} tip={x.a[0].toUpperCase() + x.a.slice(1)} keys={x.keys} on={artics.includes(x.a)} onClick={() => cmd.toggleArtic(x.a)}>
          <Glyph code={x.glyph} dy={x.dy} scale={1.15} />
        </Tool>
      ))}
    </aside>
  );
}

/* ───────────── Write: inspector ───────────── */

const TILES: { kind: PopKind; label: string; keys: string; icon: string; text?: boolean }[] = [
  { kind: 'key', label: 'Key', keys: 'Shift K', icon: G.sharp },
  { kind: 'meter', label: 'Meter', keys: 'Shift M', icon: '' },
  { kind: 'tempo', label: 'Tempo', keys: 'Shift T', icon: '' },
  { kind: 'dynamics', label: 'Dynamics', keys: 'Shift D', icon: G.mf },
  { kind: 'lyrics', label: 'Lyrics', keys: 'Shift L', icon: 'la', text: true },
  { kind: 'lines', label: 'Lines', keys: 'Shift O', icon: '\ue566' },
  { kind: 'bars', label: 'Bars', keys: 'Shift B', icon: '+', text: true },
];

const SHORTCUTS: [string, string][] = [
  ['Shift N', 'note input on / off'],
  ['A – G', 'enter pitch'],
  ['1 – 8', '128th … whole'],
  ['. , Q', 'dot · rest · chord'],
  ['0 - =', 'natural · flat · sharp'],
  ['T  S', 'tie · slur'],
  ['Alt ↑↓', 'move by step'],
  ['Ctrl Alt ↑↓', 'move by octave'],
  ['Space', 'play / stop'],
  ['Ctrl K', 'every command'],
];

export function WriteInspector() {
  const project = useStore((s) => s.project);
  const sel = useStore((s) => s.sel);
  const selDyn = useStore((s) => s.selDyn);
  const selSpan = useStore((s) => s.selSpan);
  const caret = useStore((s) => s.caret);
  const a = useStore(useShallow((s) => anchor(s)));
  const flow = useStore((s) => activeFlow(s));
  const bars = barMap(flow);
  const here = a ? barAt(bars, Math.min(a.pos, bars[bars.length - 1].start)) : bars[0];
  const hasSel = useStore((s) => s.sel.length > 0 || !!s.selDyn || !!s.selSpan);
  const first = sel[0] ? locate(project, sel[0]) : null;
  let dyn: { d: Dynamic; key: string } | null = null;
  if (selDyn) for (const [key, t] of Object.entries(flow.tracks)) for (const d of t.dynamics) if (d.id === selDyn) dyn = { d, key };
  const span = selSpan ? locateSpan(project, selSpan) : null;
  const where = (pos: number) => {
    const b = barAt(bars, Math.min(pos, bars[bars.length - 1].start + bars[bars.length - 1].len - 1));
    return `${b.index + 1}, beat ${+((pos - b.start) / TPQ + 1).toFixed(2)}`;
  };

  return (
    <aside className="inspector">
      <section>
        <h3>Notations</h3>
        <div className="tiles">
          {TILES.map((t) => (
            <button key={t.kind} className="tile" onClick={() => cmd.openPopover(t.kind)}>
              <span className={`tile-icon ${t.text ? 'as-text' : ''}`}>{t.icon}</span>
              <span className="tile-label">{t.label}</span>
              <Kbd>{t.keys}</Kbd>
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3>{caret ? 'Caret' : sel.length || selDyn || span ? 'Selection' : 'Here'}</h3>
        <div className="readout">
          {first && !caret ? (
            <>
              <p className="readout-big">{sel.length > 1 ? `${sel.length} notes` : sortPitches(first.ev.pitches).map(pitchName).join(' · ')}</p>
              <dl>
                <dt>Value</dt>
                <dd>{durName(first.ev.dur)}</dd>
                <dt>Staff</dt>
                <dd>{staffInfo(project, first.key).player?.name}</dd>
                <dt>Bar</dt>
                <dd>
                  {here.index + 1}, beat {+((first.ev.pos - here.start) / TPQ + 1).toFixed(2)}
                </dd>
              </dl>
            </>
          ) : dyn ? (
            <>
              <p className="readout-big readout-dyn">
                <span className="dyn-glyph">{dynGlyphs(dyn.d.text)}</span> {describeDynamic(dyn.d.text).name}
              </p>
              <p className="readout-note readout-meaning">{describeDynamic(dyn.d.text).meaning}</p>
              <dl>
                <dt>Staff</dt>
                <dd>{staffInfo(project, dyn.key).player?.name}</dd>
                <dt>Bar</dt>
                <dd>
                  {barAt(bars, dyn.d.pos).index + 1}, beat {+((dyn.d.pos - barAt(bars, dyn.d.pos).start) / TPQ + 1).toFixed(2)}
                </dd>
                <dt>Plays</dt>
                <dd>from here until the next dynamic</dd>
              </dl>
              <p className="readout-note">
                <Kbd>Del</Kbd> removes it · <Kbd>Shift D</Kbd> adds another
              </p>
            </>
          ) : span ? (
            <>
              <p className="readout-big">{spanLabel(span.sp)}</p>
              <dl>
                <dt>Staff</dt>
                <dd>{staffInfo(project, span.key).player?.name}</dd>
                <dt>From</dt>
                <dd>bar {where(span.sp.from)}</dd>
                <dt>To</dt>
                <dd>bar {where(span.sp.to)}</dd>
              </dl>
              {span.sp.kind === 'hairpin' && (
                <div className="seg">
                  <button className={span.sp.cresc ? 'on' : ''} onClick={() => cmd.editSpan({ cresc: true })}>
                    Cresc. &lt;
                  </button>
                  <button className={!span.sp.cresc ? 'on' : ''} onClick={() => cmd.editSpan({ cresc: false })}>
                    Dim. &gt;
                  </button>
                  <button className={span.sp.niente ? 'on' : ''} onClick={() => cmd.editSpan({ niente: !span.sp.niente })}>
                    niente
                  </button>
                </div>
              )}
              {span.sp.kind === 'ottava' && (
                <div className="seg">
                  {[2, 1, -1, -2].map((o) => (
                    <button key={o} className={(span.sp.octaves ?? 1) === o ? 'on' : ''} onClick={() => cmd.editSpan({ octaves: o })}>
                      {OTTAVA_TEXT[o]}
                    </button>
                  ))}
                </div>
              )}
              <p className="readout-note">
                <Kbd>Alt ←/→</Kbd> moves · <Kbd>Shift Alt ←/→</Kbd> length · <Kbd>Del</Kbd> removes
              </p>
            </>
          ) : selDyn ? (
            <p className="readout-note">Dynamic selected — press Delete to remove it.</p>
          ) : (
            <>
              <p className="readout-big">Bar {here.index + 1}</p>
              <dl>
                <dt>Key</dt>
                <dd>{keyLabel(here.fifths)}</dd>
                <dt>Meter</dt>
                <dd>
                  {here.meter.num}/{here.meter.den}
                </dd>
                <dt>Tempo</dt>
                <dd>♩ = {tempoAtBar(flow, here.index)}</dd>
                {a && (
                  <>
                    <dt>Staff</dt>
                    <dd>{staffInfo(project, a.staffKey).player?.name}</dd>
                  </>
                )}
              </dl>
              {!caret && (
                <p className="readout-note">
                  Double-click a bar or press <Kbd>Shift N</Kbd> to write.
                </p>
              )}
            </>
          )}
        </div>
      </section>

      {hasSel && <Properties />}
      <Progression />
      <section>
        <h3>Keys worth knowing</h3>
        <ul className="cheats">
          {SHORTCUTS.map(([k, d]) => (
            <li key={k}>
              <Kbd>{k}</Kbd>
              <span>{d}</span>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}

/** Per-item overrides of the engraver's choices, for whatever is selected. */
export function Properties() {
  const project = useStore((s) => s.project);
  const layoutId = useStore((s) => s.layoutId);
  const scope = useStore((s) => propScopeOf(s));
  const explicit = useStore((s) => s.propScope);
  const sel = useStore((s) => s.sel);
  const selDyn = useStore((s) => s.selDyn);
  const selSpan = useStore((s) => s.selSpan);
  const items = useMemo(() => selectedItems(useStore.getState()), [sel, selDyn, selSpan, project]);
  if (!items.length) return null;
  const kinds = new Set<ItemKind>(items.map((x) => x.kind));
  const specs = PROPS.filter((sp) => items.every((x) => sp.kinds.includes(x.kind)));
  const ids = items.map((x) => x.id);
  const set = commonProps(project, layoutId, ids, scope);
  const eff = commonProps(project, layoutId, ids, 'effective');
  if (!specs.length) return null;
  return (
    <section>
      <h3>Properties</h3>
      <Field label="Apply to" value="">
        <div className="seg" title="Globally: every layout. This layout: the one on screen (parts differ from the score this way)">
          <button className={scope === 'global' ? 'on' : ''} onClick={() => cmd.setPropScope(explicit === 'global' ? null : 'global')}>
            Globally
          </button>
          <button className={scope === 'local' ? 'on' : ''} onClick={() => cmd.setPropScope(explicit === 'local' ? null : 'local')}>
            This layout
          </button>
        </div>
      </Field>
      {specs.map((sp) => {
        const val = set[sp.key];
        const effective = eff[sp.key];
        if (sp.type === 'enum')
          return (
            <Field key={sp.key} label={sp.label} value="">
              <div className="seg">
                {sp.options!.map((o) => (
                  <button key={o.value} className={val === o.value ? 'on' : ''} onClick={() => cmd.setProps({ [sp.key]: val === o.value ? undefined : o.value })}>
                    {o.label}
                  </button>
                ))}
                <button className={val === undefined ? 'on' : ''} onClick={() => cmd.setProps({ [sp.key]: undefined })}>
                  Auto
                </button>
              </div>
            </Field>
          );
        if (sp.type === 'bool')
          return (
            <label key={sp.key} className="check">
              <input type="checkbox" checked={!!effective} onChange={(e) => cmd.setProps({ [sp.key]: e.target.checked || undefined })} />
              {sp.label}
            </label>
          );
        return (
          <Field key={sp.key} label={sp.label} value={typeof effective === 'number' ? `${effective}` : '0'}>
            <input
              type="range"
              min={-40}
              max={40}
              step={0.5}
              value={typeof effective === 'number' ? effective : 0}
              onChange={(e) => cmd.setProps({ [sp.key]: Number(e.target.value) || undefined })}
            />
          </Field>
        );
      })}
      <div className="row-2">
        {(kinds.has('note') || kinds.has('slur')) && (
          <button className="btn" onClick={() => cmd.flip()} title="Stems or a slur's curve to the other side">
            Flip <Kbd>F</Kbd>
          </button>
        )}
        <button className="btn" onClick={() => cmd.resetProps()}>Reset all</button>
      </div>
      <p className="readout-note">In Engrave mode the arrow keys move the selection; edits there stay in this layout.</p>
    </section>
  );
}

/* ───────────── Engrave ───────────── */

function Slider({ label, k, min, max, step, unit, opts }: { label: string; k: keyof LayoutOptions; min: number; max: number; step: number; unit: string; opts: LayoutOptions }) {
  const v = opts[k] as number;
  return (
    <Field label={label} value={`${+v.toFixed(2)}${unit}`}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={v}
        style={{ ['--fill' as string]: `${((v - min) / (max - min)) * 100}%` }}
        onPointerDown={() => cmd.setOpt({ [k]: v })}
        onChange={(e) => cmd.setOpt({ [k]: +e.target.value }, false)}
      />
    </Field>
  );
}

function PageControls({ opts }: { opts: LayoutOptions }) {
  return (
    <>
      <Field label="Paper">
        <div className="seg">
          {(Object.keys(PAGES) as PageSize[]).map((p) => (
            <button key={p} className={opts.page === p ? 'on' : ''} onClick={() => cmd.setOpt({ page: p })}>
              {p}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Orientation">
        <div className="seg">
          <button className={!opts.landscape ? 'on' : ''} onClick={() => cmd.setOpt({ landscape: false })}>
            Portrait
          </button>
          <button className={opts.landscape ? 'on' : ''} onClick={() => cmd.setOpt({ landscape: true })}>
            Landscape
          </button>
        </div>
      </Field>
    </>
  );
}

export function EngraveInspector() {
  const layout = useStore((s) => activeLayout(s));
  const flow = useStore((s) => activeFlow(s));
  const a = useStore(useShallow((s) => anchor(s)));
  const o = layout.opts;
  const bar = a ? barAt(barMap(flow), a.pos).index : 0;
  const broken = flow.breaks.includes(bar);
  return (
    <aside className="inspector">
      <Properties />
      <section>
        <h3>Page</h3>
        <PageControls opts={o} />
        <Slider label="Margins" k="margin" min={6} max={30} step={0.5} unit=" mm" opts={o} />
      </section>
      <section>
        <h3>Staves</h3>
        <Slider label="Staff size" k="staffSize" min={3.5} max={9.5} step={0.1} unit=" mm" opts={o} />
        <Slider label="Staff gap" k="staffGap" min={3} max={14} step={0.25} unit=" sp" opts={o} />
        <Slider label="System gap" k="systemGap" min={4} max={20} step={0.25} unit=" sp" opts={o} />
      </section>
      <section>
        <h3>Spacing & casting-off</h3>
        <Slider label="Note spacing" k="spacing" min={0.6} max={1.8} step={0.02} unit="×" opts={o} />
        <Field label="Bars per system" value={o.barsPerSystem ? String(o.barsPerSystem) : 'auto'}>
          <div className="seg">
            {[0, 2, 3, 4, 5, 6, 8].map((n) => (
              <button key={n} className={o.barsPerSystem === n ? 'on' : ''} onClick={() => cmd.setOpt({ barsPerSystem: n })}>
                {n || 'Auto'}
              </button>
            ))}
          </div>
        </Field>
        <label className="check">
          <input type="checkbox" checked={o.barNumbers} onChange={(e) => cmd.setOpt({ barNumbers: e.target.checked })} />
          Bar numbers at system starts
        </label>
        <label className="check" title="Two players of the same single-staff instrument share one staff (upper / lower voice). Condensed staves are engraved from the parts — edit there.">
          <input type="checkbox" checked={!!o.condensed} onChange={(e) => cmd.setOpt({ condensed: e.target.checked || undefined })} />
          Condense identical instruments
        </label>
        <label className="check" title="Section players with div. passages engraved as two staves (div. 1 = voice 1, div. 2 = voice 2); edit on the single section staff">
          <input type="checkbox" checked={!!o.divisi} onChange={(e) => cmd.setOpt({ divisi: e.target.checked || undefined })} />
          Divisi as separate staves
        </label>
        <label className="check" title="One octave of piano keys under the staff: each chord symbol's notes with right-hand fingers numbered from the root; bars without a chord symbol show the keys their notes use">
          <input type="checkbox" checked={!!o.keyboards} onChange={(e) => cmd.setOpt({ keyboards: e.target.checked || undefined })} />
          Piano keys under the staff
        </label>
        <label className="check" title="Clarinets, horns, saxophones… shown as the player reads them, with their own key signature">
          <input type="checkbox" checked={!!o.transposed} onChange={(e) => cmd.setOpt({ transposed: e.target.checked })} />
          Transposed pitch (off = concert pitch)
        </label>
      </section>
      <section>
        <h3>Header, footer & frames</h3>
        <Field label="Header (pages 2+)" value="">
          <input className="text-input" defaultValue={o.header ?? ''} placeholder="{title} — {layout}" onBlur={(e) => cmd.setOpt({ header: e.target.value || undefined })} />
        </Field>
        <Field label="Footer" value="">
          <input className="text-input" defaultValue={o.footer ?? ''} placeholder="{composer}" onBlur={(e) => cmd.setOpt({ footer: e.target.value || undefined })} />
        </Field>
        {(o.frames ?? []).map((fr, i) => (
          <div key={fr.id} className="frame-row">
            <input
              className="text-input"
              defaultValue={fr.text}
              onBlur={(e) => cmd.setOpt({ frames: o.frames!.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })}
            />
            <select value={fr.size} onChange={(e) => cmd.setOpt({ frames: o.frames!.map((x, j) => (j === i ? { ...x, size: e.target.value as TextFrame['size'] } : x)) })}>
              <option value="title">Title</option>
              <option value="text">Text</option>
              <option value="small">Small</option>
            </select>
            <input
              type="number"
              min={0}
              title="Page (0 = every page)"
              value={fr.page}
              onChange={(e) => cmd.setOpt({ frames: o.frames!.map((x, j) => (j === i ? { ...x, page: Math.max(0, +e.target.value) } : x)) })}
            />
            <button className="btn" title="Remove" onClick={() => cmd.setOpt({ frames: o.frames!.filter((_, j) => j !== i) })}>
              ×
            </button>
            <label className="frame-slider">
              x
              <input type="range" min={0.05} max={0.95} step={0.01} value={fr.x} onChange={(e) => cmd.setOpt({ frames: o.frames!.map((x, j) => (j === i ? { ...x, x: +e.target.value } : x)) }, false)} />
            </label>
            <label className="frame-slider">
              y
              <input type="range" min={0.03} max={0.97} step={0.01} value={fr.y} onChange={(e) => cmd.setOpt({ frames: o.frames!.map((x, j) => (j === i ? { ...x, y: +e.target.value } : x)) }, false)} />
            </label>
          </div>
        ))}
        <button className="btn wide" onClick={() => cmd.setOpt({ frames: [...(o.frames ?? []), { id: `fr${Date.now().toString(36)}`, page: 1, x: 0.5, y: 0.5, text: 'Text', size: 'text' as const }] })}>
          Add text frame
        </button>
        <p className="readout-note">Tokens: {'{title} {subtitle} {composer} {layout} {page}'}</p>
      </section>
      <section>
        <h3>System break</h3>
        <button className="btn wide" disabled={bar === 0} onClick={cmd.toggleBreak}>
          <CornerDownLeft size={15} />
          {broken ? `Remove break before bar ${bar + 1}` : `Break system before bar ${bar + 1}`}
          <Kbd>Shift S</Kbd>
        </button>
        <p className="readout-note">
          Click any bar to choose where the break goes. <Kbd>Alt ←/→</Kbd> widens / narrows the clicked bar. Options apply to “{layout.name}” only.
        </p>
      </section>
    </aside>
  );
}

/* ───────────── Print ───────────── */

export function PrintInspector() {
  const project = useStore((s) => s.project);
  const layout = useStore((s) => activeLayout(s));
  return (
    <aside className="inspector">
      <section>
        <h3>Layout to print</h3>
        <div className="list">
          {project.layouts.map((l) => (
            <button key={l.id} className={`row ${l.id === layout.id ? 'on' : ''}`} onClick={() => cmd.setLayout(l.id)}>
              <span className="row-dot" />
              <span>{l.name}</span>
              <span className="row-meta">{l.kind}</span>
            </button>
          ))}
        </div>
      </section>
      <section>
        <h3>Paper</h3>
        <PageControls opts={layout.opts} />
      </section>
      <section>
        <h3>Output</h3>
        <button className="btn primary wide" onClick={() => window.print()}>
          <Printer size={15} /> Print / save as PDF <Kbd>Ctrl P</Kbd>
        </button>
        <button className="btn wide" onClick={file.musicXml}>
          <FileMusic size={15} /> Export MusicXML
        </button>
        <button className="btn wide" onClick={file.midi}>
          <FileDown size={15} /> Export MIDI
        </button>
        <button className="btn wide" onClick={file.save}>
          <Download size={15} /> Save project file <Kbd>Ctrl S</Kbd>
        </button>
        <button className="btn wide" onClick={() => void file.open()}>
          <FolderOpen size={15} /> Open project file… <Kbd>Ctrl O</Kbd>
        </button>
        <p className="readout-note">PDF is vector and uses the exact paper size. In the print dialog choose “Save as PDF” and turn headers/footers off.</p>
      </section>
    </aside>
  );
}
