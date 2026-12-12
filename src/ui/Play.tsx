import { WHOLE } from '../model/types';
import { useEffect, useMemo, useRef } from 'react';
import { blip } from '../audio/player';
import { instrument } from '../model/instruments';
import { midiOf } from '../model/pitch';
import { barMap, flowLength } from '../model/time';
import { activeFlow, cmd, useStore } from '../store';
import { useMedia } from './bits';

const PX = 0.3; // px per tick
const LANE = 132;

export function Play() {
  const project = useStore((s) => s.project);
  const flow = useStore((s) => activeFlow(s));
  const playPos = useStore((s) => s.playPos);
  const playing = useStore((s) => s.playing);
  const sel = useStore((s) => s.sel);
  const bars = useMemo(() => barMap(flow), [flow]);
  const total = flowLength(bars);
  const scroller = useRef<HTMLDivElement>(null);
  const anySolo = project.players.some((p) => p.solo);
  // phones: a slim column of names leaves room for the notes
  const HEAD = useMedia('(max-width: 600px)') ? 124 : 232;

  useEffect(() => {
    const el = scroller.current;
    if (!el || playPos == null || !playing) return;
    const x = playPos * PX;
    if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - HEAD - 80) el.scrollTo({ left: Math.max(0, x - 80), behavior: 'smooth' });
  }, [playPos, playing, HEAD]);

  const seek = (clientX: number, el: HTMLElement) => {
    const pos = Math.max(0, Math.min(total - 1, (clientX - el.getBoundingClientRect().left) / PX));
    const bar = bars.findLast((b) => b.start <= pos) ?? bars[0];
    const beat = WHOLE / bar.meter.den;
    if (playing) cmd.stop();
    useStore.setState({ playPos: bar.start + Math.floor((pos - bar.start) / beat) * beat, sel: [], spot: null, caret: null });
  };

  return (
    <div className="play" ref={scroller}>
      <div className="play-grid" style={{ width: HEAD + total * PX + 60 }}>
        <div className="ruler" style={{ marginLeft: HEAD }} onPointerDown={(e) => seek(e.clientX, e.currentTarget)}>
          {bars.map((b) => (
            <span key={b.index} style={{ left: b.start * PX, width: b.len * PX }}>
              {b.index + 1}
            </span>
          ))}
        </div>
        {project.players.map((pl, pi) => {
          const ins = instrument(pl.instrumentId);
          const events = ins.staves.flatMap((_, si) => flow.tracks[`${pl.id}:${si}`]?.events ?? []);
          const midis = events.flatMap((e) => e.pitches.map(midiOf));
          const lo = Math.min(...midis, 60) - 3;
          const hi = Math.max(...midis, 72) + 3;
          const rowH = Math.min(9, (LANE - 12) / (hi - lo + 1));
          const silent = pl.mute || (anySolo && !pl.solo);
          return (
            <div key={pl.id} className={`lane ${silent ? 'silent' : ''}`} style={{ height: LANE, animationDelay: `${pi * 50}ms` }}>
              <div className="lane-head" style={{ width: HEAD }}>
                <div className="lane-title">
                  <span className="lane-name">{pl.name}</span>
                  <span className="lane-sound">{ins.samples ? 'sampled' : `synth · ${ins.sound}`}</span>
                </div>
                <div className="lane-ctl">
                  <button className={`ms ${pl.mute ? 'on-m' : ''}`} aria-pressed={pl.mute} aria-label={`Mute ${pl.name}`} onClick={() => cmd.patchPlayer(pl.id, { mute: !pl.mute }, false)}>
                    M
                  </button>
                  <button className={`ms ${pl.solo ? 'on-s' : ''}`} aria-pressed={pl.solo} aria-label={`Solo ${pl.name}`} onClick={() => cmd.patchPlayer(pl.id, { solo: !pl.solo }, false)}>
                    S
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={pl.volume}
                    aria-label={`${pl.name} volume`}
                    style={{ ['--fill' as string]: `${pl.volume * 100}%` }}
                    onChange={(e) => cmd.patchPlayer(pl.id, { volume: +e.target.value }, false)}
                  />
                  <span className="lane-vol">{Math.round(pl.volume * 100)}</span>
                </div>
              </div>
              <svg className="roll" width={total * PX} height={LANE} onPointerDown={(e) => e.target === e.currentTarget && seek(e.clientX, e.currentTarget as unknown as HTMLElement)}>
                {bars.map((b) => (
                  <g key={b.index}>
                    <rect className={b.index % 2 ? 'bar odd' : 'bar'} x={b.start * PX} width={b.len * PX} height={LANE} />
                    {Array.from({ length: b.meter.num - 1 }, (_, k) => (
                      <line key={k} className="beat" x1={(b.start + ((k + 1) * b.len) / b.meter.num) * PX} x2={(b.start + ((k + 1) * b.len) / b.meter.num) * PX} y2={LANE} />
                    ))}
                  </g>
                ))}
                {events.map((e) =>
                  e.pitches.map((p, k) => {
                    const m = midiOf(p);
                    return (
                      <rect
                        key={e.id + k}
                        className={`note ${sel.includes(e.id) ? 'sel' : ''}`}
                        x={e.pos * PX + 0.5}
                        y={6 + (hi - m) * rowH}
                        width={Math.max(3, e.dur * PX - 1.5)}
                        height={Math.max(3, rowH - 1)}
                        rx={2}
                        onPointerDown={(ev) => {
                          ev.stopPropagation();
                          blip([m], ins.sound, ins.samples);
                          useStore.setState({ sel: [e.id], caret: null, spot: null });
                        }}
                      />
                    );
                  }),
                )}
              </svg>
            </div>
          );
        })}
        {playPos != null && <div className="roll-head" style={{ left: HEAD + playPos * PX }} />}
      </div>
    </div>
  );
}
