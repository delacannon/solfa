import type { Clef } from '../../model/types';

export { spell } from '../../model/pitch';

export function parseXml(src: string): Element {
  const doc = new DOMParser().parseFromString(src, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('That file is not valid XML');
  return doc.documentElement;
}

/** Direct children with a tag name. */
export const kids = (el: Element, tag: string): Element[] => [...el.children].filter((c) => c.tagName === tag);
export const kid = (el: Element | undefined, tag: string): Element | undefined =>
  el ? [...el.children].find((c) => c.tagName === tag) : undefined;
/** Follow a path of direct children. */
export const dig = (el: Element | undefined, ...path: string[]): Element | undefined => path.reduce(kid, el);
export const str = (el: Element | undefined, ...path: string[]): string => dig(el, ...path)?.textContent?.trim() ?? '';
export const num = (el: Element | undefined, ...path: string[]): number | undefined => {
  const s = str(el, ...path);
  const n = s === '' ? NaN : Number(s);
  return Number.isFinite(n) ? n : undefined;
};

export const clefOf = (sign: string, line?: number, octave = 0): Clef =>
  sign === 'F' ? 'bass' : sign === 'C' ? (line === 4 ? 'tenor' : 'alto') : octave < 0 ? 'treble8vb' : 'treble';
