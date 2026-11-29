import { useEffect, useRef, useState } from 'react';
import { DYNAMICS } from '../model/dynamics';
import { parseKey } from '../model/pitch';
import { parseChordName } from '../model/chordsym';
import { TECH_WORDS } from '../model/types';
import { ORNAMENT_LABEL, parseOrnament } from '../model/ornaments';
import { parseSpan, spanLabel } from '../model/spanners';
import { activeFlow, cmd, type PopKind } from '../store';

interface Spec {
  title: string;
  icon: string;
  placeholder: string;
  hint: string;
  chips: string[];
  /** returns true when the text was understood and applied */
  apply: (text: string) => boolean;
  /** plain-words meaning of a value, shown while choosing */
  describe?: (text: string) => string | null;
  stay?: boolean;
}

/** The usual other number of a tuplet: a duplet takes three, everything else the power of two below it. */
const defaultNormal = (actual: number) => (actual === 2 || actual === 4 ? 3 : 2 ** Math.floor(Math.log2(actual - 1)));

const DYN = /^(p{1,3}|f{1,3}|mp|mf|sf|sfz|fp|fz)$/;
/** `<`, `>` with optional dynamics at either end: `p<f`, `mf>pp`. */
const HAIRPIN = /^(p{1,3}|f{1,3}|mp|mf|sfz?|fp)?([<>])(p{1,3}|f{1,3}|mp|mf|sfz?|fp)?$/;

/** The next unused rehearsal letter of the active flow: A, B … Z, AA … */
function nextMark(): string {
  const used = new Set((activeFlow().marks ?? []).map((m) => m.label));
  for (let n = 0; ; n++) {
    const label = (n >= 26 ? String.fromCharCode(65 + Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));
    if (!used.has(label)) return label;
  }
}

const SPECS: Record<PopKind, Spec> = {
  dynamics: {
    title: 'Dynamic',
    icon: '',
    placeholder: 'mf',
    hint: 'pp · p · mf · f · sfz — hairpins: < · > · p<f · mf>pp',
    chips: ['pp', 'p', 'mp', 'mf', 'f', 'ff', '<', '>'],
    apply: (t) => {
      if (DYN.test(t)) return cmd.addDynamic(t), true;
      const h = HAIRPIN.exec(t.replace(/\s+/g, ''));
      return !!h && cmd.addHairpin(h[2] === '<', h[1] || undefined, h[3] || undefined);
    },
    describe: (t) => {
      if (DYNAMICS[t]) return `${DYNAMICS[t].name} — ${DYNAMICS[t].meaning}`;
      const h = HAIRPIN.exec(t.replace(/\s+/g, ''));
      if (!h) return null;
      const way = h[2] === '<' ? 'Crescendo — gradually louder' : 'Diminuendo — gradually softer';
      return `${way}${h[1] ? ` from ${h[1]}` : ''}${h[3] ? ` to ${h[3]}` : ''}, over the selected notes`;
    },
  },
  meter: {
    title: 'Time signature',
    icon: '',
    placeholder: '3/4',
    hint: 'beats / unit — e.g. 6/8',
    chips: ['2/4', '3/4', '4/4', '6/8', '5/4', '9/8'],
    apply: (t) => {
      const m = /^(\d{1,2})\s*\/\s*(1|2|4|8|16)$/.exec(t === 'c' ? '4/4' : t);
      if (!m || +m[1] < 1 || +m[1] > 24) return false;
      cmd.setMeter(+m[1], +m[2]);
      return true;
    },
  },
  key: {
    title: 'Key signature',
    icon: '',
    placeholder: 'Bb',
    hint: 'D · Bb · F#m · or 3# / 2b',
    chips: ['C', 'G', 'D', 'A', 'F', 'Bb', 'Eb', 'Am', 'Dm'],
    apply: (t) => {
      const f = parseKey(t);
      if (f === null) return false;
      cmd.setKey(f);
      return true;
    },
  },
  tempo: {
    title: 'Tempo',
    icon: '',
    placeholder: 'Allegro 132',
    hint: 'bpm, optionally after a word',
    chips: ['Adagio 60', 'Andante 84', 'Moderato 108', 'Allegro 132', 'Presto 176'],
    apply: (t) => {
      const m = /^(?:(.*?)\s+)?(?:q\s*=\s*)?(\d{2,3})$/.exec(t);
      if (!m || +m[2] < 20 || +m[2] > 320) return false;
      cmd.setTempo(+m[2], m[1]?.trim() || undefined);
      return true;
    },
  },
  bars: {
    title: 'Bars',
    icon: '',
    placeholder: '+4',
    hint: 'add with +n, remove from the end with −n',
    chips: ['+1', '+4', '+8', '-1'],
    apply: (t) => {
      const m = /^([+-]?\d{1,3})$/.exec(t);
      if (!m || +m[1] === 0) return false;
      cmd.addBars(+m[1]);
      return true;
    },
  },
  lines: {
    title: 'Lines',
    icon: '\ue566',
    placeholder: '8va',
    hint: '8va · 8vb · 15ma · ped · tr · gliss · < · > · line text · --dashed · mord · turn · trem3',
    chips: ['8va', '8vb', 'ped', 'tr', 'gliss', '<', '>', 'mord', 'turn'],
    apply: (t) => {
      const o = parseOrnament(t);
      if (o) return cmd.setOrnament(o);
      const sp = parseSpan(t);
      return !!sp && cmd.addSpanner(sp);
    },
    describe: (t) => {
      const o = parseOrnament(t);
      if (o) return `${ORNAMENT_LABEL[o]} on the selected notes`;
      const sp = parseSpan(t);
      return sp ? `${spanLabel({ ...sp, id: '', from: 0, to: 0 })} over the selected notes` : null;
    },
  },
  tuplet: {
    title: 'Tuplet',
    icon: '\ue883',
    placeholder: '3',
    hint: 'n or n:m — 3 · 5:4 · 7:4 · 6:4 · nests inside another tuplet',
    chips: ['3', '5', '6', '7', '2:3', '9:8'],
    apply: (t) => {
      const m = /^(\d{1,2})(?:\s*:\s*(\d{1,2}))?$/.exec(t);
      if (!m) return false;
      const actual = +m[1];
      return cmd.tuplet(actual, m[2] ? +m[2] : defaultNormal(actual));
    },
    describe: (t) => {
      const m = /^(\d{1,2})(?:\s*:\s*(\d{1,2}))?$/.exec(t);
      if (!m) return null;
      const n = m[2] ? +m[2] : defaultNormal(+m[1]);
      return `${m[1]} notes in the time of ${n} of the armed value`;
    },
  },
  rehearsal: {
    title: 'Rehearsal mark',
    icon: 'A',
    placeholder: nextMark(),
    hint: 'a letter or number at this bar · empty removes it',
    chips: [],
    apply: (t) => (cmd.setMark(t.trim()), true),
  },
  chord: {
    title: 'Chord symbol',
    icon: 'C7',
    placeholder: 'Dm7',
    hint: 'C · Dm7 · G7/B · F♯ø · B♭maj7 · sus4 · add6 · empty removes',
    chips: ['C', 'Dm7', 'G7', 'Fmaj7', 'Am'],
    apply: (t) => {
      const s = t.trim();
      if (!s) return cmd.setChordSymbol('');
      const c = parseChordName(s);
      return !!c && cmd.setChordSymbol(c.name);
    },
    describe: (t) => {
      const s = t.trim();
      if (!s) return 'Remove the chord symbol here';
      const c = parseChordName(s);
      return c ? `${c.name} at this position` : null;
    },
  },
  technique: {
    title: 'Playing technique',
    icon: 'pz',
    placeholder: 'pizz.',
    hint: 'free text above the staff · pizz. arco con sord. mute open a 2 · empty removes',
    chips: TECH_WORDS.slice(0, 8),
    apply: (t) => cmd.setTechnique(t.trim()),
  },
  figure: {
    title: 'Figured bass',
    icon: '64',
    placeholder: '6,4',
    hint: 'numbers stacked with commas · 6 · 6,4 · #6 · b · 4-3 · empty removes',
    chips: ['6', '6,4', '6,5', '7', '#', '4,3'],
    apply: (t) => {
      const s = t.trim();
      if (s && !/^[0-9#bn♯♭♮,\- ]+$/.test(s)) return false;
      return cmd.setFigure(s.replace(/\s+/g, ''));
    },
  },
  cue: {
    title: 'Cue',
    icon: 'cu',
    placeholder: 'Flute',
    hint: "another player's bar shown small while this staff rests · empty removes",
    chips: [],
    apply: (t) => cmd.setCue(t),
  },
  lyrics: {
    title: 'Lyric',
    icon: '',
    placeholder: 'syllable',
    hint: 'Enter moves to the next note · empty clears',
    chips: [],
    apply: (t) => (cmd.setLyric(t), true),
    stay: true,
  },
};

export function Popover({ kind, left, top }: { kind: PopKind; left: number; top: number }) {
  const spec = kind === 'rehearsal' ? { ...SPECS.rehearsal, placeholder: nextMark(), chips: [nextMark()] } : SPECS[kind];
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const desc = spec.describe?.(hover ?? text.trim()) ?? null;
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, [kind]);

  const commit = (value: string) => {
    const t = value.trim();
    if (!t && !spec.stay) return cmd.openPopover(null);
    if (!spec.apply(t)) {
      setBad(true);
      setTimeout(() => setBad(false), 380);
      return;
    }
    if (spec.stay && t) return setText('');
    cmd.openPopover(null);
  };

  return (
    <div className={`popover ${bad ? 'bad' : ''}`} style={{ left, top }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="popover-row">
        <span className="popover-icon" aria-hidden>
          {spec.icon}
        </span>
        <input
          ref={input}
          value={text}
          aria-label={spec.title}
          placeholder={spec.placeholder}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setText(e.target.value)}
          onBlur={() => cmd.openPopover(null)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') commit(text);
            if (e.key === 'Escape') cmd.openPopover(null);
          }}
        />
        <span className="popover-title">{spec.title}</span>
      </div>
      {spec.describe && <p className="popover-desc">{desc ?? 'Hover a marking or type one to see what it means.'}</p>}
      <div className="popover-foot">
        {spec.chips.length ? (
          spec.chips.map((c) => (
            <button key={c} title={spec.describe?.(c) ?? undefined} onMouseEnter={() => setHover(c)} onMouseLeave={() => setHover(null)} onMouseDown={(e) => (e.preventDefault(), commit(c))}>
              {c}
            </button>
          ))
        ) : (
          <span />
        )}
        <span className="popover-hint">{spec.hint}</span>
      </div>
    </div>
  );
}
