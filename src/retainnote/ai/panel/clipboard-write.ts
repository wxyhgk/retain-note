import { htmlWithCopied, writeCopied } from '@blog/editor-kit/clipboard/copied.ts';

/**
 * The native event is the only route for the editor's custom clipboard type.
 * Check that the event really arrived. Some hosts return true but do not deliver
 * it. Leave an existing selection (including a caret in the draft) intact.
 */
function copyWithEvent(text: string, html?: string): boolean {
	if (typeof document === 'undefined' || !document.execCommand) return false;
	let written = false;
	const take = (event: ClipboardEvent) => {
		if (!event.clipboardData) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		try {
			event.clipboardData.setData('text/plain', text);
			if (html !== undefined) {
				event.clipboardData.setData('text/html', html);
				writeCopied(event.clipboardData, { from: null, markdown: text });
			}
			written = true;
		} catch {
			// Some hosts refuse custom types. Try the HTML route below.
		}
	};
	const selection = document.getSelection();
	const caret = selection?.isCollapsed && selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
	let stand: HTMLElement | null = null;
	try {
		// WebKit needs a real selection to dispatch copy.
		if (selection?.isCollapsed) {
			stand = document.createElement('span');
			stand.textContent = ' ';
			stand.style.cssText = 'position: fixed; top: 0; left: -9999px; user-select: text; -webkit-user-select: text;';
			document.body.append(stand);
			selection.selectAllChildren(stand);
		}
		document.addEventListener('copy', take, { capture: true });
		return document.execCommand('copy') && written;
	} catch {
		return false;
	} finally {
		document.removeEventListener('copy', take, { capture: true });
		if (stand) {
			selection?.removeAllRanges();
			stand.remove();
			if (caret?.startContainer.isConnected) selection?.addRange(caret);
		}
	}
}

/** Plain commands and code keep their plain format. A block carries Markdown in
 * its HTML too, so pasting back into RetainNote works without custom MIME types. */
export async function writeAnswer(text: string, html?: string): Promise<boolean> {
	if (html !== undefined && copyWithEvent(text, html)) return true;
	try {
		if (html !== undefined && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
			await navigator.clipboard.write([new ClipboardItem({
				'text/plain': new Blob([text], { type: 'text/plain' }),
				'text/html': new Blob([htmlWithCopied(html, { from: null, markdown: text })], { type: 'text/html' }),
			})]);
			return true;
		}
		if (navigator.clipboard?.writeText) {
			await navigator.clipboard.writeText(text);
			return true;
		}
	} catch {
		// The clipboard may be unavailable in an embedded view.
	}
	return html === undefined && copyWithEvent(text);
}
