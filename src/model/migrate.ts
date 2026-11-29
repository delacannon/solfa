import { TPQ, TPQ_V1, type Project } from './types';

/** Current project file version. */
export const VERSION = 2;

type Any = Record<string, unknown>;
const list = (x: unknown): Any[] => (Array.isArray(x) ? (x as Any[]) : []);

/** Version 1 counted 96 ticks to the quarter; version 2 counts `TPQ`. Every time value scales exactly. */
function v1to2(p: Any) {
  const k = TPQ / TPQ_V1;
  const scale = (o: Any, ...keys: string[]) => keys.forEach((key) => typeof o[key] === 'number' && (o[key] = (o[key] as number) * k));
  for (const f of list(p.flows)) {
    scale(f, 'pickup');
    for (const h of list(f.harmony)) scale(h, 'pos');
    for (const t of Object.values((f.tracks ?? {}) as Record<string, Any>)) {
      for (const e of list(t.events)) scale(e, 'pos', 'dur');
      for (const d of list(t.dynamics)) scale(d, 'pos');
      for (const x of list(t.tuplets)) scale(x, 'pos', 'span');
    }
  }
  p.version = 2;
}

/**
 * Bring a project of any known version up to the current one, in place, and return it.
 * Files without a version are the first format.
 */
export function migrateProject<T = Project>(project: T): T {
  const p = project as unknown as Any;
  if (!p || typeof p !== 'object') return project;
  const v = typeof p.version === 'number' ? p.version : 1;
  if (v < 2) v1to2(p);
  return project;
}

/** A note value saved by version 1 (the armed duration of the store). */
export const migrateTicks = (ticks: number, version: number) => (version < 2 ? ticks * (TPQ / TPQ_V1) : ticks);
