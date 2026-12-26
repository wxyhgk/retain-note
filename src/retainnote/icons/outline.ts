import { circle as ring, dot as square, line as stroke, type Shape } from './draw.ts';

/**
 * For drawings still in outline (blocks.ts, properties.ts: made rounder, before the solids of draw.ts), until each is
 * drawn anew as a solid: the same shapes held to the same cut. A bend is a corner, never a fillet; ends are flat; the line
 * a little thinner than draw.ts's, there being more of it.
 */
const THIN = { strokeWidth: 2.25 };
/** A bend of this radius or less is a corner; a larger one is part of something round. */
const FILLET = 4.5;

const near = (a: number, b: number, by = 0.08) => Math.abs(a - b) <= by;
const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Path data with its fillets made corners: a quarter turn meets at its corner, half a turn squares off, a smaller bend is cut straight. */
export function hard(d: string): string {
	const out: string[] = [];
	let [x, y, startX, startY] = [0, 0, 0, 0];
	const number = (value: number) => String(Math.round(value * 100) / 100);
	const to = (nextX: number, nextY: number) => {
		if (!near(nextX, x, 0.005) || !near(nextY, y, 0.005)) out.push(`L${number(nextX)} ${number(nextY)}`);
		[x, y] = [nextX, nextY];
	};
	for (const [, letter, rest] of d.matchAll(/([a-z])([^a-z]*)/giu)) {
		const kind = letter!.toLowerCase();
		const relative = letter === kind;
		// An arc's two flags may be written against what follows them (`0 01.5`).
		const flat = kind === 'a' ? rest!.replace(/((?:^|[\s,])[^\s,]+[\s,]+[^\s,]+[\s,]+[^\s,]+[\s,]+)([01])[\s,]*([01])[\s,]*/gu, '$1$2 $3 ') : rest!;
		const all = [...flat.matchAll(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/giu)].map((each) => Number(each[0]));
		const count = ARGS[kind]!;
		if (!count) {
			out.push('z');
			[x, y] = [startX, startY];
			continue;
		}
		for (let at = 0; at < all.length; at += count) {
			const take = all.slice(at, at + count);
			const [fromX, fromY] = relative ? [x, y] : [0, 0];
			if (kind === 'h') to(fromX + take[0]!, y);
			else if (kind === 'v') to(x, fromY + take[0]!);
			else {
				const [endX, endY] = [fromX + take[count - 2]!, fromY + take[count - 1]!];
				const [dx, dy] = [endX - x, endY - y];
				if (kind === 'm' && !at) {
					[x, y, startX, startY] = [endX, endY, endX, endY];
					out.push(`M${number(x)} ${number(y)}`);
				} else if (kind === 'm' || kind === 'l') to(endX, endY);
				else if (kind === 'a') {
					const [r, , , large, sweep] = take as [number, number, number, number, number];
					const turn = sweep ? 1 : -1;
					if (r > FILLET || (large && !near(Math.hypot(dx, dy), 2 * r))) {
						out.push(`A${r} ${take[1]} 0 ${large} ${sweep} ${number(endX)} ${number(endY)}`);
						[x, y] = [endX, endY];
					} else if (near(Math.hypot(dx, dy), 2 * r)) {
						// Half a turn: out as far as it bulged, across, and back.
						const [outX, outY] = [(dy / 2) * turn, (-dx / 2) * turn];
						to(x + outX, y + outY);
						to(endX + outX, endY + outY);
						to(endX, endY);
					} else if (near(Math.abs(dx), Math.abs(dy)) && Math.abs(dx) > r * 0.8) {
						// A quarter: the corner on the side it bulged to.
						if (dx * dy * turn > 0) to(endX, y);
						else to(x, endY);
						to(endX, endY);
					} else to(endX, endY);
				} else if (kind === 'c') {
					const [c1x, c1y, c2x, c2y] = [fromX + take[0]! - x, fromY + take[1]! - y, endX - fromX - take[2]!, endY - fromY - take[3]!];
					const level = near(c1y, 0) && near(c2x, 0);
					const upright = near(c1x, 0) && near(c2y, 0);
					if (Math.max(Math.abs(dx), Math.abs(dy)) <= 3 && (level || upright)) {
						if (level) to(endX, y);
						else to(x, endY);
						to(endX, endY);
					} else if (Math.hypot(dx, dy) <= 3) to(endX, endY);
					else {
						out.push(`C${number(fromX + take[0]!)} ${number(fromY + take[1]!)} ${number(fromX + take[2]!)} ${number(fromY + take[3]!)} ${number(endX)} ${number(endY)}`);
						[x, y] = [endX, endY];
					}
				} else {
					out.push(`${kind.toUpperCase()}${take.map((value, each) => number(value + (each % 2 ? fromY : fromX))).join(' ')}`);
					[x, y] = [endX, endY];
				}
			}
		}
	}
	return out.join('');
}

const thin = ([tag, attrs]: Shape): Shape => [tag, { ...attrs, ...THIN }];
/** A line, by its path data. */
export const line = (d: string): Shape => thin(stroke(hard(d)));
export const circle = (cx: number, cy: number, r: number): Shape => thin(ring(cx, cy, r));
/** A box, its corners sharp whatever its drawing asked for (`_rx`: how round it had them). */
export const box = (x: number, y: number, width: number, height: number, _rx = 0): Shape => line(`M${x} ${y}h${width}v${height}h${-width}z`);
/** A dot: a square as heavy as a round one of radius `r`. */
export const dot = (cx: number, cy: number, r = 1.4): Shape => square(cx, cy, r * 0.9);
