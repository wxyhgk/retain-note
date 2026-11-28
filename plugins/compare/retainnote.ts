import { t } from '@blog/i18n/index.mjs';
import type { Context } from '@blog/kernel/index.mjs';
import type { RetainNoteBlock } from '@blog/kernel/retainnote.ts';
import { element } from '@blog/ui/dom.ts';
import type { EditorView } from '@milkdown/prose/view';

import { openComparison } from './compare-view.ts';
import { COMPARE_FENCE, comparePaths } from './structures.ts';
import compareCss from './compare.css?raw';

export const name = 'block-compare';
export const description = t('叠加比较两个结构，标出变化超过 0.1 Å 的键长');
export const inject = ['retainnote', 'blocks', 'styles'];

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="10" r="5"/><circle cx="15" cy="14" r="5"/></svg>';
const STARTER = '@file ./assets/reactant.xyz\n@file ./assets/transition-state.xyz';

function insertCompare(view: EditorView): void {
	const { state } = view;
	const type = state.schema.nodes.code_block;
	if (!type) return;
	const { $from } = state.selection;
	const block = type.create({ language: COMPARE_FENCE }, state.schema.text(STARTER));
	view.dispatch(state.tr.replaceWith($from.before(), $from.after(), block).scrollIntoView());
	view.focus();
}

export function apply(ctx: Context): void {
	ctx.styles.add(compareCss);
	ctx.blocks.register({
		name,
		fence: COMPARE_FENCE,
		codeBlock: {
			preview(language, content) {
				if (language.toLowerCase() !== COMPARE_FENCE) return null;
				const card = element('figure', 'note-compare');
				try {
					const paths = comparePaths(content);
					const slug = ctx.retainnote.shown();
					if (!slug) throw new Error(t('没有打开页面'));
					card.dataset.compareReference = paths[0];
					card.dataset.compareTarget = paths[1];
					card.dataset.compareSlug = slug;
					const button = element('button', '', t('叠加比较结构'));
					button.type = 'button';
					button.addEventListener('click', () => openComparison(paths, (path) => ctx.retainnote.fileUrl(slug, path)));
					card.append(element('p', '', paths.map((path) => path.split('/').at(-1)).join(' / ')), button);
				} catch (error) {
					card.append(element('p', 'compare-error', error instanceof Error ? error.message : t('没能比较结构')));
				}
				return card;
			},
		},
		observe(root) {
			// Milkdown sanitizes and copies previews. Clicks on those copies
			// need to be handled at the editor root.
			const open = (event: MouseEvent) => {
				const button = event.target instanceof Element && event.target.closest('.note-compare > button');
				const card = button && button.parentElement;
				if (!card) return;
				const { compareReference, compareTarget, compareSlug } = card.dataset;
				if (!compareReference || !compareTarget || !compareSlug) return;
				openComparison([compareReference, compareTarget], (path) => ctx.retainnote.fileUrl(compareSlug, path));
			};
			root.addEventListener('click', open);
			return () => root.removeEventListener('click', open);
		},
		menuGroup: { key: 'science', label: t('化学') },
		menu: {
			key: COMPARE_FENCE,
			label: t('结构比较'),
			description,
			hint: '```compare',
			icon: ICON,
			keywords: ['structure', 'overlay', 'kabsch', 'rmsd'],
			insert: insertCompare,
		},
	} satisfies RetainNoteBlock);
}
