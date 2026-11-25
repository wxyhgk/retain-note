import { createContext, Fragment, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import type { Conversation, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { STUDIO_MARKDOWN_DRAG_TYPE } from '../../files/article-files';
import { renderAiBlocks, renderAiMarkdown } from '../ai-markdown';
import { PageIcon } from './PagePeek';
import { type PageInfo, type PanelActions } from './panel-state';
import { fileDiff } from './tool-output';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible';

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

/** Past this many lines of a change shown, the rest said in a line (a file written anew, thousands of lines long). */
const DIFF_LINES = 400;

/**
 * A change to a file, as opencode shows one (packages/session-ui/src/timeline-next/tools/patch.tsx, MIT; the diff our
 * own, tool-output.ts fileDiff): its folder dim and its name, what it did beside them (+N −M, 新建, 删除); opened (on its
 * own, its head staying at the top of the box it scrolls in), each stretch of changes with a line around it, the lines
 * between left out and counted, the old and the new line numbers at its left. Black and white: taken away and put in by
 * − and + and two shades of gray.
 */
export function Diff({ path, before, after, line = 1, open: openAtFirst = true, bare = false }: { path: string; before: string; after: string; line?: number; open?: boolean; bare?: boolean }) {
	const { conversation } = useItems();
	// `bare`: under a head of its own already (a turn's changes, Changes.tsx), only its lines, open.
	const [opened, setOpen] = useState(openAtFirst);
	const open = bare || opened;
	const change = useMemo(() => fileDiff(before, after), [before, after]);
	// Kept as the change and a few lines around it (item-text.mjs trimmedDiff): its first line the file's `line`.
	const offset = Math.max(0, line - 1);
	const shown = relativeTo(conversation, path);
	const cut = shown.lastIndexOf('/');
	let left = DIFF_LINES;
	return (
		<Collapsible asChild open={open} onOpenChange={setOpen}>
			<div className={`ai-diff${open ? ' is-open' : ''}`}>
				{!bare && <CollapsibleTrigger asChild><button type="button" className="ai-diff-head" title={shown}>
					<span className="ai-diff-name">
						{cut > 0 && <span className="ai-diff-folder">{shown.slice(0, cut + 1)}</span>}
						<span className="ai-diff-file">{shown.slice(cut + 1)}</span>
					</span>
					<span className="ai-diff-counts">
						{change.created ? t('新建') : change.deleted ? t('删除') : (
							<>
								<span>{`+${change.added}`}</span> <span>{`−${change.removed}`}</span>
							</>
						)}
					</span>
					<span className="ai-diff-more" aria-hidden>›</span>
				</button></CollapsibleTrigger>}
				<CollapsibleContent className="ai-diff-body" role="table" aria-label={t('{path} 的改动', { path: shown })}>
					{!change.hunks.length && <p className="ai-diff-none">{t('（没有改动）')}</p>}
					{change.hunks.map((hunk, at) => {
						if (left <= 0) return null;
						const lines = hunk.lines.slice(0, left);
						left -= lines.length;
						return (
							<Fragment key={at}>
								{hunk.skipped + (at === 0 ? offset : 0) > 0 && <div className="ai-diff-skip" role="row">{t('⋯ 没改的 {count} 行', { count: hunk.skipped + (at === 0 ? offset : 0) })}</div>}
								{lines.map((each, index) => (
									<div key={index} className={`ai-diff-line is-${each.kind}`} role="row">
										<span className="ai-diff-number" aria-hidden>{each.old ? each.old + offset : ''}</span>
										<span className="ai-diff-number" aria-hidden>{each.new ? each.new + offset : ''}</span>
										<span className="ai-diff-sign" aria-label={each.kind === 'added' ? t('加了') : each.kind === 'removed' ? t('删了') : undefined}>{each.kind === 'added' ? '+' : each.kind === 'removed' ? '−' : ' '}</span>
										<span className="ai-diff-text">{each.text || ' '}</span>
									</div>
								))}
							</Fragment>
						);
					})}
					{left <= 0 && <div className="ai-diff-skip" role="row">{t('⋯ 后面还有改动，没全显示')}</div>}
				</CollapsibleContent>
			</div>
		</Collapsible>
	);
}
