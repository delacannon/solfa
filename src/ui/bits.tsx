import { useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';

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
  d12: '',
  d24: '',
  d48: '',
  d96: '',
  d192: '',
  d384: '',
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
  { base: 12, name: '32nd', key: '3', glyph: G.d12, dy: 9 },
  { base: 24, name: '16th', key: '4', glyph: G.d24, dy: 9 },
  { base: 48, name: 'Eighth', key: '5', glyph: G.d48, dy: 9 },
  { base: 96, name: 'Quarter', key: '6', glyph: G.d96, dy: 9 },
  { base: 192, name: 'Half', key: '7', glyph: G.d192, dy: 9 },
  { base: 384, name: 'Whole', key: '8', glyph: G.d384, dy: 0 },
];

export function durName(d: number): string {
  const hit = DURS.find((x) => x.base === d);
  if (hit) return hit.name.toLowerCase();
  const dotted = DURS.find((x) => x.base * 1.5 === d);
  if (dotted) return `dotted ${dotted.name.toLowerCase()}`;
  return `${+(d / 96).toFixed(2)} beats`;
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
  return (
    <button {...rest} className={`tool ${on ? 'on' : ''} ${className}`} aria-label={tip} aria-pressed={on} data-side={side}>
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
