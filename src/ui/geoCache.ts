import type { Geometry } from '../engine/layout';

/** The geometry of the pages on screen, for commands that depend on what the engraver decided (flip). */
let current: Geometry = { bars: [], spans: [] };
export const setGeometry = (g: Geometry) => void (current = g);
export const geometry = () => current;
