import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { ChevronDown, CircleAlert, CircleStop, Clock, Download, Eye, File, FilePlus2, GitBranch, Info, KeyRound, MessageCircleQuestion, NotebookPen, Paperclip, PencilLine, RotateCcw, Scissors, ServerOff, ShieldAlert, Timer, Undo2, Users, Wallet, WifiOff, type IconType } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { splitQuiet } from '@blog/agents/quiet.mjs';
import type { AsideRecord, ConversationItem, TurnRecord } from '@blog/agent-protocol/conversation.ts';
import { fileSize } from '@blog/ui/file-size.mjs';
import { conversationAttachmentUrl } from '../../api/conversations';
import { canPreviewChatFile, openChatFilePreview } from '../../files/file-preview';
import { pictureUrl } from '../ai-markdown';
import { AgentLogo } from '../logos/AgentLogo';
import { mentionsIn } from './panel-state';
import { commandOf, tookOf } from './tool-words';
import { Act, Markdown, PageChip, useItems, type ToolItem } from './item-base';
import { Permission, Question } from './AskingItems';
import { Changes, ChangesFiles, ChangesHead } from './Changes';
import { Memory, Remembered } from './MemoryItems';
import { Plan, Subagents } from './ToolItems';
import { pasteLabel } from './paste-label.ts';
import { RetryNotice } from './RetryNotice';
import { modelName } from './model-vendors';
import { SHOWN, tallEnoughToFold } from './fold';
import { useArrivedReveal, usePacedText } from './paced-text';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible';
import { CopyAct } from './copy-button';
import { FoldedAnswer, FoldPicker, useAnswerFold } from './AnswerFold';
import { AnswerBody } from './AnswerView';
import { AnswerNoteDialog } from './AnswerNoteDialog';
import type { AnswerSource } from './answer-note';
import { AnswerDetails } from './TurnChrome';
import { fullTime, timeWords, useNow } from './message-time';
import { spentWords } from './TeamCard';
import { openSettings } from '../../shell/dialogs/ask';
import { settingsCardOf, troubleOf } from './troubles';
import { SlotItems, SlotOne, useOnMap, type UiAttrs } from '../../slots/Slot';
import type { SlotProps } from '@blog/kernel/slots.ts';
import { ModChange } from './ModChange';
import { Notified } from './NotifiedCard';

export { commandOf, tookOf };
export { ItemsContext, Markdown, PageChip, PanelContext, relativeTo, type ToolItem } from './item-base';
export { picturesOf } from './ToolItems';

/**
 * A long thing said folded (opencode's UserMessageFold): past 12 lines, its first 8 shown, faded into 展开; so a fold
 * always hides 5 lines or more. Laid out whole and clipped (copied, selected, read aloud whole).
 */
/** What is said folded to its first lines, only when that at least halves it (fold.ts). */
const FOLD = { show: SHOWN };
/** Those opened, by item: kept as their rows leave the page and come back (the list shows only those near the screen). */
const unfolded = new Set<string>();

/** The nearest element `node` scrolls in. */
function scrollerOf(node: HTMLElement): HTMLElement | null {
	for (let parent = node.parentElement; parent; parent = parent.parentElement) {
		const { overflowY } = getComputedStyle(parent);
		if (overflowY === 'auto' || overflowY === 'scroll') return parent;
	}
	return null;
}

function UserText({ id, text }: { id: string; text: string }) {
	const box = useRef<HTMLDivElement>(null);
	const toggle = useRef<HTMLButtonElement>(null);
	// Its hard line breaks at least: most long ones folded before they are first measured.
	const [lines, setLines] = useState(() => text.trimEnd().split('\n').length);
	const [height, setHeight] = useState(0);
	const [open, setOpen] = useState(() => unfolded.has(id));
	const long = tallEnoughToFold(lines);
	useLayoutEffect(() => {
		const bubble = box.current?.firstElementChild as HTMLElement | null;
		if (!bubble) return;
		// Laid out whole and clipped: its whole height the measure, at any width.
		const measure = () => {
			const style = getComputedStyle(bubble);
			const line = parseFloat(style.lineHeight) || 20;
			const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
			if (!bubble.isConnected || bubble.scrollHeight === 0) return;
			setLines(Math.round((bubble.scrollHeight - padding) / line));
			setHeight(Math.round(line * FOLD.show + padding));
		};
		// ResizeObserver supplies the initial measurement too. Reading scrollHeight here
		// forces layout while later ServerAnswer rows are still empty, clamping the
		// transcript's scroll position to the previous turn during a virtual row swap.
		const observer = new ResizeObserver(measure);
		observer.observe(bubble);
		return () => observer.disconnect();
	}, [text]);
	/** Opened, it grows down (its top stays); closed while its top is above the screen, the button kept under the pointer. */
	function flip(): void {
		const opening = !open;
		const scroller = toggle.current ? scrollerOf(toggle.current) : null;
		const above = Boolean(box.current && scroller && box.current.getBoundingClientRect().top < scroller.getBoundingClientRect().top);
		const before = toggle.current?.getBoundingClientRect().top;
		if (opening) unfolded.add(id);
		else unfolded.delete(id);
		setOpen(opening);
		if (opening || !above || before === undefined || !scroller) return;
		requestAnimationFrame(() => {
			const moved = before - (toggle.current?.getBoundingClientRect().top ?? before);
			if (moved > 1) scroller.scrollTop -= moved;
		});
	}
	const folded = long && !open && height > 0;
	return (
		<>
			<div ref={box} className="ai-fold" data-folded={folded ? '' : undefined} style={folded ? ({ '--ai-fold-height': `${height}px` } as React.CSSProperties) : undefined}>
				<Markdown className="ai-bubble" text={text} />
			</div>
			{long && (
				<button ref={toggle} type="button" className="ai-fold-toggle" aria-expanded={open} onClick={flip}>
					{open ? t('收起') : t('展开')}
					<ChevronDown aria-hidden />
				</button>
			)}
		</>
	);
}

/**
 * When something was said (message-time.ts): 刚刚, 12 分钟前, 10月3日 14:05; the whole date and time on hover. By what the
 * author said, a clock before it (OpenChamber's UserMessageBody: `typography-meta tabular-nums` and its time icon).
 */
function SaidAt({ at, clock = false, ...attrs }: { at: number; clock?: boolean; 'data-ui-id'?: string }) {
	const now = useNow();
	const whole = fullTime(at);
	return (
		<time className="ai-message-time" dateTime={new Date(at).toISOString()} title={whole} aria-label={whole} {...attrs}>
			{clock && <Clock className="ai-message-time-icon" aria-hidden />}
			{timeWords(at, now)}
		</time>
	);
}

const STOP_NAMES: Record<string, string> = { cancelled: t('已停止'), max_tokens: t('回答太长，停在这里了'), max_turn_requests: t('步数到了上限，停在这里了'), refusal: t('它拒绝了这个请求') };

// From OpenChamber: packages/ui/src/components/chat/ChatMessage.tsx, message/body/UserMessageBody.tsx (adapted)
/**
 * What the author said, as OpenChamber draws a prompt: a bubble at the right (ai-panel.css `.ai-bubble`), what went with
 * it above and under it (RetainNote's: quotes, pictures, files, pages, the words selected), its actions under it as the
 * pointer rests on it (when, 回到这里, 复制; ai-panel.css orders them as OpenChamber's: time, revert, copy).
 */
function User({ item, at }: { item: Extract<ConversationItem, { kind: 'user' }>; at?: number }) {
	const { actions, conversation } = useItems();
	const told = item.context;
	const pages = actions.articles();
	// By the article it was, else (said before that was kept, or renamed since) by its title.
	const find = (title: string, slug?: string | null) => (slug ? pages.find((page) => page.slug === slug) : undefined) ?? pages.find((page) => page.title === title);
	// The articles named with @ are links in what was said (said before that, they were named under it).
	const inText = new Set(mentionsIn(item.text, pages).map((page) => page.slug));
	// Named as they are now (an article renamed since: its new title), as it was said when gone.
	const article = told?.article ? find(told.article, told.articleSlug) : undefined;
	const named = [
		...(told?.article ? [{ label: `${article?.title ?? told.article}${told.selection && !told.selectionText ? ` · ${told.selection}` : ''}`, page: article }] : []),
		...(told?.mentions ?? [])
			.map((title, at) => {
				const page = find(title, told?.mentionSlugs?.[at]);
				return { label: page?.title ?? title, page };
			})
			.filter(({ page }) => !page || !inText.has(page.slug)),
		// What the widgets in the conversation told of themselves (note.tell), told with it.
		...(told?.widgets ?? []).map((title) => ({ label: t('交互模块：{title}', { title: title || t('交互模块') }), page: undefined })),
		// What other AIs said of its answers (让另一个 AI 看看), told with it.
		...(told?.opinions ?? []).map((by) => ({ label: t('带上了 {by} 的意见', { by }), page: undefined })),
	];
	return (
		<div className="ai-user" data-said={item.id} data-steer={item.steer || undefined} data-motion-reveal-group="">
			{(item.quotes ?? []).map((quote, at) => (
				<Markdown key={at} className="ai-quote ai-user-quote" text={quote} />
			))}
			{item.pictures?.length ? (
				<div className="ai-user-pictures">
					{item.pictures.map((path) => (
						<img key={path} className="ai-user-picture" src={pictureUrl(path)} alt="" />
					))}
				</div>
			) : null}
			{item.files?.length ? (
				<div className="ai-user-files">
					{item.files.map((path) => (
						// Clicked: the file looked at beside the conversation (FileView.tsx).
						<button key={path} type="button" className="ai-chip ai-paste-chip" title={path} data-file-path={path}>
							<Paperclip aria-hidden />
							<span className="ai-chip-label">{path.split(/[\\/]/u).pop()}</span>
						</button>
					))}
				</div>
			) : null}
			{/* As it was written: Markdown, its formulas drawn, the articles named links to them. */}
			{item.text.trim() && <UserText id={item.id} text={item.text} />}
			{/* What was pasted at length: folded, opened to be read. */}
			{(item.pastes ?? []).map((paste, at) => (
				<details key={at} className="ai-paste">
					<summary>{pasteLabel(paste)}</summary>
					<pre>{paste}</pre>
				</details>
			))}
			{/* Said from the phone (the 助手's channels: server/notify/assistant.mjs); typed here, nothing. Right under what was said, before the actions shown on hover. */}
			{item.via && <div className="ai-user-context ai-user-via" data-via={item.via}>{item.via === 'qq' ? t('来自手机 QQ') : item.via === 'telegram' ? t('来自 Telegram') : item.via === 'delegation-summary' ? t('多 AI 自动汇总') : t('来自 {via}', { via: item.via })}</div>}
			{item.steer && <div className="ai-user-context">{t('插话')}</div>}
			{named.length > 0 && (
				<div className="ai-user-context">
					{named.map(({ label, page }, at) => (
						<PageChip key={at} page={page} label={label} />
					))}
				</div>
			)}
			{told?.selectionText && (
				<div className="ai-user-selection">
					<span>{t('选中的内容')}</span>
					<div>{told.selectionText}{told.selectionTextCut ? '…' : ''}</div>
				</div>
			)}
			{/* Copied; or the conversation gone back to before it, it put back in the input to be changed and said again (a word said while it worked, only put back). */}
			<div className="ai-message-actions ai-user-actions" data-slot="ai.user.actions" data-motion-reveal="">
				<SlotItems
					name="ai.user.actions"
					props={{ conversation: conversation?.id ?? null, item: item.id, text: item.text }}
					builtins={[
						// When it was said, left of Copy (the row is at the right).
						...(at !== undefined ? [{ id: 'ai.user.time', order: 5, render: (attrs: UiAttrs) => <SaidAt {...attrs} at={at} clock /> }] : []),
						{ id: 'ai.user.copy', order: 10, render: (attrs) => <CopyAct {...attrs} copy={() => actions.copy(item.text, null)} /> },
						{ id: 'ai.user.edit', order: 20, render: (attrs) => (item.steer ? <Act {...attrs} icon={PencilLine} label={t('改一改再问')} onClick={() => actions.ask(item.text)} /> : <Act {...attrs} icon={PencilLine} label={t('回到这里，改一改再问')} onClick={() => actions.rewind(item.id)} />) },
					]}
				/>
			</div>
		</div>
	);
}

/** What the AI said, block by block as in an article; under it, all of it put in, or copied as Markdown. */
/**
 * A scheduled task's answer that found nothing worth telling (begun with [quiet]: @blog/agents/quiet.mjs): one gray
 * line, when it ended; opened, what it said (the marker left out).
 */
function QuietAnswer({ item, text }: { item: Extract<ConversationItem, { kind: 'message' }>; text: string }) {
	const [open, setOpen] = useState(false);
	const at = typeof item.quiet === 'number' ? new Date(item.quiet) : null;
	const time = at ? `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` : '';
	return (
		<Collapsible asChild open={open} onOpenChange={setOpen}>
			<div className="ai-answer ai-quiet" data-item={item.id}>
				<CollapsibleTrigger asChild>
					<button type="button" className="ai-quiet-line">
						{time ? t('查过了，没有新东西 · {time}', { time }) : t('查过了，没有新东西')}
					</button>
				</CollapsibleTrigger>
				{text.trim() && (
					<CollapsibleContent>
						<AnswerBody id={item.id} text={item.text} drawn={text} live={false} whole />
					</CollapsibleContent>
				)}
			</div>
		</Collapsible>
	);
}

export function Attachment({ item }: { item: Extract<ConversationItem, { kind: 'attachment' }> }) {
	const { conversation } = useItems();
	if (!conversation) return null;
	const url = conversationAttachmentUrl(conversation.id, item.id, item.name);
	const canPreview = canPreviewChatFile(item.name, item.size);
	const label = t('下载 {name}', { name: item.name });
	const info = (
		<>
			<File aria-hidden />
			<span className="ai-download-info">
				<span className="ai-download-name">{item.name}</span>
				<span className="ai-download-size">{fileSize(item.size)}</span>
			</span>
		</>
	);
	return (
		<div className="ai-download" data-attachment={item.id}>
			{canPreview ? (
				<button className="ai-download-main" type="button" title={t('打开 {name}', { name: item.name })} onClick={() => openChatFilePreview(item.name, url)}>{info}</button>
			) : <span className="ai-download-main">{info}</span>}
			<a className="ai-download-action" href={url} download={item.name} aria-label={label} title={label}><Download aria-hidden /></a>
		</div>
	);
}

/** How lately the conversation has changed for its latest answer, first drawn now, to have just come (ms). */
const JUST_NOW = 8000;
const justNow = (conversation: { state?: string; updated?: string } | null | undefined): boolean =>
	Boolean(conversation) && (conversation!.state === 'running' || Date.now() - Date.parse(conversation!.updated ?? '') < JUST_NOW);

/**
 * The conversation shown and what was in it as it was opened (noted by Transcript.tsx as it draws it): an answer of
 * those is of before, drawn whole at once, however lately the conversation changed. Let out from its start (a
 * conversation opened seconds after it ended), it grew for a second or more after the list was put at its end, the
 * list a frame or more behind it at each step: opened short of its end.
 */
let opened: { id: string; items: ReadonlySet<string> } | null = null;
export function noteOpened(id: string | undefined, items: readonly ConversationItem[]): void {
	// Its items come after it (none at first: panel-state's open).
	if (!id || !items.length || opened?.id === id) return;
	opened = { id, items: new Set(items.map((item) => item.id)) };
}
const ofBefore = (conversation: { id: string } | null | undefined, item: string): boolean => opened !== null && opened.id === conversation?.id && opened.items.has(item);

/**
 * What the AI said. `rail`: words it said between its steps, on its turn's timeline (activity/rows.tsx NoteRow): the
 * words only, its actions under its answer.
 */
function Message({ item, last, latest, asides, turn, previousHit, worked, begun, rail = false, changes, at }: { item: Extract<ConversationItem, { kind: 'message' }>; last: boolean; latest?: boolean; asides?: AsideRecord[]; turn?: TurnRecord; previousHit?: string; worked?: boolean; begun?: string; rail?: boolean; changes?: Extract<ConversationItem, { kind: 'changes' }>; at?: number }) {
	const { actions, conversation, delegations } = useItems();
	// What the 子 AI given work in this turn used besides (子 AI 另花 …), said with what it used.
	const team = begun ? delegations.filter((record) => record.parentItemId === begun) : [];
	const teamSpent = team.length ? spentWords(team) : '';
	const streaming = last && conversation?.state === 'running' && !item.speaker;
	// Many words come at once (a model that sends its answer in large pieces): shown a slice at a time, not in a jump.
	const paced = usePacedText(item.text, streaming, item.id);
	// The latest answer come whole just now (an AI that sends it only once written, DeepSeek): let out from its start,
	// as if streamed (paced-text.ts). Decided as it is first drawn: one opened again later, or there as its conversation
	// was opened, is shown at once.
	const [arrived] = useState(() => latest === true && justNow(conversation) && !ofBefore(conversation, item.id));
	const { shown, revealing } = useArrivedReveal(paced, arrived, item.id);
	// Read at the level picked (回答折叠, AnswerFold.tsx): its body here, its level in the row under it.
	const fold = useAnswerFold(item.id, item.text, streaming || revealing, rail);
	// The row kept shown while something of it is open (its level's panel, what it used, the files it changed).
	const [held, setHeld] = useState(0);
	const hold = (open: boolean) => setHeld((now) => Math.max(0, now + (open ? 1 : -1)));
	const [filesOpen, setFilesOpen] = useState(false);
	const [writing, setWriting] = useState<AnswerSource | null>(null);
	const quiet = splitQuiet(item.text);
	if (quiet.quiet) return <QuietAnswer item={item} text={quiet.text} />;
	const whole = item.text.trim();
	// Historical answers keep their original speaker even after a model or provider switch.
	const speaker = item.speaker ?? turn?.agent ?? (streaming ? conversation?.agent : null);
	// Its widgets known by it (data-item), what they told of themselves kept for them (AiPanel's useWidgets).
	// One row under it: its buttons, its level (关键句 ⌄), who answered and what it used, what the turn changed (✎ 改了 3
	// 个文件 ›, opening its files under the row). A slot (slots/Slot.tsx): its items by their ids, what plugins and 改装
	// put in (after the buttons), hid or replaced.
	const row = (
		<div className="ai-message-actions ai-answer-row" data-slot="ai.answer.actions">
			<SlotItems
				name="ai.answer.actions"
				props={{ conversation: conversation?.id ?? null, item: item.id, text: whole }}
				builtins={[
					// The whole turn's answer, its pieces between the steps too.
					{ id: 'ai.answer.copy', order: 10, render: (attrs) => <CopyAct {...attrs} copy={() => actions.copyTurn(item.id, null)} /> },
					// When it came, by Copy, as the pointer is on the answer.
					...(at !== undefined ? [{ id: 'ai.answer.time', order: 15, render: (attrs: UiAttrs) => <SaidAt {...attrs} at={at} /> }] : []),
					{ id: 'ai.answer.insert', order: 20, render: (attrs) => <Act {...attrs} icon={FilePlus2} label={t('插入到页面')} onClick={() => actions.insert(whole)} /> },
					...(!(last && conversation?.state === 'running')
						? [
								{ id: 'ai.answer.writeNote', order: 25, render: (attrs: UiAttrs) => conversation && <Act {...attrs} icon={NotebookPen} label={t('写入笔记')} onClick={() => setWriting({ conversation: conversation.id, item: item.id, title: conversation.title || t('AI 对话'), markdown: whole })} /> },
								{ id: 'ai.answer.fork', order: 30, render: (attrs: UiAttrs) => <Act {...attrs} icon={GitBranch} label={t('从这里另开对话')} onClick={() => actions.fork(item.id)} /> },
								{ id: 'ai.answer.opinion', order: 40, render: (attrs: UiAttrs) => <Act {...attrs} icon={Eye} label={t('让另一个 AI 看看')} onClick={() => actions.pick('opinion', item.id)} /> },
							]
						: []),
					// Its level, once it folds (after what plugins and 改装 put in: theirs are buttons).
					...(fold.folded ? [{ id: 'ai.answer.fold', order: 100_000, render: (attrs: UiAttrs) => <FoldPicker {...attrs} fold={fold} onOpenChange={hold} /> }] : []),
					// The answer that ends a turn: who answered, how long it took, what it used (TurnChrome.tsx).
					...(turn ? [{ id: 'ai.answer.details', order: 1_000_000, render: (attrs: UiAttrs) => <AnswerDetails {...attrs} turn={turn} previousHit={previousHit} worked={worked ?? false} extra={teamSpent ? t('子 AI 另花 {spent}', { spent: teamSpent }) : ''} onOpenChange={hold} /> }] : []),
					// What the turn changed, last of all (its files open under the row).
					...(changes ? [{ id: 'ai.answer.changes', order: 1_000_010, render: (attrs: UiAttrs) => <ChangesHead {...attrs} item={changes} /> }] : []),
				]}
			/>
		</div>
	);
	return (
		// Its row shown always under the latest answer only; under those before, as the pointer is on it (or focus in it),
		// or while something of it is open.
		<div className={`ai-answer${latest ? ' is-latest' : ''}${rail ? ' is-note' : ''}${held > 0 || filesOpen ? ' is-held' : ''}`} data-item={item.id}>
			{/* Named only where several speak (群聊): else who answers is under the input, and in the row's details. */}
			{speaker && item.speaker && (
				<div className="ai-answer-by ai-group-speaker" data-turn-agent={speaker.id === turn?.agent?.id || undefined}>
					<AgentLogo id={speaker.id} name={speaker.name} />
					<span>{speaker.name}</span>
				</div>
			)}
			{/* Read at the level picked (回答折叠, AnswerFold.tsx); a note on the timeline as it is. */}
			{rail ? <AnswerBody id={item.id} text={item.text} drawn={shown} live={streaming || revealing} whole /> : <FoldedAnswer fold={fold} text={item.text} shown={shown} live={streaming || revealing} />}
			{whole && !rail && (changes ? (
				<Collapsible asChild open={filesOpen} onOpenChange={setFilesOpen}>
					<div className="ai-changes is-row">
						{row}
						<CollapsibleContent className="ai-changes-body">
							<ChangesFiles item={changes} />
						</CollapsibleContent>
					</div>
				</Collapsible>
			) : row)}
			{writing && <AnswerNoteDialog answer={writing} actions={actions} close={() => setWriting(null)} />}
			{/* Other AIs' looks at it (让另一个 AI 看看): what they said, under it. */}
			{asides?.filter((aside) => aside.kind === 'opinion').map((aside) => <Opinion key={aside.id} aside={aside} />)}
			{/* 问问 asked of it before, kept: each opened again, what was asked and answered in it. */}
			{asides?.some((aside) => aside.kind !== 'opinion') ? (
				<div className="ai-asides">
					{asides.filter((aside) => aside.kind !== 'opinion').map((aside) => (
						<button
							key={aside.id}
							type="button"
							className="ai-aside-chip"
							title={aside.turns.map((turn) => turn.question).join('\n')}
							onClick={(event) => {
								const rect = event.currentTarget.getBoundingClientRect();
								actions.openAside({ item: aside.item, selected: aside.selected, rect: { top: rect.top, bottom: rect.bottom, left: rect.left }, kept: aside });
							}}
						>
							<MessageCircleQuestion aria-hidden />
							<span className="ai-aside-chip-words">{t('问问「{words}」', { words: aside.selected.replace(/\s+/gu, ' ').trim() })}</span>
							<span className="ai-aside-chip-count">{aside.turns.length}</span>
						</button>
					))}
				</div>
			) : null}
		</div>
	);
}

/** Who looked, as said: the AI, and the model as the picker names it. */
export function opinionBy(aside: AsideRecord): string {
	const by = aside.by;
	if (!by) return t('另一个 AI');
	const model = by.model || by.value ? modelName({ value: by.value, name: by.model || by.value }) : '';
	return [by.agent, model].filter(Boolean).join(' · ');
}

/**
 * Another AI's look at an answer (让另一个 AI 看看), under it: who looked, what it said first (the rest of what was asked
 * in its card counted), opened again in its card to ask more; whether the conversation's AI has been told it yet.
 */
function Opinion({ aside }: { aside: AsideRecord }) {
	const { actions } = useItems();
	const [open, setOpen] = useState(false);
	const first = aside.turns.find((turn) => turn.answer.trim());
	const told = (aside.told ?? 0) >= aside.turns.length;
	const reopen = (event: React.MouseEvent<HTMLElement>) => {
		const rect = event.currentTarget.getBoundingClientRect();
		actions.openAside({ item: aside.item, selected: '', rect: { top: rect.top, bottom: rect.bottom, left: rect.left }, kept: aside });
	};
	return (
		<div className={`ai-opinion${open ? ' is-open' : ''}`} data-opinion={aside.id}>
			<div className="ai-opinion-head">
				<Eye aria-hidden />
				<span className="ai-opinion-by">{t('{by} 看了看', { by: opinionBy(aside) })}</span>
				<span className="ai-opinion-told">{told ? t('已告诉主 AI') : t('你下一句话会带给主 AI')}</span>
			</div>
			{first ? <Markdown className="ai-opinion-text" text={first.answer} /> : <p className="ai-opinion-text">{aside.turns[0]?.failed ?? t('没看完')}</p>}
			<div className="ai-opinion-foot">
				<button type="button" onClick={() => setOpen(!open)}>
					{open ? t('收起') : t('展开')}
				</button>
				<button type="button" onClick={reopen}>
					{aside.turns.length > 1 ? t('接着问（问过 {count} 次）', { count: aside.turns.length }) : t('接着问')}
				</button>
			</div>
		</div>
	);
}

// From OpenChamber: packages/ui/src/components/chat/engine/native/rows/timelineNotice.ts (adapted)
/** Its context compacted: a notice line (scissors, quiet words); the summary it keeps of what was said before, opened from it. */
function Compaction({ item }: { item: Extract<ConversationItem, { kind: 'compaction' }> }) {
	const statuses: Partial<Record<string, string>> = { in_progress: t('正在压缩上下文…'), completed: t('上下文已压缩'), failed: t('压缩上下文失败：{error}', { error: item.error }), cancelled: t('压缩上下文停下了') };
	const said = statuses[item.status];
	// A line as OpenChamber's notice rows (engine/native/rows/timelineNotice.ts): scissors, its words in the rows' quiet colour.
	if (!item.summary.trim())
		return (
			<div className={`ai-compaction is-${item.status}`}>
				<Scissors className="ai-notice-glyph" aria-hidden />
				{said}
			</div>
		);
	return (
		<details className={`ai-compaction is-${item.status}`}>
			<summary>
				<Scissors className="ai-notice-glyph" aria-hidden />
				{said}
			</summary>
			<Markdown className="ai-tool-text ai-compaction-summary" text={item.summary} />
		</details>
	);
}

/**
 * The fix for what most often fails, a login or a key: where to set them, right there; at the card of the AI it is
 * about (`agent`, or the conversation's), pointed at.
 */
export function SettingsFix({ agent }: { agent?: string }) {
	const { actions, conversation } = useItems();
	const card = settingsCardOf(agent ?? conversation?.agent.id);
	return (
		<button type="button" className="ai-status-fix" onClick={() => actions.openModels(card)}>
			{t('设置 › AI')}
		</button>
	);
}

/** The service's own words, for whoever wants them, under what they mean (troubles.ts). */
export function RawError({ message }: { message: string }) {
	return (
		<details className="ai-failed-raw">
			<summary>{t('查看原始报错')}</summary>
			<p className="ai-error">{message}</p>
		</details>
	);
}

/**
 * What went wrong, by an icon (after Open Vetta's ErrorBlock, Apache-2.0: an icon of the kind of trouble, not a red
 * card): what passes (too many requests, the service down, the network) in amber; what the author has to put right
 * (money, a key, a model) in red; anything else a plain alert.
 */
const TROUBLE_ICONS: Record<string, IconType> = { 'no-balance': Wallet, 'no-key': KeyRound, 'bad-key': KeyRound, 'no-model': CircleAlert, rate: Timer, busy: ServerOff, network: WifiOff };
const PASSING_TROUBLES = new Set(['rate', 'busy', 'network']);
function TroubleIcon({ kind, icon }: { kind?: string; icon?: IconType }) {
	const Icon = icon ?? (kind ? TROUBLE_ICONS[kind] : undefined) ?? CircleAlert;
	return <Icon className="ai-failed-icon" data-tone={kind && PASSING_TROUBLES.has(kind) ? 'wait' : kind === 'limit' ? 'quiet' : 'bad'} aria-hidden />;
}

/** A notice of the turn's going wrong (試了 N 次…), said in the card of the error after it, not apart. */
const toldWith = (notice: ConversationItem | undefined): notice is Extract<ConversationItem, { kind: 'notice' }> => notice?.kind === 'notice' && !notice.passing && notice.severity === 'warning';

/** What the author said that can be gone back to before (回到这里…): not a word said while it worked. */
type Said = { id: string; text: string };

/** What was said, short enough for a button: its first line, its first 16 characters. */
function clipped(text: string): string {
	const line = text.trim().split('\n')[0] ?? '';
	const characters = [...line];
	return characters.length > 16 ? `${characters.slice(0, 16).join('')}…` : line;
}

/**
 * A refusal by the service for what is in the conversation: what the author said before it was first refused, refused
 * since at every try (what set it off, read or said in that turn, goes with each request). Back over the refusals in a
 * row, nothing answered between them; then what was said before the first.
 */
function refusedSince(at: number, items: ConversationItem[]): Said | undefined {
	let first = at;
	for (let index = at - 1; index >= 0; index -= 1) {
		const entry = items[index]!;
		if (entry.kind === 'error' && entry.refused) first = index;
		// Answered: taken then, so set off after.
		else if (entry.kind === 'message' && entry.text.trim()) break;
	}
	const said = items.slice(0, first).findLast((entry): entry is Extract<ConversationItem, { kind: 'user' }> => entry.kind === 'user' && !entry.steer);
	return said ? { id: said.id, text: said.text } : undefined;
}

/**
 * What an item needs of the others: whether it is the last; a leave asked, the tool call it is for; an error, the
 * notice before it it says in its card (`tried`); that notice, that it is said there (`inCard`); a refusal, what to go
 * back to before (`goBack`).
 */
export function itemProps(item: ConversationItem, items: ConversationItem[], asidesBy?: Map<string, AsideRecord[]>, ended?: Map<string, { turn: TurnRecord; worked: boolean; previousHit?: string; begun?: string }>, times?: Map<string, number>): { item: ConversationItem; last: boolean; latest?: boolean; tool?: ToolItem; tried?: string; inCard?: boolean; asides?: AsideRecord[]; goBack?: Said; turn?: TurnRecord; previousHit?: string; worked?: boolean; begun?: string; at?: number } {
	const asides = item.kind === 'message' ? asidesBy?.get(item.id) : undefined;
	const tool = item.kind === 'permission' ? items.find((entry): entry is ToolItem => entry.kind === 'tool' && entry.id === item.toolCallId) : undefined;
	const at = item.kind === 'error' || item.kind === 'notice' ? items.findIndex((entry) => entry.id === item.id) : -1;
	const before = item.kind === 'error' ? items[at - 1] : undefined;
	const inCard = item.kind === 'notice' && toldWith(item) && items[at + 1]?.kind === 'error';
	// What a turn changed (of the notes, of the memory), listed after it, is not what it ended with (its error's buttons,
	// 继续 after a stop, stay).
	// By id, not by the object: an item changed (a thought, an answer coming bit by bit) is a new object each time, and
	// drawn from a list a moment older it was not `===` the latest's end, `last` flipping off and on with each bit: the
	// thought's window (ThinkingWindow) taken away and drawn again, blinking, at each.
	const end = items.findLast((entry) => entry.kind !== 'changes' && entry.kind !== 'remembered' && entry.kind !== 'notified');
	const isEnd = end !== undefined && end.id === item.id;
	const goBack = item.kind === 'error' && item.refused && isEnd ? refusedSince(at, items) : undefined;
	// The latest answer: its actions shown always (the others', on hover).
	const latest = item.kind === 'message' && items.findLast((entry) => entry.kind === 'message')?.id === item.id;
	// The answer that ends a turn: its record (the same object while the turn is not changed: the row not drawn again).
	const turn = item.kind === 'message' ? ended?.get(item.id) : undefined;
	// When it was said (message-time.ts), by Copy as the pointer is on it.
	const said = times?.get(item.id);
	return { item, last: isEnd, ...(latest ? { latest } : {}), ...(said !== undefined ? { at: said } : {}), ...(turn ? { turn: turn.turn, worked: turn.worked, previousHit: turn.previousHit, ...(turn.begun ? { begun: turn.begun } : {}) } : {}), ...(asides ? { asides } : {}), ...(tool ? { tool } : {}), ...(toldWith(before) ? { tried: before.title } : {}), ...(inCard ? { inCard } : {}), ...(goBack ? { goBack } : {}) };
}

// From OpenChamber: packages/ui/src/components/chat/SessionErrorNotice.tsx (adapted)
/**
 * A turn gone wrong, on its error's colours as OpenChamber's notice (`data-tone`: what passes amber, a limit plain;
 * ai-panel.css): what went wrong (the service's words), and, while it is the last thing in the conversation, the
 * ways on: tried again where it broke (nothing said again), by another model, or the key and login looked at.
 */
function Failed({ item, tried, last, goBack }: { item: Extract<ConversationItem, { kind: 'error' }>; tried?: string; last: boolean; goBack?: Said }) {
	const { actions, conversation } = useItems();
	const needsCapabilityGrant = item.message.includes(t('没有有效授权'));
	// Refused for what is in the conversation: trying again sends it again, so gone back to before it (another
	// service may take it: 换个模型重试).
	if (item.refused) {
		return (
			<div className="ai-failed" data-tone="bad">
				<p className="ai-failed-title">
					<TroubleIcon icon={ShieldAlert} />
					{t('被服务的内容审核拦下了')}
				</p>
				<p className="ai-failed-why">{t('多半是这几轮读到或说到的内容引起的。它们还在对话里，每次都会一起发过去，所以重试、压缩都没用；回退到它们之前，就去掉了。')}</p>
				<p className="ai-error">{item.message}</p>
				{last && (
					<div className="ai-failed-actions">
						{goBack && (
							<button type="button" className="ai-failed-again" onClick={() => actions.rewind(goBack.id)}>
								<Undo2 aria-hidden />
								{t('回退到「{said}」之前', { said: clipped(goBack.text) })}
							</button>
						)}
						<button type="button" onClick={() => actions.pick('retry')}>
							{t('换个模型重试')}
						</button>
					</div>
				)}
			</div>
		);
	}
	// Stopped by its usage limit: said here, gray (nothing broke); what to do then said once, above the input
	// (Docks.tsx LimitCard), not twice.
	if (item.limit) {
		return (
			<div className="ai-failed is-limit" data-tone="quiet">
				<p className="ai-failed-title">
					<TroubleIcon kind="limit" icon={Timer} />
					{t('额度用完了')}
				</p>
				<p className="ai-failed-why">{item.message}</p>
			</div>
		);
	}
	// Said in words anyone follows, what to do about it under; the service's own words folded (troubles.ts).
	const trouble = troubleOf(item.message);
	return (
		<div className="ai-failed" data-trouble={trouble?.kind} data-tone={trouble && PASSING_TROUBLES.has(trouble.kind) ? 'wait' : 'bad'}>
			<p className="ai-failed-title">
				<TroubleIcon kind={trouble?.kind} />
				{trouble?.title ?? tried ?? t('这一轮没做完')}
			</p>
			{trouble ? (
				<>
					{tried && <p className="ai-failed-why">{tried}</p>}
					<p className="ai-failed-why">{trouble.hint}</p>
					<RawError message={item.message} />
				</>
			) : (
				<p className="ai-error">{item.message}</p>
			)}
			{last && !conversation?.contextOverflow && (
				<div className="ai-failed-actions">
					{/* Put right in the settings (a key, money): that first. */}
					{trouble?.settings && <SettingsFix />}
					<button type="button" className="ai-failed-again" onClick={actions.retry}>
						<RotateCcw aria-hidden />
						{t('重试')}
					</button>
					<button type="button" onClick={() => actions.pick('retry')}>
						{t('换个模型重试')}
					</button>
					{needsCapabilityGrant && <button type="button" onClick={() => openSettings('plugins', 'capabilities')}>{t('前往设置 › 插件 › 能力授权')}</button>}
					{!trouble?.settings && <SettingsFix />}
				</div>
			)}
		</div>
	);
}

/**
 * A card's own clicks and keys: whether the author has just pressed in it (an event the browser says the author made,
 * `isTrusted`, a moment ago), not a script.
 */
export type TrustedGate = { mark(event: { nativeEvent: Event }): void; pressed(): boolean };
export function trustedGate(): TrustedGate {
	let at = -Infinity;
	return {
		mark: (event) => {
			if (event.nativeEvent.isTrusted) at = performance.now();
		},
		pressed: () => performance.now() - at < 1500,
	};
}

/**
 * What a question's card gives a plugin drawing it (`ai.card.question`): what is asked, its form, how to answer. The
 * answer counts only just after the author pressed in the card it drew (`gate`): a 改装 cannot answer by itself.
 */
export function questionProps(item: Extract<ConversationItem, { kind: 'question' }>, conversation: string | null, actions: { answerQuestion(item: string, response: { action: 'accept'; content: Record<string, unknown> } | { action: 'decline' | 'cancel' }): Promise<boolean> }, gate: TrustedGate): SlotProps {
	const pressed = () => {
		if (!gate.pressed()) throw new Error(t('只有作者点了这张卡片，才能替作者回答'));
	};
	return {
		conversation,
		item: item.id,
		message: item.message,
		schema: item.schema,
		answered: Boolean(item.answer),
		reply: (content: Record<string, unknown>) => (pressed(), actions.answerQuestion(item.id, { action: 'accept', content })),
		decline: () => (pressed(), actions.answerQuestion(item.id, { action: 'decline' })),
	};
}

/**
 * What asks the author's leave: never a plugin's to replace or hide (`ai.card.permission` is locked: a 改装 is an AI's,
 * which would give itself the leave), only restyled; on the UI map as such.
 */
export function LockedCard({ id, children }: { id: string; children: ReactNode }) {
	useOnMap('ai.card', [id], 'locked');
	return (
		<div data-ui-id={id} data-locked="" className="retainnote-slot-contents">
			{children}
		</div>
	);
}

/**
 * A card of the conversation in a slot of one (`ai.card`, slots/Slot.tsx): drawn as it is, unless a plugin or 改装 hid it
 * or draws it its own way (`ai.card.permission`…), behind a boundary of its own (failing: this card again).
 */
export function CardSlot({ id, props, children, gate }: { id: string; props: SlotProps; children: ReactNode; gate?: TrustedGate }) {
	return (
		<SlotOne
			slot="ai.card"
			id={id}
			props={props}
			render={(attrs) => (
				<div {...attrs} className="retainnote-slot-contents">
					{children}
				</div>
			)}
			wrap={(drawn) => (
				<div className="ai-mod-card" data-slot="ai.card" data-card={id} onClickCapture={gate?.mark} onKeyDownCapture={gate?.mark}>
					{drawn}
				</div>
			)}
		/>
	);
}

/** A question's card in its slot (`ai.card.question`), answered by a plugin's drawing only as the author presses in it. */
export function QuestionCard({ item, docked = false, place }: { item: Extract<ConversationItem, { kind: 'question' }>; docked?: boolean; place?: string }) {
	const { actions, conversation } = useItems();
	const gate = useRef(trustedGate()).current;
	return (
		<CardSlot id="ai.card.question" gate={gate} props={questionProps(item, conversation?.id ?? null, actions, gate)}>
			<Question item={item} docked={docked} place={place} />
		</CardSlot>
	);
}

/** An item of the conversation as the panel shows it (a turn's work is shown by its reply's timeline, activity/). */
export const Item = memo(function Item({ item, last, latest, tool, tried, inCard, asides, goBack, turn, previousHit, worked, begun, rail, changes, at }: { item: ConversationItem; last: boolean; latest?: boolean; tool?: ToolItem; tried?: string; inCard?: boolean; asides?: AsideRecord[]; goBack?: Said; turn?: TurnRecord; previousHit?: string; worked?: boolean; begun?: string; rail?: boolean; changes?: Extract<ConversationItem, { kind: 'changes' }>; at?: number }) {
	const { actions, conversation } = useItems();
	switch (item.kind) {
		case 'user':
			return <User item={item} at={at} />;
		case 'message':
			return <Message item={item} last={last} latest={latest ?? false} asides={asides} turn={turn} previousHit={previousHit} worked={worked} begun={begun} rail={rail ?? false} changes={changes} at={at} />;
		case 'attachment':
			return <Attachment item={item} />;
		// Thoughts and tool calls are rows of their turn's timeline (activity/ActivityTimeline.tsx).
		case 'thought':
			return null;
		case 'tool':
			return item.subagents ? <Subagents item={item} /> : null;
		case 'plan':
			return <Plan item={item} />;
		case 'permission':
			return (
				<LockedCard id="ai.card.permission">
					<Permission item={item} tool={tool} />
				</LockedCard>
			);
		case 'question':
			return <QuestionCard item={item} />;
		case 'notice':
			// A passing one (a retry): only while nothing has been said since; what went wrong (the service's words) on hover.
			if ((item.passing && !last) || inCard) return null;
			// pi trying the model again, told how long it waits: counted down (RetryNotice.tsx).
			if (item.passing && item.retry)
				return (
					<CardSlot id="ai.card.retry" props={{ conversation: conversation?.id ?? null, item: item.id, why: item.description, retry: item.retry }}>
						<RetryNotice retry={item.retry} why={item.description} />
					</CardSlot>
				);
			return (
				<CardSlot id="ai.card.notice" props={{ conversation: conversation?.id ?? null, item: item.id, title: item.title, description: item.description, severity: item.severity }}>
				<div className={`ai-notice is-${item.severity}${item.delegations ? ' is-team' : ''}`} title={item.passing ? item.description : undefined}>
					{item.delegations ? <Users className="ai-notice-icon" aria-hidden /> : <Info className="ai-notice-icon" aria-hidden />}
					<strong>{item.title}</strong>
					{/* The 子 AI it says are done: to their card, at the end of the turn they were given in. */}
					{item.delegations?.turn && (
						<button type="button" className="ai-digest-link ai-notice-team" onClick={() => actions.showTeam(item.delegations!.turn)}>
							{t('看结果')}
						</button>
					)}
					<span>{item.description && !item.passing ? ` ${item.description}` : ''}</span>
					{/* Nothing said: asked to say it, while it is the last thing in the conversation. */}
					{item.resume && last && (
						<>
							{' '}
							<button type="button" className="ai-status-fix" onClick={actions.resume}>
								{t('接着说')}
							</button>
						</>
					)}
				</div>
				</CardSlot>
			);
		case 'stop':
			return (
				<div className="ai-stop">
					<CircleStop className="ai-stop-icon" aria-hidden />
					{STOP_NAMES[item.reason] ?? t('停了（{reason}）', { reason: item.reason })}
					{/* Stopped by the author, the last thing in the conversation: gone on with where it was. */}
					{last && item.reason === 'cancelled' && (
						<>
							{' · '}
							<button type="button" className="ai-status-fix" onClick={actions.retry}>
								{t('继续')}
							</button>
						</>
					)}
				</div>
			);
		case 'error':
			return (
				<CardSlot id="ai.card.error" props={{ conversation: conversation?.id ?? null, item: item.id, message: item.message, kind: item.refused ? 'refused' : item.limit ? 'limit' : (troubleOf(item.message)?.kind ?? 'error'), last, retry: () => actions.retry() }}>
					<Failed item={item} last={last} {...(tried ? { tried } : {})} {...(goBack ? { goBack } : {})} />
				</CardSlot>
			);
		case 'compaction':
			return <Compaction item={item} />;
		case 'changes':
			return <Changes item={item} />;
		case 'memory':
			return <Memory item={item} />;
		case 'remembered':
			return <Remembered item={item} />;
		case 'notified':
			return <Notified item={item} />;
		case 'mod-change':
			return <ModChange item={item} />;
	}
});
