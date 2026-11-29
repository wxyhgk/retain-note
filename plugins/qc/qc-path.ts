import { t } from '@blog/i18n/index.mjs';
import { createMoleculeViewer, type FastMolViewer } from '@blog/science/browser/fast-mol.ts';
import type { SheetTab } from '@blog/ui/block-sheet.ts';
import { element } from '@blog/ui/dom.ts';
import { PATH_PLOT, pathChart, pathPlot, type PathData, type SvgNode } from './qc-path-data.mjs';
import './qc-path.css';

const NS = 'http://www.w3.org/2000/svg';
const SVG_ATTRIBUTES = { className: 'class', ariaLabel: 'aria-label', textAnchor: 'text-anchor' };

function drawChart(node: SvgNode): SVGElement {
	const svg = document.createElementNS(NS, node.tagName);
	for (const [property, value] of Object.entries(node.properties)) {
		svg.setAttribute(SVG_ATTRIBUTES[property as keyof typeof SVG_ATTRIBUTES] ?? property, Array.isArray(value) ? value.join(' ') : String(value));
	}
	for (const child of node.children) svg.append(child.type === 'text' ? child.value : drawChart(child));
	return svg;
}

export type PublishedPath = { data: PathData; chart: SVGSVGElement | null };

/** The published curve and frames are available even before fetching the original log. */
export function publishedPath(card: HTMLElement): PublishedPath | null {
	const template = card.querySelector<HTMLTemplateElement>('template.qc-path-data');
	if (!template?.dataset.frames) return null;
	try {
		const data: PathData = JSON.parse(template.dataset.frames);
		return { data, chart: template.content.querySelector('svg') };
	} catch {
		return null;
	}
}

export function pathTab(data: PathData, publishedChart: SVGSVGElement | null = null): SheetTab {
	return { key: 'path', label: t('路径'), draw: (panel) => drawPath(panel, data, publishedChart) };
}

/** A 3D viewer is created only after the trajectory tab opens. */
function drawPath(panel: HTMLElement, data: PathData, publishedChart: SVGSVGElement | null): () => void {
	const plot = pathPlot(data);
	const count = data.frames.length;
	const root = element('div', 'qc-path');
	const curve = element('div', 'qc-path-curve');
	const stage = element('div', 'job-stage qc-path-geometry', t('正在读取结构…'));
	const chart = (publishedChart?.cloneNode(true) ?? drawChart(pathChart(plot))) as SVGSVGElement;
	const guide = document.createElementNS(NS, 'line');
	guide.setAttribute('class', 'qc-path-guide');
	guide.setAttribute('y1', String(PATH_PLOT.top));
	guide.setAttribute('y2', String(PATH_PLOT.bottom));
	const marker = document.createElementNS(NS, 'circle');
	marker.setAttribute('class', 'qc-path-marker');
	marker.setAttribute('r', '5');
	chart.append(guide, marker);

	const play = element('button', 'qc-path-play', t('播放'));
	play.type = 'button';
	play.disabled = true;
	const scrub = element('input', 'qc-path-scrub');
	scrub.type = 'range';
	scrub.min = '1';
	scrub.max = String(count);
	scrub.step = '1';
	scrub.setAttribute('aria-label', t('结构帧'));
	const readout = element('output', 'qc-path-readout');
	const controls = element('div', 'qc-path-controls');
	controls.append(play, scrub);
	curve.append(chart, controls, readout);
	root.append(curve, stage);
	panel.append(root);

	const lifetime = new AbortController();
	let viewer: FastMolViewer | null = null;
	let frame = 0;
	let timer: number | undefined;
	const stop = () => {
		window.clearInterval(timer);
		timer = undefined;
		play.textContent = t('播放');
	};
	const select = (index: number) => {
		frame = index;
		const { x, y, value, energy } = plot.positioned[index];
		for (const attribute of ['x1', 'x2']) guide.setAttribute(attribute, String(x));
		marker.setAttribute('cx', String(x));
		marker.setAttribute('cy', String(y));
		scrub.value = String(index + 1);
		const step = t('第 {frame} / {count} 帧', { frame: index + 1, count });
		const coordinate = plot.hasCoordinate ? ` · ${plot.label} ${Number(value.toPrecision(6))}` : '';
		const summary = `${step}${coordinate} · ΔE ${energy.toFixed(3)} kcal/mol`;
		scrub.setAttribute('aria-valuetext', summary);
		readout.textContent = summary;
		if (viewer) viewer.playback.frame = index;
	};
	select(0);

	scrub.addEventListener('input', () => {
		stop();
		select(scrub.valueAsNumber - 1);
	});
	play.addEventListener('click', () => {
		if (timer !== undefined) return stop();
		if (frame === count - 1) select(0);
		play.textContent = t('暂停');
		timer = window.setInterval(() => {
			select(frame + 1);
			if (frame === count - 1) stop();
		}, 180);
	});

	/** Pick the nearest point along the axis. Use both dimensions for tied x values. */
	const pick = (event: PointerEvent) => {
		const matrix = chart.getScreenCTM();
		if (!matrix) return;
		const point = chart.createSVGPoint();
		point.x = event.clientX;
		point.y = event.clientY;
		const { x, y } = point.matrixTransform(matrix.inverse());
		const index = plot.positioned.reduce((nearest, current, index, points) => {
			const before = points[nearest];
			const dx = Math.abs(current.x - x);
			const bestX = Math.abs(before.x - x);
			return dx < bestX || (dx === bestX && Math.abs(current.y - y) < Math.abs(before.y - y)) ? index : nearest;
		}, 0);
		stop();
		if (index !== frame) select(index);
	};
	chart.addEventListener('pointerdown', (event) => {
		if (event.button !== 0) return;
		chart.setPointerCapture(event.pointerId);
		pick(event);
	});
	chart.addEventListener('pointermove', (event) => {
		if (event.pointerType === 'mouse' || chart.hasPointerCapture(event.pointerId)) pick(event);
	});
	const visibility = new MutationObserver(() => {
		if (panel.hidden) stop();
	});
	visibility.observe(panel, { attributes: true, attributeFilter: ['hidden'] });

	void (async () => {
		try {
			viewer = await createMoleculeViewer(stage, lifetime.signal);
			if (lifetime.signal.aborted) return;
			if (stage.firstChild?.nodeType === Node.TEXT_NODE) stage.firstChild.remove();
			viewer.display.bondsPerFrame = true;
			viewer.load({ symbols: data.symbols, frames: data.frames.map(({ xyz }) => Float32Array.from(xyz)) });
			viewer.playback.frame = frame;
			play.disabled = false;
		} catch {
			if (lifetime.signal.aborted) return;
			lifetime.abort();
			viewer = null;
			stage.textContent = t('没能显示分子结构');
			stage.classList.add('is-error');
		}
	})();
	return () => {
		stop();
		visibility.disconnect();
		lifetime.abort();
	};
}
