import type { Context } from '@blog/kernel/index.mjs';
import type {} from '@blog/kernel/page.ts';

import { openComparison } from './compare-view.ts';
import './compare.css';

export const name = 'page-compare';
export const inject = ['page'];

export function apply(ctx: Context): void {
	ctx.on('page/ready', () => {
		for (const card of document.querySelectorAll<HTMLElement>('figure.note-compare[data-compare-reference][data-compare-target]')) {
			const { compareReference, compareTarget } = card.dataset;
			if (!compareReference || !compareTarget) continue;
			card.querySelector('button')?.addEventListener('click', () => openComparison([compareReference, compareTarget], (path) => ctx.page.fileUrl(path)));
		}
	});
}
