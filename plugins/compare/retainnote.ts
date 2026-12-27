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
	'<svg xmlns="http://www.w3.org/2000/svg" class="lucide lucide-compare" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M15.75 9.25L15.66 10.35L15.41 11.41L14.99 12.43L14.41 13.36L13.7 14.2L12.86 14.91L11.93 15.49L10.91 15.91L9.85 16.16L8.75 16.25L7.65 16.16L6.59 15.91L5.57 15.49L4.64 14.91L3.8 14.2L3.09 13.36L2.51 12.43L2.09 11.41L1.84 10.35L1.75 9.25L1.84 8.15L2.09 7.09L2.51 6.07L3.09 5.14L3.8 4.3L4.64 3.59L5.57 3.01L6.59 2.59L7.65 2.34L8.75 2.25L9.85 2.34L10.91 2.59L11.93 3.01L12.86 3.59L13.7 4.3L14.41 5.14L14.99 6.07L15.41 7.09L15.66 8.15zM22.25 14.75L22.16 15.85L21.91 16.91L21.49 17.93L20.91 18.86L20.2 19.7L19.36 20.41L18.43 20.99L17.41 21.41L16.35 21.66L15.25 21.75L14.15 21.66L13.09 21.41L12.07 20.99L11.14 20.41L10.3 19.7L9.59 18.86L9.01 17.93L8.59 16.91L8.34 15.85L8.25 14.75L8.34 13.65L8.59 12.59L9.01 11.57L9.59 10.64L10.3 9.8L11.14 9.09L12.07 8.51L13.09 8.09L14.15 7.84L15.25 7.75L16.35 7.84L17.41 8.09L18.43 8.51L19.36 9.09L20.2 9.8L20.91 10.64L21.49 11.57L21.91 12.59L22.16 13.65z" fill="currentColor" stroke="none" fill-rule="evenodd"/></svg>';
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
