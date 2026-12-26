import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';

import { AlertCircle, ArrowUp, AtSign, ChevronDown, ChevronUp, ClipboardList, Clock, FileText, Goal, Hexagon, Info, Maximize2, MessageCircle, Minimize2, Paperclip, Pause, Play, Plus, Quote, Send, Square, X } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { articleAddress } from '@blog/markdown/articles/rules.mjs';
import { fileSize } from '@blog/ui/file-size.mjs';
import { cn } from '@retainnote/lib/utils';
import type { Conversation } from '@blog/agent-protocol/conversation.ts';
import { EffortMenu, ModelMenu, PermissionMenu } from './ModelMenu';
import { AgentMenu } from './AskAlso';
import { recentPages } from '../../state/recent-pages';
import { composerFocused } from '../../common/chat-drafts';
import { AnnotateSelection, Annotations } from './AnnotationList';
import { createPromptEditor, inputBlocksThere, type PromptCaret, type PromptEditor, type PromptEditorHost } from './prompt-editor';
import { blocksReady, observePluginBlocks } from '../../plugins';
import type { SlashEntry } from '@blog/kernel/retainnote.ts';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../../ui/dropdown-menu';
import { SlotItems, type UiAttrs } from '../../slots/Slot';
import { Markdown, PageChip, SettingsFix } from './Items';
import { PageIcon } from './PagePeek';
import { troubleOf } from './troubles';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';
import { fuzzyFilter } from '../../common/fuzzy-find';
import { Docks } from './Docks';
import { ComposerDock } from './ComposerDock';
import { dockHasContent } from './composer-dock';
import { ComposerGrip } from './ComposerGrip';
import { ContextPicker, SnapshotChip } from './ContextPicker';
import { snapshotLabel } from './context-snapshot';
import { ReferencePages } from './ReferencePages';
import { DraftStash } from './DraftStash';
import { composerSize, setComposerExpanded } from './composer-size';
import { appearance, changeAppearance } from '../../common/appearance';
import { useStore } from '../../common/store';
import { FrostLayer, SnowLayer } from './seasonal/SeasonalLayers';
import { resolveSeasonalTheme, usageFraction } from './seasonal/seasonal-engines';
import { shell } from '../../shell/shell-state';
import type { ChatRef } from './panel-types';
import { pasteLabel } from './paste-label.ts';
import { ownWordsField } from './asked-list';
import { mentionsIn, pasteAsChip, steerable, waitingAsk, type PageInfo, type PanelActions, type PanelState } from './panel-state';
import './composer.css';

/**
 * The AI panel's input, as OpenChamber's composer (MIT, Copyright (c) 2025 Bohdan Triapitsyn; THIRD_PARTY_NOTICES.md):
 * what waits for an answer over it (Docks.tsx), then a two-layer card (docs/plans/ai-input-seasonal.md): the outer
 * card holds where the author is speaking from (the article/selection chips) and the input's own rows (the status,
 * the goal, what is queued); the inner box holds what goes with what is said (chips, quotes), the input, and its
 * footer (attachments and mentions at the left, the AI, its model, effort, permissions and 发送 at the right).
 * Its look is composer.css.
 */
// From OpenChamber: packages/ui/src/components/chat/ChatInput.tsx, chat/composer/input/renderComposerForm.tsx,
// chat/composer/ui/ComposerFooter.tsx, ComposerActionButtons.tsx, ComposerAttachmentControls.tsx, ComposerContextRows.tsx
// (adapted: RetainNote's prompt editor, panel-state.ts's state and actions, its chips and menus).

/** The RetainNote's own slash commands, offered before its agent's (panel-state.ts takes them, not the agent). */
const RETAINNOTE_COMMANDS: Conversation['commands'] = [{ name: 'goal', description: t('给这段对话定一个目标，每一轮都提醒 AI（pause、resume、clear）') }];

/** What follows an @ before the caret, if the author is naming an article. */
function naming(draft: string, caret: number): { from: number; query: string } | null {
	const before = draft.slice(0, caret);
	const found = /(^|\s)@([^\s@]*)$/u.exec(before);
	return found ? { from: before.length - found[2]!.length - 1, query: found[2]! } : null;
}

/**
 * An article given with what is said, above the input. Two looks, so the author can tell whether it goes: not attached
 * (the article open, only shown: OpenChamber's active-editor suggestion, dashed and muted with a round + at its start,
 * clicked to attach it, `onAttach`), and attached (a reference chip, a paperclip, its title a link to it; × leaves it
 * out, back to the first look). The + / paperclip at its left is one toggle in both (aria-pressed), so a screen reader,
 * and a test, tell the two apart by it.
 */
// From OpenChamber: packages/ui/src/components/chat/FileAttachment.tsx ActiveEditorFileSuggestion (adapted).
function ArticleChip({ label, page, attached, alsoSelection = false, onAttach, onLeaveOut, onHide }: { label: string; page?: PageInfo; attached: boolean; alsoSelection?: boolean; onAttach?: () => void; onLeaveOut(): void; onHide?: () => void }) {
	const toggleName = t('附上「{title}」', { title: label });
	if (!attached) {
		const hint = alsoSelection ? t('还没附上：点一下，连选中的内容一起附上，发出时带上') : t('还没附上：点一下附上，发出时带上这篇');
		return (
			<span className="ai-chip ai-page-context-chip ai-article-chip" data-attached="false">
				<button type="button" className="ai-chip-label ai-page-chip ai-article-toggle" aria-pressed="false" aria-label={toggleName} title={`${label}\n${hint}`} disabled={!onAttach} onClick={onAttach}>
					<Plus className="ai-article-clip" aria-hidden />
					<PageIcon page={page} />
					<span className="ai-page-title">{label}</span>
				</button>
				{onHide && <button type="button" className="ai-chip-remove" aria-label={t('不显示{label}', { label })} title={t('不显示{label}', { label })} onClick={onHide}><X aria-hidden /></button>}
			</span>
		);
	}
	return (
		<span className="ai-chip ai-page-context-chip ai-article-chip is-attached" data-attached="true">
			<button type="button" className="ai-article-toggle" aria-pressed="true" aria-label={toggleName} title={t('已附上：发出时会带上这篇（点一下取消）')} onClick={onLeaveOut}>
				<Paperclip className="ai-article-clip" aria-hidden />
			</button>
			<PageChip page={page} label={label} title={t('{title}：发出时会带上这篇', { title: label })} />
			<button type="button" className="ai-chip-remove" aria-label={t('不带上{label}', { label })} title={t('不带上{label}', { label })} onClick={onLeaveOut}><X aria-hidden /></button>
		</span>
	);
}

function SelectionChip({ label, text, attached, onJump, onRemove }: { label: string; text: string; attached: boolean; onJump(): void; onRemove(): void }) {
	// Dashed while only shown (selected in the article), solid once it goes with what is said: as the article's chip.
	return (
		<span className={cn('ai-chip ai-selection-chip', attached && 'is-attached')} data-attached={String(attached)}>
			<button type="button" className="ai-chip-label" title={text} onClick={onJump}>{label}</button>
			<button type="button" className="ai-chip-remove" aria-label={t('不带上选中的内容')} title={t('不带上选中的内容')} onClick={onRemove}><X aria-hidden /></button>
		</span>
	);
}

/**
 * The input: written as articles are (prompt-editor.ts: formulas drawn as they are typed), what is written the
 * panel's `draft` (Markdown) both ways; what it tells, to `handlers` as they are now.
 */
function PromptInput({ draft, placeholder, editor, handlers, onReady }: { draft: string; placeholder: string; editor: React.MutableRefObject<PromptEditor | null>; handlers: React.RefObject<PromptEditorHost | null>; onReady(editor: PromptEditor): void }) {
	const root = useRef<HTMLDivElement>(null);
	const latest = useRef(draft);
	latest.current = draft;
	const ready = useRef(onReady);
	ready.current = onReady;
	useEffect(() => {
		let made: PromptEditor | null = null;
		let gone = false;
		let focused = false;
		/** Its blocks' previews followed (a molecule drawn once near the screen), as an answer's are. */
		let unobserve: () => void = () => {};
		/** Made before the plugins had started: made again with their blocks (a molecule) once they have, when not being typed in. */
		let remake = false;
		const again = () => {
			if (!remake || focused || gone || !made) return;
			remake = false;
			unobserve();
			made.destroy();
			made = null;
			editor.current = null;
			void make();
		};
		/** Left by pressing a button near it: not before the press is over (the 插入 button come with the blocks moves those after it, and the click would miss). */
		const afterPress = (then: () => void) => {
			if (!document.querySelector(':active')) return then();
			const over = new AbortController();
			for (const type of ['pointerup', 'pointercancel']) {
				document.addEventListener(type, () => {
					over.abort();
					window.setTimeout(then);
				}, { capture: true, signal: over.signal });
			}
		};
		const host: PromptEditorHost = {
			changed: (markdown, caret) => handlers.current!.changed(markdown, caret),
			key: (event, sends) => handlers.current!.key(event, sends),
			paste: (event) => handlers.current!.paste(event),
			drop: (event) => handlers.current!.drop(event),
			focused: (focus) => {
				focused = focus;
				handlers.current!.focused(focus);
				if (!focus) afterPress(again);
			},
		};
		const make = () => createPromptEditor(root.current!, host, latest.current).then((made_) => {
			if (gone) return made_.destroy();
			made = made_;
			editor.current = made_;
			// What was put in while it was being made.
			made_.set(latest.current);
			ready.current(made_);
			if (made_.hasBlocks) void observePluginBlocks(root.current!).then((stop) => (gone ? stop() : (unobserve = stop)));
			if (!made_.hasBlocks) {
				void blocksReady().then(() => {
					remake = inputBlocksThere();
					again();
				});
			}
		});
		void make();
		return () => {
			gone = true;
			unobserve();
			made?.destroy();
			editor.current = null;
			// Gone while it had the keys: no longer typed in.
			if (focused) composerFocused(false);
		};
	}, []);
	useEffect(() => editor.current?.set(draft), [draft]);
	// Made larger for a long piece (most of the panel), smaller again; back to small once it is sent (emptied). Its
	// height dragged by the grip on the box's edge (ComposerGrip.tsx) stays, under 展开 while that is on.
	const { expanded, height } = useStore(composerSize);
	const setExpanded = setComposerExpanded;
	useEffect(() => {
		if (!draft.trim()) setExpanded(false);
	}, [draft]);
	return (
		<div className={cn('ai-input math-editor', expanded && 'is-expanded')}>
			<div ref={root} className="ai-input-editor" data-host style={height !== null && !expanded ? { height, maxHeight: height } : undefined} />
			{!draft.trim() && (
				<div className="ai-input-placeholder" aria-hidden="true">
					{placeholder}
				</div>
			)}
			<button
				type="button"
				className="ai-input-expand"
				aria-pressed={expanded}
				aria-label={expanded ? t('收起输入框') : t('展开输入框')}
				title={expanded ? t('收起输入框') : t('展开输入框（写长一点的内容）')}
				// The caret stays in the input.
				onMouseDown={(event) => event.preventDefault()}
				onClick={() => setExpanded(!expanded)}
			>
				{expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
			</button>
		</div>
	);
}

/**
 * What was pasted at length, as a chip; clicked, all of it to read and change (完成), or put back in the input as words
 * (放回输入框).
 */
function PasteChip({ paste, onSave, onInline, onRemove }: { paste: string; onSave(text: string): void; onInline(text: string): void; onRemove(): void }) {
	const [open, setOpen] = useState(false);
	const [text, setText] = useState(paste);
	useEffect(() => {
		if (open) setText(paste);
	}, [open, paste]);
	const lines = paste.replace(/\n+$/u, '').split('\n');
	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				// Closed by a click elsewhere or Esc: what was changed kept.
				if (!next && text !== paste) onSave(text);
				setOpen(next);
			}}
		>
			<span className="ai-chip ai-paste-chip" title={lines.slice(0, 12).join('\n') + (lines.length > 12 ? '\n…' : '')}>
				<PopoverTrigger asChild>
					<button type="button" className="ai-chip-open" aria-label={t('看和改粘贴的内容')}>
						<ClipboardList aria-hidden />
						<span className="ai-chip-label">{pasteLabel(paste)}</span>
					</button>
				</PopoverTrigger>
				<button type="button" className="ai-chip-remove" aria-label={t('不带上粘贴的内容')} onClick={onRemove}>
					<X aria-hidden />
				</button>
			</span>
			<PopoverContent bare className="ai-paste-editor" side="top" align="start" sideOffset={8} collisionPadding={12} aria-label={t('粘贴的内容')}>
				<textarea className="ai-paste-text" value={text} spellCheck={false} aria-label={t('粘贴的内容')} autoFocus onChange={(event) => setText(event.target.value)} />
				<div className="ai-paste-actions">
					<span className="ai-paste-count">{t('{count} 字', { count: [...text].length })}</span>
					<button
						type="button"
						onClick={() => {
							onInline(text);
							setOpen(false);
						}}
					>
						{t('放回输入框')}
					</button>
					<button
						type="button"
						className="is-primary"
						onClick={() => {
							onSave(text);
							setOpen(false);
						}}
					>
						{t('完成')}
					</button>
				</div>
			</PopoverContent>
		</Popover>
	);
}

/**
 * The status (what went wrong, what it waits for), as a row at the box's top: an icon and the line, wrapped (it says
 * what to do), 重试 / the settings after it. Always there (empty and hidden when there is nothing to say).
 */
// From OpenChamber: packages/ui/src/components/chat/ComposerStatusStrip.tsx (adapted: wrapped, its buttons).
function StatusStrip({ state, actions, idle }: { state: PanelState; actions: PanelActions; idle: boolean }) {
	const { status, conversation } = state;
	/** The status line's error, in words anyone follows (troubles.ts). */
	const trouble = status.error ? troubleOf(status.text) : null;
	const Icon = status.error ? AlertCircle : Info;
	return (
		<p className={cn('ai-status', status.error && 'is-error', !status.text && 'is-empty', idle && 'is-idle')} role="status" data-dock-item="" title={trouble ? status.text : undefined}>
			{status.text && <Icon aria-hidden />}
			{status.text && (
				<span className="ai-status-words">
					{/* What went wrong in words anyone follows (troubles.ts); the service's own on the pointer. */}
					{trouble ? (
						<>
							<strong className="ai-status-trouble">{trouble.title}</strong> {trouble.hint}
						</>
					) : (
						status.text
					)}
					{/* Offered also when said gently (the AI's part of the server away a moment: panel-state.ts). */}
					{status.retry && (
						<button type="button" className="ai-status-fix" onClick={actions.retryStatus}>
							{t('重试')}
						</button>
					)}
					{/* Offered for what a login or a key may mend: the troubles that say so, the AI's own failures; not the panel's own. */}
					{status.error && !status.plain && (trouble ? trouble.settings : true) && (
						<>
							{' '}
							<SettingsFix agent={conversation?.agent.id ?? state.agent} />
						</>
					)}
				</span>
			)}
		</p>
	);
}

/** The goal of the conversation (/goal), a row at the box's top: paused or going on, paused or gone on with, cleared. */
// From OpenChamber: packages/ui/src/components/chat/SessionGoalRow.tsx (adapted).
function GoalLine({ goal, actions }: { goal: NonNullable<Conversation['goal']>; actions: PanelActions }) {
	const paused = goal.status === 'paused';
	return (
		<div className={cn('ai-goal oc-composer-row', paused && 'is-paused')} role="group" aria-label={t('对话的目标')} data-dock-item="" title={goal.objective}>
			<Goal aria-hidden />
			<span className="oc-composer-row-text ai-goal-text">
				{paused ? t('目标（已暂停）：') : t('目标：')}
				{goal.objective}
			</span>
			<button type="button" className="oc-row-action" onMouseDown={(event) => event.preventDefault()} onClick={() => actions.goal(paused ? 'resume' : 'pause')}>
				{paused ? <Play aria-hidden /> : <Pause aria-hidden />}
				{paused ? t('继续') : t('暂停')}
			</button>
			<button type="button" className="ai-chip-remove" aria-label={t('清除目标')} title={t('清除目标')} onClick={() => actions.goal('clear')}>
				<X aria-hidden />
			</button>
		</div>
	);
}

/**
 * Said while it worked, to be said once it is done (QueuedMessagesStrip.tsx): one, a row; more, a row with how many
 * that opens them. Each clicked, back in the input to be changed; said in between (插话, to one that takes words while
 * it works: what it does goes on); said now (what it does stopped); taken out (×, undone from the toast). Stopped by
 * the author: what is queued waits for them (发出, 全部删掉), not said by itself (panel-state.ts queueHeld).
 */
// From OpenChamber: packages/ui/src/components/chat/QueuedMessagesStrip.tsx (adapted: no reordering by dragging).
function QueueStrip({ state, actions }: { state: PanelState; actions: PanelActions }) {
	const { queued, conversation } = state;
	const running = conversation?.state === 'running';
	// Two or more: a row with how many, folded to begin with (the rows are read when asked for).
	const [expanded, setExpanded] = useState(false);
	if (!queued.length) return null;
	const row = (said: PanelState['queued'][number], lead: ReactNode) => {
		const attached = said.pictures.length + said.files.length;
		return (
			<div key={said.id} className="ai-queued oc-composer-row">
				{lead}
				<button type="button" className="ai-queued-text" title={t('拿回输入框改一改：{text}', { text: said.text })} onClick={() => actions.editQueued(said.id)}>
					{said.claim && t('结果未知 · ')}{said.text || t('（空）')}
				</button>
				{attached > 0 && <span className="oc-composer-row-meta">{t('+{count} 个文件', { count: attached })}</span>}
				{conversation?.canSteer && running && !said.claim && !said.also?.length && steerable(said) && (
					<button type="button" className="oc-row-action" title={t('现在就告诉它，不打断它正在做的事')} onMouseDown={(event) => event.preventDefault()} onClick={() => void actions.steerQueued(said.id)}>
						<MessageCircle aria-hidden />
						{t('插话')}
					</button>
				)}
				<button type="button" className="oc-row-action" title={running ? t('停下它正在做的事，先说这句') : t('现在就发这句')} onMouseDown={(event) => event.preventDefault()} onClick={() => actions.sayNow(said.id)}>
					<Send aria-hidden />
					{t('立刻发')}
				</button>
				{/* Not said: gone, 撤销 in the toast (or ⌘Z) a few seconds to put it back where it was. */}
				<button type="button" className="oc-row-action is-icon ai-queued-remove" aria-label={t('删掉这句')} title={t('删掉这句（可撤销）')} onMouseDown={(event) => event.preventDefault()} onClick={() => actions.removeQueued(said.id)}>
					<X aria-hidden />
				</button>
			</div>
		);
	};
	return (
		<div className="ai-queue" role="group" aria-label={t('排队要说的话')} data-dock-item="">
			{state.queueHeld && (
				<div className="ai-queue-held oc-composer-row" role="status">
					<Pause aria-hidden />
					<span className="oc-composer-row-text ai-queue-held-text">{queued.some((row) => row.claim) ? t('发送结果未知，请先核对') : running ? t('队列暂停，当前轮结束后可确认') : t('已停下：排队的话还没发')}</span>
					<button type="button" className="oc-row-action" title={t('按顺序发出排队的话')} disabled={running || state.rewinding != null} onClick={actions.releaseQueue}>
						{t('发出')}
					</button>
					<button type="button" className="oc-row-action" title={t('删掉排队的话，一句都不发')} onClick={actions.dropQueue}>
						{t('全部删掉')}
					</button>
				</div>
			)}
			{queued.length === 1 ? (
				row(queued[0]!, <Clock aria-hidden />)
			) : (
				<>
					<div className="oc-composer-row ai-queue-row">
						<button type="button" className="ai-queue-head" aria-expanded={expanded} title={expanded ? t('收起排队的话') : t('看排队的话')} onMouseDown={(event) => event.preventDefault()} onClick={() => setExpanded(!expanded)}>
							<Clock aria-hidden />
							<span>{t('排队要说的话 {count}', { count: queued.length })}</span>
							{expanded ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
						</button>
					</div>
					{expanded && <div className="ai-queue-list" data-dock-card="">{queued.map((said) => row(said, <span className="ai-queued-dot" aria-hidden />))}</div>}
				</>
			)}
		</div>
	);
}

/**
 * A quote of the conversation, said before what is said next (ComposerContextRows.tsx's row): a bar, its words in a
 * line; clicked, all of it in a tile; × takes it out.
 */
// From OpenChamber: packages/ui/src/components/chat/composer/ui/ComposerContextRows.tsx (adapted).
function QuoteRow({ quote, onRemove }: { quote: string; onRemove(): void }) {
	const [open, setOpen] = useState(false);
	return (
		<div
			className={cn('ai-quote-row', open && 'is-open')}
			role="button"
			tabIndex={0}
			aria-expanded={open}
			// Its own name (not its words and its ×'s): opened or shut by it.
			aria-label={open ? t('收起这段') : t('看这段全部')}
			title={open ? undefined : t('点一下看全部')}
			onClick={(event) => {
				// A link in it (a page, cited lines) is its own.
				if ((event.target as HTMLElement).closest('a, button')) return;
				setOpen(!open);
			}}
			onKeyDown={(event) => {
				if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
				event.preventDefault();
				setOpen(!open);
			}}
		>
			<span className="ai-quote-bar" aria-hidden />
			<Quote aria-hidden />
			<Markdown className="ai-quote" text={quote} />
			<button
				type="button"
				className="ai-chip-remove"
				aria-label={t('不引用这段')}
				title={t('不引用这段')}
				onClick={(event) => {
					event.stopPropagation();
					onRemove();
				}}
			>
				<X aria-hidden />
			</button>
		</div>
	);
}

/** MIME type of conversations dragged out of the chat list (shell/ChatList.tsx CHATS_DRAGGED): [{ id, title }]. */
const CHATS_DRAGGED = 'application/x-retainnote-chats';

/** Conversations dragged in from the chat list, as their ids and titles; none when it is not that. */
function chatsDragged(transfer: DataTransfer | null): ChatRef[] {
	if (!transfer || ![...transfer.types].includes(CHATS_DRAGGED)) return [];
	try {
		const given: unknown = JSON.parse(transfer.getData(CHATS_DRAGGED) || '[]');
		return Array.isArray(given) ? given.filter((chat): chat is ChatRef => typeof chat?.id === 'string').map((chat) => ({ id: chat.id, title: String(chat.title ?? '') })) : [];
	} catch {
		return [];
	}
}

/** What @ offers: a page (a link to it written), or another conversation (a chip: what was said in it given with what is said). */
type Choice = { kind: 'page'; entry: PageInfo } | { kind: 'chat'; chat: ChatRef };
const choiceKey = (choice: Choice) => (choice.kind === 'page' ? `page:${choice.entry.slug}` : `chat:${choice.chat.id}`);

/** The keys of the @ and / lists, at their foot (CommandAutocomplete.tsx's `chat.autocomplete.keyboardHint`). */
const KEYS_HINT = () => t('↑↓ 选 · Enter 选定 · Esc 关闭');

/**
 * Where the author writes to the AI (AiPanel.tsx): the prompt with its chips (the article, the selection, pages named,
 * pictures, files, quotes), the model and effort menus, the goal, what is queued.
 */
export function Composer({ state, actions }: { state: PanelState; actions: PanelActions }) {
	const { conversation, note, draft, pictures, files, quotes, pastes, chats: chatsNamed } = state;
	const editor = useRef<PromptEditor | null>(null);
	/** The blocks the input takes (its insert menu), once it is made with them. */
	const [insertables, setInsertables] = useState<SlashEntry[]>([]);
	const [caret, setCaret] = useState<PromptCaret>({ before: '', first: true });
	const [mentionAt, setMentionAt] = useState(0);
	const [mentionsClosed, setMentionsClosed] = useState(false);
	const [dropping, setDropping] = useState(false);
	/** Being typed in: an idle status (nothing wrong, not working) keeps out of the way until then. */
	const [inputFocused, setInputFocused] = useState(false);
	const [dismissedArticle, setDismissedArticle] = useState<string | null>(null);
	const [dismissedSelection, setDismissedSelection] = useState<string | null>(null);
	const running = conversation?.state === 'running';
	/** Something to send: words, or what goes with them. */
	const typed = Boolean(draft.trim() || pastes.length || pictures.length || files.length);
	/** What the AI waits for the author to answer above the input: what is typed goes to it (panel-state.ts answerTyped). */
	const asking = waitingAsk(conversation, state.items);
	const root = useRef<HTMLDivElement>(null);
	/** The two-layer card (docs/plans/ai-input-seasonal.md): the outer card and the inner box the seasonal canvases size from. */
	const boxRef = useRef<HTMLDivElement>(null);
	const innerRef = useRef<HTMLDivElement>(null);
	const { seasonalTouch, seasonalTheme } = useStore(appearance);
	/** The costume to wear: the 设置 › 外观 choice (by the date, or one to stay), while the switch is on. */
	const seasonalId = seasonalTouch ? resolveSeasonalTheme(seasonalTheme, new Date()) : null;
	const seasonalOn = seasonalId !== null;
	/** The paperclip's file chooser (hidden: the paperclip opens it). */
	const fileInput = useRef<HTMLInputElement>(null);
	/**
	 * ↑ in the input, empty: what was said before, the latest first, as a shell's history (SiYuan's); ↓ back, at last to
	 * what was being written. Browsing while what it shows is what was put in: typed into, it is the author's.
	 */
	const recall = useRef<{ at: number; kept: string; shown: string } | null>(null);
	const list = useRef<HTMLDivElement>(null);

	// Asked to take the keys (focus, ask).
	useEffect(() => {
		if (state.focusAsked) editor.current?.focus();
	}, [state.focusAsked]);

	// Enter pressed while a card waits (the words kept): the card brought into sight and flashed, as a row gone to is.
	useEffect(() => {
		if (!state.nudged) return;
		const card = root.current?.querySelector<HTMLElement>('.ai-dock [data-asking]');
		if (!card) return;
		card.scrollIntoView({ block: 'nearest' });
		const flashed = card.closest<HTMLElement>('.oc-floating-panel') ?? card;
		flashed.classList.remove('is-flashed');
		void flashed.offsetWidth;
		flashed.classList.add('is-flashed');
	}, [state.nudged]);

	const open = note?.article;
	const pages = actions.articles();
	const pageOf = (slug: string) => pages.find((page) => page.slug === slug);
	/** The outer layer's chips (the article and the selection: where the author is speaking from). */
	const contextChips: ReactNode[] = [];
	/** The inner box's chips (pictures, files, pastes, other conversations: what goes with what is said). */
	const chips: ReactNode[] = [];
	const { article: currentArticle, selection: currentSelection, selectionLines } = state.currentContext;
	const sameArticle = Boolean(currentArticle && open?.slug === currentArticle.slug);
	const attachedSelectionMatches = Boolean(sameArticle && currentSelection && (note?.selection?.words === currentSelection || note?.selection?.text === currentSelection));
	const currentArticleDismissed = Boolean(currentArticle && dismissedArticle === currentArticle.slug);
	const currentSelectionKey = currentArticle ? `${currentArticle.slug}\n${selectionLines?.start ?? ''}:${selectionLines?.end ?? ''}\n${currentSelection}` : '';
	const currentSelectionDismissed = Boolean(currentSelection && dismissedSelection === currentSelectionKey);
	const currentSelectionVisible = Boolean(currentSelection && !currentSelectionDismissed);
	useEffect(() => {
		if (dismissedArticle && dismissedArticle !== currentArticle?.slug) setDismissedArticle(null);
	}, [currentArticle?.slug, dismissedArticle]);
	useEffect(() => {
		if (dismissedSelection && dismissedSelection !== currentSelectionKey) setDismissedSelection(null);
	}, [currentSelectionKey, dismissedSelection]);
	// The article open: shown whether or not it goes (dashed until attached; hidden only if closed while not attached).
	if (currentArticle && (sameArticle || !currentArticleDismissed)) contextChips.push(
		<ArticleChip
			key="current-article"
			label={currentArticle.title}
			page={pageOf(currentArticle.slug)}
			attached={sameArticle}
			alsoSelection={currentSelectionVisible}
			// A selection closed is not attached with it (nor any while it is not shown).
			onAttach={actions.canAttachCurrentContext() ? () => actions.attachCurrentContext(currentSelectionVisible) : undefined}
			onLeaveOut={actions.leaveOutArticle}
			onHide={() => setDismissedArticle(currentArticle.slug)}
		/>,
	);
	// Another article attached (问这篇 there, then gone to this one): it still goes.
	if (open && !sameArticle) contextChips.push(<ArticleChip key="article" label={open.title} page={pageOf(open.slug)} attached onLeaveOut={actions.leaveOutArticle} />);
	if (currentSelectionVisible) contextChips.push(
		<SelectionChip
			key="current-selection"
			attached={attachedSelectionMatches}
			label={sameArticle && note?.selection && !attachedSelectionMatches ? t('当前选中的内容') : t('选中的内容')}
			text={currentSelection}
			onJump={() => currentArticle && (selectionLines
				? actions.openLines(currentArticle.slug, selectionLines.start, selectionLines.end)
				: actions.openArticle(currentArticle.slug))}
			onRemove={() => {
				if (attachedSelectionMatches) actions.leaveOutSelection();
				setDismissedSelection(currentSelectionKey);
			}}
		/>,
	);
	if (currentSelectionVisible && conversation) contextChips.push(<AnnotateSelection key="annotate" id={conversation.id} actions={actions} />);
	if (note?.selection && !sameArticle) contextChips.push(
		<SelectionChip key="selection" attached label={t('选中的内容')} text={note.selection.text} onJump={() => actions.openLines(note.article.slug, note.selection!.start, note.selection!.end)} onRemove={actions.leaveOutSelection} />,
	);
	if (sameArticle && note?.selection && currentSelection && (!attachedSelectionMatches || currentSelectionDismissed)) contextChips.push(
		<SelectionChip key="attached-selection" attached label={t('已附加的选区')} text={note.selection.text} onJump={() => actions.openLines(note.article.slug, note.selection!.start, note.selection!.end)} onRemove={actions.leaveOutSelection} />,
	);
	if (sameArticle && note?.selection && !currentSelection) contextChips.push(
		<SelectionChip key="attached-selection" attached label={t('选中的内容')} text={note.selection.text} onJump={() => actions.openLines(note.article.slug, note.selection!.start, note.selection!.end)} onRemove={actions.leaveOutSelection} />,
	);
	// The article attached, the words selected since not: the paperclip attaches them too (the article's chip, before it
	// is attached, attaches both at once).
	if (sameArticle && currentSelectionVisible && !attachedSelectionMatches && actions.canAttachCurrentContext()) contextChips.push(
		<button type="button" key="attach-context" className="ai-context-attach" title={t('附上选中的内容')} aria-label={t('附上选中的内容')} onClick={() => actions.attachCurrentContext(true)}>
			<Paperclip aria-hidden />
		</button>,
	);
	for (const picture of pictures) {
		chips.push(
			<span key={picture.id} className="ai-chip ai-picture-chip">
				<img src={picture.url} alt={t('图片')} />
				<button type="button" className="ai-chip-remove" aria-label={t('不带上这张图')} onClick={() => actions.removePicture(picture.id)}>
					<X aria-hidden />
				</button>
			</span>,
		);
	}

	for (const attachment of files) {
		chips.push(
			<span key={attachment.id} className="ai-chip ai-paste-chip ai-file-chip" title={t('随这句话交给 AI 的文件：{name}（{size}），它在本机读', { name: attachment.file.name, size: fileSize(attachment.file.size) })}>
				<FileText aria-hidden />
				<span className="ai-chip-label">{attachment.file.name}</span>
				<span className="ai-file-size">{fileSize(attachment.file.size)}</span>
				<button type="button" className="ai-chip-remove" aria-label={t('不带上 {name}', { name: attachment.file.name })} onClick={() => actions.removeFile(attachment.id)}>
					<X aria-hidden />
				</button>
			</span>,
		);
	}

	pastes.forEach((paste, at) => {
		const label = snapshotLabel(paste);
		if (label) {
			// A database attachment can open this sidebar before the first conversation
			// has loaded. Keep that preview mounted until the attachment itself changes.
			chips.push(<SnapshotChip key={`snapshot-${at}-${paste}`} label={label} text={paste} remove={() => actions.unpaste(at)} />);
			return;
		}
		chips.push(<PasteChip key={`paste-${at}`} paste={paste} onSave={(text) => actions.editPaste(at, text)} onInline={(text) => actions.inlinePaste(at, text)} onRemove={() => actions.unpaste(at)} />);
	});

	if (conversation && !conversation.groupChat && !state.rewinding && !asking) contextChips.push(
		<ContextPicker key={`excerpt-${conversation.id}-${currentArticle?.slug}`} actions={actions} pages={pages} current={{ ...state.currentContext, selection: currentSelectionVisible ? currentSelection : '' }} />,
		<ReferencePages key={`references-${conversation.id}`} id={conversation.id} pages={pages} slugs={state.referenceSlugs} toggle={actions.toggleReference} />,
	);
	// Other conversations named (@, or dragged in from the list): what was said in each given with what is said.
	for (const chat of chatsNamed) {
		chips.push(
			<span key={`chat-${chat.id}`} className="ai-chip ai-chat-chip" title={t('这个对话里说过的话会作为文件一起交给 AI')}>
				<MessageCircle aria-hidden />
				<span className="ai-chip-label">{t('对话：{title}', { title: chat.title || t('新对话') })}</span>
				<button type="button" className="ai-chip-remove" aria-label={t('不带上对话「{title}」', { title: chat.title || t('新对话') })} onClick={() => actions.unnameChat(chat.id)}>
					<X aria-hidden />
				</button>
			</span>,
		);
	}

	const asked = mentionsClosed ? null : naming(caret.before, caret.before.length);
	// Those named already (links in what is written): not offered again.
	const named = asked ? mentionsIn(draft, pages) : [];
	const needle = asked?.query.trim() ?? '';
	// The pages opened last first (the one open is told already, as its chip), then those changed last, as Notion's 最近.
	const recent = asked ? recentPages().filter((slug) => slug !== open?.slug) : [];
	const recency = (entry: PageInfo) => {
		const at = recent.indexOf(entry.slug);
		return at < 0 ? recent.length : at;
	};
	// Something typed: those it matches best (by their letters or pinyin, fuzzy-find.ts) first, as found.
	const unnamed = asked ? actions.articles().filter((entry) => !named.some((other) => other.slug === entry.slug)) : [];
	const pageChoices = asked
		? (needle
				? fuzzyFilter(
						[...unnamed].sort((one, other) => recency(one) - recency(other) || (other.modified ?? 0) - (one.modified ?? 0)),
						needle,
						{ title: (entry) => entry.title, also: (entry) => entry.slug },
					)
				: unnamed.sort((one, other) => recency(one) - recency(other) || (other.modified ?? 0) - (one.modified ?? 0))
			).slice(0, 8)
		: [];
	// Other conversations (the chat list's, the latest first), after the pages: a few, those typed for when something is.
	const otherChats = asked ? (shell.get().chats ?? []).filter((chat) => chat.id !== conversation?.id && !chatsNamed.some((named) => named.id === chat.id)) : [];
	const chatChoices = asked ? (needle ? fuzzyFilter(otherChats, needle, { title: (chat) => chat.title || t('新对话') }).slice(0, 4) : otherChats.slice(0, 3)) : [];
	const choices: Choice[] = [...pageChoices.map((entry): Choice => ({ kind: 'page', entry })), ...chatChoices.map((chat): Choice => ({ kind: 'chat', chat: { id: chat.id, title: chat.title } }))];
	// A slash command its agent offers (/compact), typed at the start: chosen from a list as an article is with @.
	const slash = mentionsClosed || !caret.first ? null : /^\/(\S*)$/u.exec(caret.before);
	const commands = slash ? [...RETAINNOTE_COMMANDS, ...(conversation?.commands ?? []).filter((command) => !RETAINNOTE_COMMANDS.some((own) => own.name === command.name.toLowerCase()))].filter((command) => command.name.toLowerCase().startsWith(slash[1]!.toLowerCase())).slice(0, 12) : [];
	const listed = choices.length || commands.length;
	const current = Math.min(mentionAt, Math.max(0, (choices.length || commands.length) - 1));
	// The row chosen by the keys kept in sight (useAutocompleteSelectionScroll.ts).
	useEffect(() => {
		list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
	}, [current, listed]);

	/** The command `name` written at the start, what to write after it to follow. */
	function command(name: string): void {
		editor.current?.replaceBefore(caret.before.length, `/${name} `);
		setMentionAt(0);
	}

	/** The files of a paste or drop: pictures, and any other (a PDF, a table, an output). */
	function filesIn(transfer: DataTransfer): File[] {
		return [...transfer.files];
	}

	/**
	 * `choice` named: a page, the @ and what was typed after it a link to it in their place (as Notion's page mentions);
	 * another conversation, they taken away and it a chip.
	 */
	function mention(choice: Choice): void {
		const at = naming(caret.before, caret.before.length);
		const typed = at ? caret.before.length - at.from : 0;
		if (choice.kind === 'page') editor.current?.mention(typed, choice.entry.title, articleAddress(choice.entry.kind, choice.entry.slug));
		else {
			editor.current?.replaceBefore(typed, '');
			actions.nameChats([choice.chat]);
		}
		setMentionAt(0);
	}

	/** A key in the input, before the editor: a menu's, or Enter to send (`sends`: not a formula's, nor in code). */
	function keyDown(event: KeyboardEvent, sends: boolean): boolean {
		const composing = event.isComposing || event.keyCode === 229;
		if (composing) return false;
		// Choosing an article to name, or a command.
		if (listed) {
			const count = choices.length || commands.length;
			if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
				setMentionAt((current + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
				return true;
			}
			if (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) {
				if (choices.length) mention(choices[current]!);
				// A complete /goal asks for the current goal. Tab and partial matches still complete the name.
				else if (event.key === 'Enter' && sends && !event.shiftKey && !event.altKey && commands[current]!.name === 'goal' && draft.trim().toLowerCase() === '/goal') actions.submit();
				else command(commands[current]!.name);
				return true;
			}
			if (event.key === 'Escape') {
				setMentionsClosed(true);
				return true;
			}
		}
		if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey) {
			const said = state.items.flatMap((item) => (item.kind === 'user' && !item.steer && item.text.trim() ? [item.text] : []));
			// As the input writes it back (its spaces and line ends may differ a little from what was said).
			const same = (one: string, two: string) => one.replace(/\s+/gu, ' ').trim() === two.replace(/\s+/gu, ' ').trim();
			const browsing = recall.current && same(recall.current.shown, draft) ? recall.current : null;
			const bare = !draft.trim() && !pictures.length && !files.length && !quotes.length && !pastes.length;
			if (event.key === 'ArrowUp' && said.length && (browsing || bare)) {
				const at = browsing ? Math.max(0, browsing.at - 1) : said.length - 1;
				recall.current = { at, kept: browsing ? browsing.kept : draft, shown: said[at]! };
				actions.type(said[at]!);
				return true;
			}
			if (event.key === 'ArrowDown' && browsing) {
				const at = browsing.at + 1;
				const text = at < said.length ? said[at]! : browsing.kept;
				recall.current = at < said.length ? { ...browsing, at, shown: text } : null;
				actions.type(text);
				return true;
			}
		}
		// How hard it thinks, the next level (as Claude Code's Shift+Tab goes through its modes).
		if (event.key === 'Tab' && event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey) {
			actions.cycleEffort();
			return true;
		}
		// Esc stops it while it works (as Claude Code's and Codex's).
		if (event.key === 'Escape' && state.rewinding && !state.rewinding.sending) {
			actions.cancelRewind();
			return true;
		}
		if (event.key === 'Escape' && running) {
			actions.sendOrStop();
			return true;
		}
		// Enter sends (⌘Enter too, from wherever it is); Shift+Enter is a new line. While it works, Enter is a word in
		// between (to one that takes it), ⌘Enter said once it is done.
		if (event.key !== 'Enter' || event.shiftKey || event.altKey || !(sends || event.metaKey || event.ctrlKey)) return false;
		actions.submit(running && (event.metaKey || event.ctrlKey));
		return true;
	}

	/** Pasted: pictures and files given with what is said; words at length (a log, an output) a chip, sent after it. */
	function pasted(event: ClipboardEvent): boolean {
		const transfer = event.clipboardData;
		if (!transfer) return false;
		const words = transfer.getData('text/plain');
		if (pasteAsChip(draft, words)) {
			actions.paste(words);
			return true;
		}
		// Cells copied from a sheet (Excel gives a picture of them too): the cells, as an article takes them, not the picture.
		const html = transfer.getData('text/html');
		const cells = /<table[\s>]/iu.test(html) && !/<img[\s>]/iu.test(html);
		const given = cells ? [] : filesIn(transfer);
		if (!given.length) return false;
		void actions.addFiles(given);
		// A picture copied with words (from a page): the words pasted too.
		return !words;
	}

	const handlers = useRef<PromptEditorHost>(null);
	handlers.current = {
		changed(markdown, at) {
			if (markdown !== draft) {
				actions.type(markdown);
				setMentionsClosed(false);
			}
			setCaret(at);
		},
		key: keyDown,
		paste: pasted,
		drop(event) {
			const dragged = chatsDragged(event.dataTransfer);
			if (dragged.length) {
				setDropping(false);
				actions.nameChats(dragged);
				return true;
			}
			const given = event.dataTransfer ? filesIn(event.dataTransfer) : [];
			if (!given.length) return false;
			setDropping(false);
			void actions.addFiles(given);
			return true;
		},
		focused: (focus) => {
			setInputFocused(focus);
			setMentionsClosed(!focus);
			// Being typed in: another device's words for this conversation wait (common/chat-drafts.ts).
			composerFocused(focus);
		},
	};

	/** An idle status — nothing wrong, not working, not being typed in — keeps out of the way. */
	const statusIdle = Boolean(state.status.text) && !state.status.error && !state.status.retry && !running && !inputFocused;
	// What takes room: on the outer layer, the status, the goal and what is queued (the author's
	// confirmed split, docs/plans/ai-input-seasonal.md); in the inner box, what goes with what is said.
	const outerDockContent = dockHasContent([
		{ kind: 'item', present: Boolean(state.status.text) },
		{ kind: 'item', present: Boolean(conversation?.goal) },
		{ kind: 'item', present: state.queued.length > 0 },
		{ kind: 'item', present: Boolean(conversation?.contextOverflow) },
		{ kind: 'item', present: Boolean(state.rewinding) },
	]);
	const innerDockContent = dockHasContent([
		{ kind: 'item', present: chips.length > 0 || quotes.length > 0 },
	]);
	const effort = conversation?.configOptions.find((option) => option.type === 'select' && option.category === 'thought_level');
	const mode = conversation?.configOptions.find((option) => option.type === 'select' && option.category === 'mode');
	const steerHere = Boolean(conversation?.canSteer && !state.alsoAsk.length);
	return (
		<div
			ref={root}
			className={cn('ai-composer', dropping && 'is-dropping')}
			onDragOver={(event) => {
				if (![...event.dataTransfer.items].some((item) => item.kind === 'file') && ![...event.dataTransfer.types].includes(CHATS_DRAGGED)) return;
				event.preventDefault();
				event.dataTransfer.dropEffect = 'copy';
				setDropping(true);
			}}
			onDragLeave={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
			}}
			onDrop={(event) => {
				setDropping(false);
				// Taken by the input already.
				if (event.defaultPrevented) return;
				const dragged = chatsDragged(event.dataTransfer);
				if (dragged.length) {
					event.preventDefault();
					actions.nameChats(dragged);
					return;
				}
				const given = filesIn(event.dataTransfer);
				if (!given.length) return;
				event.preventDefault();
				void actions.addFiles(given);
			}}
		>
			{/* What the AI waits for the author to answer, and its plan in a line: over the box, not scrolled away. */}
			<Docks />
			<div className="ai-composer-frame">
				{/* A slash command (CommandAutocomplete.tsx): its name, what it does, whose it is. */}
				{commands.length > 0 && !choices.length && (
					<div className="ai-mention-menu oc-glass-popover oc-popup-motion" role="presentation">
						<div ref={list} className="ai-mention-list" role="listbox" aria-label={t('命令')}>
							{commands.map((entry, index) => (
								<button
									key={entry.name}
									type="button"
									role="option"
									aria-selected={index === current}
									className={cn('ai-mention ai-command', index === current && 'is-current')}
									onMouseMove={() => index !== current && setMentionAt(index)}
									onMouseDown={(event) => {
										event.preventDefault();
										command(entry.name);
									}}
								>
									<span className="ai-mention-name">/{entry.name}</span>
									<span className="ai-mention-slug">{entry.description || entry.hint}</span>
									<span className="ai-mention-scope">{RETAINNOTE_COMMANDS.some((own) => own.name === entry.name) ? 'RetainNote' : (conversation?.agent.name ?? 'AI')}</span>
								</button>
							))}
						</div>
						<div className="ai-mention-keys">{KEYS_HINT()}</div>
					</div>
				)}
				{/* @ (FileMentionAutocomplete.tsx, its files here our pages, its sessions our other conversations). */}
				{choices.length > 0 && (
					<div className="ai-mention-menu oc-glass-popover oc-popup-motion" role="presentation">
						<div ref={list} className="ai-mention-list" role="listbox" aria-label={needle ? t('页面') : t('最近')}>
							{!needle && pageChoices.length > 0 && <div className="ai-mention-heading">{t('最近')}</div>}
							{choices.map((choice, index) => (
								<Fragment key={choiceKey(choice)}>
									{choice.kind === 'chat' && index === pageChoices.length && pageChoices.length > 0 && <div className="ai-mention-sep" aria-hidden />}
									<button
										type="button"
										role="option"
										aria-selected={index === current}
										data-kind={choice.kind}
										className={cn('ai-mention', choice.kind === 'chat' && 'ai-mention-chat', index === current && 'is-current')}
										onMouseMove={() => index !== current && setMentionAt(index)}
										// Chosen before the input loses its caret.
										onMouseDown={(event) => {
											event.preventDefault();
											mention(choice);
										}}
									>
										{choice.kind === 'page' ? (
											<>
												{choice.entry.icon ? <PageIcon page={choice.entry} /> : <FileText aria-hidden />}
												<span className="ai-mention-name">{choice.entry.title}</span>
												<span className="ai-mention-slug">{choice.entry.slug}</span>
											</>
										) : (
											<>
												<MessageCircle aria-hidden />
												<span className="ai-mention-name">{choice.chat.title || t('新对话')}</span>
												<span className="ai-mention-slug">{t('对话')}</span>
											</>
										)}
									</button>
								</Fragment>
							))}
						</div>
						<div className="ai-mention-keys">{KEYS_HINT()}</div>
					</div>
				)}
				<div ref={boxRef} className="ai-composer-box" data-seasonal-auto={seasonalTheme === 'auto' || undefined} data-dropping={dropping || undefined}>
					{/* Its top edge: dragged, the input's height (double-click: automatic again). */}
					<ComposerGrip />
					{/* The snow over its top edge (seasonal/): the ridge on this outer card's edge, flakes above it. */}
					<SnowLayer
						targetRef={boxRef}
						enabled={seasonalOn}
						theme={seasonalId ?? 'snow'}
						fraction={usageFraction(conversation?.usage)}
						textLength={draft.length}
						onHide={() => changeAppearance({ seasonalTouch: false })}
					/>
					{dropping && (
						<div className="ai-composer-drop" aria-hidden>
							<Paperclip />
							<span>{t('松开就附上（文件、图片、对话）')}</span>
						</div>
					)}
					{/* The outer layer: where the author is speaking from (the article, the selection), then the
					    input's own state rows. The inner box below holds only what is said and its attachments. */}
					{contextChips.length > 0 && (
						<div className="ai-composer-outer-top">
							<div className="ai-context" role="group" aria-label={t('页面和选区')}>{contextChips}</div>
						</div>
					)}
					<ComposerDock content={outerDockContent}>
						<StatusStrip state={state} actions={actions} idle={statusIdle} />
						{conversation?.goal && <GoalLine goal={conversation.goal} actions={actions} />}
						{state.rewinding && (
							<div className="oc-composer-row ai-rewind-preview" data-dock-item="" role="status">
								<span className="oc-composer-row-text" title={state.rewinding.original}>
									{state.rewinding.sending ? t('正在提交改问…') : t('发送后替换 {count} 轮 · {text}', { count: state.rewinding.turns, text: state.rewinding.original })}
								</span>
								<button type="button" className="oc-row-action" disabled={state.rewinding.sending} onClick={actions.cancelRewind}>{t('撤销回退')}</button>
							</div>
						)}
						{conversation?.contextOverflow && !running && !state.rewinding && (
							<div className="oc-composer-row ai-overflow-recovery" data-dock-item="">
								<span>{t('上下文已满')}</span>
								{conversation.commands.some((entry) => entry.name === 'compact') && (
									<button type="button" className="oc-row-action" onClick={() => void actions.recoverOverflow('compact')}>{t('压缩')}</button>
								)}
								<button type="button" className="oc-row-action" onClick={() => void actions.recoverOverflow('draft')}>{t('取回原问题')}</button>
								<button type="button" className="oc-row-action" onClick={() => void actions.recoverOverflow('new')}>{t('另开对话')}</button>
							</div>
						)}
						<QueueStrip state={state} actions={actions} />
					</ComposerDock>
					<div ref={innerRef} className="ai-composer-inner">
						{conversation && <Annotations key={conversation.id} conversation={conversation} actions={actions} draft={draft} selection={currentSelectionVisible} />}
						{/* The frost under the words (seasonal/): the inner box's corners, behind its editor and footer. */}
						<FrostLayer targetRef={innerRef} enabled={seasonalOn} theme={seasonalId ?? 'snow'} textLength={draft.length} />
						{/* What goes with what is said: the attachment chips, then the quotes (its context rows). */}
						<ComposerDock content={innerDockContent}>
							<div className="ai-composer-top" data-dock-item="">
								{chips.length > 0 && <div className="ai-context" role="group" aria-label={t('本次发送的附件')}>{chips}</div>}
								{quotes.map((quote, at) => (
									<QuoteRow key={at} quote={quote} onRemove={() => actions.unquote(at)} />
								))}
							</div>
						</ComposerDock>
						<PromptInput
							draft={draft}
							editor={editor}
							handlers={handlers}
							onReady={(made) => setInsertables(made.insertables)}
							// While it works: to one that can take it, a word in between (Enter); else, or with something selected in the
							// article (a word in between goes alone), said once it is done.
							// A card waiting above it: that answered first (a question that takes words: what is written here is its answer).
							placeholder={
								asking
									? asking.kind === 'question' && ownWordsField(asking.schema)
										? t('先回答上面的问题：可以在这里写你的回答（Enter）')
										: asking.kind === 'question'
											? t('先回答上面的问题，再说别的')
											: t('先回答上面的卡片：点「允许」或「拒绝」')
									: running
										? steerHere && !note
											? t('插话：它会尽快看到（Enter）')
											: t('排队：它做完这一轮就发（Enter）')
										: t('问点什么…')
							}
						/>
						<div className="ai-composer-bar" data-chat-input-footer="">
							{/* At its left the ways to add to what is said (ComposerAttachmentControls.tsx): a slot (slots/Slot.tsx), what plugins and 改装 put here too. */}
							<div className="ai-composer-start" data-slot="ai.composer.buttons">
								<SlotItems
									name="ai.composer.buttons"
									props={{ conversation: conversation?.id ?? null, running }}
									builtins={[
										{
											id: 'ai.composer.attach',
											render: (attrs) => (
												<button {...attrs} type="button" className="ai-attach" data-motion-press="" title={t('附上文件或图片（也可以粘贴、拖进来）')} aria-label={t('附上文件')} onClick={() => fileInput.current?.click()}>
													<Paperclip aria-hidden />
												</button>
											),
										},
										{
											id: 'ai.composer.mention',
											render: (attrs) => (
												<button {...attrs} type="button" className="ai-add-mention" data-motion-press="" title={t('提及页面或对话（@）')} aria-label={t('提及页面或对话')}
													onMouseDown={(event) => event.preventDefault()}
													onClick={() => {
														setMentionAt(0);
														setMentionsClosed(false);
														if (naming(caret.before, caret.before.length)) editor.current?.focus();
														else editor.current?.replaceBefore(0, /\S$/u.test(caret.before) ? ' @' : '@');
													}}
												>
													<AtSign aria-hidden />
												</button>
											),
										},
										// A block put in what is said (a molecule, drawn as in an article): the plugins' blocks the input takes.
										...(insertables.length > 0
											? [
													{
														id: 'ai.composer.insert',
														render: (attrs: UiAttrs) => (
															<DropdownMenu>
																<DropdownMenuTrigger asChild>
																	<button {...attrs} type="button" className="ai-insert" data-motion-press="" title={t('插入分子等')} aria-label={t('插入')}>
																		<Hexagon aria-hidden />
																	</button>
																</DropdownMenuTrigger>
																<DropdownMenuContent side="top" align="start" className="ai-menu oc-glass-popover">
																	<DropdownMenuLabel>{t('插入分子')}</DropdownMenuLabel>
																	{insertables.map((entry) => (
																		<DropdownMenuItem key={entry.key} className="ai-menu-item" onSelect={() => editor.current?.insert(entry)}>
																			<span>{entry.label}</span>
																			{entry.hint && <span className="ai-menu-hint">{entry.hint.replace(/^```/u, '')}</span>}
																		</DropdownMenuItem>
																	))}
																</DropdownMenuContent>
															</DropdownMenu>
														),
													},
												]
											: []),
									]}
								/>
								{conversation && !state.opening && (
									<DraftStash
										key={conversation.id}
										conversation={conversation.id}
										draft={draft}
										attached={Boolean(note || pictures.length || files.length || quotes.length || pastes.length || chatsNamed.length)}
										replace={(text) => {
											recall.current = null;
											actions.ask(text);
										}}
									/>
								)}
								<input
									ref={fileInput}
									type="file"
									multiple
									className="ai-attach-file"
									tabIndex={-1}
									aria-hidden
									onChange={(event) => {
										const given = [...(event.currentTarget.files ?? [])];
										event.currentTarget.value = '';
										if (given.length) void actions.addFiles(given);
									}}
								/>
							</div>
							{/* At its right (ModelControls.tsx): which AI, its model, how hard it thinks; then 发送. */}
							<div className="ai-composer-end">
								<div className="ai-composer-choices">
									{conversation?.groupChat ? <span className="ai-agent-label ai-agent-label-group">{t('群聊')}</span> : <>
										<AgentMenu state={state} actions={actions} />
										<ModelMenu state={state} actions={actions} />
										{effort && <EffortMenu key={`${conversation?.id}:${String(effort.currentValue)}`} option={effort} onChange={(value) => actions.setOption(effort.id, value)} />}
										{mode && <PermissionMenu key={conversation?.id} mode={mode} actions={actions} />}
									</>}
								</div>
								<SendButtons running={running} typed={typed} steer={steerHere} actions={actions} />
							</div>
						</div>
					</div>
				</div>
			</div>
		</div>
	);
}

/**
 * 发送 and 停下 (ComposerActionButtons.tsx): a disc of the composer's text colour, the arrow cut out of it; nothing to
 * send, a quiet disc. While it works and nothing is typed, the disc stops it (its square red); something typed, the
 * disc sends it (插话, or said once it is done) and a ■ beside it stops it — pressed to send, a stop there stopped the
 * turn (the author's report).
 */
// From OpenChamber: packages/ui/src/components/chat/composer/ui/ComposerActionButtons.tsx (adapted).
function SendButtons({ running, typed, steer, actions }: { running: boolean; typed: boolean; steer: boolean; actions: PanelActions }) {
	if (running && typed) {
		return (
			<>
				<button type="button" className="ai-stop-small" data-motion-press="" title={t('停下（Esc）')} aria-label={t('停下')} onClick={actions.stop}>
					<Square aria-hidden />
				</button>
				<button type="button" className="ai-send" data-motion-press="" title={steer ? t('插话：它会尽快看到，不打断它正在做的事（Enter）') : t('等它做完这一轮再发（Enter）')} aria-label={steer ? t('插话') : t('排队发送')} onClick={() => actions.submit()}>
					<span className="oc-action-disc">{steer ? <ArrowUp aria-hidden /> : <Clock aria-hidden />}</span>
				</button>
			</>
		);
	}
	return (
		<button type="button" className={cn('ai-send', running && 'is-stop')} data-motion-press="" title={running ? t('停下（Esc）') : t('发送（Enter；换行用 Shift+Enter）')} aria-label={running ? t('停下') : t('发送')} onClick={actions.sendOrStop}>
			<span className="oc-action-disc" data-idle={running || !typed ? '' : undefined}>
				{running ? <Square aria-hidden /> : <ArrowUp aria-hidden />}
			</span>
		</button>
	);
}
