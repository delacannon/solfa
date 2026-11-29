import { instrument } from './instruments';
import { barMap } from './time';
import type { Layout, Player, Project, Track } from './types';

/**
 * Divisi: a section player's staff with div. passages engraves as two staves — div. 1 (voice 0)
 * and div. 2 (voice 1) — for the whole flow; outside the passages both staves carry the unison
 * music. Derived for one layout only, ids preserved: selection and properties still point at the
 * real music, which keeps living on the single section staff.
 */
export function divideProject(project: Project, layout: Layout): { project: Project; layout: Layout } {
  const splitting = project.players.filter(
    (p) =>
      layout.playerIds.includes(p.id) &&
      p.section &&
      instrument(p.instrumentId).staves.length === 1 &&
      project.flows.some((f) => f.tracks[`${p.id}:0`]?.divisi?.length),
  );
  if (!splitting.length) return { project, layout };

  const halves = new Map(splitting.map((p) => [p.id, [
    { ...p, id: `${p.id}~1`, name: `${p.name} div. 1`, abbr: `${p.abbr} 1` },
    { ...p, id: `${p.id}~2`, name: `${p.name} div. 2`, abbr: `${p.abbr} 2` },
  ] as [Player, Player]]));

  const players = project.players.flatMap((p) => (halves.has(p.id) ? halves.get(p.id)! : layout.playerIds.includes(p.id) ? [p] : []));

  const flows = project.flows.map((f) => {
    const bars = barMap(f);
    const tracks: Record<string, Track> = { ...f.tracks };
    for (const p of splitting) {
      const t = f.tracks[`${p.id}:0`];
      const [a, b] = halves.get(p.id)!;
      const ranges = t?.divisi ?? [];
      const divided = (pos: number) => ranges.some((r) => pos >= bars[r.fromBar].start && pos < (bars[r.toBar]?.start ?? Infinity));
      if (!t) continue;
      const v = (e: { voice?: number }) => e.voice ?? 0;
      tracks[`${a.id}:0`] = {
        ...t,
        events: t.events.filter((e) => v(e) === 0).map((e) => ({ ...e, voice: undefined })),
        spanners: t.spanners.filter((s) => (s.voice ?? 0) === 0).map((s) => ({ ...s, voice: undefined })),
        tuplets: (t.tuplets ?? []).filter((q) => (q.voice ?? 0) === 0).map((q) => ({ ...q, voice: 0 })),
      };
      tracks[`${b.id}:0`] = {
        events: t.events.filter((e) => (v(e) === 1 && divided(e.pos)) || (v(e) === 0 && !divided(e.pos))).map((e) => ({ ...e, voice: undefined })),
        dynamics: [],
        spanners: t.spanners.filter((s) => ((s.voice ?? 0) === 1 && divided(s.from)) || ((s.voice ?? 0) === 0 && !divided(s.from))).map((s) => ({ ...s, voice: undefined })),
        tuplets: (t.tuplets ?? []).filter((q) => ((q.voice ?? 0) === 1 && divided(q.pos)) || ((q.voice ?? 0) === 0 && !divided(q.pos))).map((q) => ({ ...q, voice: 0 })),
        clefs: t.clefs,
      };
    }
    return { ...f, tracks };
  });

  return {
    project: { ...project, players, flows },
    layout: { ...layout, playerIds: players.map((p) => p.id) },
  };
}
