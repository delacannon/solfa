import { instrument } from './instruments';
import type { Layout, Player, Project, Track } from './types';

/**
 * Condensing: in a score layout, consecutive players holding the same single-staff instrument
 * share one staff — the first as the upper voice, the second as the lower. The result is a
 * derived project used only for engraving that layout; note ids are kept, so selection and
 * properties still point at the real music. Edit in the part (or uncondensed) as usual.
 */
export function condenseProject(project: Project, layout: Layout): { project: Project; layout: Layout } {
  const inLayout = project.players.filter((p) => layout.playerIds.includes(p.id));
  const pairs: [Player, Player][] = [];
  for (let i = 0; i + 1 < inLayout.length; i++) {
    const [a, b] = [inLayout[i], inLayout[i + 1]];
    if (a.instrumentId === b.instrumentId && instrument(a.instrumentId).staves.length === 1 && !pairs.some(([, q]) => q === a)) {
      pairs.push([a, b]);
      i++;
    }
  }
  if (!pairs.length) return { project, layout };

  const gone = new Set(pairs.flatMap(([a, b]) => [a.id, b.id]));
  const number = (name: string) => name.replace(/\s*\d+$/, '');
  const mergedPlayers = pairs.map(([a, b]) => ({
    ...a,
    id: `${a.id}+${b.id}`,
    name: `${number(a.name)} 1.2`,
    abbr: `${number(a.abbr)} 1.2`,
  }));

  const players: Player[] = [];
  for (const p of inLayout) {
    const pair = pairs.find(([a]) => a === p);
    if (pair) players.push(mergedPlayers[pairs.indexOf(pair)]);
    else if (!gone.has(p.id)) players.push(p);
  }

  const flows = project.flows.map((f) => {
    const tracks: Record<string, Track> = { ...f.tracks };
    pairs.forEach(([a, b], i) => {
      const ta = f.tracks[`${a.id}:0`] ?? { events: [], dynamics: [], spanners: [] };
      const tb = f.tracks[`${b.id}:0`] ?? { events: [], dynamics: [], spanners: [] };
      tracks[`${mergedPlayers[i].id}:0`] = {
        events: [...ta.events.map((e) => ({ ...e, voice: 0 })), ...tb.events.map((e) => ({ ...e, voice: 1 }))].sort((x, y) => x.pos - y.pos || (x.voice ?? 0) - (y.voice ?? 0)),
        dynamics: ta.dynamics,
        spanners: [...ta.spanners.map((s) => ({ ...s, voice: 0 })), ...tb.spanners.map((s) => ({ ...s, voice: 1 }))],
        tuplets: [...(ta.tuplets ?? []).map((t) => ({ ...t, voice: 0 })), ...(tb.tuplets ?? []).map((t) => ({ ...t, voice: 1 }))],
        clefs: ta.clefs,
      };
    });
    return { ...f, tracks };
  });

  return {
    project: { ...project, players, flows },
    layout: { ...layout, playerIds: players.map((p) => p.id) },
  };
}
