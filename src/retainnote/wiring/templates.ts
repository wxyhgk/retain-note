// 页面模板 (templates/ in the notes): /模板 in the editor puts one where the caret is.
import { t } from '@blog/i18n/index.mjs';
import type { EditorView } from '@milkdown/prose/view';
import { LayoutTemplate } from 'lucide-react';
import { listTemplates, renderTemplate } from '../api/client';
import { showContextMenu } from '../common/context-menu';
import { showToast } from '../common/toast';
import type { RetainNote } from './retainnote';

/** /模板: the templates listed where the caret is; the one chosen, filled in (with the open article's title), put there. */
export async function insertTemplate(retainnote: RetainNote, view: EditorView): Promise<void> {
	const { templates } = await listTemplates().catch(() => ({ templates: [] }));
	if (!templates.length) {
		showToast(t('还没有模板：在页面的 ⋯ 里「存为模板…」，或在仓库的 templates/ 里放一个 .md'));
		return;
	}
	const caret = view.coordsAtPos(view.state.selection.from);
	showContextMenu(
		templates.map((template) => ({
			label: template.name,
			icon: LayoutTemplate,
			action: () =>
				void renderTemplate(template.id, retainnote.title()).then(
					({ body }) => retainnote.editor.insertMarkdown(body),
					(error: unknown) => showToast(error instanceof Error ? error.message : String(error), true),
				),
		})),
		{ x: caret.left, y: caret.bottom + 4 },
	);
}
