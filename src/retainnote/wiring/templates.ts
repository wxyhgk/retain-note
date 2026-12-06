// 页面模板 (templates/ in the notes, and the RetainNote's own): 从模板新建 (the left column's button, ⌘K) makes a page
// from one; /模板 in the editor puts one where the caret is. Both choose it in shell/dialogs/TemplatePicker.tsx.
import type { EditorView } from '@milkdown/prose/view';
import { renderTemplate } from '../api/client';
import { openTemplatePicker } from '../shell/dialogs/ask';
import type { createPages } from './pages';
import type { RetainNote } from './retainnote';

/** 从模板新建: a page made from the template chosen (under `parent` when given), opened. */
export function newFromTemplate(pages: Pick<ReturnType<typeof createPages>, 'newFromTemplate'>, parent = ''): void {
	openTemplatePicker({ mode: 'new', title: '', choose: (id) => pages.newFromTemplate(id, parent) });
}

/** /模板: the template chosen, filled in (with the open article's title), put where the caret was. */
export function insertTemplate(retainnote: RetainNote, view: EditorView): void {
	openTemplatePicker({
		mode: 'insert',
		title: retainnote.title(),
		choose: async (id) => {
			const { body } = await renderTemplate(id, retainnote.title());
			view.focus();
			retainnote.editor.insertMarkdown(body);
		},
	});
}
