import { describe, expect, it } from 'vitest';
import { demoProject } from './factory';
import { commonProps, gcProps, propsOf, resetProps, writeProps } from './props';

describe('item properties', () => {
  it('layers local over global', () => {
    const p = demoProject();
    const lay = p.layouts[0].id;
    writeProps(p, ['n1'], { stem: 'up', dx: 3 }, 'global', lay);
    writeProps(p, ['n1'], { stem: 'down' }, 'local', lay);
    expect(propsOf(p, lay, 'n1')).toEqual({ stem: 'down', dx: 3 });
    expect(propsOf(p, p.layouts[1].id, 'n1')).toEqual({ stem: 'up', dx: 3 });
    expect(propsOf(p, lay, 'other')).toEqual({});
  });

  it('clears empty records and the whole book when nothing is left', () => {
    const p = demoProject();
    const lay = p.layouts[0].id;
    writeProps(p, ['a'], { stem: 'up' }, 'global', lay);
    writeProps(p, ['a'], { stem: undefined }, 'global', lay);
    expect(p.props).toBeUndefined();
  });

  it('resets both scopes', () => {
    const p = demoProject();
    const lay = p.layouts[0].id;
    writeProps(p, ['a'], { stem: 'up' }, 'global', lay);
    writeProps(p, ['a'], { dy: 4 }, 'local', lay);
    resetProps(p, ['a']);
    expect(p.props).toBeUndefined();
  });

  it('drops overrides of items and layouts that are gone', () => {
    const p = demoProject();
    const lay = p.layouts[0].id;
    const ev = Object.values(p.flows[0].tracks)[0].events[0];
    writeProps(p, [ev.id, 'ghost'], { stem: 'up' }, 'global', lay);
    writeProps(p, [ev.id], { dx: 2 }, 'local', 'gone-layout');
    gcProps(p);
    expect(Object.keys(p.props!.global)).toEqual([ev.id]);
    expect(p.props!.local).toEqual({});
  });

  it('reports what the selection shares', () => {
    const p = demoProject();
    const lay = p.layouts[0].id;
    writeProps(p, ['a', 'b'], { stem: 'up' }, 'global', lay);
    writeProps(p, ['b'], { dx: 5 }, 'global', lay);
    expect(commonProps(p, lay, ['a', 'b'], 'effective').stem).toBe('up');
    expect(commonProps(p, lay, ['a', 'b'], 'effective').dx).toBeUndefined();
  });
});
