import { midiOf } from '../../model/pitch';
import { WHOLE, type Artic, type Clef, type Pitch } from '../../model/types';
import { barStarts, bump, type RawNote, type RawPart, type RawScore, type RawSpan, type RawTuplet } from './build';
import { dig, kid, kids, num, parseXml, spell, str } from './xml';

/** MuseScore ottava subtype (`8va`, `15mb` … or 0–3 in old files) as octaves. */
const msOttava = (sub: string) => {
  const n = /^\d$/.test(sub) ? [1, -1, 2, -2][+sub] : (/15/.test(sub) ? 2 : 1) * (/b/i.test(sub) ? -1 : 1);
  return n ?? 1;
};

/** MuseScore spanner types read as lines. */
const MS_SPANS: Record<string, RawSpan['kind']> = { HairPin: 'hairpin', Ottava: 'ottava', Pedal: 'pedal', Trill: 'trill', TextLine: 'line' };

const DUR: Record<string, number> = {
  long: WHOLE * 4,
  breve: WHOLE * 2,
  whole: WHOLE,
  half: WHOLE / 2,
  quarter: WHOLE / 4,
  eighth: WHOLE / 8,
  '16th': WHOLE / 16,
  '32nd': WHOLE / 32,
  '64th': WHOLE / 64,
  '128th': WHOLE / 128,
};
const DYNAMIC = /^(p{1,4}|f{1,4}|m[pf]|sfz?|fz|fp|rfz?|sffz?|n)$/;
/** tonal pitch class (line of fifths, C = 14) → step */
const TPC_STEP = [3, 0, 4, 1, 5, 2, 6];

function pitchOf(note: Element, flats: boolean): Pitch {
  const midi = num(note, 'pitch') ?? 60;
  const tpc = num(note, 'tpc');
  if (tpc === undefined) return spell(midi, flats);
  const step = TPC_STEP[(((tpc + 1) % 7) + 7) % 7];
  const alter = Math.floor((tpc + 1) / 7) - 2;
  const p: Pitch = { step, alter, octave: 4 };
  p.octave += Math.round((midi - midiOf(p)) / 12);
  return midiOf(p) === midi && Math.abs(alter) <= 2 ? p : spell(midi, flats);
}

/** "3/8" → ticks */
function fraction(s: string): number | undefined {
  const m = /^(-?\d+)\/(\d+)$/.exec(s.trim());
  return m && +m[2] ? (+m[1] / +m[2]) * WHOLE : undefined;
}

function clefFrom(s: string): Clef | undefined {
  if (!s) return undefined;
  if (s === 'G8vb') return 'treble8vb';
  if (s.startsWith('F')) return 'bass';
  if (s === 'C4') return 'tenor';
  if (s.startsWith('C')) return 'alto';
  return s.startsWith('G') ? 'treble' : undefined;
}

const plain = (s: string) => s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const metaTag = (score: Element, name: string) => kids(score, 'metaTag').find((m) => m.getAttribute('name') === name)?.textContent?.trim() ?? '';

/** MuseScore 3 / 4 uncompressed score (.mscx) → format-neutral score. */
export function parseMscx(src: string): RawScore {
  const root = parseXml(src);
  if (root.tagName !== 'museScore') throw new Error('That file is not a MuseScore score');
  const sc = kid(root, 'Score');
  if (!sc) throw new Error('MuseScore 1 files are not supported — export MusicXML from MuseScore instead');
  const staffEls = new Map(kids(sc, 'Staff').map((s) => [s.getAttribute('id') ?? '', s]));
  const anyStaff = [...staffEls.values()][0];
  if (!anyStaff) throw new Error('No staves found in that score');
  if (!kids(anyStaff, 'Measure').some((m) => kid(m, 'voice')))
    throw new Error('MuseScore 2 files are not supported — open in MuseScore 3 or 4, or export MusicXML');

  const score: RawScore = { title: '', flowTitle: '', composer: '', bars: 0, meters: [], keys: [], tempos: [], parts: [], skipped: {} };
  for (const s of staffEls.values())
    for (const box of kids(s, 'VBox'))
      for (const t of kids(box, 'Text')) {
        const style = str(t, 'style').toLowerCase();
        const text = plain(str(t, 'text'));
        if (style === 'title') score.title ||= text;
        if (style === 'composer') score.composer ||= text;
      }
  score.title ||= metaTag(sc, 'workTitle');
  score.composer ||= metaTag(sc, 'composer');

  // bar grid from the first staff
  const lead = kids(anyStaff, 'Measure');
  score.bars = lead.length;
  lead.forEach((m, bar) => {
    for (const v of kids(m, 'voice')) {
      const ts = kid(v, 'TimeSig');
      const n = num(ts, 'sigN');
      const d = num(ts, 'sigD');
      if (n && d && [1, 2, 4, 8, 16, 32].includes(d) && !score.meters.some((x) => x.bar === bar)) score.meters.push({ bar, num: n, den: d });
      const ks = kid(v, 'KeySig');
      const f = num(ks, 'concertKey') ?? num(ks, 'accidental');
      if (f !== undefined && !score.keys.some((x) => x.bar === bar)) score.keys.push({ bar, fifths: f });
    }
  });
  const short = fraction(lead[0]?.getAttribute('len') ?? '');
  if (short && short < barStarts(score.meters, 1).len[0]) score.pickup = short;
  score.repeats = [];
  lead.forEach((m, bar) => {
    if (kid(m, 'startRepeat')) score.repeats!.push({ bar, start: true });
    if (kid(m, 'endRepeat')) score.repeats!.push({ bar, end: true });
  });
  const grid = barStarts(score.meters, score.bars, score.pickup);
  const keyAt = (bar: number) => score.keys.reduce((f, k) => (k.bar <= bar ? k.fifths : f), 0);

  for (const partEl of kids(sc, 'Part')) {
    const ins = kid(partEl, 'Instrument');
    const ids = kids(partEl, 'Staff').map((s) => s.getAttribute('id') ?? '');
    if (kids(partEl, 'Staff').some((s) => kid(s, 'StaffType')?.getAttribute('group') === 'percussion') || kid(ins, 'Drum')) {
      bump(score.skipped, 'unpitched parts');
      continue;
    }
    const part: RawPart = {
      name: plain(str(ins, 'longName') || str(partEl, 'trackName') || str(ins, 'trackName')),
      abbr: plain(str(ins, 'shortName')),
      clefs: [],
      notes: [],
      dynamics: [],
      slurs: [],
      spans: [],
      tuplets: [],
      clefChanges: [],
    };
    /** voice-level lines still open, by type and staff */
    const openLines = new Map<string, RawSpan>();
    /** open 1st / 2nd ending brackets, by staff */
    const openVolta = new Map<number, { from: number; pass: number }>();
    for (const c of ins ? kids(ins, 'clef') : []) {
      const clef = clefFrom(c.textContent?.trim() ?? '');
      if (clef) part.clefs[Number(c.getAttribute('staff') ?? 1) - 1] = clef;
    }

    ids.forEach((id, staff) => {
      const staffEl = staffEls.get(id);
      if (!staffEl) return;
      const def = clefFrom(str(kids(partEl, 'Staff')[staff], 'defaultClef'));
      if (def) part.clefs[staff] ??= def;
      const openSlur = new Map<number, RawNote>();

      kids(staffEl, 'Measure').forEach((m, bar) => {
        if (bar >= score.bars) return;
        const full = grid.len[bar];
        const actual = fraction(m.getAttribute('len') ?? '');
        // a short first bar is a pickup: push its music against the barline
        const base = grid.start[bar];
        const flats = keyAt(bar) < 0;

        kids(m, 'voice').forEach((v, voice) => {
          let cur = 0;
          const ratio: number[] = [];
          const brackets: RawTuplet[] = [];
          let lean: Pitch[][] = [];
          let fermata = false;
          const scale = () => ratio.reduce((a, b) => a * b, 1);
          for (const el of v.children) {
            switch (el.tagName) {
              case 'location':
                cur += fraction(str(el, 'fractions')) ?? 0;
                break;
              case 'Clef':
                {
                  const clef = clefFrom(str(el, 'concertClefType'));
                  if (clef && bar === 0 && cur === 0) part.clefs[staff] = clef;
                  else if (clef) part.clefChanges!.push({ staff, bar: cur > 0 ? bar + 1 : bar, clef });
                }
                break;
              case 'Tuplet': {
                const normal = num(el, 'normalNotes');
                const act = num(el, 'actualNotes');
                ratio.push(normal && act ? normal / act : 1);
                brackets.push({ staff, voice: String(voice + 1), pos: base + cur, span: 0, actual: act ?? 3, normal: normal ?? 2 });
                break;
              }
              case 'endTuplet': {
                ratio.pop();
                const reg = brackets.pop();
                // every level becomes a region: inner ones nest inside outer ones
                if (reg) part.tuplets!.push({ ...reg, span: base + cur - reg.pos });
                break;
              }
              case 'Fermata':
                fermata = true;
                break;
              case 'RehearsalMark': {
                const label = plain(str(el, 'text'));
                if (label && !(score.marks ??= []).some((m) => m.bar === bar)) score.marks.push({ bar, label });
                break;
              }
              case 'Spanner': {
                // voice-level lines: a start element (with the line and `next`) and an end element (with `prev`)
                const type = el.getAttribute('type') ?? '';
                if (type === 'Volta') {
                  const body = kid(el, 'Volta');
                  if (body) openVolta.set(staff, { from: bar, pass: Math.max(1, parseInt(str(body, 'endings').split(/[,\s]+/)[0]) || 1) });
                  else if (kid(el, 'prev')) {
                    const open = openVolta.get(staff);
                    if (open) (score.endings ??= []).push({ ...open, to: cur > 0 ? bar + 1 : bar });
                    openVolta.delete(staff);
                  }
                  break;
                }
                const kind = MS_SPANS[type];
                if (!kind) break;
                const id = `${type}:${staff}`;
                const body = kid(el, type);
                if (kid(el, 'prev') && !body) {
                  const was = openLines.get(id);
                  if (was) {
                    was.to = base + cur;
                    if (was.to > was.from) part.spans!.push(was);
                    openLines.delete(id);
                  }
                  break;
                }
                const sub = str(body, 'subtype');
                const props: Partial<RawSpan> =
                  kind === 'hairpin'
                    ? { cresc: !/^(1|3|decresc|dim)/i.test(sub) }
                    : kind === 'ottava'
                      ? { octaves: msOttava(sub) }
                      : kind === 'line'
                        ? { text: plain(str(body, 'beginText')) || undefined }
                        : {};
                openLines.set(id, { staff, kind, from: base + cur, to: base + cur, ...props });
                break;
              }
              case 'Tempo': {
                const bps = num(el, 'tempo');
                if (bps && !score.tempos.some((t) => t.bar === bar)) {
                  const text = plain(str(el, 'text'));
                  const words = /=|^$/.test(text) ? '' : text;
                  score.tempos.push(words ? { bar, bpm: bps * 60, text: words } : { bar, bpm: bps * 60 });
                }
                break;
              }
              case 'Dynamic': {
                const text = str(el, 'subtype');
                if (DYNAMIC.test(text)) part.dynamics.push({ staff, pos: base + cur, text });
                break;
              }
              case 'Rest':
              case 'Chord': {
                if ([...el.children].some((c) => /^(acciaccatura|appoggiatura|grace)/.test(c.tagName))) {
                  // grace notes wait for the chord they lean on
                  const ps = kids(el, 'Note').map((n) => pitchOf(n, flats));
                  if (ps.length) lean.push(ps);
                  break;
                }
                const type = str(el, 'durationType');
                const dots = num(el, 'dots') ?? 0;
                const dur = type === 'measure' ? (fraction(str(el, 'duration')) ?? actual ?? full) : (DUR[type] ?? 0) * (2 - 1 / 2 ** dots) * scale();
                const pos = base + cur;
                cur += dur;
                if (el.tagName === 'Rest' || !dur) break;
                const noteEls = kids(el, 'Note');
                if (!noteEls.length) break;
                const note: RawNote = {
                  staff,
                  voice: String(voice + 1),
                  pos,
                  dur,
                  pitches: noteEls.map((n) => pitchOf(n, flats)),
                  tied: noteEls.every((n) => kids(n, 'Spanner').some((s) => s.getAttribute('type') === 'Tie' && kid(s, 'prev'))),
                };
                const artics: Artic[] = [];
                for (const a of kids(el, 'Articulation')) {
                  const sub = str(a, 'subtype').toLowerCase();
                  if (sub.includes('staccat')) artics.push('staccato');
                  else if (sub.includes('marcato')) artics.push('marcato');
                  else if (sub.includes('accent')) artics.push('accent');
                  else if (sub.includes('tenuto')) artics.push('tenuto');
                  else if (sub.includes('fermata')) artics.push('fermata');
                  else if (sub.includes('prall') || sub.includes('invertedmordent') || sub === 'ornamentshorttrill') note.ornament = 'invMordent';
                  else if (sub.includes('mordent')) note.ornament = 'mordent';
                  else if (sub.includes('reverseturn') || sub.includes('invertedturn')) note.ornament = 'invTurn';
                  else if (sub.includes('turn')) note.ornament = 'turn';
                }
                for (const tr of kids(el, 'Tremolo')) {
                  const sub = str(tr, 'subtype');
                  const m = /r(8|16|32)/.exec(sub);
                  if (m) note.ornament = m[1] === '8' ? 'trem1' : m[1] === '16' ? 'trem2' : 'trem3';
                }
                if (fermata) artics.push('fermata');
                fermata = false;
                if (artics.length) note.artics = artics;
                if (lean.length) note.graces = lean;
                lean = [];
                const lyric = plain(str(dig(el, 'Lyrics'), 'text'));
                if (lyric) note.lyric = lyric;
                for (const s of kids(el, 'Spanner')) {
                  if (s.getAttribute('type') !== 'Slur') continue;
                  const from = openSlur.get(voice);
                  if (kid(s, 'next')) openSlur.set(voice, note);
                  else if (kid(s, 'prev') && from) {
                    part.slurs.push([from, note]);
                    openSlur.delete(voice);
                  }
                }
                part.notes.push(note);
                break;
              }
            }
          }
        });
      });
    });
    for (let s = 0; s < Math.max(1, ids.length); s++) part.clefs[s] ??= 'treble';
    score.parts.push(part);
  }
  return score;
}
