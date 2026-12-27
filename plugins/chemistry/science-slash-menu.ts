import type { EditorView } from 'prosemirror-view';

import { t } from '@blog/i18n/index.mjs';
import type { SlashEntry } from '@blog/kernel/retainnote.ts';

import { dispatchScienceAction, placeCursorInScienceBlock } from './science-block-menu.ts';
import { SCIENCE_BLOCK_KINDS, SCIENCE_FENCE_TYPE } from './science-block.ts';

/** Slash menu entries: one insert per scientific fence language, plus delete. */
export const SCIENCE_SLASH_LANGUAGES = SCIENCE_BLOCK_KINDS.map((kind) => ({
	key: kind.key,
	label: t('化学 {kind}', { kind: kind.label }),
	info: kind.info,
}));

const scienceSlashIcon =
	'<svg xmlns="http://www.w3.org/2000/svg" class="lucide lucide-flask-conical" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M7 1.75L17 1.75L17 4.25L15.5 4.25L15.5 8.75L21.75 19L20 22.25L4 22.25L2.25 19L8.5 8.75L8.5 4.25L7 4.25zM11 4.25L13 4.25L13 9.5L15.4 13.5L8.6 13.5L11 9.5z" fill="currentColor" stroke="none" fill-rule="evenodd"/></svg>';

/** A new, empty chemistry block of this language where the caret's (emptied) line is, the caret in it. */
function insertScienceBlock(view: EditorView, info: string): void {
	const nodeType = view.state.schema.nodes[SCIENCE_FENCE_TYPE];
	if (!nodeType) return;
	view.dispatch(view.state.tr.replaceSelectionWith(nodeType.create({ language: info })).scrollIntoView());
	if (view.state.selection.$from.parent.type.name === SCIENCE_FENCE_TYPE) return;
	const origin = view.state.selection.from;
	let found: number | null = null;
	view.state.doc.descendants((node, pos) => {
		if (node.type.name !== SCIENCE_FENCE_TYPE || node.content.size !== 0) return;
		if (found == null || Math.abs(pos - origin) < Math.abs(found - origin)) found = pos;
	});
	if (found != null) placeCursorInScienceBlock(view, found);
}

/** The 化学 group of the slash menu: a block of each kind, and deleting the one the caret is in. */
export function scienceSlashEntries(): SlashEntry[] {
	return [
		...SCIENCE_SLASH_LANGUAGES.map((entry) => ({
			key: entry.key,
			label: entry.label,
			description: t('分子结构'),
			hint: `\`\`\`${entry.info}`,
			icon: scienceSlashIcon,
			// 分子、结构 found too (a chemist types those, not SMILES).
			keywords: [entry.info, 'chem', 'molecule', t('分子'), t('结构'), t('化学'), 'fenzi', 'jiegou', 'huaxue'],
			insert: (view: EditorView) => insertScienceBlock(view, entry.info),
		})),
		{
			key: 'delete',
			label: t('删除当前块'),
			description: t('删掉光标所在的这一块'),
			icon: scienceSlashIcon,
			keywords: ['delete', 'remove'],
			insert: (view: EditorView) => dispatchScienceAction(view, { type: 'delete' }),
		},
	];
}
