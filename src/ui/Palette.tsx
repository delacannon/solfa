import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cmd } from '../store';
import { Kbd } from './bits';
import { commands } from './commands';
import { recentCommands, rememberCommand } from './recent';

function score(title: string, q: string): number {
  const t = title.toLowerCase();
  if (!q) return 1;
  const at = t.indexOf(q);
  if (at >= 0) return 100 - at;
  let i = 0;
  for (const ch of t) if (ch === q[i]) i++;
  return i === q.length ? 10 : 0;
}

export function Palette() {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const all = useMemo(commands, []);
  const list = useRef<HTMLDivElement>(null);
  const hits = useMemo(() => {
    const query = q.trim().toLowerCase();
    // nothing typed: the commands used last come first
    if (!query) {
      const recent = recentCommands().flatMap((id) => all.find((c) => c.id === id) ?? []);
      return [...recent.map((c) => ({ ...c, group: 'Recent' })), ...all.filter((c) => !recent.includes(c))];
    }
    return all
      .map((c) => ({ c, s: Math.max(score(c.title, query), score(c.group, query) / 2) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => (query ? b.s - a.s : 0))
      .map((x) => x.c);
  }, [all, q]);

  useEffect(() => setIdx(0), [q]);
  useEffect(() => {
    // scrollIntoView returns a promise in newer browsers; an effect must not return it
    void list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }, [idx]);

  const run = (i: number) => {
    const c = hits[i];
    cmd.togglePalette(false);
    if (c) rememberCommand(c.id);
    c?.run();
  };

  return (
    <div className="scrim" onPointerDown={() => cmd.togglePalette(false)}>
      <div className="palette" role="dialog" aria-label="Command palette" onPointerDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Search size={16} />
          <input
            autoFocus
            value={q}
            placeholder="Type a command…"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') (e.preventDefault(), setIdx((i) => Math.min(hits.length - 1, i + 1)));
              if (e.key === 'ArrowUp') (e.preventDefault(), setIdx((i) => Math.max(0, i - 1)));
              if (e.key === 'Enter') run(idx);
              if (e.key === 'Escape') cmd.togglePalette(false);
            }}
          />
          <Kbd>Esc</Kbd>
        </div>
        <div className="palette-list" ref={list}>
          {hits.map((c, i) => (
            <button key={c.id} className={i === idx ? 'on' : ''} onMouseMove={() => setIdx(i)} onClick={() => run(i)}>
              <span className="palette-group">{c.group}</span>
              <span className="palette-title">{c.title}</span>
              {c.keys && <Kbd>{c.keys}</Kbd>}
            </button>
          ))}
          {!hits.length && <p className="palette-empty">No command matches “{q}”.</p>}
        </div>
      </div>
    </div>
  );
}
