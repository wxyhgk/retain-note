import { createLucideIcon, type LucideIcon } from 'lucide-react';

/**
 * RetainNote's own line icons: drawn here on a 24 grid, quiet and round as Notion's are to look at. Every shape is our
 * own (none of Notion's files or path data are in this repository, which is public). An icon not drawn yet is lucide's.
 */
export type Shape = readonly [tag: 'path' | 'circle' | 'rect' | 'ellipse' | 'line' | 'polyline' | 'polygon', attrs: Record<string, string | number>];
export type Drawing = { name: string; shapes: readonly Shape[] };

/** A line, by its path data. */
export const line = (d: string): Shape => ['path', { d }];
/** A dot (the three of ⋯, the six of a handle): filled, with no outline. */
export const dot = (cx: number, cy: number, r = 1.4): Shape => ['circle', { cx, cy, r, fill: 'currentColor', stroke: 'none' }];
export const circle = (cx: number, cy: number, r: number): Shape => ['circle', { cx, cy, r }];
export const box = (x: number, y: number, width: number, height: number, rx: number): Shape => ['rect', { x, y, width, height, rx }];

/** `name`: lucide's for the icon it stands in for (`file-text`), so its classes (`lucide lucide-file-text`) stay as they were. */
export const drawing = (name: string, ...shapes: Shape[]): Drawing => ({ name, shapes });

/** As a React icon, taking what lucide's take (size, strokeWidth, className…). */
export const component = ({ name, shapes }: Drawing): LucideIcon => createLucideIcon(name, shapes.map(([tag, attrs], at) => [tag, { ...attrs, key: String(at) }]) as Parameters<typeof createLucideIcon>[1]);

const attribute = (key: string) => (key === 'strokeWidth' ? 'stroke-width' : key);

/** As markup, for what is not drawn by React (the editor's menus and toolbar). */
export function markup({ name, shapes }: Drawing, { size = 24, strokeWidth = 1.75, attrs = '' }: { size?: number; strokeWidth?: number; attrs?: string } = {}): string {
	const body = shapes.map(([tag, each]) => `<${tag} ${Object.entries(each).map(([key, value]) => `${attribute(key)}="${value}"`).join(' ')}/>`).join('');
	return `<svg ${attrs ? `${attrs} ` : ''}xmlns="http://www.w3.org/2000/svg" class="lucide lucide-${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
