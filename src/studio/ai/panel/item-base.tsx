import { createContext, useContext, useEffect, useRef } from 'react';

import { type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { Conversation, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { STUDIO_MARKDOWN_DRAG_TYPE } from '../../files/article-files';
import { renderAiBlocks, renderAiMarkdown } from '../ai-markdown';
import { PageIcon } from './PagePeek';
import { type PageInfo, type PanelActions } from './panel-state';

/**
 * What the AI panel's items share (Items.tsx and the files of each kind): the contexts they read the conversation
 * and the panel's actions from, a button of an item, its Markdown, a page's chip, a file's change.
 */

export type ToolItem = Extract<ConversationItem, { kind: 'tool' }>;

/** The conversation (its folder, whether it works), all its items, what the panel does. */
export const ItemsContext = createContext<{ conversation: Conversation | null; items: ConversationItem[]; actions: PanelActions } | null>(null);
/**
 * What each item is drawn with: the conversation and what the panel does, not its items, which change at every word
 * streamed in (each item drawn again then, a long conversation crawled); what an item needs of them is given it (itemProps).
 */
export const PanelContext = createContext<{ conversation: Conversation | null; actions: PanelActions } | null>(null);
export const useItems = () => useContext(PanelContext)!;

/** A path as within the conversation's folder. */
export function relativeTo(conversation: Conversation | null, path: string): string {
	const base = conversation?.cwd ? `${conversation.cwd.replace(/\/$/u, '')}/` : '';
	return base && path.startsWith(base) ? path.slice(base.length) : path;
}

/** A quiet action under something said: its icon, named for those who cannot see it. */
export function Act({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick(): void }) {
	return (
		<button type="button" aria-label={label} title={label} onClick={onClick}>
			<Icon aria-hidden />
		</button>
	);
}

/**
 * Markdown as the panel draws it (ai-markdown.ts: formulas, code, the plugins' blocks); `blocks`, each top block with a
 * handle at its left to drag it into the article (or click, to put it where the caret is). Drawn by that renderer in
 * an element of its own, out of reach of the shell's reset (data-host).
 */
export function Markdown({ text, blocks = false, className, streaming = false }: { text: string; blocks?: boolean; className: string; streaming?: boolean }) {
	const { actions } = useItems();
	const node = useRef<HTMLDivElement>(null);
	const pages = actions.articles();
	useEffect(() => {
		const words = node.current!;
		if (!blocks) {
			words.replaceChildren(renderAiMarkdown(text, { pages }));
			return;
		}
		// As words stream in, only the blocks that changed are drawn again: those done (a molecule's 3D view…) stay as they
		// are, where they are (taken out and put back, what is selected in them would be lost).
		const unused = new Map(([...words.children] as HTMLElement[]).map((block) => [`${block.className}\n${block.dataset.markdown}`, block]));
		const drawnBefore = (markdown: string, className: string) => {
			const key = `${className}\n${markdown}`;
			const old = unused.get(key) ?? null;
			unused.delete(key);
			return old;
		};
		const kept = renderAiBlocks(text, { pages, drawnBefore, streaming });
		kept.forEach((block, at) => {
			const there = words.children[at];
			if (there !== block) words.insertBefore(block, there ?? null);
		});
		while (words.children.length > kept.length) words.lastElementChild!.remove();
		for (const block of kept) {
			const markdown = block.dataset.markdown;
			if (markdown === undefined || block.querySelector(':scope > .ai-block-handle')) continue;
			const handle = document.createElement('button');
			handle.className = 'ai-block-handle';
			handle.type = 'button';
			handle.draggable = true;
			handle.title = t('拖到页面里；点一下插入到光标处');
			handle.setAttribute('aria-label', t('插入这一块到页面'));
			handle.addEventListener('dragstart', (event) => {
				if (!event.dataTransfer) return;
				event.dataTransfer.setData(STUDIO_MARKDOWN_DRAG_TYPE, markdown);
				event.dataTransfer.setData('text/plain', markdown);
				event.dataTransfer.effectAllowed = 'copy';
				event.dataTransfer.setDragImage(block, 0, 0);
				block.classList.add('is-dragged');
			});
			handle.addEventListener('dragend', () => block.classList.remove('is-dragged'));
			handle.addEventListener('click', () => actions.insert(markdown));
			block.prepend(handle);
		}
	}, [text, blocks, pages, streaming]);
	return <div ref={node} className={className} data-host />;
}

/** An article told with what was said, as a link to it (PagePeek opens it); as words, one no longer there. */
export function PageChip({ page, label, title }: { page: PageInfo | undefined; label: string; title?: string }) {
	if (!page) return <span className="ai-chip-label">{label}</span>;
	return (
		<button type="button" className="ai-chip-label ai-page-chip" data-page={page.slug} title={title}>
			<PageIcon page={page} />
			<span className="ai-page-title">{label}</span>
		</button>
	);
}

/** A change to a file: its lines taken away and put in, those kept in common at either end left out. */
export function Diff({ path, before, after }: { path: string; before: string; after: string }) {
	const { conversation } = useItems();
	const old = before ? before.split('\n') : [];
	const next = after.split('\n');
	let head = 0;
	while (head < old.length && head < next.length && old[head] === next[head]) head += 1;
	let tail = 0;
	while (tail < old.length - head && tail < next.length - head && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
	const removed = old.slice(head, old.length - tail);
	const added = next.slice(head, next.length - tail);
	return (
		<div className="ai-diff">
			<p className="ai-diff-path">{relativeTo(conversation, path)}</p>
			<pre className="ai-diff-lines">
				{removed.map((line, at) => (
					<span key={`-${at}`} className="is-removed">{`- ${line}\n`}</span>
				))}
				{added.map((line, at) => (
					<span key={`+${at}`} className="is-added">{`+ ${line}\n`}</span>
				))}
				{!removed.length && !added.length && <span>{t('（没有改动）')}</span>}
			</pre>
		</div>
	);
}
