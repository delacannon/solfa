import { TPQ } from '../model/types';
import { ArrowDown, ArrowUp, Copy, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { useState } from 'react';
import { FAMILIES, INSTRUMENTS, instrument } from '../model/instruments';
import { keyLabel, parseKey } from '../model/pitch';
import { barMap } from '../model/time';
import { cmd, toast, useStore } from '../store';
import { Editable } from './bits';

/** A flow's opening settings, each editable in place. Changes further into the music are made in Write. */
function FlowFields({ id, bars, meter, keyName, bpm, text, pickup }: { id: string; bars: number; meter: string; keyName: string; bpm: number; text: string; pickup: number }) {
  const field = (label: string, value: string, width: number, apply: (v: string) => boolean, hint: string) => (
    <label className="flow-field" title={hint}>
      <span>{label}</span>
      <Editable
        className="flow-input"
        value={value}
        style={{ width }}
        onCommit={(v) => {
          if (!apply(v.trim())) toast(`Not understood — ${hint}`, 3500);
        }}
      />
    </label>
  );
  return (
    <div className="flow-fields" onClick={(e) => e.stopPropagation()}>
      {field('Bars', String(bars), 52, (v) => /^\d{1,3}$/.test(v) && +v >= 1 && (cmd.editFlow(id, { bars: +v }), true), 'a number of bars, 1–999')}
      {field(
        'Time',
        meter,
        52,
        (v) => {
          const m = /^(\d{1,2})\s*\/\s*(1|2|4|8|16)$/.exec(v);
          return !!m && +m[1] >= 1 && +m[1] <= 24 && (cmd.editFlow(id, { meter: [+m[1], +m[2]] }), true);
        },
        'beats / unit, like 3/4 or 6/8',
      )}
      {field(
        'Key',
        keyName,
        88,
        (v) => {
          const f = parseKey(v.replace(/\s*major$/i, '').replace(/\s*minor$/i, 'm').replace('♯', '#').replace('♭', 'b'));
          return f !== null && (cmd.editFlow(id, { fifths: f }), true);
        },
        'a key like D, Bb, F#m — or 3# / 2b',
      )}
      {field('♩ =', String(bpm), 52, (v) => /^\d{2,3}$/.test(v) && +v >= 20 && +v <= 300 && (cmd.editFlow(id, { bpm: +v }), true), 'beats per minute, 20–300')}
      {field(
        'Pickup',
        pickup ? String(+(pickup / TPQ).toFixed(3)) : '0',
        52,
        (v) => /^\d*\.?\d+$/.test(v) && (cmd.editFlow(id, { pickup: +v * TPQ }), true),
        'length of a short first bar in quarter notes — 1, 1.5 … (0 for none)',
      )}
      {field('Marking', text, 110, (v) => (cmd.editFlow(id, { tempoText: v }), true), 'tempo words, like Andante (empty for none)')}
    </div>
  );
}

function InstrumentPicker({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const hits = INSTRUMENTS.filter((i) => `${i.name} ${i.family}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="scrim" onPointerDown={onClose}>
      <div className="picker" role="dialog" aria-label="Add player" onPointerDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Search size={16} />
          <input
            autoFocus
            value={q}
            placeholder="Which instrument?"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && hits[0]) (cmd.addPlayer(hits[0].id), onClose());
            }}
          />
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="picker-body">
          {FAMILIES.map((fam) => {
            const list = hits.filter((i) => i.family === fam);
            if (!list.length) return null;
            return (
              <div key={fam} className="picker-fam">
                <h4>{fam}</h4>
                {list.map((i) => (
                  <button key={i.id} onClick={() => (cmd.addPlayer(i.id), onClose())}>
                    <span>{i.name}</span>
                    <span className="row-meta">{i.samples ? '● sampled' : 'synth'}</span>
                  </button>
                ))}
              </div>
            );
          })}
          {!hits.length && <p className="palette-empty">Nothing called “{q}” yet.</p>}
        </div>
      </div>
    </div>
  );
}

export function Setup() {
  const project = useStore((s) => s.project);
  const layoutId = useStore((s) => s.layoutId);
  const flowId = useStore((s) => s.flowId);
  const [picking, setPicking] = useState(false);
  const layout = project.layouts.find((l) => l.id === layoutId) ?? project.layouts[0];

  return (
    <div className="setup">
      <header className="setup-head">
        <div>
          <span className="eyebrow">Project</span>
          <Editable className="setup-title" value={project.title} placeholder="Title" onCommit={(title) => cmd.setInfo({ title })} />
          <Editable className="setup-sub" value={project.subtitle} placeholder="Subtitle" onCommit={(subtitle) => cmd.setInfo({ subtitle })} />
        </div>
        <div className="setup-by">
          <span className="eyebrow">Composer</span>
          <Editable value={project.composer} placeholder="Who wrote it?" onCommit={(composer) => cmd.setInfo({ composer })} />
        </div>
      </header>

      <div className="setup-cols">
        <section className="col">
          <div className="col-head">
            <h2>
              Players <em>{project.players.length}</em>
            </h2>
            <button className="btn primary" onClick={() => setPicking(true)}>
              <Plus size={15} /> Add player
            </button>
          </div>
          <p className="col-note">Who performs. Each player holds an instrument and gets a part.</p>
          {project.players.map((p, i) => {
            const ins = instrument(p.instrumentId);
            const inLayout = layout.playerIds.includes(p.id);
            return (
              <article key={p.id} className={`card ${inLayout ? 'linked' : ''}`} style={{ animationDelay: `${i * 40}ms` }}>
                <span className="card-num">{String(i + 1).padStart(2, '0')}</span>
                <div className="card-main">
                  <Editable value={p.name} onCommit={(name) => name.trim() && cmd.patchPlayer(p.id, { name: name.trim() })} />
                  <span className="card-meta">
                    {ins.family} · {ins.staves.length > 1 ? 'grand staff' : `${ins.staves[0]} clef`} · abbr.{' '}
                    <Editable className="inline" value={p.abbr} onCommit={(abbr) => cmd.patchPlayer(p.id, { abbr })} />
                    {p.section ? ' · section' : ''}
                  </span>
                </div>
                <div className="card-actions">
                  <button
                    className={`icon-btn ${p.section ? 'on' : ''}`}
                    aria-pressed={!!p.section}
                    aria-label={p.section ? `${p.name} is a section` : `Make ${p.name} a section`}
                    title={p.section ? 'Section player (several people) — click for a single player' : 'Single player — click for a section (several people; sections can divide)'}
                    onClick={() => cmd.patchPlayer(p.id, { section: !p.section || undefined })}
                  >
                    <Users size={15} />
                  </button>
                  <button className="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => cmd.movePlayer(p.id, -1)}>
                    <ArrowUp size={15} />
                  </button>
                  <button className="icon-btn" aria-label="Move down" disabled={i === project.players.length - 1} onClick={() => cmd.movePlayer(p.id, 1)}>
                    <ArrowDown size={15} />
                  </button>
                  <button className="icon-btn danger" aria-label={`Remove ${p.name}`} onClick={() => cmd.removePlayer(p.id)}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            );
          })}
        </section>

        <section className="col">
          <div className="col-head">
            <h2>
              Flows <em>{project.flows.length}</em>
            </h2>
            <button className="btn" onClick={cmd.addFlow}>
              <Plus size={15} /> Add flow
            </button>
          </div>
          <p className="col-note">Separate spans of music — movements, songs, exercises.</p>
          {project.flows.map((f, i) => {
            const b = barMap(f)[0];
            return (
              <article key={f.id} className={`card ${f.id === flowId ? 'on' : ''}`} onClick={() => cmd.setFlow(f.id)} style={{ animationDelay: `${i * 40}ms` }}>
                <span className="card-num">{String(i + 1).padStart(2, '0')}</span>
                <div className="card-main">
                  <Editable value={f.title} placeholder={`Flow ${i + 1}`} onCommit={(t) => cmd.renameFlow(f.id, t)} />
                  <FlowFields
                    id={f.id}
                    bars={f.bars}
                    meter={`${b.meter.num}/${b.meter.den}`}
                    keyName={keyLabel(b.fifths).split(' / ')[0]}
                    bpm={f.tempos.find((t) => t.bar === 0)?.bpm ?? 96}
                    text={f.tempos.find((t) => t.bar === 0)?.text ?? ''}
                    pickup={f.pickup ?? 0}
                  />
                </div>
                <div className="card-actions">
                  <button className="icon-btn" aria-label="Duplicate flow" onClick={(e) => (e.stopPropagation(), cmd.duplicateFlow(f.id))}>
                    <Copy size={15} />
                  </button>
                  <button className="icon-btn danger" aria-label="Remove flow" onClick={(e) => (e.stopPropagation(), cmd.removeFlow(f.id))}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            );
          })}
        </section>

        <section className="col">
          <div className="col-head">
            <h2>
              Layouts <em>{project.layouts.length}</em>
            </h2>
            <button className="btn" onClick={cmd.addLayout}>
              <Plus size={15} /> Add layout
            </button>
          </div>
          <p className="col-note">Pages made from the same music. Select one, then tick who appears in it.</p>
          {project.layouts.map((l, i) => (
            <article key={l.id} className={`card ${l.id === layout.id ? 'on' : ''}`} onClick={() => cmd.setLayout(l.id)} style={{ animationDelay: `${i * 40}ms` }}>
              <span className={`card-kind k-${l.kind}`}>{l.kind}</span>
              <div className="card-main">
                <Editable value={l.name} onCommit={(n) => n.trim() && cmd.renameLayout(l.id, n.trim())} />
                {l.id === layout.id ? (
                  <div className="chips" onClick={(e) => e.stopPropagation()}>
                    {project.players.map((p) => (
                      <label key={p.id} className={`chip ${l.playerIds.includes(p.id) ? 'on' : ''}`}>
                        <input type="checkbox" checked={l.playerIds.includes(p.id)} onChange={() => cmd.toggleLayoutPlayer(l.id, p.id)} />
                        {p.name}
                      </label>
                    ))}
                  </div>
                ) : (
                  <span className="card-meta">
                    {l.playerIds.length} player{l.playerIds.length === 1 ? '' : 's'} · {l.opts.page} · {l.opts.staffSize} mm staff
                  </span>
                )}
              </div>
              <div className="card-actions">
                {l.kind === 'custom' && (
                  <button className="icon-btn danger" aria-label="Remove layout" onClick={(e) => (e.stopPropagation(), cmd.removeLayout(l.id))}>
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </article>
          ))}
        </section>
      </div>
      {picking && <InstrumentPicker onClose={() => setPicking(false)} />}
    </div>
  );
}
