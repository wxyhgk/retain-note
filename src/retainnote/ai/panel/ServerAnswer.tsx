import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';

import { ArrowDownToLine, Copy } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { COPY_ICON, copyWords, isWhole, TableCopy, wholeOf } from '../ai-streamdown';
import { checkCited } from '../cited-lines';
import { indexOf, linkPageTitles, type PageRef } from '../ai-markdown';
import { highlightCodeElement } from '../code-highlight';
import { Drawing, drawsPicture } from '../drawings/Drawings';
import { RETAINNOTE_MARKDOWN_DRAG_TYPE } from '../../files/article-files';
import { blocksReady, codeBlockPreview, drawsLanguage } from '../../plugins';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../ui/dropdown-menu';
import { Markdown, useItems } from './item-base';
import { useRenderedAnswer, type KeptAnswer } from './rendered-answers';
import { copyAs, htmlOfSelection } from './selection-copy';

/**
 * An answer as the server drew it (rendered-answers.ts, docs/backend-render.md), put in the page as it is, then taken
 * over where Streamdown's drawing (ai-streamdown.tsx) has React of its own: each block's handle (dragged into the
 * article; clicked, the block picked and its menu: 复制, 插入到页面) by events on the whole answer and one menu for it;
 * a table's copy button; code in its language's colours; an SVG, a Mermaid diagram drawn as its picture; the plugins'
 * blocks drawn (or, a language no plugin draws here, a code card); citations of lines no longer there, and links to articles no longer there, as words. The rest was
 * delegated already, on the conversation (copying code and formulas, pictures, articles, citations, files, selections).
 */

/** What a plugin's block is written as (its fence, its options, its code): its `data-source`, as Streamdown's. */
const fenced = (language: string, meta: string, code: string) => `\`\`\`${language}${meta ? ` ${meta}` : ''}\n${code}\n\`\`\``;

/** The code in a block as written (its last line break not part of it). */
const codeIn = (element: Element) => (element.querySelector('code')?.textContent ?? '').replace(/\n$/u, '');

/** A code block as an answer's code card (Streamdown's Code): its language, 复制, its code in its colours. */
function codeCard(language: string, code: string): HTMLElement {
	const card = document.createElement('div');
	card.className = 'ai-code is-headed';
	if (language) card.dataset.language = language;
	card.dataset.rnBlock = 'code';
	card.dataset.rnLang = language;
	const head = document.createElement('div');
	head.className = 'ai-code-head';
	const name = document.createElement('span');
	name.className = 'ai-code-language';
	name.textContent = language || t('代码');
	const button = document.createElement('button');
	button.type = 'button';
	button.className = 'ai-copy';
	button.dataset.copy = code;
	button.title = t('复制代码');
	button.setAttribute('aria-label', t('复制代码'));
	button.innerHTML = COPY_ICON + copyWords();
	head.append(name, button);
	const pre = document.createElement('pre');
	const element = document.createElement('code');
	if (language) element.className = `language-${language}`;
	element.textContent = code;
	pre.append(element);
	card.append(head, pre);
	void highlightCodeElement(element, language);
	return card;
}

/** `holder` (a plugin's place, or a code card of a language a plugin draws) drawn by its plugin; whether it was. */
function drawPlugin(holder: HTMLElement, language: string, meta: string, code: string): boolean {
	if (!drawsLanguage(language)) return false;
	const drawn = codeBlockPreview(language, code, meta);
	if (!drawn) return false;
	const preview = holder.classList.contains('ai-preview') ? holder : document.createElement('div');
	preview.className = 'ai-preview';
	preview.dataset.source = fenced(language, meta, code);
	// The height kept for it while it was not drawn: its own now (Streamdown's has none).
	preview.style.removeProperty('min-height');
	if (!preview.getAttribute('style')) preview.removeAttribute('style');
	preview.replaceChildren(drawn);
	if (preview !== holder) holder.replaceWith(preview);
	return true;
}

/** Its code blocks: those of a plugin drawn by it (or as code, none here drawing it), the others in their colours. */
function takeCode(root: HTMLElement, live: { on: boolean }): void {
	const blocks = () => root.querySelectorAll<HTMLElement>('[data-rn-block="plugin"], .ai-code[data-rn-block="code"]');
	const plugins = root.querySelectorAll('[data-rn-block="plugin"]').length;
	for (const block of blocks()) {
		const language = block.dataset.rnLang ?? '';
		if (block.dataset.rnBlock === 'plugin') {
			if (drawPlugin(block, language, block.dataset.rnMeta ?? '', codeIn(block))) continue;
			// No plugin here draws it (not yet started, a window of its own, turned off): as code, as Streamdown shows it.
			const card = codeCard(language, codeIn(block));
			card.dataset.rnPlugin = block.dataset.rnMeta ?? '';
			block.replaceWith(card);
			continue;
		}
		// A language a plugin draws that the server did not know of (a mini app's block): drawn by it.
		if (language && drawPlugin(block, language, block.dataset.rnMeta ?? '', codeIn(block))) continue;
		const code = block.querySelector<HTMLElement>('pre > code');
		if (code && block.dataset.rnHighlight === 'none') void highlightCodeElement(code, language).then((done) => done && block.removeAttribute('data-rn-highlight'));
	}
	// The plugins not started yet: their blocks drawn once they are.
	if (plugins) {
		void blocksReady().then(() => {
			if (!live.on) return;
			for (const card of root.querySelectorAll<HTMLElement>('.ai-code[data-rn-plugin]')) drawPlugin(card, card.dataset.rnLang ?? '', card.dataset.rnPlugin ?? '', codeIn(card));
		});
	}
}

/** Links to articles no longer there (deleted since it was drawn) as their words; citations of lines not there, too. */
function takeReferences(root: HTMLElement, pages: PageRef[], live: { on: boolean }): void {
	if (pages.length) {
		const index = indexOf(pages);
		for (const link of root.querySelectorAll<HTMLElement>('a.ai-page-link[data-page]')) {
			if (!index.bySlug.has(link.dataset.page!)) link.replaceWith(link.querySelector('.ai-page-title')?.textContent ?? link.textContent ?? '');
		}
		// A newly created note may be newer than the server renderer's cached page index.
		if (root.textContent?.includes('《')) linkPageTitles(root, index);
	}
	for (const chip of root.querySelectorAll<HTMLElement>('a.ai-cite[data-cite]')) {
		const { cite = '', from, to, title, written } = chip.dataset;
		void checkCited(cite, Number(from), Number(to)).then((there) => {
			if (there || !live.on || !chip.isConnected) return;
			const words = document.createElement('span');
			words.className = 'ai-cite-unknown';
			words.title = t('《{title}》没有这几行', { title: title ?? cite });
			words.textContent = written ?? chip.textContent ?? '';
			chip.replaceWith(words);
		});
	}
}

type DrawingPlace = { host: HTMLElement; language: string; code: string };

/**
 * Its SVGs and Mermaid diagrams (the server gives them as code cards): each card made a place their picture is drawn
 * in (drawings/Drawings.tsx), as Streamdown's Code draws them; not one of a language a plugin here draws.
 */
function drawingPlaces(root: HTMLElement): DrawingPlace[] {
	return [...root.querySelectorAll<HTMLElement>('.ai-code[data-rn-block="code"]')].flatMap((card) => {
		const language = card.dataset.rnLang ?? '';
		if (!drawsPicture(language) || drawsLanguage(language)) return [];
		const host = document.createElement('div');
		host.className = 'ai-drawing-host';
		card.replaceWith(host);
		return [{ host, language, code: codeIn(card) }];
	});
}

/** Each table's copy button's place (Streamdown's: after its scroller), for TableCopy. */
function tablePlaces(root: HTMLElement): { host: HTMLElement; table: HTMLElement }[] {
	return [...root.querySelectorAll<HTMLElement>('.ai-table[data-rn-block="table"]')].map((table) => {
		const host = document.createElement('span');
		host.style.display = 'contents';
		table.append(host);
		return { host, table };
	});
}

type BlockMenu = { block: HTMLElement; handle: HTMLElement; host: HTMLElement };

export function ServerAnswer({ kept }: { kept: KeptAnswer }) {
	const { actions } = useItems();
	const root = useRef<HTMLDivElement>(null);
	const [tables, setTables] = useState<{ host: HTMLElement; table: HTMLElement }[]>([]);
	const [drawings, setDrawings] = useState<DrawingPlace[]>([]);
	const [menu, setMenu] = useState<BlockMenu | null>(null);
	const [picked, setPicked] = useState<HTMLElement | null>(null);
	const copy = useCallback((words: string) => actions.copy(words, null), [actions]);

	// Put in the page before it is painted, then taken over.
	useLayoutEffect(() => {
		const node = root.current!;
		node.replaceChildren(kept.body.cloneNode(true));
		const live = { on: true };
		// A handle dragged (the server's says `draggable` without a value: not one by the browser's rule).
		for (const handle of node.querySelectorAll('.ai-block-handle')) handle.setAttribute('draggable', 'true');
		setDrawings(drawingPlaces(node));
		takeCode(node, live);
		takeReferences(node, actions.articles(), live);
		const places = tablePlaces(node);
		setTables(places);
		setMenu(null);
		setPicked(null);
		return () => {
			live.on = false;
			for (const { host } of places) host.remove();
		};
	}, [kept]);

	// The menu's place (Streamdown's .ai-block-anchor, after the handle): put there while it is open.
	useEffect(() => {
		if (!menu) return;
		menu.handle.setAttribute('aria-expanded', 'true');
		return () => {
			menu.handle.setAttribute('aria-expanded', 'false');
			menu.host.remove();
		};
	}, [menu]);

	// Picked while the selection is it whole: let go of once it is anything else.
	useEffect(() => {
		if (!picked) return;
		picked.classList.add('is-picked');
		const changed = () => {
			const selection = document.getSelection();
			if (!selection || selection.isCollapsed || !selection.rangeCount || !isWhole(selection.getRangeAt(0), picked)) setPicked(null);
		};
		document.addEventListener('selectionchange', changed);
		return () => {
			document.removeEventListener('selectionchange', changed);
			picked.classList.remove('is-picked');
		};
	}, [picked]);

	const handleOf = (event: { target: EventTarget | null }) => (event.target instanceof Element ? event.target.closest<HTMLElement>('.ai-block-handle') : null);
	const onClick = (event: MouseEvent) => {
		const handle = handleOf(event);
		const block = handle?.parentElement;
		if (!handle || !block?.matches('.ai-block[data-markdown]')) return;
		const selection = document.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(wholeOf(block));
		setPicked(block);
		const host = document.createElement('span');
		host.className = 'ai-block-anchor';
		host.setAttribute('aria-hidden', 'true');
		handle.after(host);
		setMenu({ block, handle, host });
	};
	const onDragStart = (event: DragEvent) => {
		const handle = handleOf(event);
		const block = handle?.parentElement;
		const source = block?.dataset.markdown;
		if (!handle || !block || source === undefined) return;
		event.dataTransfer.setData(RETAINNOTE_MARKDOWN_DRAG_TYPE, source);
		event.dataTransfer.setData('text/plain', source);
		event.dataTransfer.effectAllowed = 'copy';
		event.dataTransfer.setDragImage(block, 0, 0);
		block.classList.add('is-dragged');
	};
	const onDragEnd = (event: DragEvent) => handleOf(event)?.parentElement?.classList.remove('is-dragged');

	const source = menu?.block.dataset.markdown ?? '';
	return (
		<>
			<div
				ref={root}
				className="ai-message"
				data-host=""
				data-rn-answer=""
				data-rn-html-version={kept.version}
				onClick={onClick}
				onDragStart={onDragStart}
				onDragEnd={onDragEnd}
				// The block picked is not words selected: no bar of 复制, 引用, 问问 over it (Transcript.tsx), its menu instead.
				onMouseUp={(event) => handleOf(event) && event.stopPropagation()}
			/>
			{tables.map(({ host, table }, at) => createPortal(<TableCopy table={() => table.querySelector('table')} copy={copy} />, host, String(at)))}
			{drawings.map(({ host, language, code }, at) => createPortal(<Drawing language={language} code={code} />, host, `drawing-${at}`))}
			{menu &&
				createPortal(
					<DropdownMenu open onOpenChange={(open) => !open && setMenu(null)} modal={false}>
						<DropdownMenuTrigger asChild>
							<span className="ai-block-anchor-point" />
						</DropdownMenuTrigger>
						<DropdownMenuContent align="start" className="ai-block-menu" onCloseAutoFocus={(event) => event.preventDefault()}>
							<DropdownMenuItem onSelect={() => copyAs(source.trim(), htmlOfSelection(wholeOf(menu.block)))}>
								<Copy aria-hidden />
								{t('复制')}
							</DropdownMenuItem>
							<DropdownMenuItem onSelect={() => actions.insert(source)}>
								<ArrowDownToLine aria-hidden />
								{t('插入到页面')}
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>,
					menu.host,
				)}
		</>
	);
}

/** Once on the screen this long, an answer with a plugin's block drawn is not drawn again for the server's (its state). */
const SETTLED_AFTER = 2000;

/** Whether answer `id` on the page may be drawn anew now: nothing of it selected, no menu of it open, no plugin's block in it drawn a while ago. */
function mayRedraw(id: string, since: number): boolean {
	const drawn = [...document.querySelectorAll(`.ai-answer[data-item="${CSS.escape(id)}"] .ai-message`)];
	const selection = document.getSelection();
	if (selection && !selection.isCollapsed && selection.rangeCount) {
		const range = selection.getRangeAt(0);
		if (drawn.some((node) => range.intersectsNode(node))) return false;
	}
	if (drawn.some((node) => node.querySelector('.ai-block-handle[aria-expanded="true"]'))) return false;
	if (performance.now() - since > SETTLED_AFTER && drawn.some((node) => node.querySelector('.ai-preview:not(.ai-preview-pending)'))) return false;
	return true;
}

/**
 * An answer's words in the panel: as the server drew them when it has (rendered-answers.ts), else drawn here
 * (Streamdown). The server's only for the whole answer, finished (`whole`, not `live`): a fold's level, words still
 * coming, are drawn here. Come while it is on the screen, the server's is put in at once, unless the author is in it
 * (words selected, its menu open, a plugin's block of it drawn and used): then the next time it is drawn.
 * `text`: the answer as said (what the server's is checked against); `drawn`: what is shown of it.
 */
export function AnswerBody({ id, text, drawn, live, whole, originals }: { id: string; text: string; drawn: string; live: boolean; whole: boolean; originals?: { folded: string; original: string; key?: string }[] }) {
	const { conversation } = useItems();
	// Written while it was drawn: drawn here till it is drawn anew (its row scrolled away and back, the conversation
	// opened again), not swapped as it ends (the server may not have it yet; nothing gained, its widgets begun anew).
	const writtenHere = useRef(live);
	const kept = useRenderedAnswer(conversation?.id, id, text, whole && !live && !writtenHere.current);
	const since = useRef(performance.now());
	/** The server's drawing let in (or not yet) for what is kept now: at once when there as it is first drawn. */
	const let_ = useRef<{ kept: KeptAnswer | null; in: boolean } | null>(null);
	const [, again] = useReducer((n: number) => n + 1, 0);
	if (let_.current?.kept !== kept) let_.current = { kept, in: Boolean(kept) && (let_.current === null || mayRedraw(id, since.current)) };
	const waiting = Boolean(kept) && !let_.current.in;
	// Held: let in once the author is out of it (the selection gone elsewhere), if that is what held it.
	useEffect(() => {
		if (!waiting) return;
		const look = () => {
			if (!let_.current || let_.current.in || !mayRedraw(id, since.current)) return;
			let_.current.in = true;
			again();
		};
		document.addEventListener('selectionchange', look);
		document.addEventListener('pointerup', look);
		return () => {
			document.removeEventListener('selectionchange', look);
			document.removeEventListener('pointerup', look);
		};
	}, [waiting, id]);
	if (kept && let_.current.in) return <ServerAnswer kept={kept} />;
	return <Markdown className="ai-message" text={drawn} blocks streaming={live} originals={originals} />;
}
