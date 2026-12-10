import { clamp01, makeRng, type SeasonalThemeId, type SnowGeom } from './seasonal-engines';

/**
 * The snow family's costumes (docs/plans/ai-input-seasonal.md phase 2): what each theme draws
 * over the shared snow ridge and over the frost corners. Every extra is a function of the
 * frame's time and a seeded offset (no particle state), so a still frame under
 * reduced-motion shows the same costume. Later festival themes plug in here as
 * `drawSnowDecorations` / `drawFrostDecorations` cases.
 */

const TAU = Math.PI * 2;

/* ------------------------------------------------------------------ shared bits */

/** A five-petal plum blossom. */
function drawBlossom(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number, alpha: number, pinkRgb: string): void {
	if (r <= 0.3 || alpha <= 0.01) return;
	ctx.save();
	ctx.translate(x, y);
	ctx.rotate(rot);
	for (let i = 0; i < 5; i++) {
		ctx.save();
		ctx.rotate((i / 5) * TAU);
		ctx.fillStyle = `rgba(${pinkRgb},${clamp01(alpha)})`;
		ctx.beginPath();
		ctx.ellipse(r * 0.58, 0, r * 0.62, r * 0.4, 0, 0, TAU);
		ctx.fill();
		ctx.fillStyle = `rgba(255,240,244,${clamp01(alpha * 0.55)})`;
		ctx.beginPath();
		ctx.ellipse(r * 0.5, 0, r * 0.34, r * 0.2, 0, 0, TAU);
		ctx.fill();
		ctx.restore();
	}
	ctx.fillStyle = `rgba(255,196,64,${clamp01(alpha)})`;
	ctx.beginPath();
	ctx.arc(0, 0, Math.max(0.7, r * 0.2), 0, TAU);
	ctx.fill();
	ctx.restore();
}

/* ------------------------------------------------------------------ christmas over the snow */

const bulbSeeds = (() => {
	const rand = makeRng(20251225);
	return Array.from({ length: 96 }, () => ({ phase: rand() * TAU, speed: 2 + rand() * 2.4, sag: 4 + rand() * 5 }));
})();

const BULB_COLORS = [
	{ glow: '248,113,113', core: '#f87171' },
	{ glow: '74,222,128', core: '#4ade80' },
	{ glow: '250,204,21', core: '#facc15' },
	{ glow: '96,165,250', core: '#60a5fa' },
];

/** The draped bulb string following the snowline, and the occasional large slow snowflake. */
function drawChristmasSnow(ctx: CanvasRenderingContext2D, geom: SnowGeom): void {
	const { canvasW, ridge, fraction: frac, tSec } = geom;
	if (ridge.w < 90 || canvasW <= 0) return;
	const maxBulbs = Math.max(8, Math.floor((ridge.w - 76) / 26));
	const count = Math.max(4, Math.round(4 + frac * (maxBulbs - 4)));
	const left = ridge.x + 40;
	const right = ridge.x + ridge.w - 40;
	const pts: Array<{ x: number; wireY: number; seed: (typeof bulbSeeds)[number] }> = [];
	for (let i = 0; i < count; i++) {
		const x = count === 1 ? (left + right) / 2 : left + (right - left) * (i / (count - 1));
		pts.push({ x, wireY: geom.surfaceAt(x) - 11, seed: bulbSeeds[i % bulbSeeds.length] });
	}
	if (pts.length >= 2) {
		const baseBright = 0.42 + 0.85 * frac;
		ctx.save();
		ctx.strokeStyle = 'rgba(18,52,30,0.92)';
		ctx.lineWidth = 1.6;
		ctx.lineCap = 'round';
		ctx.beginPath();
		ctx.moveTo(pts[0].x - 12, pts[0].wireY - 4);
		ctx.quadraticCurveTo(pts[0].x, pts[0].wireY + 2, pts[0].x, pts[0].wireY);
		for (let i = 1; i < pts.length; i++) {
			const a = pts[i - 1];
			const b = pts[i];
			ctx.quadraticCurveTo((a.x + b.x) / 2, Math.max(a.wireY, b.wireY) + a.seed.sag, b.x, b.wireY);
		}
		const last = pts[pts.length - 1];
		ctx.quadraticCurveTo(last.x, last.wireY + 2, last.x + 12, last.wireY - 4);
		ctx.stroke();
		pts.forEach((p, i) => {
			const c = BULB_COLORS[i % BULB_COLORS.length];
			const wave = 0.5 + 0.5 * Math.sin(tSec * p.seed.speed - i * 0.65 + p.seed.phase);
			const inten = clamp01(baseBright * (0.4 + 0.6 * wave));
			const bx = p.x;
			const by = p.wireY + 6;
			const glowR = (7 + 8 * inten) * (0.75 + 0.45 * frac);
			const g = ctx.createRadialGradient(bx, by, 0, bx, by, glowR);
			g.addColorStop(0, `rgba(${c.glow},${0.6 * inten})`);
			g.addColorStop(0.45, `rgba(${c.glow},${0.22 * inten})`);
			g.addColorStop(1, `rgba(${c.glow},0)`);
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.arc(bx, by, glowR, 0, TAU);
			ctx.fill();
			ctx.fillStyle = 'rgba(24,30,24,0.95)';
			ctx.fillRect(bx - 1.1, p.wireY - 1, 2.2, 4);
			ctx.globalAlpha = 0.35 + 0.65 * inten;
			ctx.fillStyle = c.core;
			ctx.beginPath();
			ctx.ellipse(bx, by + 2.2, 2.7, 3.9, 0, 0, TAU);
			ctx.fill();
			ctx.globalAlpha = 0.85 * inten;
			ctx.fillStyle = '#ffffff';
			ctx.beginPath();
			ctx.arc(bx - 0.9, by + 0.9, 0.8, 0, TAU);
			ctx.fill();
			ctx.globalAlpha = 1;
		});
		ctx.restore();
	}

	// One or two large six-arm flakes, slowly rotating as they sink (a stateless cycle).
	const bigCount = frac > 0.35 ? 2 : 1;
	const rand = makeRng(777);
	for (let i = 0; i < bigCount; i++) {
		const bx0 = 34 + rand() * Math.max(1, canvasW - 68);
		const vy = 9 + rand() * 9;
		const rotSpeed = (0.25 + rand() * 0.5) * (rand() < 0.5 ? -1 : 1);
		const size = 8 + rand() * 8;
		const ph = rand() * TAU;
		const sw = 0.5 + rand() * 0.8;
		const cycle = geom.surfaceAt(bx0) + 30;
		const y = ((ph * 13 + tSec * vy) % cycle) - 16;
		const x = bx0 + Math.sin(tSec * sw + ph) * 6;
		const rot = ph + tSec * rotSpeed;
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(rot);
		ctx.strokeStyle = 'rgba(255,255,255,0.92)';
		ctx.lineWidth = 1.3;
		ctx.lineCap = 'round';
		for (let arm = 0; arm < 6; arm++) {
			ctx.save();
			ctx.rotate(arm * Math.PI / 3);
			ctx.beginPath();
			ctx.moveTo(0, 0);
			ctx.lineTo(0, -size);
			ctx.stroke();
			for (const [tPos, tLen] of [[0.62, 0.36], [0.42, 0.26]] as const) {
				const by = -size * tPos;
				const bl = size * tLen;
				for (const side of [-1, 1]) {
					ctx.beginPath();
					ctx.moveTo(0, by);
					ctx.lineTo(side * Math.sin(0.7) * bl, by - Math.cos(0.7) * bl);
					ctx.stroke();
				}
			}
			ctx.restore();
		}
		ctx.fillStyle = 'rgba(255,255,255,0.95)';
		ctx.beginPath();
		ctx.arc(0, 0, 1.7, 0, TAU);
		ctx.fill();
		ctx.restore();
	}
}

/* ------------------------------------------------------------------ winter solstice over the snow */

const TANGYUAN_ANCHORS = [0.2, 0.5, 0.8];

const steamSeeds = (() => {
	const rand = makeRng(12121);
	return Array.from({ length: 40 }, () => ({
		anchor: rand() < 0.55 ? TANGYUAN_ANCHORS[Math.floor(rand() * TANGYUAN_ANCHORS.length)] : rand(),
		jitter: (rand() + rand() - 1) * 34,
		off: rand(),
		rate: 0.22 + rand() * 0.2,
		drift: (rand() - 0.5) * 7,
		ph: rand() * TAU,
		r0: 3 + rand() * 4,
		r1: 16 + rand() * 11,
		peak: 0.2 + rand() * 0.15,
	}));
})();

const petalSeeds = (() => {
	const rand = makeRng(4242);
	return Array.from({ length: 18 }, () => ({
		xFrac: rand(),
		off: rand(),
		vy: 11 + rand() * 11,
		sway: 14 + rand() * 16,
		sw: 0.7 + rand() * 0.8,
		ph: rand() * TAU,
		rot: rand() * TAU,
		vr: (rand() - 0.5) * 1.6,
		r: 4.2 + rand() * 3,
		alpha: 0.62 + rand() * 0.38,
		bph: rand() * TAU,
	}));
})();

function drawWinterSnow(ctx: CanvasRenderingContext2D, geom: SnowGeom, isLight: boolean): void {
	const { canvasW, canvasH, ridge, fraction: frac, tSec } = geom;
	if (canvasW <= 0 || ridge.w <= 32) return;

	// Three tangyuan sitting in the snow.
	TANGYUAN_ANCHORS.forEach((anchor, i) => {
		const x = ridge.x + ridge.w * anchor;
		const r = (i === 1 ? 6 : 7.1) * (0.9 + 0.35 * frac);
		const y = geom.surfaceAt(x) - r * 0.25;
		ctx.save();
		ctx.fillStyle = isLight ? 'rgba(92,152,216,0.20)' : 'rgba(8,20,40,0.35)';
		ctx.beginPath();
		ctx.ellipse(x, y + r * 0.72, r * 1.05, r * 0.32, 0, 0, TAU);
		ctx.fill();
		const grad = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.15, x, y, r * 1.15);
		grad.addColorStop(0, '#ffffff');
		grad.addColorStop(0.75, isLight ? '#eef4fc' : '#f2eef2');
		grad.addColorStop(1, isLight ? '#c9d9ee' : '#d9cbd8');
		ctx.fillStyle = grad;
		ctx.beginPath();
		ctx.arc(x, y, r, 0, TAU);
		ctx.fill();
		ctx.fillStyle = 'rgba(244,169,189,0.5)';
		ctx.beginPath();
		ctx.arc(x + r * 0.28, y - r * 0.42, Math.max(0.8, r * 0.14), 0, TAU);
		ctx.fill();
		ctx.restore();
	});

	// Steam rising off them (and the snowline), denser the fuller the context gets.
	const steamCount = Math.min(steamSeeds.length, Math.round(2 + 32 * Math.pow(clamp01(frac), 1.15)));
	const steamScale = isLight ? 0.65 : 1;
	for (let i = 0; i < steamCount; i++) {
		const s = steamSeeds[i];
		const prog = (s.off + tSec * s.rate) % 1;
		const baseX = ridge.x + 20 + s.anchor * Math.max(10, ridge.w - 40) + s.jitter * (s.anchor >= 0.2 && s.anchor <= 0.8 ? 1 : 0);
		const x = baseX + (s.drift + Math.sin(tSec * 0.9 + s.ph) * 4) * prog * 3;
		const y = geom.surfaceAt(baseX) - prog * 52;
		const r = s.r0 + (s.r1 - s.r0) * (1 - Math.pow(1 - prog, 2));
		const alpha = s.peak * steamScale * Math.pow(Math.sin(Math.PI * prog), 0.85) * (0.75 + 0.45 * frac);
		if (alpha <= 0.005) continue;
		const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
		grad.addColorStop(0, `rgba(255,255,255,${alpha})`);
		grad.addColorStop(0.6, `rgba(245,248,255,${alpha * 0.45})`);
		grad.addColorStop(1, 'rgba(255,255,255,0)');
		ctx.fillStyle = grad;
		ctx.beginPath();
		ctx.arc(x, y, r, 0, TAU);
		ctx.fill();
	}

	// Plum petals opening as they fall and settle.
	const petalCount = Math.round(3 + 11 * Math.pow(clamp01(frac), 0.8));
	for (let i = 0; i < Math.min(petalCount, petalSeeds.length); i++) {
		const p = petalSeeds[i];
		const cycle = canvasH + 20;
		const y = ((p.off * cycle + tSec * p.vy) % cycle) - 8;
		const x = p.xFrac * canvasW + Math.sin(tSec * p.sw + p.ph) * p.sway * 0.4;
		const bloom = 0.78 + 0.22 * Math.sin(tSec * 1.4 + p.bph);
		drawBlossom(ctx, x, y, p.r * bloom, p.rot + tSec * p.vr, p.alpha * (isLight ? 0.9 : 1), isLight ? '232,140,165' : '255,183,197');
	}
}

/** A theme's extras over the snow ridge; the plain snow wears none. */
export function drawSnowDecorations(ctx: CanvasRenderingContext2D, geom: SnowGeom, theme: SeasonalThemeId, isLight: boolean): void {
	if (theme === 'christmas') drawChristmasSnow(ctx, geom);
	else if (theme === 'winter') drawWinterSnow(ctx, geom, isLight);
}

/* ------------------------------------------------------------------ frost corners */

/** A holly leaf in local space (its point along +x). */
function drawHollyLeaf(ctx: CanvasRenderingContext2D, len: number, wid: number, fill: string, vein: string): void {
	ctx.fillStyle = fill;
	ctx.beginPath();
	ctx.moveTo(0, 0);
	ctx.quadraticCurveTo(len * 0.55, -wid, len, 0);
	ctx.quadraticCurveTo(len * 0.55, wid, 0, 0);
	ctx.closePath();
	ctx.fill();
	ctx.strokeStyle = vein;
	ctx.lineWidth = 0.8;
	ctx.beginPath();
	ctx.moveTo(1, 0);
	ctx.lineTo(len * 0.92, 0);
	ctx.stroke();
}

function drawHollySprig(ctx: CanvasRenderingContext2D, seed: number, grow: number): void {
	if (grow < 0.02) return;
	const rand = makeRng(seed);
	const s = 0.55 + 0.45 * grow;
	ctx.save();
	ctx.globalAlpha = clamp01(grow * 1.5);
	ctx.scale(s, s);
	const P0 = { x: 4, y: 3 };
	const C = { x: 17, y: 7 };
	const P1 = { x: 36, y: 22 };
	ctx.strokeStyle = '#1d4d2b';
	ctx.lineWidth = 2.2;
	ctx.lineCap = 'round';
	ctx.beginPath();
	ctx.moveTo(P0.x, P0.y);
	ctx.quadraticCurveTo(C.x, C.y, P1.x, P1.y);
	ctx.stroke();
	const fills = ['#14532d', '#1b6b3a'];
	for (const t of [0.16, 0.38, 0.6, 0.82]) {
		const mt = 1 - t;
		const px = mt * mt * P0.x + 2 * mt * t * C.x + t * t * P1.x;
		const py = mt * mt * P0.y + 2 * mt * t * C.y + t * t * P1.y;
		const tang = Math.atan2(2 * mt * (C.y - P0.y) + 2 * t * (P1.y - C.y), 2 * mt * (C.x - P0.x) + 2 * t * (P1.x - C.x));
		for (const side of [-1, 1]) {
			const len = (15 + rand() * 7) * (1.1 - t * 0.35);
			ctx.save();
			ctx.translate(px, py);
			ctx.rotate(tang + side * 0.95);
			drawHollyLeaf(ctx, len, len * 0.32, fills[side < 0 ? 0 : 1], 'rgba(190,255,210,0.55)');
			ctx.restore();
		}
	}
	ctx.save();
	ctx.translate(P1.x, P1.y);
	ctx.rotate(Math.atan2(P1.y - C.y, P1.x - C.x));
	drawHollyLeaf(ctx, 17, 5.5, '#1b6b3a', 'rgba(190,255,210,0.55)');
	ctx.restore();
	for (const [bx, by, r] of [[13, 9, 3.1], [19, 12.5, 2.6], [15.5, 14.5, 2.3], [24, 16, 2.8], [10.5, 13, 2.2]] as const) {
		const jx = bx + (rand() - 0.5) * 1.6;
		const jy = by + (rand() - 0.5) * 1.6;
		ctx.fillStyle = '#c1271b';
		ctx.strokeStyle = '#7f1d1d';
		ctx.lineWidth = 0.6;
		ctx.beginPath();
		ctx.arc(jx, jy, r, 0, TAU);
		ctx.fill();
		ctx.stroke();
		ctx.fillStyle = 'rgba(255,255,255,0.85)';
		ctx.beginPath();
		ctx.arc(jx - r * 0.32, jy - r * 0.32, r * 0.28, 0, TAU);
		ctx.fill();
	}
	ctx.restore();
}

/** A plum branch from a corner: a seeded wandering limb with twigs, buds and blossoms. */
function drawPlumBranchCorner(ctx: CanvasRenderingContext2D, ox: number, oy: number, flipX: number, flipY: number, scale: number, seed: number, grow: number, isLight: boolean): void {
	if (grow < 0.02 || scale <= 0) return;
	const rand = makeRng(seed);
	const totalLen = (34 + 70 * scale) * (0.5 + 0.5 * clamp01(grow));
	const pts: Array<{ x: number; y: number; a: number }> = [{ x: 1, y: 1, a: Math.PI / 4 }];
	let ang = Math.PI / 4;
	let cx = 1;
	let cy = 1;
	let travelled = 0;
	while (travelled < totalLen) {
		const step = 11 + rand() * 7;
		ang += (rand() - 0.5) * 0.34;
		ang = Math.max(0.18, Math.min(1.35, ang));
		cx += Math.cos(ang) * step;
		cy += Math.sin(ang) * step;
		travelled += step;
		pts.push({ x: cx, y: cy, a: ang });
	}
	const twigs: Array<Array<{ x: number; y: number }>> = [];
	const blossoms: Array<{ x: number; y: number; r: number; rot: number }> = [];
	const buds: Array<{ x: number; y: number; r: number }> = [];
	for (let i = 2; i < pts.length; i++) {
		const p = pts[i];
		if (i % 2 === 0 && rand() < 0.85) {
			const side = rand() < 0.5 ? -1 : 1;
			let ta = p.a + side * (0.65 + rand() * 0.4);
			let tx = p.x;
			let ty = p.y;
			const tpts = [{ x: tx, y: ty }];
			const tlen = 12 + rand() * 16 * scale + 4;
			let tt = 0;
			while (tt < tlen) {
				const step = 6 + rand() * 5;
				ta += (rand() - 0.5) * 0.4;
				tx += Math.cos(ta) * step;
				ty += Math.sin(ta) * step;
				tt += step;
				tpts.push({ x: tx, y: ty });
			}
			twigs.push(tpts);
			buds.push({ x: tx, y: ty, r: 1.1 + rand() * 1.1 });
			if (rand() < 0.6) blossoms.push({ x: tx, y: ty, r: 2.6 + rand() * 1.8, rot: rand() * TAU });
		}
		if (rand() < 0.78) blossoms.push({ x: p.x + (rand() - 0.5) * 5, y: p.y + (rand() - 0.5) * 5, r: 2.7 + rand() * 2.1, rot: rand() * TAU });
		else buds.push({ x: p.x, y: p.y, r: 1.2 + rand() * 1.3 });
	}

	const alpha = clamp01(grow * 1.5) * 0.92;
	ctx.save();
	ctx.translate(ox, oy);
	ctx.scale(flipX, flipY);
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	ctx.strokeStyle = isLight ? `rgba(101,62,38,${alpha})` : `rgba(168,112,72,${alpha})`;
	for (let i = 1; i < pts.length; i++) {
		ctx.lineWidth = Math.max(0.6, 2.7 * (1 - (i / pts.length) * 0.72) * (0.5 + 0.5 * scale));
		ctx.beginPath();
		ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
		ctx.lineTo(pts[i].x, pts[i].y);
		ctx.stroke();
	}
	ctx.strokeStyle = isLight ? `rgba(101,62,38,${alpha * 0.85})` : `rgba(150,100,64,${alpha * 0.85})`;
	for (const t of twigs) {
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.moveTo(t[0].x, t[0].y);
		for (let i = 1; i < t.length; i++) ctx.lineTo(t[i].x, t[i].y);
		ctx.stroke();
	}
	for (const b of buds) {
		ctx.fillStyle = `rgba(231,127,155,${alpha})`;
		ctx.beginPath();
		ctx.arc(b.x, b.y, b.r, 0, TAU);
		ctx.fill();
	}
	for (const bl of blossoms) drawBlossom(ctx, bl.x, bl.y, bl.r, bl.rot, alpha, isLight ? '222,120,150' : '255,170,190');
	ctx.restore();
}

/** A theme's extras on the frost corners; the plain snow wears none. */
export function drawFrostDecorations(ctx: CanvasRenderingContext2D, width: number, height: number, grow: number, theme: SeasonalThemeId, isLight: boolean): void {
	if (theme === 'christmas') {
		if (width < 70 || height < 46) return;
		ctx.save();
		ctx.translate(width, 0);
		ctx.scale(-1, 1);
		drawHollySprig(ctx, 99, grow);
		ctx.restore();
		ctx.save();
		ctx.translate(0, height);
		ctx.scale(1, -1);
		drawHollySprig(ctx, 131, grow);
		ctx.restore();
	} else if (theme === 'winter') {
		const k = Math.min(1, (width * 0.92) / (175 * 1.36));
		if (k <= 0) return;
		drawPlumBranchCorner(ctx, width, 0, -1, 1, k, 31, grow, isLight);
		drawPlumBranchCorner(ctx, 0, height, 1, -1, 0.5 * k, 47, grow * 0.9, isLight);
	}
}
