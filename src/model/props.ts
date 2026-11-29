import type { Project } from './types';

/**
 * Per-item overrides of what the engraver decides. Sparse: only keys that differ from the default are
 * stored. Global values apply in every layout, local ones in one layout and win over global ones.
 */
export interface Props {
  /** note: stem direction */
  stem?: 'up' | 'down';
  /** note: `break` starts a new beam group here, `none` leaves the note unbeamed (flags) */
  beam?: 'break' | 'none';
  /** note: side its ties curve to */
  tie?: 'up' | 'down';
  /** slur: side it curves to */
  curve?: 'up' | 'down';
  /** graphical offset in staff spaces ÷ 10 (engraving units): x right, y down */
  dx?: number;
  dy?: number;
  /** drawn nowhere (still plays) */
  hidden?: boolean;
  /** note of a grand-staff instrument drawn on the staff above or below (cross-staff beaming) */
  cross?: 'up' | 'down';
}

export type ItemKind = 'note' | 'dynamic' | 'span' | 'slur';
export type Scope = 'global' | 'local';

export interface ProjectProps {
  global: Record<string, Props>;
  local: Record<string, Record<string, Props>>;
}

type Key = keyof Props;

/** One editable property: the table behind the Properties panel and the palette commands. */
export interface PropSpec {
  key: Key;
  label: string;
  kinds: ItemKind[];
  type: 'enum' | 'number' | 'bool';
  options?: { value: string; label: string }[];
  /** the mode it belongs to: Write mode edits global by default, Engrave mode local */
  mode: 'write' | 'engrave';
}

export const PROPS: PropSpec[] = [
  { key: 'stem', label: 'Stem', kinds: ['note'], type: 'enum', mode: 'write', options: [{ value: 'up', label: 'Up' }, { value: 'down', label: 'Down' }] },
  { key: 'cross', label: 'Cross-staff', kinds: ['note'], type: 'enum', mode: 'write', options: [{ value: 'up', label: 'Staff above' }, { value: 'down', label: 'Staff below' }] },
  { key: 'beam', label: 'Beam', kinds: ['note'], type: 'enum', mode: 'write', options: [{ value: 'break', label: 'Start new' }, { value: 'none', label: 'No beam' }] },
  { key: 'tie', label: 'Tie', kinds: ['note'], type: 'enum', mode: 'engrave', options: [{ value: 'up', label: 'Above' }, { value: 'down', label: 'Below' }] },
  { key: 'curve', label: 'Curve', kinds: ['slur'], type: 'enum', mode: 'engrave', options: [{ value: 'up', label: 'Above' }, { value: 'down', label: 'Below' }] },
  { key: 'dx', label: 'Offset X', kinds: ['note', 'dynamic', 'span', 'slur'], type: 'number', mode: 'engrave' },
  { key: 'dy', label: 'Offset Y', kinds: ['dynamic', 'span', 'slur'], type: 'number', mode: 'engrave' },
  { key: 'hidden', label: 'Hidden', kinds: ['note', 'dynamic', 'span', 'slur'], type: 'bool', mode: 'engrave' },
];

const EMPTY: Props = Object.freeze({}) as Props;

/** Effective properties of an item in a layout: global, then the layout's own on top. */
export function propsOf(project: Project, layoutId: string | undefined, id: string): Props {
  const p = project.props;
  if (!p) return EMPTY;
  const g = p.global[id];
  const l = layoutId ? p.local[layoutId]?.[id] : undefined;
  return g && l ? { ...g, ...l } : (l ?? g ?? EMPTY);
}

/** A reader bound to one layout, for the engraver. */
export const propReader = (project: Project, layoutId: string | undefined) => (id: string) => propsOf(project, layoutId, id);

/** Set (or with `undefined`, clear) properties of items, in place on a draft project. Empty records are removed. */
export function writeProps(project: Project, ids: string[], patch: Partial<Record<Key, unknown>>, scope: Scope, layoutId: string) {
  const p = (project.props ??= { global: {}, local: {} });
  const book = scope === 'global' ? p.global : (p.local[layoutId] ??= {});
  for (const id of ids) {
    const cur: Record<string, unknown> = { ...(book[id] ?? {}) };
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === null || v === 0 || v === false) delete cur[k];
      else cur[k] = v;
    }
    if (Object.keys(cur).length) book[id] = cur as Props;
    else delete book[id];
  }
  if (scope === 'local' && !Object.keys(book).length) delete p.local[layoutId];
  if (!Object.keys(p.global).length && !Object.keys(p.local).length) delete project.props;
}

/** Clear every override of items, in both scopes and all layouts. */
export function resetProps(project: Project, ids: string[]) {
  const p = project.props;
  if (!p) return;
  for (const id of ids) {
    delete p.global[id];
    for (const book of Object.values(p.local)) delete book[id];
  }
  for (const [lid, book] of Object.entries(p.local)) if (!Object.keys(book).length) delete p.local[lid];
  if (!Object.keys(p.global).length && !Object.keys(p.local).length) delete project.props;
}

/** Drop overrides of items that no longer exist, and of layouts that are gone. */
export function gcProps(project: Project) {
  const p = project.props;
  if (!p) return;
  const live = new Set<string>();
  for (const f of project.flows) {
    for (const h of f.harmony ?? []) live.add(h.id);
    for (const t of Object.values(f.tracks)) {
      for (const e of t.events) live.add(e.id);
      for (const d of t.dynamics) live.add(d.id);
      for (const s of t.spanners) live.add(s.id);
      for (const q of t.techniques ?? []) live.add(q.id);
      for (const q of t.figures ?? []) live.add(q.id);
      for (const q of t.cues ?? []) live.add(q.id);
      for (const q of t.ossia ?? []) live.add(q.id);
    }
  }
  for (const f of project.flows) for (let i = 0; i < f.bars; i++) live.add(`${f.id}/bar${i}`);
  const layouts = new Set(project.layouts.map((l) => l.id));
  for (const id of Object.keys(p.global)) if (!live.has(id)) delete p.global[id];
  for (const [lid, book] of Object.entries(p.local)) {
    if (!layouts.has(lid)) {
      delete p.local[lid];
      continue;
    }
    for (const id of Object.keys(book)) if (!live.has(id)) delete book[id];
    if (!Object.keys(book).length) delete p.local[lid];
  }
  if (!Object.keys(p.global).length && !Object.keys(p.local).length) delete project.props;
}

/** Values shared by every item (`undefined` where they differ or are unset), for the panel. */
export function commonProps(project: Project, layoutId: string, ids: string[], scope: Scope | 'effective'): Partial<Record<Key, unknown>> {
  const read = (id: string): Props =>
    scope === 'effective' ? propsOf(project, layoutId, id) : scope === 'global' ? (project.props?.global[id] ?? EMPTY) : (project.props?.local[layoutId]?.[id] ?? EMPTY);
  const out: Partial<Record<Key, unknown>> = {};
  if (!ids.length) return out;
  for (const spec of PROPS) {
    const vals = ids.map((id) => read(id)[spec.key]);
    if (vals.every((v) => v === vals[0])) out[spec.key] = vals[0];
  }
  return out;
}
