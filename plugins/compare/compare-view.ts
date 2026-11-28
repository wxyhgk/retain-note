import { t } from '@blog/i18n/index.mjs';
import { loadFastMol, pageBackground, type FastMolViewer } from '@blog/science/browser/fast-mol.ts';
import { openBlockSheet, type OpenSheet } from '@blog/ui/block-sheet.ts';
import { element } from '@blog/ui/dom.ts';

import { alignStructures, changedBonds } from './alignment.ts';
import { structureOf, type StructurePaths } from './structures.ts';

type Bond = [number, number, number];
type Viewer = FastMolViewer & {
	load(input: { symbols: string[]; frames: Float32Array[]; bonds: Bond[] }): void;
	playback: { frame: number };
	measure: { show(atoms: number[] | null): void };
};
type CompareOptions = {
	autoRotate: false;
	style: 'mono';
	monoInk: [number, number, number];
	projection: 'orthographic';
	recenter: 'never';
	representation?: 'stick';
};
type ComparisonFastMol = {
	createViewer(root: HTMLElement, options: CompareOptions): Viewer;
	perceiveBonds(symbols: string[], coordinates: Float32Array): Bond[];
};

const compareViewerOptions: CompareOptions = {
	autoRotate: false,
	style: 'mono',
	monoInk: [172, 172, 172],
	projection: 'orthographic',
	recenter: 'never',
};

function drawComparison(panel: HTMLElement, result: ReturnType<typeof alignStructures>, fastMol: ComparisonFastMol): () => void {
	const { symbols, reference, aligned, rmsd } = result;
	const frames = [Float32Array.from(reference.flat()), Float32Array.from(aligned.flat())];
	const beforeBonds = fastMol.perceiveBonds(symbols, frames[0]);
	const afterBonds = fastMol.perceiveBonds(symbols, frames[1]);
	const changes = changedBonds(reference, aligned, beforeBonds, afterBonds);
	const match = element('p', 'compare-rmsd', t('RMSD {value} Å', { value: rmsd.toFixed(3) }));
	const stage = element('div', 'compare-stage');
	const referenceLayer = element('div', 'compare-layer');
	const comparisonLayer = element('div', 'compare-layer compare-ghost');
	comparisonLayer.setAttribute('aria-hidden', 'true');
	stage.append(referenceLayer, comparisonLayer);
	const legend = element('p', 'compare-legend', t('球棍：参照结构 · 细棍：对比结构'));
	panel.replaceChildren(match, stage, legend);

	const referenceView = fastMol.createViewer(referenceLayer, compareViewerOptions);
	let comparisonView: Viewer;
	try {
		comparisonView = fastMol.createViewer(comparisonLayer, { ...compareViewerOptions, representation: 'stick' });
	} catch (error) {
		referenceView.dispose();
		throw error;
	}
	// Both viewers fit the same two frames and use the same centroid and
	// camera. Each frame keeps its own perceived connectivity.
	const load = (viewer: Viewer, bonds: Bond[], frame: number) => {
		viewer.load({ symbols, frames, bonds });
		viewer.playback.frame = frame;
	};

	const theme = () => {
		const dark = document.documentElement.dataset.theme === 'dark';
		referenceView.set({ background: pageBackground() });
		comparisonView.set({ background: dark ? '#000000' : '#ffffff' });
	};
	const sync = () => { comparisonView.view = referenceView.view; };
	const interactions = new AbortController();
	const themeObserver = new MutationObserver(theme);
	const dispose = () => {
		interactions.abort();
		themeObserver.disconnect();
		referenceView.dispose();
		comparisonView.dispose();
	};
	try {
		load(referenceView, beforeBonds, 0);
		load(comparisonView, afterBonds, 1);
		theme();
		sync();
		referenceView.canvas.setAttribute('aria-label', t('叠加结构，可拖动旋转'));
		comparisonView.canvas.tabIndex = -1;
		for (const event of ['pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'wheel', 'keydown']) {
			referenceView.canvas.addEventListener(event, sync, { signal: interactions.signal });
		}
		themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

		if (!changes.length) panel.append(element('p', 'compare-legend', t('没有变化超过 0.1 Å 的键长')));
		else {
			const table = element('table', 'compare-bonds');
			const caption = element('caption', '', t('变化超过 0.1 Å 的键长'));
			const header = element('thead');
			const columns = element('tr');
			for (const label of [t('原子对'), t('参照 (Å)'), t('对比 (Å)'), 'Δ (Å)']) {
				const cell = element('th', '', label);
				cell.scope = 'col';
				columns.append(cell);
			}
			header.append(columns);
			const rows = element('tbody');
			let selected: HTMLButtonElement | null = null;
			for (const { first, second, before, after, delta } of changes) {
				const row = element('tr');
				const atomPair = `${symbols[first]}${first + 1}–${symbols[second]}${second + 1}`;
				const mark = element('button', '', atomPair);
				mark.type = 'button';
				mark.setAttribute('aria-pressed', 'false');
				mark.addEventListener('click', () => {
					const marking = selected !== mark;
					selected?.setAttribute('aria-pressed', 'false');
					selected = marking ? mark : null;
					selected?.setAttribute('aria-pressed', 'true');
					const indices = marking ? [first, second] : null;
					referenceView.measure.show(indices);
					comparisonView.measure.show(indices);
				});
				const cell = element('th');
				cell.scope = 'row';
				cell.append(mark);
				row.append(cell, ...[before.toFixed(3), after.toFixed(3), `${delta > 0 ? '+' : ''}${delta.toFixed(3)}`].map((value) => element('td', '', value)));
				rows.append(row);
			}
			table.append(caption, header, rows);
			panel.append(table);
		}
	} catch (error) {
		dispose();
		throw error;
	}
	return dispose;
}

/** Shared by the editor and by the published article. Fetch and create the viewers on demand. */
export function openComparison(paths: StructurePaths, url: (path: string) => string): OpenSheet {
	return openBlockSheet({
		kind: t('结构比较'),
		title: paths.map((path) => path.split('/').at(-1)).join(' / '),
		tabs: [{
			key: 'compare',
			label: t('结构比较'),
			draw(panel) {
				const abort = new AbortController();
				let dispose: (() => void) | undefined;
				const fetchStructure = async (path: string) => {
					const response = await fetch(url(path), { signal: abort.signal });
					if (!response.ok) throw new Error(t('读不到 {file}', { file: path }));
					return structureOf(await response.text(), path);
				};
				panel.append(element('p', 'compare-legend', t('正在读取结构…')));
				void (async () => {
					const [reference, comparison] = await Promise.all(paths.map(fetchStructure));
					const result = alignStructures(reference, comparison);
					// The bundled viewer has these capabilities. Its shared declaration only
					// describes the subset used by the other consumers.
					const fastMol = await loadFastMol() as unknown as ComparisonFastMol;
					if (!abort.signal.aborted) dispose = drawComparison(panel, result, fastMol);
				})().catch((error: unknown) => {
					if (abort.signal.aborted) return;
					const message = element('p', 'compare-error', error instanceof Error ? error.message : t('没能比较结构'));
					message.setAttribute('role', 'alert');
					panel.replaceChildren(message);
				});
				return () => {
					abort.abort();
					dispose?.();
				};
			},
		}],
	});
}
