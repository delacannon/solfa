import { STEP_NAMES, diatonic, fromDiatonic, midiOf } from '../../model/pitch';
import { TECH_WORDS, TPQ, type Artic, type Pitch } from '../../model/types';
import { parseChordName, qualityOf } from '../../model/chordsym';
import { barStarts, bump, type RawNote, type RawPart, type RawScore, type RawSpan, type RawTuplet } from './build';
import { clefOf, dig, kid, kids, num, parseXml, spell, str } from './xml';

const ARTICS: Record<string, Artic> = { staccato: 'staccato', staccatissimo: 'staccato', accent: 'accent', tenuto: 'tenuto', 'strong-accent': 'marcato' };
const DYNAMIC = /^(p{1,4}|f{1,4}|m[pf]|sfz?|fz|fp|rfz?|sffz?|n)$/;

interface Transpose {
  diatonic?: number;
  chromatic: number;
  octave: number;
}

/** Written pitch → concert pitch. */
function concert(p: Pitch, t: Transpose | null, flats: boolean): Pitch {
  if (!t || (!t.chromatic && !t.octave)) return p;
  const midi = midiOf(p) + t.chromatic + 12 * t.octave;
  if (t.diatonic === undefined) return spell(midi, flats);
  const base = fromDiatonic(diatonic(p) + t.diatonic + 7 * t.octave, 0);
  const alter = midi - midiOf(base);
  return Math.abs(alter) <= 2 ? { ...base, alter } : spell(midi, flats);
}

/** Key signature of a transposed part → concert key. */
function concertFifths(fifths: number, t: Transpose | null): number {
  if (!t) return fifths;
  const shift = ((((t.chromatic * 7) % 12) + 18) % 12) - 6;
  const f = fifths + shift;
  return f > 7 ? f - 12 : f < -7 ? f + 12 : f;
}

/** MusicXML (score-partwise) → format-neutral score. */
export function parseMusicXml(src: string): RawScore {
  const root = parseXml(src);
  if (root.tagName === 'score-timewise') throw new Error('Timewise MusicXML is not supported — re-export as partwise');
  if (root.tagName !== 'score-partwise') throw new Error('That file is not a MusicXML score');

  const partEls = kids(root, 'part');
  if (!partEls.length) throw new Error('No parts found in that score');
  const names = new Map(kids(kid(root, 'part-list') ?? root, 'score-part').map((sp) => [sp.getAttribute('id') ?? '', sp]));

  const score: RawScore = {
    title: str(root, 'work', 'work-title') || str(root, 'movement-title') || creditTitle(root),
    flowTitle: str(root, 'work', 'work-title') ? str(root, 'movement-title') : '',
    composer: kids(kid(root, 'identification') ?? root, 'creator').find((c) => c.getAttribute('type') === 'composer')?.textContent?.trim() ?? '',
    bars: Math.max(...partEls.map((p) => kids(p, 'measure').length)),
    meters: [],
    keys: [],
    tempos: [],
    parts: [],
    skipped: {},
  };

  // meters come first: every position depends on the bar grid
  kids(partEls[0], 'measure').forEach((m, bar) => {
    for (const a of kids(m, 'attributes')) {
      const t = kid(a, 'time');
      const n = num(t, 'beats');
      const d = num(t, 'beat-type');
      if (n && d && [1, 2, 4, 8, 16, 32].includes(d)) score.meters.push({ bar, num: n, den: d });
    }
  });
  // a short first measure is a pickup bar
  const m0 = kids(partEls[0], 'measure')[0];
  const full0 = barStarts(score.meters, 1).len[0];
  const len0 = m0 ? (measureLength(m0) * TPQ) / (num(dig(m0, 'attributes'), 'divisions') ?? 1) : 0;
  if (len0 > 0 && len0 < full0 - 1) score.pickup = len0;
  score.repeats = [];
  score.endings = [];
  score.marks = [];
  const openEnding = new Map<string, { from: number; pass: number }>();
  kids(partEls[0], 'measure').forEach((m, bar) => {
    for (const bl of kids(m, 'barline')) {
      const dir = kid(bl, 'repeat')?.getAttribute('direction');
      if (dir === 'forward') score.repeats!.push({ bar, start: true });
      if (dir === 'backward') score.repeats!.push({ bar, end: true });
      for (const en of kids(bl, 'ending')) {
        const number = (en.getAttribute('number') ?? '1').split(/[,\s]+/)[0];
        const type = en.getAttribute('type');
        if (type === 'start') openEnding.set(number, { from: bar, pass: Math.max(1, parseInt(number) || 1) });
        else {
          const open = openEnding.get(number);
          if (open) score.endings!.push({ ...open, to: bar + 1 });
          openEnding.delete(number);
        }
      }
    }
    for (const d of kids(m, 'direction')) {
      for (const t of kids(d, 'direction-type')) {
        const r = str(t, 'rehearsal');
        if (r && !score.marks!.some((x) => x.bar === bar)) score.marks!.push({ bar, label: r });
        if (kid(t, 'segno')) (score.jumps ??= []).push({ bar, kind: 'segno' });
        if (kid(t, 'coda')) (score.jumps ??= []).push({ bar, kind: 'coda' });
      }
      const snd = kid(d, 'sound');
      if (snd) {
        const words = kids(d, 'direction-type').map((t) => str(t, 'words')).join(' ').toLowerCase();
        const toCoda = /coda/.test(words);
        if (snd.getAttribute('fine')) (score.jumps ??= []).push({ bar, kind: 'fine' });
        else if (snd.getAttribute('tocoda')) (score.jumps ??= []).push({ bar, kind: 'toCoda' });
        else if (snd.getAttribute('dacapo')) (score.jumps ??= []).push({ bar, kind: toCoda ? 'dcCoda' : 'dcFine' });
        else if (snd.getAttribute('dalsegno')) (score.jumps ??= []).push({ bar, kind: toCoda ? 'dsCoda' : 'dsFine' });
      }
    }
  });
  // signs noted by <sound> on the same direction as the sign itself stay single
  if (score.jumps) score.jumps = score.jumps.filter((j, i, a) => a.findIndex((q) => q.bar === j.bar && q.kind === j.kind) === i);
  // an ending never closed runs to its own bar
  for (const [, open] of openEnding) score.endings!.push({ ...open, to: open.from + 1 });
  const grid = barStarts(score.meters, score.bars, score.pickup);

  partEls.forEach((partEl, pi) => {
    const sp = names.get(partEl.getAttribute('id') ?? '');
    const part: RawPart = { name: clean(str(sp, 'part-name')), abbr: clean(str(sp, 'part-abbreviation')), clefs: [], notes: [], dynamics: [], slurs: [], tuplets: [], clefChanges: [], spans: [], noteSpans: [] };
    /** lines still open, by kind, staff and number */
    const openSpans = new Map<string, RawSpan>();
    const openGliss = new Map<string, RawNote>();
    const openTrill = new Map<string, RawNote>();
    const measures = kids(partEl, 'measure');
    let div = 1;
    let transpose: Transpose | null = null;
    let flats = false;
    let staves = 1;
    const open = new Map<string, RawNote>();
    /** open tuplet brackets per voice lane, by their `number` */
    const openTuplet = new Map<string, Map<string, RawTuplet>>();
    const graces = new Map<string, Pitch[][]>();
    let last: RawNote | undefined;

    measures.forEach((m, bar) => {
      const ticks = (el: Element) => ((num(el, 'duration') ?? 0) * TPQ) / div;
      const base = grid.start[bar];
      let cur = 0;
      let onset = 0;
      openTuplet.clear();

      for (const el of m.children) {
        switch (el.tagName) {
          case 'attributes': {
            div = num(el, 'divisions') ?? div;
            const tr = kid(el, 'transpose');
            if (tr) transpose = { diatonic: num(tr, 'diatonic'), chromatic: num(tr, 'chromatic') ?? 0, octave: num(tr, 'octave-change') ?? 0 };
            const fifths = num(el, 'key', 'fifths');
            if (fifths !== undefined) {
              const f = concertFifths(fifths, transpose);
              flats = f < 0;
              if (pi === 0) score.keys.push({ bar, fifths: f });
            }
            for (const c of kids(el, 'clef')) {
              const staff = Number(c.getAttribute('number') ?? 1) - 1;
              const clef = clefOf(str(c, 'sign'), num(c, 'line'), num(c, 'clef-octave-change'));
              if (part.clefs[staff] === undefined) part.clefs[staff] = clef;
              // a change mid-bar takes effect at the next barline
              else part.clefChanges!.push({ staff, bar: cur > 0 ? bar + 1 : bar, clef });
            }
            staves = Math.max(staves, num(el, 'staves') ?? 1);
            break;
          }
          case 'backup':
            cur -= ticks(el);
            break;
          case 'forward':
            cur += ticks(el);
            break;
          case 'sound':
            addTempo(score, bar, num2(el.getAttribute('tempo')), '');
            break;
          case 'direction': {
            const types = kids(el, 'direction-type');
            const staff = (num(el, 'staff') ?? 1) - 1;
            const at = base + cur + ((num(el, 'offset') ?? 0) * TPQ) / div;
            const words0 = types.map((t) => str(t, 'words')).filter(Boolean).join(' ');
            const line = (kind: RawSpan['kind'], key: string, type: string | null, props: Partial<RawSpan>) => {
              const id = `${kind}:${staff}:${key}`;
              const was = openSpans.get(id);
              if (was && (type === 'stop' || type === 'change')) {
                was.to = at;
                if (was.to > was.from) part.spans!.push(was);
                openSpans.delete(id);
              }
              if (type !== 'stop' && type !== 'continue') openSpans.set(id, { staff, kind, from: at, to: at, ...props });
            };
            for (const t of types) {
              for (const w of kids(t, 'wedge')) {
                const type = w.getAttribute('type');
                const props: Partial<RawSpan> = { cresc: type === 'crescendo', ...(w.getAttribute('niente') === 'yes' ? { niente: true } : {}) };
                line('hairpin', w.getAttribute('number') ?? '1', type === 'stop' ? 'stop' : 'start', props);
              }
              for (const o of kids(t, 'octave-shift')) {
                const type = o.getAttribute('type');
                const size = Number(o.getAttribute('size') ?? 8) >= 15 ? 2 : 1;
                line('ottava', o.getAttribute('number') ?? '1', type === 'stop' ? 'stop' : type === 'continue' ? 'continue' : 'start', { octaves: type === 'up' ? -size : size });
              }
              for (const pd of kids(t, 'pedal')) {
                const type = pd.getAttribute('type');
                if (type === 'start' || type === 'stop' || type === 'change') line('pedal', '1', type, {});
              }
              for (const br of kids(t, 'bracket')) {
                const type = br.getAttribute('type');
                line('line', br.getAttribute('number') ?? '1', type === 'stop' ? 'stop' : type === 'continue' ? 'continue' : 'start', {
                  ...(words0 ? { text: words0 } : {}),
                  ...(br.getAttribute('line-type') === 'dashed' ? { dashed: true } : {}),
                });
              }
            }
            for (const t of types)
              for (const d of kid(t, 'dynamics')?.children ?? [])
                if (DYNAMIC.test(d.tagName)) part.dynamics.push({ staff, pos: base + cur, text: d.tagName });
            const metro = types.map((t) => kid(t, 'metronome')).find(Boolean);
            const bpm = num2(kid(el, 'sound')?.getAttribute('tempo')) ?? metronomeBpm(metro);
            const words = types.map((t) => str(t, 'words')).filter(Boolean).join(' ');
            if (bpm) addTempo(score, bar, bpm, words);
            else if (TECH_WORDS.includes(words0)) (part.techniques ??= []).push({ staff, pos: at, text: words0 });
            break;
          }
          case 'harmony': {
            if (pi !== 0) break;
            const rs = str(el, 'root', 'root-step');
            if (!rs) break;
            const alt = (n: number | undefined) => (n === 1 ? '#' : n === -1 ? 'b' : n === 2 ? 'x' : n === -2 ? 'bb' : '');
            const kindEl = kid(el, 'kind');
            const q = qualityOf(kindEl?.textContent?.trim() ?? 'major', kindEl?.getAttribute('text') ?? undefined);
            const bs = str(el, 'bass', 'bass-step');
            const text =
              q === '/'
                ? `/${rs}${alt(num(el, 'root', 'root-alter'))}` // bass-only continuation
                : `${rs}${alt(num(el, 'root', 'root-alter'))}${q}${bs ? `/${bs}${alt(num(el, 'bass', 'bass-alter'))}` : ''}`;
            const c = parseChordName(text);
            if (c) (score.harmony ??= []).push({ pos: base + cur + ((num(el, 'offset') ?? 0) * TPQ) / div, name: c.name });
            break;
          }
          case 'figured-bass': {
            const sym = (s: string) => (s === 'sharp' ? '♯' : s === 'flat' ? '♭' : s === 'natural' ? '♮' : '');
            const rows = kids(el, 'figure').map((f) => `${sym(str(f, 'prefix'))}${str(f, 'figure-number')}${sym(str(f, 'suffix'))}`).filter(Boolean);
            if (rows.length) (part.figures ??= []).push({ pos: base + cur, text: rows.join(',') });
            break;
          }
          case 'note': {
            const staff = (num(el, 'staff') ?? 1) - 1;
            const voice = str(el, 'voice') || '1';
            const lane = `${staff}:${voice}`;
            const unp = kid(el, 'unpitched');
            // unpitched notes keep their written staff position as the stored pitch
            const pe = kid(el, 'pitch') ?? (unp && str(unp, 'display-step') ? unp : undefined);
            const read = (): Pitch => {
              if (pe === unp)
                return {
                  step: Math.max(0, STEP_NAMES.indexOf(str(pe, 'display-step') as (typeof STEP_NAMES)[number])),
                  alter: 0,
                  octave: num(pe, 'display-octave') ?? 4,
                };
              const p = concert(
                { step: Math.max(0, STEP_NAMES.indexOf(str(pe, 'step') as (typeof STEP_NAMES)[number])), alter: Math.round(num(pe, 'alter') ?? 0), octave: num(pe, 'octave') ?? 4 },
                transpose,
                flats,
              );
              return { ...p, alter: Math.max(-2, Math.min(2, p.alter)) };
            };
            if (kid(el, 'grace')) {
              // grace notes wait for the note they lean on
              if (!pe || kid(el, 'cue')) break;
              const list = graces.get(lane) ?? [];
              if (kid(el, 'chord') && list.length) list[list.length - 1].push(read());
              else list.push([read()]);
              graces.set(lane, list);
              break;
            }
            const dur = ticks(el);
            const chord = !!kid(el, 'chord');
            if (!chord) {
              onset = cur;
              cur += dur;
            }
            const nota = kids(el, 'notations');
            if (!chord) {
              const tm = kid(el, 'time-modification');
              if (!tm) openTuplet.delete(lane);
              else {
                const open = openTuplet.get(lane) ?? new Map<string, RawTuplet>();
                openTuplet.set(lane, open);
                const marks = nota.flatMap((n) => kids(n, 'tuplet'));
                const totalA = num(tm, 'actual-notes') ?? 3;
                const totalN = num(tm, 'normal-notes') ?? 2;
                const begin = (key: string, t?: Element) => {
                  // a level's own numbers, or what the note's total ratio leaves after the open levels
                  const outerA = [...open.values()].reduce((a, r) => a * r.actual, 1);
                  const outerN = [...open.values()].reduce((a, r) => a * r.normal, 1);
                  const own = (side: string) => (t ? num(kid(t, side) ?? t, 'tuplet-number') : undefined);
                  const reg: RawTuplet = { staff, voice, pos: base + onset, span: 0, actual: own('tuplet-actual') ?? Math.round(totalA / outerA), normal: own('tuplet-normal') ?? Math.round(totalN / outerN) };
                  open.set(key, reg);
                  part.tuplets!.push(reg);
                };
                for (const t of marks.filter((t) => t.getAttribute('type') === 'start').sort((a, b) => +(a.getAttribute('number') ?? 1) - +(b.getAttribute('number') ?? 1)))
                  begin(t.getAttribute('number') ?? '1', t);
                // files that leave the brackets out: one level from the time modification
                if (!open.size) begin('1');
                for (const reg of open.values()) reg.span = base + onset + dur - reg.pos;
                for (const t of marks.filter((t) => t.getAttribute('type') === 'stop')) open.delete(t.getAttribute('number') ?? '1');
              }
            }
            if (kid(el, 'cue') || el.getAttribute('print-object') === 'no') break;
            if (!pe) {
              if (kid(el, 'unpitched')) bump(score.skipped, 'unpitched');
              if (!chord) last = undefined;
              break;
            }
            const pitch = read();
            const tied =
              kids(el, 'tie').some((t) => t.getAttribute('type') === 'stop') ||
              nota.some((n) => kids(n, 'tied').some((t) => t.getAttribute('type') === 'stop'));
            if (chord && last) {
              last.pitches.push(pitch);
              last.tied &&= tied;
              break;
            }
            const note: RawNote = { staff, voice, pos: base + onset, dur, pitches: [pitch], tied };
            const lean = graces.get(lane);
            if (lean?.length) note.graces = lean;
            graces.delete(lane);
            const artics: Artic[] = [];
            for (const n of nota) {
              for (const a of kid(n, 'articulations')?.children ?? []) if (ARTICS[a.tagName]) artics.push(ARTICS[a.tagName]);
              if (kid(n, 'fermata')) artics.push('fermata');
              for (const gl of [...kids(n, 'glissando'), ...kids(n, 'slide')]) {
                const id = gl.getAttribute('number') ?? '1';
                const from = openGliss.get(id);
                if (gl.getAttribute('type') === 'start') openGliss.set(id, note);
                else if (from) {
                  part.noteSpans!.push({ kind: 'gliss', from, to: note });
                  openGliss.delete(id);
                }
              }
              for (const orn of kids(n, 'ornaments')) {
                if (kid(orn, 'mordent')) note.ornament = 'mordent';
                if (kid(orn, 'inverted-mordent')) note.ornament = 'invMordent';
                if (kid(orn, 'turn')) note.ornament = 'turn';
                if (kid(orn, 'inverted-turn')) note.ornament = 'invTurn';
                const trem = kid(orn, 'tremolo');
                if (trem && (trem.getAttribute('type') ?? 'single') === 'single') {
                  const s = Math.max(1, Math.min(3, +(trem.textContent ?? '3') || 3));
                  note.ornament = `trem${s}` as RawNote['ornament'];
                }
                const waves = kids(orn, 'wavy-line');
                const id = waves[0]?.getAttribute('number') ?? '1';
                const begins = waves.some((w) => w.getAttribute('type') === 'start');
                const stop = waves.find((w) => w.getAttribute('type') === 'stop');
                if (kid(orn, 'trill-mark') && !begins && !stop) part.noteSpans!.push({ kind: 'trill', from: note, to: note });
                if (begins) openTrill.set(id, note);
                if (stop) {
                  const sid = stop.getAttribute('number') ?? '1';
                  const from = openTrill.get(sid);
                  if (from) part.noteSpans!.push({ kind: 'trill', from, to: note });
                  openTrill.delete(sid);
                }
              }
              for (const s of kids(n, 'slur')) {
                const id = s.getAttribute('number') ?? '1';
                const from = open.get(id);
                if (s.getAttribute('type') === 'start') open.set(id, note);
                else if (s.getAttribute('type') === 'stop' && from) {
                  part.slurs.push([from, note]);
                  open.delete(id);
                }
              }
            }
            if (artics.length) note.artics = artics;
            const lyric = str(kid(el, 'lyric'), 'text');
            if (lyric) note.lyric = lyric;
            part.notes.push(note);
            last = note;
            break;
          }
        }
      }
    });
    for (let s = 0; s < Math.max(staves, part.clefs.length); s++) part.clefs[s] ??= 'treble';
    score.parts.push(part);
  });
  return score;
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const num2 = (s: string | null | undefined) => {
  const n = s ? Number(s) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

function creditTitle(root: Element): string {
  const credits = kids(root, 'credit');
  const hit = credits.find((c) => str(c, 'credit-type') === 'title') ?? credits[0];
  return clean(str(hit, 'credit-words'));
}

const BEAT: Record<string, number> = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25 };
/** Metronome mark → quarter notes per minute. */
function metronomeBpm(m: Element | undefined): number | undefined {
  const per = num2(str(m, 'per-minute').replace(/[^\d.]/g, ''));
  if (!m || !per) return undefined;
  const unit = (BEAT[str(m, 'beat-unit')] ?? 1) * (kid(m, 'beat-unit-dot') ? 1.5 : 1);
  return per * unit;
}

function addTempo(score: RawScore, bar: number, bpm: number | undefined, text: string) {
  if (!bpm) return;
  const hit = score.tempos.find((t) => t.bar === bar);
  if (hit) {
    if (text && !hit.text) hit.text = text;
    return;
  }
  score.tempos.push(text ? { bar, bpm, text } : { bar, bpm });
}

/** Furthest point the cursor reaches in a measure, in divisions. */
function measureLength(m: Element): number {
  let cur = 0;
  let max = 0;
  for (const el of m.children) {
    const d = num(el, 'duration') ?? 0;
    if (el.tagName === 'backup') cur -= d;
    else if (el.tagName === 'forward' || (el.tagName === 'note' && !kid(el, 'chord') && !kid(el, 'grace'))) cur += d;
    max = Math.max(max, cur);
  }
  return max;
}
