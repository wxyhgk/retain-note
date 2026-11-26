import { t } from '@blog/i18n/index.mjs';
import type { Context } from '@blog/kernel/index.mjs';
import type {} from '@blog/kernel/retainnote.ts';

import { closeRetainmol, openRetainmol, preloadRetainmol, setRetainmolRetainNote } from './frame.ts';

/**
 * The RetainNote: RetainMol as its molecule editor (`ctx.molecules`), which
 * the blocks that build molecules open in their sheets (frame.ts). Loaded,
 * hidden, a moment after the RetainNote has settled, so that the first sheet
 * has it at once.
 */
export const name = 'molecules-retainmol';
export const description = t('RetainMol 分子编辑器：计算块和化学块的「搭建」「结构」页签里用它画 2D、搭 3D。');
export const inject = ['retainnote', 'molecules'];

export function apply(ctx: Context): void {
	ctx.effect(() => {
		setRetainmolRetainNote({
			address: async () => (await ctx.retainnote.api.post<{ url: string }>('/retainmol/url', {})).url,
			save: () => ctx.retainnote.save(),
		});
		return () => {
			setRetainmolRetainNote(null);
			closeRetainmol();
		};
	}, 'retainmol retainnote');
	ctx.molecules.register({ name: 'retainmol', label: 'RetainMol', open: openRetainmol, preload: preloadRetainmol });
	ctx.on('retainnote/ready', () => {
		const timer = window.setTimeout(preloadRetainmol, 3000);
		ctx.effect(() => () => window.clearTimeout(timer), 'retainmol preload');
	});
}
