import { useEffect, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import { TPQ, val } from '../model/types';

/** A SMuFL glyph from the music font, optically centred in a square. */
export function Glyph({ code, size = 26, dy = 0, scale = 1 }: { code: string; size?: number; dy?: number; scale?: number }) {
  return (
    <svg className="glyph" width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      <text x="20" y={24 + dy} textAnchor="middle" fontFamily="Bravura" fontSize={34 * scale} fill="currentColor">
        {code}
      </text>
    </svg>
  );
}

export const G = {
  n128: '',
  n64: '',
  n32: '',
  n16: '',
  n8: '',
  n4: '',
  n2: '',
  n1: '',
  dot: '',
  rest: '',
  flat: '',
  natural: '',
  sharp: '',
  accent: '',
  staccato: '',
  tenuto: '',
  marcato: '',
  fermata: '',
  head: '',
  gclef: '',
  mf: '',
} as const;

export const DURS: { base: number; name: string; key: string; glyph: string; dy: number }[] = [
  { base: val(128), name: '128th', key: '1', glyph: G.n128, dy: 9 },
  { base: val(64), name: '64th', key: '2', glyph: G.n64, dy: 9 },
  { base: val(32), name: '32nd', key: '3', glyph: G.n32, dy: 9 },
  { base: val(16), name: '16th', key: '4', glyph: G.n16, dy: 9 },
  { base: val(8), name: 'Eighth', key: '5', glyph: G.n8, dy: 9 },
  { base: val(4), name: 'Quarter', key: '6', glyph: G.n4, dy: 9 },
  { base: val(2), name: 'Half', key: '7', glyph: G.n2, dy: 9 },
  { base: val(1), name: 'Whole', key: '8', glyph: G.n1, dy: 0 },
];

export function durName(d: number): string {
  const hit = DURS.find((x) => x.base === d);
  if (hit) return hit.name.toLowerCase();
  const dotted = DURS.find((x) => x.base * 1.5 === d);
  if (dotted) return `dotted ${dotted.name.toLowerCase()}`;
  return `${+(d / TPQ).toFixed(2)} beats`;
}

/** True while the CSS media query matches (kept in step with the stylesheet's breakpoints). */
export function useMedia(query: string): boolean {
  const [hit, setHit] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const on = () => setHit(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return hit;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

interface ToolProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tip: string;
  keys?: string;
  on?: boolean;
  side?: 'right' | 'bottom' | 'left';
}
/** Square icon button with an instant tooltip that teaches the shortcut. */
export function Tool({ tip, keys, on, side = 'right', children, className = '', ...rest }: ToolProps) {
  // fixed-position tooltips (the scrolling rail) anchor to the button's live viewport position
  const place = (el: HTMLButtonElement) => {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--tool-x', `${r.right}px`);
    el.style.setProperty('--tool-y', `${r.top + r.height / 2}px`);
  };
  return (
    <button
      {...rest}
      className={`tool ${on ? 'on' : ''} ${className}`}
      aria-label={tip}
      aria-pressed={on}
      data-side={side}
      onMouseEnter={(e) => {
        place(e.currentTarget);
        rest.onMouseEnter?.(e);
      }}
      onFocus={(e) => {
        place(e.currentTarget);
        rest.onFocus?.(e);
      }}
    >
      {children}
      <span className="tip" role="tooltip">
        {tip}
        {keys && <Kbd>{keys}</Kbd>}
      </span>
    </button>
  );
}

export function Field({ label, value, children }: { label: string; value?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-head">
        <span>{label}</span>
        {value !== undefined && <span className="field-val">{value}</span>}
      </span>
      {children}
    </label>
  );
}

/** Text that turns into an input on click; commits on blur / Enter. */
export function Editable({
  value,
  onCommit,
  placeholder,
  className = '',
  style,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const [n, bump] = useState(0);
  return (
    <input
      className={`editable ${className}`}
      defaultValue={value}
      key={`${value}:${n}`}
      style={style}
      placeholder={placeholder}
      spellCheck={false}
      onBlur={(e) => {
        if (e.target.value === value) return;
        onCommit(e.target.value);
        // a rejected edit snaps back to the stored value
        bump((x) => x + 1);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}
