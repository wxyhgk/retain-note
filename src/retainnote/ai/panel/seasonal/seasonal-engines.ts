/**
 * The seasonal layers' engines (docs/plans/ai-input-seasonal.md): the snow over the
 * input card's top edge and the frost in the inner box's corners, both drawn on
 * Canvas with seeded randomness (the same shape every time) and no assets.
 * The behaviour and numbers follow the reference demo's formulas (a reimplementation
 * of Antigravity Holiday Frost's snow/frost behaviour, rewritten here); the drawing
 * itself is this file's.
 */

export const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

/** A seeded RNG (mulberry-style): the same seed draws the same flakes and frost. */
export function makeRng(seed: number): () => number {
	let a = seed | 0;
	return () => {
		a = (a + 1831565813) | 0;
		let b = Math.imul(a ^ (a >>> 15), 1 | a);
		b ^= b + Math.imul(b ^ (b >>> 7), 61 | b);
		return ((b ^ (b >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * When the winter theme shows (Antigravity's gate): December whole, or New Year's Day.
 * Exported for tests; the caller also demands the author's own seasonal switch.
 */
export function seasonalInWindow(date: Date): boolean {
	return date.getMonth() === 11 || (date.getMonth() === 0 && date.getDate() === 1);
}

/* ------------------------------------------------------------------ themes */

/** A costume the snow family can wear; the interface every later festival theme plugs into. */
export type SeasonalThemeId = 'snow' | 'winter' | 'christmas';
/** What 设置 › 外观 › 季节主题 asks for: by the date, or one costume chosen to stay. */
export type SeasonalThemeChoice = 'auto' | SeasonalThemeId;

/**
 * The costume the date asks for: the winter solstice's days wear winter, Christmas wears
 * christmas, the rest of December (and New Year's Day) the plain snow; outside the window,
 * none yet (later festival themes join here as they are ported).
 */
export function autoThemeForDate(date: Date): SeasonalThemeId | null {
	if (date.getMonth() === 11) {
		if (date.getDate() >= 21 && date.getDate() <= 23) return 'winter';
		if (date.getDate() === 25) return 'christmas';
		return 'snow';
	}
	if (date.getMonth() === 0 && date.getDate() === 1) return 'snow';
	return null;
}

/** The costume to draw: a chosen one stays all year; `auto` follows the date (or nothing). */
export function resolveSeasonalTheme(choice: SeasonalThemeChoice, date: Date): SeasonalThemeId | null {
	return choice === 'auto' ? autoThemeForDate(date) : choice;
}

/** What a snow decoration (a theme's extras over the ridge) is given to draw with. */
export interface SnowGeom {
	canvasW: number;
	canvasH: number;
	ridge: Ridge;
	fraction: number;
	tSec: number;
	/** The ridge's surface height (canvas y) at a canvas x. */
	surfaceAt(x: number): number;
}

/** The fraction of the context a conversation has used, 0 when it does not say. */
export function usageFraction(usage: { used: number; size: number } | undefined | null): number {
	if (!usage || usage.size <= 0) return 0;
	return clamp01(usage.used / usage.size);
}

/** Frost amount from the input's length: an empty input is full frost, 24 characters nearly none. */
export const frostGrowForLength = (length: number): number => 1 - (Math.min(1, Math.max(0, length) / 24) * 0.94);

export interface SnowPalette {
	flakeRgb: string;
	flakeAlphaScale: number;
	puffRgb: string;
	puffAlphaScale: number;
	driftTopRgba: string;
	driftBottomRgba: string;
	driftStrokeRgba?: string;
}

export interface FrostPalette {
	hazeRgb: string;
	hazeAlpha0: number;
	hazeAlpha1: number;
	speckRgb: string;
	speckAlphaScale: number;
	fernRgb: string;
	fernAlphaScale: number;
	rimRgb: string;
	rimAlpha: number;
}

export const DARK_SNOW: SnowPalette = {
	flakeRgb: '255,255,255', flakeAlphaScale: 1,
	puffRgb: '255,255,255', puffAlphaScale: 0.85,
	driftTopRgba: 'rgba(255,255,255,0.98)', driftBottomRgba: 'rgba(206,224,246,0.95)',
};
export const LIGHT_SNOW: SnowPalette = {
	flakeRgb: '110,162,218', flakeAlphaScale: 0.85,
	puffRgb: '92,152,216', puffAlphaScale: 0.78,
	driftTopRgba: 'rgba(235,245,255,0.98)', driftBottomRgba: 'rgba(168,204,240,0.92)',
	driftStrokeRgba: 'rgba(92,152,216,0.38)',
};
export const DARK_FROST: FrostPalette = {
	hazeRgb: '196,224,255', hazeAlpha0: 0.13, hazeAlpha1: 0.05,
	speckRgb: '230,242,255', speckAlphaScale: 1,
	fernRgb: '226,240,255', fernAlphaScale: 1,
	rimRgb: '235,246,255', rimAlpha: 0.42,
};
export const LIGHT_FROST: FrostPalette = {
	hazeRgb: '110,162,218', hazeAlpha0: 0.14, hazeAlpha1: 0.055,
	speckRgb: '74,128,188', speckAlphaScale: 0.85,
	fernRgb: '62,118,182', fernAlphaScale: 1.05,
	rimRgb: '92,152,216', rimAlpha: 0.42,
};

/** Size a canvas backing store with the device pixel ratio capped at 2; returns its context. */
export function setupCanvas(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null {
	const dpr = Math.min(2, window.devicePixelRatio || 1);
	canvas.width = Math.max(1, Math.round(width * dpr));
	canvas.height = Math.max(1, Math.round(height * dpr));
	canvas.style.width = `${width}px`;
	canvas.style.height = `${height}px`;
	const ctx = canvas.getContext('2d');
	if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	return ctx;
}

/* ------------------------------------------------------------------ snow */

interface Flake { x: number; y: number; vy: number; r: number; a: number; sw: number; ph: number }
interface Puff { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number }
interface Ridge { x: number; y: number; w: number }

export interface SnowEngine {
	resize(canvasW: number, canvasH: number, ridge: Ridge): void;
	setContextFraction(fraction: number, opts?: { snap?: boolean; compacted?: boolean }): void;
	puff(count: number, moveFactor: number): void;
	clearPuffs(): void;
	hasActivePuffs(): boolean;
	activeFlakeCount(): number;
	targetHeightPx(): number;
	contextFractionValue(): number;
	ridgeGeom(): { canvasW: number; canvasH: number; ridge: Ridge };
	surfaceAt(x: number): number;
	stepAndDraw(ctx: CanvasRenderingContext2D, tSec: number, dt: number, palette: SnowPalette, decorate?: (ctx: CanvasRenderingContext2D, geom: SnowGeom) => void): void;
}

export function createSnowEngine(): SnowEngine {
	const rand = makeRng(5);
	const flakes: Flake[] = [];
	const puffs: Puff[] = [];
	let canvasW = 0;
	let canvasH = 0;
	let ridge: Ridge = { x: 0, y: 0, w: 0 };
	let contextFraction = 0;
	let current = new Float32Array(0);
	let target = new Float32Array(0);
	let cornerCut = new Float32Array(0);
	let pathDirty = true;
	let cachedPath: Path2D | null = null;

	function computeTarget(length: number): void {
		const amp = 3.2 + 8.8 * Math.pow(clamp01(contextFraction), 1.8);
		for (let i = 0; i < length; i++) {
			target[i] = Math.max(0.3,
				amp * (0.72 + 0.16 * Math.sin(i * 0.045 + 1) + 0.08 * Math.sin(i * 0.13 + 4) + 0.04 * Math.sin(i * 0.31)),
			) * clamp01((Math.min(i, length - 1 - i) - 16) / 22);
		}
	}

	function respawn(f: Flake, fromTop: boolean): Flake {
		f.x = rand() * canvasW;
		f.y = fromTop ? -4 : rand() * Math.max(1, ridge.y);
		f.vy = 13 + rand() * 16;
		f.r = 0.6 + rand();
		f.a = 0.35 + rand() * 0.5;
		f.sw = 0.6 + rand() * 1.2;
		f.ph = rand() * 6.28;
		return f;
	}

	function spawnPuffs(count: number, moveFactor: number, collapse = false): void {
		const length = current.length;
		if (length <= 24) return;
		for (let i = 0; i < length; i++) {
			if (collapse) current[i] *= moveFactor;
			else if (current[i] > target[i]) current[i] = target[i] + (current[i] - target[i]) * moveFactor;
		}
		pathDirty = true;
		for (let n = 0; n < count; n++) {
			const idx = 12 + Math.floor(rand() * (length - 24));
			puffs.push({
				x: ridge.x + idx,
				y: ridge.y + cornerCut[idx] - current[idx] - 1,
				vx: (rand() - 0.5) * 46,
				vy: -(8 + rand() * 30),
				life: 0, max: 0.7 + rand() * 0.6, r: 0.7 + rand() * 0.9,
			});
		}
	}

	const engine: SnowEngine = {
		resize(w, h, r) {
			canvasW = w; canvasH = h; ridge = r;
			const length = Math.max(2, Math.round(ridge.w));
			if (length !== current.length) {
				current = new Float32Array(length);
				target = new Float32Array(length);
				cornerCut = new Float32Array(length);
				computeTarget(length);
				for (let i = 0; i < length; i++) {
					current[i] = target[i];
					const edge = Math.min(i, length - 1 - i);
					if (edge >= 26) cornerCut[i] = 0;
					else {
						const b = 26 - edge;
						cornerCut[i] = 26 - Math.sqrt(Math.max(0, 676 - b * b));
					}
				}
			}
			pathDirty = true;
			if (flakes.length === 0 && canvasW > 0 && canvasH > 0) {
				for (let i = 0; i < 44; i++) flakes.push(respawn({ x: 0, y: 0, vy: 0, r: 0, a: 0, sw: 0, ph: 0 }, false));
			}
		},

		setContextFraction(frac, opts) {
			frac = clamp01(frac);
			const dropped = opts?.compacted === true || contextFraction - frac >= 0.15;
			contextFraction = frac;
			if (current.length > 0) {
				computeTarget(current.length);
				if (opts?.snap) {
					for (let i = 0; i < current.length; i++) current[i] = target[i];
					pathDirty = true;
				} else if (dropped) {
					spawnPuffs(28, 0.15, true);
				}
			}
		},

		puff(count, moveFactor) { spawnPuffs(count, moveFactor, false); },
		clearPuffs() { puffs.length = 0; },
		hasActivePuffs() { return puffs.length > 0; },
		activeFlakeCount() { return Math.round(20 + 24 * Math.pow(clamp01(contextFraction), 1.5)); },
		targetHeightPx() { return 3.2 + 8.8 * Math.pow(clamp01(contextFraction), 1.8); },
		contextFractionValue() { return contextFraction; },
		ridgeGeom() { return { canvasW, canvasH, ridge }; },
		surfaceAt(x) {
			const length = current.length;
			if (!length) return ridge.y;
			const col = Math.max(0, Math.min(length - 1, Math.round(x - ridge.x)));
			return ridge.y + cornerCut[col] - current[col];
		},

		stepAndDraw(ctx, tSec, dt, palette, decorate) {
			const length = current.length;
			ctx.clearRect(0, 0, canvasW, canvasH);
			if (canvasW <= 0 || canvasH <= 0 || length <= 32) return;

			if (dt > 0) {
				const ease = Math.min(1, dt * 4);
				let changed = false;
				for (let i = 16; i < length - 16; i++) {
					const lo = target[i];
					const hi = lo + 2.4 * clamp01((Math.min(i, length - 1 - i) - 16) / 22);
					if (current[i] < lo - 0.02) { current[i] += (lo - current[i]) * ease; changed = true; }
					else if (current[i] > hi + 0.02) { current[i] += (hi - current[i]) * ease; changed = true; }
				}
				if (changed) pathDirty = true;

				const active = Math.min(flakes.length, engine.activeFlakeCount());
				ctx.fillStyle = `rgb(${palette.flakeRgb})`;
				for (let i = 0; i < active; i++) {
					const f = flakes[i];
					const prevY = f.y;
					f.y += f.vy * dt;
					f.x += Math.sin(tSec * f.sw + f.ph) * 7 * dt;
					const col = Math.round(f.x - ridge.x);
					if (col > 8 && col < length - 8) {
						const surfaceY = ridge.y + cornerCut[col] - current[col];
						if (prevY < surfaceY && f.y >= surfaceY) {
							let deposited = false;
							for (let d = -5; d <= 5; d++) {
								const idx = col + d;
								if (idx < 0 || idx >= length) continue;
								const cap = Math.min(
									target[idx] + 2.4 * clamp01((Math.min(idx, length - 1 - idx) - 16) / 22),
									current[idx] + 0.3 * f.r * Math.exp((-d * d) / 8),
								);
								if (cap > current[idx]) { current[idx] = cap; deposited = true; }
							}
							if (deposited) pathDirty = true;
							respawn(f, true);
							continue;
						}
					}
					if (f.y > canvasH + 4) { respawn(f, true); continue; }
					const alpha = f.a * palette.flakeAlphaScale * clamp01(f.y / 22) *
						(f.y > ridge.y + 4 ? clamp01(1 - (f.y - (ridge.y + 4)) / 18) : 1);
					if (alpha > 0.01) {
						ctx.globalAlpha = clamp01(alpha);
						ctx.beginPath();
						ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
						ctx.fill();
					}
				}

				if (puffs.length > 0) {
					ctx.fillStyle = `rgb(${palette.puffRgb})`;
					for (let i = puffs.length - 1; i >= 0; i--) {
						const p = puffs[i];
						p.life += dt;
						if (p.life > p.max) { puffs.splice(i, 1); continue; }
						p.vy += 70 * dt;
						p.x += p.vx * dt;
						p.y += p.vy * dt;
						ctx.globalAlpha = clamp01(palette.puffAlphaScale * (1 - p.life / p.max));
						ctx.beginPath();
						ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
						ctx.fill();
					}
				}
				ctx.globalAlpha = 1;
			}

			if (pathDirty || !cachedPath) {
				const path = new Path2D();
				path.moveTo(ridge.x + 16, ridge.y + cornerCut[16] + 0.6);
				for (let i = 16; i < length - 16; i++) path.lineTo(ridge.x + i, ridge.y + cornerCut[i] - current[i]);
				for (let i = length - 16 - 1; i >= 16; i--) path.lineTo(ridge.x + i, ridge.y + cornerCut[i] + 0.6);
				path.closePath();
				cachedPath = path;
				pathDirty = false;
			}
			const grad = ctx.createLinearGradient(0, ridge.y - 12 - 2.4, 0, ridge.y + 3);
			grad.addColorStop(0, palette.driftTopRgba);
			grad.addColorStop(1, palette.driftBottomRgba);
			ctx.fillStyle = grad;
			ctx.fill(cachedPath);
			if (palette.driftStrokeRgba) {
				ctx.strokeStyle = palette.driftStrokeRgba;
				ctx.lineWidth = 0.75;
				ctx.stroke(cachedPath);
			}
			// A theme's extras over the finished ridge (lights, tangyuan…), drawn last.
			decorate?.(ctx, { canvasW, canvasH, ridge, fraction: contextFraction, tSec, surfaceAt: (x) => engine.surfaceAt(x) });
		},
	};
	return engine;
}

/* ------------------------------------------------------------------ frost */

const FROST_BASE_RADIUS = 175;
const FROST_SCALE_MAX = 175 * 1.36;

interface Speck { x: number; y: number; d: number; baseAlpha: number; size: number }
interface Fern { seed: number; x: number; y: number; a: number; len: number; near: number; baseAlpha: number }
interface FrostData { specks: Speck[]; ferns: Fern[] }

const frostCache = new Map<string, FrostData>();

function generateFrost(seed: number, scale: number, cornerRadius: number): FrostData {
	const key = `${seed}:${scale.toFixed(3)}:${cornerRadius.toFixed(1)}`;
	const hit = frostCache.get(key);
	if (hit) { frostCache.delete(key); frostCache.set(key, hit); return hit; }

	const rand = makeRng(seed);
	const specks: Speck[] = [];
	const speckCount = Math.round(1300 * scale);
	for (let i = 0; i < speckCount; i++) {
		const dist = Math.pow(rand(), 1.7) * FROST_BASE_RADIUS * scale;
		const ang = (rand() * Math.PI) / 2;
		specks.push({
			x: Math.cos(ang) * dist, y: Math.sin(ang) * dist, d: dist,
			baseAlpha: 0.05 + rand() * 0.3,
			size: rand() < 0.08 ? 1.4 : 0.8,
		});
	}

	const rand2 = makeRng(seed + 99);
	const starts: Array<{ x: number; y: number; a: number; d: number }> = [];
	for (let h = cornerRadius - 2; h < 150 * scale; h += 9 + rand2() * 7) {
		starts.push({ x: h, y: 0, a: Math.PI / 2 + (rand2() - 0.5) * 0.9, d: h });
	}
	for (let h = cornerRadius - 2; h < 84 * scale + 12; h += 9 + rand2() * 7) {
		starts.push({ x: 0, y: h, a: (rand2() - 0.5) * 0.9, d: h * 1.7 });
	}
	for (let h = 0; h < 2; h++) {
		const a = Math.PI + ((h + 0.5) / 2) * (Math.PI / 2);
		starts.push({ x: cornerRadius + Math.cos(a) * cornerRadius, y: cornerRadius + Math.sin(a) * cornerRadius, a: a + Math.PI + (rand2() - 0.5) * 0.4, d: 30 * scale });
	}
	const ferns: Fern[] = starts.map((s, idx) => {
		const near = 1 - clamp01(s.d / (150 * scale));
		return {
			seed: seed * 13 + idx * 101,
			x: s.x, y: s.y, a: s.a,
			len: (5 + 24 * Math.pow(near, 1.3)) * Math.pow(scale, 0.5) * (0.6 + rand2() * 0.7),
			near, baseAlpha: 0.1 + 0.3 * near,
		};
	});

	const data: FrostData = { specks, ferns };
	if (frostCache.size >= 16) frostCache.delete(frostCache.keys().next().value as string);
	frostCache.set(key, data);
	return data;
}

/** One recursive fern branch (the ice-crystal fronds growing from a corner's edges). */
function drawFern(ctx: CanvasRenderingContext2D, seed: number, x: number, y: number, angle: number, len: number, depth: number, alpha: number, limit: number): void {
	if (limit <= 0 || len < 2.5) return;
	const rand = makeRng(seed);
	const steps = Math.max(3, Math.round(len / 4.5));
	const stepLen = len / steps;
	let cx = x; let cy = y; let ang = angle;
	for (let d = 1; d <= steps; d++) {
		ang += (rand() - 0.5) * 0.16;
		const t = d / steps;
		const prevT = (d - 1) / steps;
		const branchRand1 = rand();
		const branchRand2 = rand();
		const nx = cx + Math.cos(ang) * stepLen;
		const ny = cy + Math.sin(ang) * stepLen;
		if (prevT < limit) {
			const vis = clamp01((limit - prevT) * steps);
			ctx.globalAlpha = clamp01(alpha * (1 - t * 0.7));
			ctx.lineWidth = Math.max(0.45, (1.05 - depth * 0.28) * (1 - t * 0.45));
			ctx.beginPath();
			ctx.moveTo(cx, cy);
			ctx.lineTo(cx + (nx - cx) * vis, cy + (ny - cy) * vis);
			ctx.stroke();
			if ((depth < 1 || (depth < 2 && len > 13)) && d < steps && vis >= 1) {
				const branchLen = len * 0.36 * (1 - t * 0.8) * (0.7 + branchRand1 * 0.6);
				const branchLimit = clamp01(((limit - t) / (1 - t + 0.001)) * 1.15);
				const seedBase = (seed * 31 + d * 7) % 2147483000;
				drawFern(ctx, seedBase + 1, nx, ny, ang + 0.95, branchLen, depth + 1, alpha * 0.8, branchLimit);
				drawFern(ctx, seedBase + 2, nx, ny, ang - 0.95, branchLen * (0.6 + branchRand2 * 0.6), depth + 1, alpha * 0.8, branchLimit);
			}
		}
		cx = nx; cy = ny;
	}
}

/** One frost corner, drawn in local (+x,+y) space then flipped into place. */
function drawFrostCorner(ctx: CanvasRenderingContext2D, ox: number, oy: number, flipX: number, flipY: number, scale: number, seed: number, grow: number, cornerRadius: number, palette: FrostPalette): void {
	const n = FROST_BASE_RADIUS * scale * (0.25 + 0.75 * grow);
	if (n <= 1) return;
	const { specks, ferns } = generateFrost(seed, scale, cornerRadius);

	ctx.save();
	ctx.translate(ox, oy);
	ctx.scale(flipX, flipY);

	const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, n);
	haze.addColorStop(0, `rgba(${palette.hazeRgb},${palette.hazeAlpha0 * grow})`);
	haze.addColorStop(0.45, `rgba(${palette.hazeRgb},${palette.hazeAlpha1 * grow})`);
	haze.addColorStop(1, `rgba(${palette.hazeRgb},0)`);
	ctx.fillStyle = haze;
	ctx.fillRect(0, 0, n, n);

	ctx.fillStyle = `rgb(${palette.speckRgb})`;
	for (const s of specks) {
		if (s.d > n) continue;
		ctx.globalAlpha = clamp01(s.baseAlpha * palette.speckAlphaScale * grow * 1.8);
		ctx.fillRect(s.x, s.y, s.size, s.size);
	}

	ctx.strokeStyle = `rgb(${palette.fernRgb})`;
	for (const f of ferns) {
		drawFern(ctx, f.seed, f.x, f.y, f.a, f.len, 0,
			f.baseAlpha * palette.fernAlphaScale,
			clamp01(grow * 1.7 - (1 - f.near) * 0.7));
	}
	ctx.globalAlpha = 1;

	const rim = ctx.createRadialGradient(0, 0, 0, 0, 0, n * 0.9);
	rim.addColorStop(0, `rgba(${palette.rimRgb},${palette.rimAlpha * grow})`);
	rim.addColorStop(1, `rgba(${palette.rimRgb},0)`);
	ctx.strokeStyle = rim;
	ctx.lineWidth = 1;
	ctx.beginPath();
	ctx.moveTo(n, 0.5);
	ctx.lineTo(cornerRadius, 0.5);
	ctx.arc(cornerRadius, cornerRadius, Math.max(0.5, cornerRadius - 0.5), -Math.PI / 2, Math.PI, true);
	ctx.lineTo(0.5, n);
	ctx.stroke();

	ctx.restore();
}

/** Both corners: top-right whole, bottom-left at 0.36. */
export function drawFrost(ctx: CanvasRenderingContext2D, width: number, height: number, grow: number, radiusTR: number, radiusBL: number, palette: FrostPalette): void {
	ctx.clearRect(0, 0, width, height);
	if (grow < 0.01 || width <= 0 || height <= 0) return;
	const k = Math.min(1, (width * 0.92) / FROST_SCALE_MAX);
	if (k <= 0) return;
	drawFrostCorner(ctx, width, 0, -1, 1, k, 7, grow, radiusTR, palette);
	drawFrostCorner(ctx, 0, height, 1, -1, 0.36 * k, 23, grow, radiusBL, palette);
}
