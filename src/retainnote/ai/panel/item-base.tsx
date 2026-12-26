import { createContext, Fragment, useContext, useMemo, useState } from 'react';

import { FileSearch, type LucideIcon } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { Conversation, ConversationItem, Delegation } from '@blog/agent-protocol/conversation.ts';
import { AnswerMarkdown } from '../ai-streamdown';
import { PageIcon } from './PagePeek';
import { type PageInfo, type PanelActions } from './panel-state';
import type { DelegationStep, PanelState } from './panel-types';
import { fileDiff, type DiffLine } from './tool-output';
import { pairedWords, type WordSpan } from './word-diff';
import { fileRoots, shownPath } from './file-view-state';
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
export const PanelContext = createContext<{ conversation: Conversation | null; actions: PanelActions; delegations: Delegation[] } | null>(null);
export const useItems = () => useContext(PanelContext)!;
/**
 * What the 子 AI cards read besides (TeamCard.tsx, TeamCompare.tsx): what each is doing, which are being tried again, the AIs (how each is paid for). Apart from PanelContext: it changes as they work.
 */
export const TeamContext = createContext<{ steps: Record<string, DelegationStep>; retrying: string[]; agents: PanelState['agents']; agentModels: PanelState['agentModels'] }>({ steps: {}, retrying: [], agents: [], agentModels: {} });
export const useTeam = () => useContext(TeamContext);

/**
 * A path as the author reads it: within the conversation's folder (where its AI works), else from the notes'
 * (`.agents/memory/…`), else from home (`~/…`); whole only outside them all (file-view-state.ts shownPath).
 */
export function relativeTo(conversation: Conversation | null, path: string): string {
	return shownPath(path, conversation?.cwd, fileRoots.get().roots);
}

/** A quiet action under something said: its icon, named for those who cannot see it. */
export function Act({ icon: Icon, label, onClick, ...attrs }: { icon: LucideIcon; label: string; onClick(): void; 'data-ui-id'?: string }) {
	return (
		<button type="button" aria-label={label} title={label} onClick={onClick} {...attrs}>
			<Icon aria-hidden />
		</button>
	);
}

/**
 * Markdown as the panel draws it (ai-streamdown.tsx: Streamdown with our Markdown, formulas, code, the plugins'
 * blocks); `blocks`, each top block with a handle at its left to drag it into the article (or click, to put it where
 * the caret is); `originals`, a fold's (回答折叠): what each of its blocks stands for as written. In an element out of
 * reach of the shell's reset (data-host).
 */
export function Markdown({ text, blocks = false, className, streaming = false, originals }: { text: string; blocks?: boolean; className: string; streaming?: boolean; originals?: { folded: string; original: string; key?: string }[] }) {
	const { actions } = useItems();
	const copy = useMemo(() => (words: string) => actions.copy(words, null), [actions]);
	return <AnswerMarkdown text={text} className={className} pages={actions.articles()} blocks={blocks} streaming={streaming} insert={actions.insert} copy={copy} originals={originals} />;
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
 * − and + and two shades of gray; inside a line changed into another, the words that changed marked in a tint of red and
 * green (word-diff.ts: a paragraph is one line, one word changed in it not lighting all of it).
 */
export function Diff({ path, before, after, line = 1, open: openAtFirst = true, bare = false, look }: { path: string; before: string; after: string; line?: number; open?: boolean; bare?: boolean; look?: { tool?: string; changes?: string } }) {
	const { conversation } = useItems();
	// `bare`: under a head of its own already (a turn's changes, Changes.tsx), only its lines, open.
	const [opened, setOpen] = useState(openAtFirst);
	const open = bare || opened;
	const change = useMemo(() => fileDiff(before, after), [before, after]);
	// The lines shown (DIFF_LINES at most), and the words changed in each: only those looked into, once it is open.
	const shownHunks = useMemo(() => {
		let left = DIFF_LINES;
		const hunks: Array<{ skipped: number; lines: DiffLine[] }> = [];
		for (const hunk of change.hunks) {
			if (left <= 0) break;
			const lines = hunk.lines.slice(0, left);
			left -= lines.length;
			hunks.push({ skipped: hunk.skipped, lines });
		}
		const marks = open ? pairedWords(hunks.flatMap((hunk) => hunk.lines)) : [];
		let at = 0;
		return { hunks: hunks.map((hunk) => ({ ...hunk, words: hunk.lines.map(() => marks[at++] ?? null) })), cut: change.hunks.reduce((count, hunk) => count + hunk.lines.length, 0) > DIFF_LINES };
	}, [change, open]);
	// Kept as the change and a few lines around it (item-text.mjs trimmedDiff): its first line the file's `line`.
	const offset = Math.max(0, line - 1);
	const shown = relativeTo(conversation, path);
	const cut = shown.lastIndexOf('/');
	return (
		<Collapsible asChild open={open} onOpenChange={setOpen}>
			<div className={`ai-diff${open ? ' is-open' : ''}`}>
				{!bare && <div className="ai-diff-top"><CollapsibleTrigger asChild><button type="button" className="ai-diff-head" title={shown}>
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
				</button></CollapsibleTrigger>
				{/* The file looked at beside the conversation, its change and the whole of it (FileView.tsx). */}
				{look && <button type="button" className="ai-diff-look" title={t('查看文件')} aria-label={t('查看文件')} data-file-path={path} data-file-tool={look.tool} data-file-changes={look.changes}><FileSearch aria-hidden /></button>}
				</div>}
				<CollapsibleContent className="ai-diff-body" role="table" aria-label={t('{path} 的改动', { path: shown })}>
					{!change.hunks.length && <p className="ai-diff-none">{t('（没有改动）')}</p>}
					{shownHunks.hunks.map((hunk, at) => (
						<Fragment key={at}>
							{hunk.skipped + (at === 0 ? offset : 0) > 0 && <div className="ai-diff-skip" role="row">{t('⋯ 没改的 {count} 行', { count: hunk.skipped + (at === 0 ? offset : 0) })}</div>}
							{hunk.lines.map((each, index) => (
								<div key={index} className={`ai-diff-line is-${each.kind}`} role="row">
									<span className="ai-diff-number" aria-hidden>{each.old ? each.old + offset : ''}</span>
									<span className="ai-diff-number" aria-hidden>{each.new ? each.new + offset : ''}</span>
									<span className="ai-diff-sign" aria-label={each.kind === 'added' ? t('加了') : each.kind === 'removed' ? t('删了') : undefined}>{each.kind === 'added' ? '+' : each.kind === 'removed' ? '−' : ' '}</span>
									<span className="ai-diff-text">{hunk.words[index] ? <Words spans={hunk.words[index]!} /> : each.text || ' '}</span>
								</div>
							))}
						</Fragment>
					))}
					{shownHunks.cut && <div className="ai-diff-skip" role="row">{t('⋯ 后面还有改动，没全显示')}</div>}
				</CollapsibleContent>
			</div>
		</Collapsible>
	);
}

/** A line's words, those changed marked (word-diff.ts); its text as it is, copied whole. */
function Words({ spans }: { spans: WordSpan[] }) {
	return spans.map((span, at) => (span.changed ? <mark key={at} className="ai-diff-word">{span.text}</mark> : <Fragment key={at}>{span.text}</Fragment>));
}
