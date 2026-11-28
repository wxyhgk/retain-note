import { notes, numbers, section, signed } from '@blog/compute/browser/job-view.ts';
import { parseQcOutput } from '@blog/compute/parsers/qc/qc.mjs';
import { t } from '@blog/i18n/index.mjs';
import { createMoleculeViewer } from '@blog/science/browser/fast-mol.ts';
import { openBlockSheet } from '@blog/ui/block-sheet.ts';
import { element } from '@blog/ui/dom.ts';

import { qcStructure } from '../qc/qc-card.mjs';
import { energyOutputPath } from './energy.mjs';

/** The editor recreates preview nodes from sanitized markup. Delegate to a stable parent. */
export function bindEnergyStructures(root: Document, fileUrl: (path: string, figure: HTMLElement) => string | null): () => void {
	const activate = (event: MouseEvent | KeyboardEvent) => {
		if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return;
		const control = (event.target as Element | null)?.closest<SVGElement>('.energy-structure-link');
		const figure = control?.closest<HTMLElement>('figure.note-energy');
		if (!control || !figure) return;
		const path = energyOutputPath(control.dataset.file ?? '');
		const title = control.dataset.level;
		const url = path && fileUrl(path, figure);
		if (!path || !title || !url) return;
		event.preventDefault();
		event.stopPropagation();
		openEnergyStructure(title, path, url);
	};
	root.addEventListener('click', activate, true);
	root.addEventListener('keydown', activate, true);
	return () => {
		root.removeEventListener('click', activate, true);
		root.removeEventListener('keydown', activate, true);
	};
}

function openEnergyStructure(title: string, path: string, url: string): void {
	openBlockSheet({
		kind: t('能量图'),
		title,
		tabs: [{
			key: 'structure',
			label: t('结构'),
			draw(panel) {
				const request = new AbortController();
				const pending = element('p', 'job-section-note', t('正在读取计算输出…'));
				pending.setAttribute('role', 'status');
				panel.append(pending);
				let stage: HTMLElement | undefined;
				let dispose: (() => void) | undefined;
				void (async () => {
					const response = await fetch(url, { signal: request.signal, cache: 'no-cache' });
					if (!response.ok) throw new Error(t('读不到 ./{path}', { path }));
					const text = await response.text();
					if (request.signal.aborted) return;
					const result = parseQcOutput(text);
					if (!result) throw new Error(t('./{path} 认不出是 Gaussian 或 ORCA 的输出', { path }));
					pending.remove();
					const imaginary = result.vibrations.filter((mode) => mode.frequency < 0);
					const table = numbers([[t('虚频'), result.imaginary === null ? null : imaginary.length
						? imaginary.map((mode) => `${signed(mode.frequency, 1)} cm⁻¹`).join('、') : t('无')]]);
					if (table) panel.append(table);
					const xyz = qcStructure(result);
					if (!xyz) throw new Error(t('输出文件里没有分子坐标'));
					stage = element('div', 'job-stage');
					stage.setAttribute('role', 'img');
					stage.setAttribute('aria-label', t('{title}，可拖动旋转', { title }));
					panel.append(section(t('结构'), stage));
					const viewer = await createMoleculeViewer(stage);
					if (request.signal.aborted) {
						viewer.dispose();
						return;
					}
					dispose = () => viewer.dispose();
					viewer.loadText(xyz, 'xyz');
				})().catch((error: unknown) => {
					if (request.signal.aborted) return;
					pending.remove();
					stage?.parentElement?.remove();
					dispose?.();
					dispose = undefined;
					panel.append(notes('error', [error instanceof Error ? error.message : t('没有读出结果')])!);
				});
				return () => {
					request.abort();
					dispose?.();
					stage?.remove();
				};
			},
		}],
	});
}
