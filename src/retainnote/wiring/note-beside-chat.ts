// A note beside the conversation (2026-12-04, the author: 「在 AI 对话里面点击笔记，不能在侧边栏打开，逻辑感觉很难受」): in
// AI 问答, a note named in the conversation (a link in an answer, a chip, a citation of its lines) opened in a column at
// the right, the conversation staying where it is — as Notion's side peek. It is the article open itself (its editor,
// written in as in the middle), only laid out beside the conversation (retainnote-page.css, `data-note-beside`); ⤢ makes
// it the page (the conversation back in the side), × closes it. The address says which (`?note=`), for a reload.
import { t } from '@blog/i18n/index.mjs';
import { keep, kept } from '../common/kept';

/** What the column needs of the RetainNote round it (wiring/ai-chat.ts). */
export type NoteBesideParts = {
	shell: HTMLElement;
	/** The article opened (the one the editor shows). */
	open(slug: string): Promise<void>;
	/** The article open as the page (AI 问答 left). */
	showPage(): void;
};

/** How wide the column is (px), kept in this browser; its narrowest, and the conversation's. */
const KEPT = 'retainnote.note-beside';
const NARROWEST = 340;
const CHAT_NARROWEST = 360;

/** Lucide's maximize-2 and x, as the editor's own buttons draw theirs. */
const svg = (paths: string) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const EXPAND_ICON = svg('<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>');
const CLOSE_ICON = svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>');

function button(className: string, label: string, icon: string, run: () => void): HTMLButtonElement {
	const made = document.createElement('button');
	made.type = 'button';
	made.className = className;
	made.title = label;
	made.setAttribute('aria-label', label);
	made.innerHTML = icon;
	made.addEventListener('click', run);
	return made;
}

export function createNoteBeside({ shell, open, showPage }: NoteBesideParts) {
	const main = shell.querySelector<HTMLElement>('.workspace-main')!;
	const columns = shell.querySelector<HTMLElement>('.article-columns')!;

	// Its buttons at its top right (⤢, ×), and its left edge dragged to make it wider or narrower.
	const bar = document.createElement('div');
	bar.className = 'note-beside-bar';
	bar.append(button('note-beside-expand', t('整页打开'), EXPAND_ICON, () => expand()), button('note-beside-close', t('关闭'), CLOSE_ICON, () => close()));
	const edge = document.createElement('div');
	edge.className = 'note-beside-edge';
	edge.setAttribute('role', 'separator');
	edge.setAttribute('aria-orientation', 'vertical');
	edge.setAttribute('aria-label', t('调整宽度'));
	edge.title = t('拖动调整宽度，双击恢复');
	columns.prepend(edge, bar);

	let width = kept<number | null>(KEPT, null);
	const widthOf = (wanted: number | null) => {
		const room = main.clientWidth;
		const chosen = wanted ?? Math.round(room / 2);
		return Math.max(NARROWEST, Math.min(chosen, room - CHAT_NARROWEST));
	};
	const place = () => shell.style.setProperty('--note-beside-width', `${widthOf(width)}px`);
	edge.addEventListener('pointerdown', (event) => {
		if (event.button !== 0) return;
		event.preventDefault();
		edge.setPointerCapture(event.pointerId);
		columns.classList.add('is-resizing');
		const right = main.getBoundingClientRect().right;
		const move = (moved: PointerEvent) => {
			width = widthOf(right - moved.clientX);
			place();
		};
		const up = () => {
			columns.classList.remove('is-resizing');
			edge.removeEventListener('pointermove', move);
			keep(KEPT, width);
		};
		edge.addEventListener('pointermove', move);
		edge.addEventListener('pointerup', up, { once: true });
		edge.addEventListener('pointercancel', up, { once: true });
	});
	edge.addEventListener('dblclick', () => {
		width = null;
		keep(KEPT, null);
		place();
	});
	window.addEventListener('resize', () => showing() && place());

	function address(slug: string | null): void {
		const url = new URL(window.location.href);
		if (slug) url.searchParams.set('note', slug);
		else url.searchParams.delete('note');
		history.replaceState(null, '', url);
	}

	/** Whether a note is shown beside the conversation. */
	function showing(): boolean {
		return shell.dataset.view === 'chat' && shell.dataset.noteBeside !== undefined;
	}

	/** The note `slug` beside the conversation (written in as in the middle). */
	async function show(slug: string): Promise<void> {
		place();
		shell.dataset.noteBeside = '';
		address(slug);
		await open(slug);
	}

	/** The column closed (the article stays the one open, shown again as the page). */
	function close(): void {
		if (shell.dataset.noteBeside === undefined) return;
		delete shell.dataset.noteBeside;
		address(null);
	}

	/** ⤢: the note as the page, the conversation back in the side. */
	function expand(): void {
		close();
		showPage();
	}

	return { show, close, expand, showing };
}
