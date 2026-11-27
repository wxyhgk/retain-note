import { Plugin } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { articlePath } from '@blog/markdown/articles/article-references.mjs';
import { linkPath } from '../files/article-files.ts';
import { linkedArticleFile } from './file-links.ts';
import { t } from '@blog/i18n/index.mjs';

/**
 * Blocks copied from one page and pasted in another take their files along, as SiYuan's do between
 * notebooks that keep their own: a page's files are in its own folder (`./assets/paper.pdf`), so a
 * PDF's card, a picture or a structure's `@file` pasted elsewhere would point at nothing there. The
 * copy says which page it came from; the paste has the files it names copied into the open page first
 * (one of the same name there already is kept, the one coming in named beside it) and its links
 * pointed at them.
 */

/** What the clipboard carries beside blocks copied in the RetainNote: the folder of the page they are from. */
export const COPIED_FROM_TYPE = 'application/x-retainnote-copied-from';

export type PasteFilesHost = {
	/** The open page's folder, or null when none is open. */
	page(): string | null;
	/** Files of page `from` copied into the open page: where each one is now (missing ones left out). */
	fromPage(from: string, paths: readonly string[]): Promise<Record<string, string>>;
	report(message: string, error?: boolean): void;
};

const FILE_DIRECTIVE = /^(@file[ \t]+)(\S.*?)([ \t]*)$/gmu;
const PATH_ATTRIBUTES = ['href', 'src', 'poster', 'data-src'];

/** The page's files the copied HTML names: in links and pictures, and the `@file` lines of blocks. */
export function filesInHtml(html: string): string[] {
	const found = new Set<string>();
	visitFiles(html, (path) => {
		found.add(path);
		return null;
	});
	return [...found];
}

/** The copied HTML with the files it names moved to where `placed` says they are now. */
export function movedInHtml(html: string, placed: Readonly<Record<string, string>>): string {
	return visitFiles(html, (path) => (placed[path] && placed[path] !== path ? linkPath(placed[path]) : null));
}

/** Each file `html` names, given to `visit`; where it says one is now written in its place. */
function visitFiles(html: string, visit: (path: string) => string | null): string {
	const template = document.createElement('template');
	template.innerHTML = html;
	for (const element of template.content.querySelectorAll('*')) {
		for (const name of PATH_ATTRIBUTES) {
			const value = element.getAttribute(name);
			const path = value ? linkedArticleFile(value) : null;
			const moved = path ? visit(path) : null;
			if (moved) element.setAttribute(name, moved);
		}
	}
	for (const block of template.content.querySelectorAll('pre')) {
		const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
		for (let text = walker.nextNode(); text; text = walker.nextNode()) {
			const value = text.nodeValue ?? '';
			if (!value.includes('@file')) continue;
			const next = value.replace(FILE_DIRECTIVE, (whole, start: string, written: string, end: string) => {
				const path = articlePath(written);
				const moved = path ? visit(path) : null;
				return moved ? `${start}${moved}${end}` : whole;
			});
			if (next !== value) text.nodeValue = next;
		}
	}
	return template.innerHTML;
}

/** The page the copy last made in this window came from, and its text: for a clipboard that dropped the page's own kind. */
let lastCopy: { from: string; text: string } | null = null;

function markCopy(view: EditorView, host: PasteFilesHost, event: ClipboardEvent): void {
	const data = event.clipboardData;
	const page = host.page();
	// Only what the editor put there itself (it took the event).
	if (!data || !page || !event.defaultPrevented || !(event.target instanceof Node) || !view.dom.contains(event.target)) return;
	data.setData(COPIED_FROM_TYPE, page);
	lastCopy = { from: page, text: data.getData('text/plain') };
}

function copiedFrom(data: DataTransfer): string | null {
	const marked = data.getData(COPIED_FROM_TYPE);
	if (marked) return marked;
	return lastCopy && lastCopy.text && data.getData('text/plain') === lastCopy.text ? lastCopy.from : null;
}

export function pasteFilesPlugin(host: PasteFilesHost) {
	return $prose(
		() =>
			new Plugin({
				view(view) {
					// After the editor's own handling, which fills the clipboard (and empties it first).
					const copy = (event: ClipboardEvent) => markCopy(view, host, event);
					const root = view.dom.ownerDocument;
					root.addEventListener('copy', copy);
					root.addEventListener('cut', copy);
					return {
						destroy() {
							root.removeEventListener('copy', copy);
							root.removeEventListener('cut', copy);
						},
					};
				},
				props: {
					handleDOMEvents: {
						paste(view, event) {
							const data = event.clipboardData;
							const page = host.page();
							if (!data || !page || view.state.selection.$from.parent.type.spec.code) return false;
							const from = copiedFrom(data);
							const html = data.getData('text/html');
							if (!from || from === page || !html) return false;
							const paths = filesInHtml(html);
							if (!paths.length) return false;
							event.preventDefault();
							host.fromPage(from, paths).then(
								(placed) => {
									if (!view.isDestroyed) view.pasteHTML(movedInHtml(html, placed), event);
								},
								(error: unknown) => {
									host.report(t('没能把文件带过来：{error}', { error: error instanceof Error ? error.message : String(error) }), true);
									if (!view.isDestroyed) view.pasteHTML(html, event);
								},
							);
							return true;
						},
					},
				},
			}),
	);
}
