// Inspired by Kettu features/terminal/terminal-search.ts. Share RetainNote's link
// mapper so search and click agree on wide characters and soft-wrapped rows.
import type { IMarker, Terminal } from '@xterm/xterm';
import { wrappedLine, type LineLike } from './terminal-links.ts';

type BufferLine = LineLike & { translateToString(trimRight?: boolean): string };
type Match = { row: number; column: number; endRow: number; endColumn: number };

export function terminalMatches(buffer: { length: number; getLine(n: number): BufferLine | undefined }, query: string): Match[] {
	if (!query) return [];
	const literal = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'giu');
	const matches: Match[] = [];
	const lineAt = (n: number) => buffer.getLine(n);
	for (let row = 0; row < buffer.length; row++) {
		const start = lineAt(row);
		if (!start || start.isWrapped) continue;
		// Avoid building per-cell maps for most of a large scrollback.
		literal.lastIndex = 0;
		if (!lineAt(row + 1)?.isWrapped && !literal.test(start.translateToString(true))) continue;
		const line = wrappedLine(row, lineAt);
		if (!line) continue;
		literal.lastIndex = 0;
		for (const hit of line.text.matchAll(literal)) {
			const first = line.places[hit.index];
			const last = line.places[hit.index + hit[0].length - 1];
			if (!first || !last) continue;
			const width = lineAt(last.row)?.getCell(last.column)?.getWidth() || 1;
			matches.push({ ...first, endRow: last.row, endColumn: last.column + width });
		}
	}
	return matches;
}

export function bindTerminalFind(pane: HTMLElement, term: Terminal, highlightColor: string): void {
	const button = pane.querySelector<HTMLButtonElement>('#find-terminal')!;
	const bar = pane.querySelector<HTMLElement>('#terminal-find')!;
	const input = bar.querySelector('input')!;
	const count = bar.querySelector('output')!;
	const next = bar.querySelector<HTMLButtonElement>('[data-find="next"]')!;
	const prev = bar.querySelector<HTMLButtonElement>('[data-find="prev"]')!;
	const markers: IMarker[] = [];
	let found: Match[] = [];
	let index = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const clear = () => { for (const marker of markers.splice(0)) marker.dispose(); };
	function highlight(reveal: boolean) {
		clear();
		count.value = input.value ? `${found.length ? index + 1 : 0}/${found.length}` : '';
		prev.disabled = next.disabled = !found.length;
		const hit = found[index];
		if (!hit) return;
		const buffer = term.buffer.active;
		if (reveal && (hit.row < buffer.viewportY || hit.endRow >= buffer.viewportY + term.rows)) {
			term.scrollToLine(Math.max(0, hit.row - Math.floor(term.rows / 3)));
		}
		for (let row = hit.row; row <= hit.endRow; row++) {
			const marker = term.registerMarker(row - buffer.baseY - buffer.cursorY);
			if (!marker) continue;
			markers.push(marker);
			const x = row === hit.row ? hit.column : 0;
			const end = row === hit.endRow ? hit.endColumn : term.cols;
			term.registerDecoration({ marker, x, width: end - x, backgroundColor: highlightColor, foregroundColor: term.options.theme?.background });
		}
	}
	function scan(fresh: boolean) {
		clearTimeout(timer);
		timer = undefined;
		if (bar.hidden) return;
		const row = markers[0]?.line;
		const prior = found[index];
		found = terminalMatches(term.buffer.active, input.value);
		const kept = fresh || !prior ? -1 : found.findIndex(m => m.row === row && m.column === prior.column);
		index = kept < 0 ? Math.max(0, found.length - 1) : kept;
		highlight(fresh);
	}
	function refresh() {
		if (!bar.hidden && input.value) timer ??= setTimeout(() => scan(false), 180);
	}
	function move(by: number) {
		if (timer) scan(false);
		if (!found.length) return;
		index = (index + by + found.length) % found.length;
		highlight(true);
	}
	function show(open: boolean) {
		bar.hidden = !open;
		button.setAttribute('aria-expanded', String(open));
		if (open) {
			input.focus();
			input.select();
			scan(true);
		} else {
			clearTimeout(timer);
			timer = undefined;
			clear();
			found = [];
			term.focus();
		}
	}
	button.onclick = () => show(Boolean(bar.hidden));
	bar.querySelector<HTMLButtonElement>('[data-find="close"]')!.onclick = () => show(false);
	input.oninput = () => scan(true);
	next.onclick = () => move(1);
	prev.onclick = () => move(-1);
	pane.addEventListener('keydown', (e) => {
		if (e.isComposing || e.altKey) return;
		if (e.key.toLowerCase() === 'f' && ((e.metaKey && !e.shiftKey) || (e.ctrlKey && e.shiftKey))) {
			e.preventDefault();
			e.stopPropagation();
			show(true);
		} else if (!bar.hidden && e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			show(false);
		} else if (e.target === input && e.key === 'Enter') {
			e.preventDefault();
			move(e.shiftKey ? -1 : 1);
		}
	}, true);
	term.onWriteParsed(refresh);
	term.onResize(refresh);
	term.buffer.onBufferChange(refresh);
}
