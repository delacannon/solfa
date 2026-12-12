import { useEffect } from 'react';

const NS = 'http://www.w3.org/2000/svg';
/** On-screen width of one octave in the enlarged keyboard. */
const OCTAVE_PX = 150;
const MAX_PX = 460;

/** Hovering one of the small keyboards under a staff shows it enlarged in a tooltip just under the pointer. */
export function KeyboardTip() {
  useEffect(() => {
    let tip: HTMLDivElement | null = null;
    let over: Element | null = null;
    const hide = () => {
      tip?.remove();
      tip = null;
      over = null;
    };
    // just under the pointer, flipped above / pulled left at the window's edges
    const place = (x: number, y: number) => {
      if (!tip) return;
      const w = tip.offsetWidth;
      const h = tip.offsetHeight;
      tip.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, x + 12))}px`;
      tip.style.top = `${y + 20 + h <= window.innerHeight - 8 ? y + 20 : Math.max(8, y - h - 12)}px`;
    };
    const show = (g: SVGGraphicsElement, x: number, y: number) => {
      hide();
      over = g;
      const box = g.getBBox(); // in the diagram's own units, before its shrink-to-fit scale
      const pad = 4;
      const width = Math.min(MAX_PX, window.innerWidth - 24, (box.width / 91) * OCTAVE_PX);
      const height = (width * (box.height + 2 * pad)) / (box.width + 2 * pad);
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', `${box.x - pad} ${box.y - pad} ${box.width + 2 * pad} ${box.height + 2 * pad}`);
      svg.setAttribute('width', String(width));
      svg.setAttribute('height', String(height));
      const copy = g.cloneNode(true) as SVGGElement;
      copy.removeAttribute('transform');
      svg.appendChild(copy);
      tip = document.createElement('div');
      tip.className = 'kbd-tip';
      tip.appendChild(svg);
      document.body.appendChild(tip);
      place(x, y);
    };
    const onOver = (e: PointerEvent) => {
      // the ink takes no pointer events (the editing overlay lies over it), so hit-test the diagrams by their boxes
      if (!(e.target as Element | null)?.closest?.('.page')) return hide();
      let g: Element | null = null;
      for (const k of document.querySelectorAll('.page .kbd')) {
        const r = k.getBoundingClientRect();
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          g = k;
          break;
        }
      }
      if (g === over) return place(e.clientX, e.clientY);
      if (g) show(g as SVGGraphicsElement, e.clientX, e.clientY);
      else hide();
    };
    document.addEventListener('pointermove', onOver);
    document.addEventListener('pointerdown', hide);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      hide();
      document.removeEventListener('pointermove', onOver);
      document.removeEventListener('pointerdown', hide);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);
  return null;
}
