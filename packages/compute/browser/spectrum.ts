import { t } from '@blog/i18n/index.mjs';
import { element } from '@blog/ui/dom.ts';

export type SpectralLine = { center: number; intensity: number };

type Stick = SpectralLine & { index: number; label: string };

/** Gaussian and Lorentzian profiles with the given half-width at half-maximum. */
export function broaden(
	lines: readonly SpectralLine[],
	at: number,
	halfWidth: number,
	profile: 'gaussian' | 'lorentzian',
): number {
	let intensity = 0;
	for (const line of lines) {
		const distance = (at - line.center) / halfWidth;
		const squared = distance * distance;
		const weight = profile === 'gaussian' ? Math.exp(-Math.LN2 * squared) : 1 / (1 + squared);
		intensity += line.intensity * weight;
	}
	return intensity;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
	const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
	for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
	return node;
}

/** A line spectrum and its broadened envelope, sharing the same vertical scale. */
export function spectrumChart({
	label, unit, yLabel, from, to, sticks, intensity, selected, pick,
}: {
	label: string;
	unit: string;
	yLabel: string;
	from: number;
	to: number;
	sticks: readonly Stick[];
	intensity(at: number): number;
	selected?: number;
	pick?(index: number): void;
}): SVGSVGElement {
	const width = 560;
	const height = 196;
	const left = 53;
	const right = width - 20;
	const top = 14;
	const base = height - 41;
	const posX = (value: number) => left + (value - from) / (to - from) * (right - left);
	// Sampling the exact line centers avoids skipping narrow or closely spaced bands.
	const sampled = new Set(Array.from({ length: 601 }, (_, index) => from + (to - from) * index / 600));
	for (const stick of sticks) sampled.add(stick.center);
	const values = [...sampled].sort((a, b) => to > from ? a - b : b - a).map((at) => ({ at, value: intensity(at) }));
	const strongest = values.reduce((peak, point) => Math.max(peak, point.value), 0);
	const posY = (value: number) => base - value / (strongest || 1) * (base - top);
	const chart = svg('svg', { viewBox: `0 0 ${width} ${height}`, class: 'job-chart-svg job-spectrum-chart', role: 'img', 'aria-label': label });

	const axis = (words: string, x: number, y: number, anchor = 'middle', transform = '') => {
		const text = svg('text', { x, y, class: 'job-axis', 'text-anchor': anchor });
		if (transform) text.setAttribute('transform', transform);
		text.textContent = words;
		chart.append(text);
	};
	for (const value of strongest > 0 ? [0, strongest / 2, strongest] : [0]) {
		const y = posY(value);
		chart.append(svg('line', { x1: left, x2: right, y1: y, y2: y, class: 'job-grid' }));
		axis(String(Number(value.toPrecision(3))), left - 5, y + 4, 'end');
	}
	chart.append(svg('polyline', {
		points: values.map(({ at, value }) => `${posX(at).toFixed(2)},${posY(value).toFixed(2)}`).join(' '),
		class: 'job-line is-soft',
	}));
	for (let index = 0; index <= 5; index += 1) {
		const tick = from + (to - from) * index / 5;
		axis(String(Number(tick.toPrecision(4))), posX(tick), base + 16);
	}
	axis(unit, (left + right) / 2, height - 5);
	const middleY = (top + base) / 2;
	axis(yLabel, 11, middleY, 'middle', `rotate(-90 11 ${middleY})`);

	for (const stick of sticks) {
		const x = posX(stick.center);
		const mark = svg('line', { x1: x, x2: x, y1: base, y2: posY(stick.intensity), class: `job-stick${stick.index === selected ? ' is-selected' : ''}`, 'data-line': stick.index });
		const title = svg('title');
		title.textContent = stick.label;
		mark.append(title);
		chart.append(mark);
	}
	if (pick) {
		chart.classList.add('is-pickable');
		chart.addEventListener('click', (event) => {
			const matrix = chart.getScreenCTM();
			if (!matrix) return;
			const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
			if (y < top - 4 || y > base + 4) return;
			const margin = 10 / Math.abs(matrix.a);
			let nearest: Stick | undefined;
			let distance = margin;
			for (const stick of sticks) {
				const delta = Math.abs(posX(stick.center) - x);
				if (delta >= distance) continue;
				nearest = stick;
				distance = delta;
			}
			if (nearest) pick(nearest.index);
		});
	}
	return chart;
}

/** A labelled number input whose native constraints are checked before using the new value. */
export function spectrumNumber(label: string, { value, min, max, step }: { value: number; min: number; max: number; step: number }): HTMLLabelElement {
	const field = element('label', 'job-spectrum-field', label);
	const input = element('input');
	input.type = 'number';
	input.value = String(value);
	input.min = String(min);
	input.max = String(max);
	input.step = String(step);
	input.required = true;
	input.title = t('范围 {min}–{max}', { min, max });
	field.append(input);
	return field;
}
