import { formulaMathml } from '@blog/math/mathml.ts';
import { writeCopied } from '@blog/editor-kit/clipboard/copied.ts';
import { cellMarkdown, markdownOfSelection, tableMarkdown, tableRows } from '../ai-markdown';

/**
 * What a part of an answer selected and copied puts on the clipboard (after t3code's markdown-clipboard, MIT,
 * THIRD_PARTY_NOTICES.md): as plain text, the Markdown it is (formulas as their $TeX$, code fenced, a numbered list
 * numbered as it is shown, a table as a table); as HTML, what is shown, its formulas MathML (Word makes equations of
 * them), without the panel's buttons. Within one table: its rows selected whole, a table both ways (pasted into Excel,
 * Numbers or Word, cells).
 */
export type ClipboardPayload = { text: string; html: string };

/** Not copied as HTML: the panel's own buttons and marks (a code block's bar), icons, what is there for screen readers only. */
const LEFT_OUT = 'button, svg, script, style, input, .ai-block-handle, .ai-message-actions, .ai-copy, .ai-code-head, [aria-hidden="true"], .sr-only';
const FORMULAS = '.ai-math, .ai-math-display';

/** Whether a node is in an element matching `selector`. */
const within = (node: Node, selector: string): Element | null => (node instanceof Element ? node : node.parentElement)?.closest(selector) ?? null;

/** The table a selection is all in, from a cell of it to another (words in one cell are words), if it is. */
export function tableSelected(range: Range): HTMLTableElement | null {
	const first = within(range.startContainer, 'table');
	if (!first || first !== within(range.endContainer, 'table')) return null;
	const cell = within(range.startContainer, 'td, th');
	return cell && cell === within(range.endContainer, 'td, th') ? null : (first as HTMLTableElement);
}

/** The rows of `table` the selection touches, whole; its head first whether touched or not (what the columns are). */
export function rowsSelected(table: Element, range: Range): Element[] {
	const all = tableRows(table);
	const rows = all.filter((row) => range.intersectsNode(row));
	const head = all.find((row) => row.parentElement?.tagName === 'THEAD' || [...row.children].every((cell) => cell.tagName === 'TH'));
	return head && rows.length && !rows.includes(head) ? [head, ...rows] : rows;
}

/** A cell's words as plain text for a sheet: its formulas as their $TeX$, on one line. */
const cellWords = (cell: Element): string => cellMarkdown(cell).replace(/\\\|/gu, '|');

/** Rows as an HTML table of plain words (a sheet's cells), the first row its head. */
export function tableHtml(rows: Element[]): string {
	const escape = (text: string) => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
	const body = rows
		.map((row, at) => {
			const tag = at === 0 ? 'th' : 'td';
			const cells = [...row.children].filter((cell) => cell.tagName === 'TD' || cell.tagName === 'TH');
			return `<tr>${cells.map((cell) => `<${tag}>${escape(cellWords(cell))}</${tag}>`).join('')}</tr>`;
		})
		.join('');
	return `<meta charset="utf-8"><table>${body}</table>`;
}

/**
 * What is shown of `range` as HTML to paste elsewhere: a formula it begins or ends in whole, each formula MathML (its
 * TeX if it cannot be), the panel's buttons left out, its classes and styles too (the panel's, not the paste's).
 * `mathml` is formulaMathml but in tests.
 */
export function htmlOfSelection(range: Range, mathml: (tex: string, display: boolean) => string | null = formulaMathml): string {
	const whole = range.cloneRange();
	const first = within(whole.startContainer, FORMULAS);
	if (first) whole.setStartBefore(first);
	const last = within(whole.endContainer, FORMULAS);
	if (last) whole.setEndAfter(last);
	const holder = document.createElement('div');
	holder.append(whole.cloneContents());
	for (const formula of holder.querySelectorAll<HTMLElement>(FORMULAS)) {
		const display = formula.classList.contains('ai-math-display');
		const tex = formula.getAttribute('data-tex') ?? '';
		const math = mathml(tex, display);
		const shown = document.createElement(display ? 'div' : 'span');
		if (math) shown.innerHTML = math;
		else shown.textContent = display ? `$$${tex}$$` : `$${tex}$`;
		formula.replaceWith(shown);
	}
	for (const out of holder.querySelectorAll(LEFT_OUT)) out.remove();
	for (const element of holder.querySelectorAll('*')) {
		// MathML's own attributes kept (how it is laid out); the panel's ways of drawing not.
		if (element.closest('math')) continue;
		for (const name of element.getAttributeNames()) if (!['href', 'src', 'alt', 'start', 'colspan', 'rowspan'].includes(name)) element.removeAttribute(name);
	}
	return `<meta charset="utf-8">${holder.innerHTML}`;
}

/** What copying `range` (of what the AI said, in `root`) puts on the clipboard; null: nothing selected. */
export function copyPayload(range: Range, root: Element): ClipboardPayload | null {
	if (range.collapsed) return null;
	const table = tableSelected(range);
	if (table) {
		const rows = rowsSelected(table, range);
		if (rows.length) return { text: tableMarkdown(rows), html: tableHtml(rows) };
	}
	const text = markdownOfSelection(range, root);
	if (!text) return null;
	return { text, html: htmlOfSelection(range) };
}

/** What was said in the conversation: the AI's answers, and the author's words. */
const SAID = '.ai-message, .ai-user .ai-bubble';

/**
 * The part of `range` that is of what was said in `root` (the AI's answers and the author's words), its ends brought in
 * to them: a paragraph triple-clicked (the selection running on to where the next thing starts), a selection begun in
 * the author's question or a heading of the turn. Null when it holds none of an answer (copied as the browser copies).
 */
export function saidPart(range: Range, root: Element): Range | null {
	const said = [...root.querySelectorAll(SAID)].filter((element) => range.intersectsNode(element));
	if (!said.some((element) => element.matches('.ai-message'))) return null;
	const part = range.cloneRange();
	const first = said[0]!;
	const last = said[said.length - 1]!;
	if (!first.contains(part.startContainer)) part.setStart(first, 0);
	if (!last.contains(part.endContainer)) part.setEnd(last, last.childNodes.length);
	return part.collapsed ? null : part;
}

/** Puts `text` (Markdown) and `html` on the clipboard, and the RetainNote's own kind of it, by a copy of its own; whether it went. */
export function copyAs(text: string, html: string): boolean {
	const take = (event: ClipboardEvent) => {
		if (!event.clipboardData) return;
		event.preventDefault();
		// Its own: not what is selected on the page, nor the conversation's copy of that.
		event.stopImmediatePropagation();
		event.clipboardData.setData('text/plain', text);
		event.clipboardData.setData('text/html', html);
		writeCopied(event.clipboardData, { from: null, markdown: text });
	};
	// WebKit copies only with something selected: nothing is (a formula's button clicked), a word of its own for a moment.
	const selection = document.getSelection();
	const before = selection && selection.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
	let stand: HTMLElement | null = null;
	if (selection && !before) {
		stand = document.createElement('span');
		stand.textContent = text.slice(0, 1) || ' ';
		stand.style.cssText = 'position: fixed; top: 0; left: -9999px; user-select: text; -webkit-user-select: text;';
		document.body.append(stand);
		const range = document.createRange();
		range.selectNodeContents(stand);
		selection.removeAllRanges();
		selection.addRange(range);
	}
	document.addEventListener('copy', take, { capture: true });
	try {
		return document.execCommand('copy');
	} catch {
		return false;
	} finally {
		document.removeEventListener('copy', take, { capture: true });
		if (stand) {
			selection?.removeAllRanges();
			stand.remove();
		}
	}
}

/** A formula's TeX as copied: `$…$` (`$$…$$` on lines of their own) as text, MathML (Word's equations) as HTML. */
export function formulaCopy(tex: string, display: boolean, mathml: (tex: string, display: boolean) => string | null = formulaMathml): { text: string; html: string } {
	const escaped = tex.replace(/&/gu, '&amp;').replace(/"/gu, '&quot;').replace(/</gu, '&lt;');
	const math = mathml(tex, display) ?? (display ? `$$${escaped}$$` : `$${escaped}$`);
	return display
		? { text: `$$\n${tex}\n$$`, html: `<meta charset="utf-8"><div data-language="LaTeX" data-fence="$$" data-formula-block="">${math}</div>` }
		: { text: `$${tex}$`, html: `<meta charset="utf-8"><span data-type="math_inline" data-value="${escaped}">${math}</span>` };
}
