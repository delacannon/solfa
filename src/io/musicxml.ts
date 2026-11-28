import { notateStaff, type Token } from '../engine/notate';
import { instrument } from '../model/instruments';
import { STEP_NAMES, sortPitches } from '../model/pitch';
import { barMap } from '../model/time';
import { clefAt } from '../model/transpose';
import { VOICES, type Clef, type Flow, type Pitch, type Project } from '../model/types';

const TYPE: Record<number, string> = { 384: 'whole', 192: 'half', 96: 'quarter', 48: 'eighth', 24: '16th', 12: '32nd' };
const CLEF: Record<Clef, [string, number]> = { treble: ['G', 2], bass: ['F', 4], alto: ['C', 3], tenor: ['C', 4], treble8vb: ['G', 2] };
const clefXml = (c: Clef, n: number) =>
  `<clef number="${n}"><sign>${CLEF[c][0]}</sign><line>${CLEF[c][1]}</line>${c === 'treble8vb' ? '<clef-octave-change>-1</clef-octave-change>' : ''}</clef>`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** MusicXML 4.0 partwise export of one flow. */
export function toMusicXml(project: Project, flow: Flow): string {
  const bars = barMap(flow);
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
      x.push(`<measure number="${b.number}"${b.lead ? ' implicit="yes"' : ''}>`);
      if (rep?.start) x.push('<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>');
      const clefNow = ins.staves.map((c, i) => clefAt(flow.tracks[`${pl.id}:${i}`], b.index, c));
      const clefChange = b.index > 0 && ins.staves.some((c, i) => clefNow[i] !== clefAt(flow.tracks[`${pl.id}:${i}`], b.index - 1, c));
      if (b.index === 0 || b.meterChange || b.keyChange || clefChange) {
        x.push('<attributes>');
        if (b.index === 0) x.push('<divisions>96</divisions>');
        if (b.index === 0 || b.keyChange) x.push(`<key><fifths>${b.fifths}</fifths></key>`);
        if (b.meterChange) x.push(`<time><beats>${b.meter.num}</beats><beat-type>${b.meter.den}</beat-type></time>`);
        if (b.index === 0) {
          if (ins.staves.length > 1) x.push(`<staves>${ins.staves.length}</staves>`);
        }
        if (b.index === 0 || clefChange) clefNow.forEach((c, i) => x.push(clefXml(c, i + 1)));
        x.push('</attributes>');
      }
      const tempo = pi === 0 ? flow.tempos.find((t) => t.bar === b.index) : undefined;
      if (tempo)
        x.push(
          `<direction placement="above"><direction-type>${tempo.text ? `<words font-weight="bold">${esc(tempo.text)}</words>` : ''}<metronome><beat-unit>quarter</beat-unit><per-minute>${tempo.bpm}</per-minute></metronome></direction-type><sound tempo="${tempo.bpm}"/></direction>`,
        );
      let cursor = 0;
      ins.staves.forEach((_, si) => {
        const tr = flow.tracks[`${pl.id}:${si}`];
        const evs = new Map((tr?.events ?? []).map((e) => [e.id, e]));
        const tuplets = new Map((tr?.tuplets ?? []).map((t) => [t.id, t]));
        const staff = ins.staves.length > 1 ? `<staff>${si + 1}</staff>` : '';
        const all = notateStaff(tr, b.start, b.len, b.meter, b.lead);
        const voices = [...new Set(all.map((t) => t.voice))].sort((p, q) => p - q);
        for (const v of voices) {
          const toks = all.filter((t) => t.voice === v);
          const voice = `<voice>${si * VOICES + v + 1}</voice>`;
          if (cursor > 0) x.push(`<backup><duration>${cursor}</duration></backup>`);
          cursor = 0;
          toks.forEach((t: Token, ti) => {
            if (v === voices[0])
              for (const d of tr?.dynamics ?? [])
                if (d.pos >= t.pos && d.pos < t.pos + t.dur)
                  x.push(`<direction placement="below"><direction-type><dynamics><${d.text}/></dynamics></direction-type><staff>${si + 1}</staff></direction>`);
            cursor += t.dur;
            const tail = `<duration>${t.dur}</duration>`;
            const tp = t.tuplet ? tuplets.get(t.tuplet) : undefined;
            const mod = tp ? `<time-modification><actual-notes>${tp.actual}</actual-notes><normal-notes>${tp.normal}</normal-notes></time-modification>` : '';
            const kind = t.fullBar ? '' : `<type>${TYPE[t.base]}</type>${t.dots ? '<dot/>' : ''}${mod}`;
            const bracket = !tp
              ? ''
              : `${toks[ti - 1]?.tuplet !== t.tuplet ? '<tuplet type="start" bracket="yes"/>' : ''}${toks[ti + 1]?.tuplet !== t.tuplet ? '<tuplet type="stop"/>' : ''}`;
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
              const slurs =
                k === 0
                  ? (tr?.slurs ?? [])
                      .map((sl, n) =>
                        sl.from === ev.id && t.first
                          ? `<slur type="start" number="${(n % 6) + 1}"/>`
                          : sl.to === ev.id && !t.tieNext
                            ? `<slur type="stop" number="${(n % 6) + 1}"/>`
                            : '',
                      )
                      .join('')
                  : '';
              const marks = `${tied}${slurs}${k === 0 ? bracket : ''}${art ? `<articulations>${art}</articulations>` : ''}${ferm}`;
              const lyric = ev.lyric && t.first && k === 0 ? `<lyric><syllabic>single</syllabic><text>${esc(ev.lyric)}</text></lyric>` : '';
              x.push(`<note>${k ? '<chord/>' : ''}${pitchXml(p)}${tail}${ties}${voice}${kind}${staff}${marks ? `<notations>${marks}</notations>` : ''}${lyric}</note>`);
            });
          });
        }
      });
      if (rep?.end) x.push('<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>');
      x.push('</measure>');
    }
    x.push('</part>');
  });
  x.push('</score-partwise>');
  return x.filter(Boolean).join('\n');
}

const pitchXml = (p: Pitch) => `<pitch><step>${STEP_NAMES[p.step]}</step>${p.alter ? `<alter>${p.alter}</alter>` : ''}<octave>${p.octave}</octave></pitch>`;
