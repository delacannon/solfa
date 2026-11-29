import { notateStaff, type Token } from '../engine/notate';
import { instrument } from '../model/instruments';
import { STEP_NAMES, sortPitches } from '../model/pitch';
import { barMap, gcd } from '../model/time';
import { clefAt } from '../model/transpose';
import { spanNotes } from '../model/spanners';
import { JUMP_TEXT } from '../model/types';
import { tremStrokes } from '../model/ornaments';
import { kindOf, parseChordName } from '../model/chordsym';
import { TPQ, VOICES, val, type Clef, type Flow, type Pitch, type Project, type Spanner, type Tuplet } from '../model/types';

const TYPE: Record<number, string> = Object.fromEntries(
  ([[1, 'whole'], [2, 'half'], [4, 'quarter'], [8, 'eighth'], [16, '16th'], [32, '32nd'], [64, '64th'], [128, '128th']] as const).map(([n, name]) => [val(n), name]),
);
const CLEF: Record<Clef, [string, number]> = { treble: ['G', 2], bass: ['F', 4], alto: ['C', 3], tenor: ['C', 4], treble8vb: ['G', 2], perc: ['percussion', 2] };
const clefXml = (c: Clef, n: number) =>
  c === 'perc' ? `<clef number="${n}"><sign>percussion</sign></clef>` : `<clef number="${n}"><sign>${CLEF[c][0]}</sign><line>${CLEF[c][1]}</line>${c === 'treble8vb' ? '<clef-octave-change>-1</clef-octave-change>' : ''}</clef>`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** MusicXML 4.0 partwise export of one flow. */
export function toMusicXml(project: Project, flow: Flow): string {
  const bars = barMap(flow);
  // divisions: the coarsest grid every notated value of the flow lands on
  let unit = TPQ;
  for (const pl of project.players)
    instrument(pl.instrumentId).staves.forEach((_, si) => {
      for (const b of bars) for (const t of notateStaff(flow.tracks[`${pl.id}:${si}`], b.start, b.len, b.meter, b.lead)) unit = gcd(unit, t.dur);
      for (const sp of flow.tracks[`${pl.id}:${si}`]?.spanners ?? []) unit = gcd(gcd(unit, sp.from), sp.to);
      for (const q of flow.tracks[`${pl.id}:${si}`]?.techniques ?? []) unit = gcd(unit, q.pos);
    });
  for (const h of flow.harmony ?? []) unit = gcd(unit, h.pos);
  const ticks = (n: number) => Math.round(n / unit);
  const x: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
    '<score-partwise version="4.0">',
    `<work><work-title>${esc(project.title)}</work-title></work>`,
    flow.title ? `<movement-title>${esc(flow.title)}</movement-title>` : '',
    `<identification><creator type="composer">${esc(project.composer)}</creator><encoding><software>Solfa</software></encoding></identification>`,
    '<part-list>',
    ...project.players.map(
      (p, i) => `<score-part id="P${i + 1}"><part-name>${esc(p.name)}</part-name><part-abbreviation>${esc(p.abbr)}</part-abbreviation></score-part>`,
    ),
    '</part-list>',
  ];
  project.players.forEach((pl, pi) => {
    const ins = instrument(pl.instrumentId);
    x.push(`<part id="P${pi + 1}">`);
    for (const b of bars) {
      const rep = flow.repeats?.find((r) => r.bar === b.index);
      const endStart = flow.endings?.find((e) => e.from === b.index);
      const endStop = flow.endings?.find((e) => e.to === b.index + 1);
      x.push(`<measure number="${b.number}"${b.lead ? ' implicit="yes"' : ''}>`);
      if (rep?.start || endStart)
        x.push(
          `<barline location="left">${rep?.start ? '<bar-style>heavy-light</bar-style>' : ''}${endStart ? `<ending type="start" number="${endStart.pass}">${endStart.pass}.</ending>` : ''}${rep?.start ? '<repeat direction="forward"/>' : ''}</barline>`,
        );
      const mark = pi === 0 ? flow.marks?.find((m) => m.bar === b.index) : undefined;
      if (mark) x.push(`<direction placement="above"><direction-type><rehearsal>${esc(mark.label)}</rehearsal></direction-type></direction>`);
      if (pi === 0)
        for (const j of flow.jumps?.filter((q) => q.bar === b.index) ?? []) {
          if (j.kind === 'segno') x.push('<direction placement="above"><direction-type><segno/></direction-type><sound segno="segno"/></direction>');
          else if (j.kind === 'coda') x.push('<direction placement="above"><direction-type><coda/></direction-type><sound coda="coda"/></direction>');
          else {
            const sound =
              j.kind === 'fine' ? 'fine="yes"' : j.kind === 'toCoda' ? 'tocoda="coda"' : j.kind.startsWith('dc') ? 'dacapo="yes"' : 'dalsegno="segno"';
            x.push(`<direction placement="above"><direction-type><words>${JUMP_TEXT[j.kind]}</words></direction-type><sound ${sound}/></direction>`);
          }
        }
      const clefNow = ins.staves.map((c, i) => clefAt(flow.tracks[`${pl.id}:${i}`], b.index, c));
      const clefChange = b.index > 0 && ins.staves.some((c, i) => clefNow[i] !== clefAt(flow.tracks[`${pl.id}:${i}`], b.index - 1, c));
      if (b.index === 0 || b.meterChange || b.keyChange || clefChange) {
        x.push('<attributes>');
        if (b.index === 0) x.push(`<divisions>${TPQ / unit}</divisions>`);
        if (b.index === 0 || b.keyChange) x.push(`<key><fifths>${b.fifths}</fifths></key>`);
        if (b.meterChange) x.push(`<time><beats>${b.meter.num}</beats><beat-type>${b.meter.den}</beat-type></time>`);
        if (b.index === 0) {
          if (ins.staves.length > 1) x.push(`<staves>${ins.staves.length}</staves>`);
        }
        if (b.index === 0 || clefChange) clefNow.forEach((c, i) => x.push(clefXml(c, i + 1)));
        x.push('</attributes>');
      }
      if (pi === 0)
        for (const h of (flow.harmony ?? []).filter((q) => q.pos >= b.start && q.pos < b.start + b.len && q.name)) {
          const c = parseChordName(h.name);
          if (!c) continue;
          const off = h.pos > b.start ? `<offset>${ticks(h.pos - b.start)}</offset>` : '';
          if (h.name.startsWith('/')) {
            // bass-only continuation (`/Bb`): root carries the bass, kind text marks the form
            x.push(`<harmony><root><root-step>${STEP_NAMES[c.step]}</root-step>${c.alter ? `<root-alter>${c.alter}</root-alter>` : ''}</root><kind text="/">other</kind>${off}</harmony>`);
            continue;
          }
          const bass = c.bassStep !== undefined ? `<bass><bass-step>${STEP_NAMES[c.bassStep]}</bass-step>${c.bassAlter ? `<bass-alter>${c.bassAlter}</bass-alter>` : ''}</bass>` : '';
          x.push(
            `<harmony><root><root-step>${STEP_NAMES[c.step]}</root-step>${c.alter ? `<root-alter>${c.alter}</root-alter>` : ''}</root><kind text="${esc(c.quality)}">${kindOf(c.quality)}</kind>${bass}${off}</harmony>`,
          );
        }
      const tempo = pi === 0 ? flow.tempos.find((t) => t.bar === b.index) : undefined;
      if (tempo)
        x.push(
          `<direction placement="above"><direction-type>${tempo.text ? `<words font-weight="bold">${esc(tempo.text)}</words>` : ''}<metronome><beat-unit>quarter</beat-unit><per-minute>${tempo.bpm}</per-minute></metronome></direction-type><sound tempo="${tempo.bpm}"/></direction>`,
        );
      ins.staves.forEach((_, si) => {
        for (const q of flow.tracks[`${pl.id}:${si}`]?.techniques ?? []) {
          if (q.pos < b.start || q.pos >= b.start + b.len) continue;
          const off = q.pos > b.start ? `<offset>${ticks(q.pos - b.start)}</offset>` : '';
          const st = ins.staves.length > 1 ? `<staff>${si + 1}</staff>` : '';
          x.push(`<direction placement="above"><direction-type><words font-style="italic">${esc(q.text)}</words></direction-type>${off}${st}</direction>`);
        }
      });
      let cursor = 0;
      ins.staves.forEach((_, si) => {
        const tr = flow.tracks[`${pl.id}:${si}`];
        const evs = new Map((tr?.events ?? []).map((e) => [e.id, e]));
        const tuplets = new Map((tr?.tuplets ?? []).map((t) => [t.id, t]));
        const staff = ins.staves.length > 1 ? `<staff>${si + 1}</staff>` : '';
        const all = notateStaff(tr, b.start, b.len, b.meter, b.lead);
        const spanDirs = directions(tr?.spanners ?? [], b.start, b.start + b.len, si + 1);
        const dirAt = (from: number, to: number, at: number) =>
          spanDirs
            .filter((d) => d.pos >= from && d.pos < to)
            .map((d) => d.xml.replace('<staff>', d.pos > at ? `<offset>${ticks(d.pos - at)}</offset><staff>` : '<staff>'));
        // note-attached lines: which notes start and stop each one
        const marksOf = (evId: string, first: boolean, last: boolean) => {
          let slur = '';
          let orn = '';
          let gl = '';
          (tr?.spanners ?? []).forEach((sp, n) => {
            if (sp.kind !== 'slur' && sp.kind !== 'gliss' && sp.kind !== 'trill') return;
            const ns = spanNotes(tr, sp);
            if (!ns.length) return;
            const num = (n % 6) + 1;
            const isStart = first && ns[0].id === evId;
            const isStop = last && ns[ns.length - 1].id === evId;
            if (sp.kind === 'slur') {
              if (isStart) slur += `<slur type="start" number="${num}"/>`;
              else if (isStop) slur += `<slur type="stop" number="${num}"/>`;
            } else if (sp.kind === 'gliss') {
              if (isStart) gl += `<glissando type="start" line-type="solid" number="${num}">gliss.</glissando>`;
              else if (isStop && ns[0].id !== evId) gl += `<glissando type="stop" number="${num}"/>`;
            } else {
              if (isStart) orn += `<trill-mark/><wavy-line type="start" number="${num}"/>`;
              if (isStop) orn += `<wavy-line type="stop" number="${num}"/>`;
            }
          });
          return `${slur}${gl}${orn ? `<ornaments>${orn}</ornaments>` : ''}`;
        };
        const voices = [...new Set(all.map((t) => t.voice))].sort((p, q) => p - q);
        for (const v of voices) {
          const toks = all.filter((t) => t.voice === v);
          const voice = `<voice>${si * VOICES + v + 1}</voice>`;
          if (cursor > 0) x.push(`<backup><duration>${ticks(cursor)}</duration></backup>`);
          cursor = 0;
          toks.forEach((t: Token, ti) => {
            if (v === voices[0]) x.push(...dirAt(ti === 0 ? Math.min(t.pos, b.start) : t.pos, t.pos + t.dur, t.pos));
            if (v === voices[0])
              for (const d of tr?.dynamics ?? [])
                if (d.pos >= t.pos && d.pos < t.pos + t.dur)
                  x.push(`<direction placement="below"><direction-type><dynamics><${d.text}/></dynamics></direction-type><staff>${si + 1}</staff></direction>`);
            if (v === voices[0])
              for (const fg of tr?.figures ?? [])
                if (fg.pos >= t.pos && fg.pos < t.pos + t.dur)
                  x.push(
                    `<figured-bass>${fg.text
                      .split(',')
                      .map((row) => {
                        const m = /^([#bn♯♭♮]?)(\d*)([#bn♯♭♮-]?)$/.exec(row.trim());
                        const name = (a: string) => (a === '#' || a === '♯' ? 'sharp' : a === 'b' || a === '♭' ? 'flat' : a === 'n' || a === '♮' ? 'natural' : '');
                        if (!m) return `<figure><figure-number>${esc(row)}</figure-number></figure>`;
                        return `<figure>${m[1] ? `<prefix>${name(m[1])}</prefix>` : ''}${m[2] ? `<figure-number>${m[2]}</figure-number>` : ''}${m[3] && name(m[3]) ? `<suffix>${name(m[3])}</suffix>` : ''}</figure>`;
                      })
                      .join('')}</figured-bass>`,
                  );
            cursor += t.dur;
            const tail = `<duration>${ticks(t.dur)}</duration>`;
            // nested tuplets: the note's time modification is the product of every level
            const chain = (t.tuplets ?? (t.tuplet ? [t.tuplet] : [])).map((id) => tuplets.get(id)).filter((x): x is Tuplet => !!x);
            const actual = chain.reduce((a, x) => a * x.actual, 1);
            const normal = chain.reduce((a, x) => a * x.normal, 1);
            const mod = chain.length ? `<time-modification><actual-notes>${actual}</actual-notes><normal-notes>${normal}</normal-notes></time-modification>` : '';
            const kind = t.fullBar ? '' : `<type>${TYPE[t.base]}</type>${'<dot/>'.repeat(t.dots)}${mod}`;
            const levels = (tk: Token | undefined) => tk?.tuplets ?? (tk?.tuplet ? [tk.tuplet] : []);
            const bracket = chain
              .map((tp, lv) => {
                const num = `<tuplet-actual><tuplet-number>${tp.actual}</tuplet-number></tuplet-actual><tuplet-normal><tuplet-number>${tp.normal}</tuplet-number></tuplet-normal>`;
                const start = levels(toks[ti - 1])[lv] !== tp.id ? `<tuplet type="start" number="${lv + 1}" bracket="yes">${num}</tuplet>` : '';
                const stop = levels(toks[ti + 1])[lv] !== tp.id ? `<tuplet type="stop" number="${lv + 1}"/>` : '';
                return start + stop;
              })
              .join('');
            const ev = t.evId ? evs.get(t.evId) : undefined;
            if (!ev) {
              x.push(`<note><rest${t.fullBar ? ' measure="yes"' : ''}/>${tail}${voice}${kind}${staff}${bracket ? `<notations>${bracket}</notations>` : ''}</note>`);
              return;
            }
            if (t.first)
              for (const chord of ev.graces ?? [])
                sortPitches(chord).forEach((p, k) =>
                  x.push(`<note><grace${ev.graces!.length === 1 ? ' slash="yes"' : ''}/>${k ? '<chord/>' : ''}${pitchXml(p)}${voice}<type>eighth</type>${staff}</note>`),
                );
            sortPitches(ev.pitches).forEach((p, k) => {
              const ties = `${t.tiePrev ? '<tie type="stop"/>' : ''}${t.tieNext ? '<tie type="start"/>' : ''}`;
              const tied = `${t.tiePrev ? '<tied type="stop"/>' : ''}${t.tieNext ? '<tied type="start"/>' : ''}`;
              const art = t.first && k === 0 ? (ev.artics ?? []).filter((a) => a !== 'fermata').map((a) => `<${a === 'marcato' ? 'strong-accent' : a}/>`).join('') : '';
              const ferm = t.first && k === 0 && ev.artics?.includes('fermata') ? '<fermata/>' : '';
              const strokes = tremStrokes(ev.ornament);
              const ornXml =
                t.first && k === 0 && ev.ornament
                  ? `<ornaments>${strokes ? `<tremolo type="single">${strokes}</tremolo>` : `<${{ mordent: 'mordent', invMordent: 'inverted-mordent', turn: 'turn', invTurn: 'inverted-turn' }[ev.ornament as 'mordent' | 'invMordent' | 'turn' | 'invTurn']}/>`}</ornaments>`
                  : '';
              const slurs = k === 0 ? marksOf(ev.id, t.first, !t.tieNext) : '';
              const marks = `${tied}${slurs}${k === 0 ? bracket : ''}${art ? `<articulations>${art}</articulations>` : ''}${ferm}${ornXml}`;
              const lyric = ev.lyric && t.first && k === 0 ? `<lyric><syllabic>single</syllabic><text>${esc(ev.lyric)}</text></lyric>` : '';
              x.push(`<note>${k ? '<chord/>' : ''}${pitchXml(p, ins.perc !== undefined)}${tail}${ties}${voice}${kind}${staff}${marks ? `<notations>${marks}</notations>` : ''}${lyric}</note>`);
            });
          });
          // lines that end on the barline
          if (v === voices[0]) x.push(...dirAt(b.start + b.len, b.start + b.len + 1, b.start + b.len));
        }
      });
      if (rep?.end || endStop)
        x.push(
          `<barline location="right">${rep?.end ? '<bar-style>light-heavy</bar-style>' : ''}${endStop ? `<ending type="${endStop.pass === 1 ? 'stop' : 'discontinue'}" number="${endStop.pass}"/>` : ''}${rep?.end ? '<repeat direction="backward"/>' : ''}</barline>`,
        );
      x.push('</measure>');
    }
    x.push('</part>');
  });
  x.push('</score-partwise>');
  return x.filter(Boolean).join('\n');
}

/** Directions for the position-based lines of one staff that start or stop inside a bar. */
function directions(spans: Spanner[], barStart: number, barEnd: number, staff: number): { pos: number; xml: string }[] {
  const out: { pos: number; xml: string }[] = [];
  const dir = (pos: number, place: 'above' | 'below', type: string) =>
    out.push({ pos, xml: `<direction placement="${place}"><direction-type>${type}</direction-type><staff>${staff}</staff></direction>` });
  spans.forEach((sp, n) => {
    const num = (n % 6) + 1;
    const starts = sp.from >= barStart && sp.from < barEnd;
    const stops = sp.to > barStart && sp.to <= barEnd;
    if (sp.kind === 'hairpin') {
      if (starts) dir(sp.from, 'below', `<wedge type="${sp.cresc ? 'crescendo' : 'diminuendo'}" number="${num}"${sp.niente ? ' niente="yes"' : ''}/>`);
      if (stops) dir(sp.to, 'below', `<wedge type="stop" number="${num}"/>`);
    } else if (sp.kind === 'ottava') {
      const o = sp.octaves ?? 1;
      const size = Math.abs(o) === 2 ? 15 : 8;
      if (starts) dir(sp.from, o > 0 ? 'above' : 'below', `<octave-shift type="${o > 0 ? 'down' : 'up'}" size="${size}" number="${num}"/>`);
      if (stops) dir(sp.to, o > 0 ? 'above' : 'below', `<octave-shift type="stop" size="${size}" number="${num}"/>`);
    } else if (sp.kind === 'pedal') {
      if (starts) dir(sp.from, 'below', '<pedal type="start" line="yes"/>');
      if (stops) dir(sp.to, 'below', '<pedal type="stop" line="yes"/>');
    } else if (sp.kind === 'line') {
      const words = sp.text ? `<words>${esc(sp.text)}</words></direction-type><direction-type>` : '';
      if (starts) dir(sp.from, 'above', `${words}<bracket type="start" number="${num}" line-end="none" line-type="${sp.dashed ? 'dashed' : 'solid'}"/>`);
      if (stops) dir(sp.to, 'above', `<bracket type="stop" number="${num}" line-end="down"/>`);
    }
  });
  return out.sort((a, b) => a.pos - b.pos);
}

const pitchXml = (p: Pitch, unpitched = false) =>
  unpitched
    ? `<unpitched><display-step>${STEP_NAMES[p.step]}</display-step><display-octave>${p.octave}</display-octave></unpitched>`
    : `<pitch><step>${STEP_NAMES[p.step]}</step>${p.alter ? `<alter>${p.alter}</alter>` : ''}<octave>${p.octave}</octave></pitch>`;
