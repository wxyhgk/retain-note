import { createContext, memo, useContext, useEffect, useRef, useState } from 'react';

import { BellRing, Copy, FilePlus2, GitBranch, MessageCircleQuestion, Paperclip, PencilLine, RotateCcw, Undo2, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { splitQuiet } from '@blog/agents/quiet.mjs';
import type { AsideRecord, ChangedFile, Conversation, ConversationItem, Subagent } from '@blog/agent-protocol/conversation.ts';
import { STUDIO_MARKDOWN_DRAG_TYPE } from '../../files/article-files';
import { noticeKindName } from '../../common/inbox';
import { isPicture, pictureUrl, renderAiBlocks, renderAiMarkdown } from '../ai-markdown';
import { answerWords } from './asked-list';
import { PageIcon } from './PagePeek';
import { mentionsIn, type PageInfo, type PanelActions } from './panel-state';
import { commandOf, exitedOnly, exitOf, exitWords, tookOf } from './tool-words';

export { commandOf, tookOf };

export type ToolItem = Extract<ConversationItem, { kind: 'tool' }>;

/** The conversation (its folder, whether it works), all its items, what the panel does. */
export const ItemsContext = createContext<{ conversation: Conversation | null; items: ConversationItem[]; actions: PanelActions } | null>(null);
/**
 * What each item is drawn with: the conversation and what the panel does, not its items, which change at every word
 * streamed in (each item drawn again then, a long conversation crawled); what an item needs of them is given it (itemProps).
 */
export const PanelContext = createContext<{ conversation: Conversation | null; actions: PanelActions } | null>(null);
const useItems = () => useContext(PanelContext)!;

const PERMISSION_NAMES: Record<string, string> = { allow_once: t('允许'), allow_always: t('总是允许'), reject_once: t('拒绝'), reject_always: t('总是拒绝') };
const PERMISSION_CHOSEN: Record<string, string> = { allow_once: t('已允许'), allow_always: t('已总是允许'), reject_once: t('已拒绝'), reject_always: t('已总是拒绝') };
const TOOL_ICONS: Record<string, string> = { execute: '›_', read: '◫', edit: '✎', delete: '⌫', move: '⇄', search: '⌕', fetch: '⇣', think: '…', switch_mode: '⇆', other: '•' };
const STOP_NAMES: Record<string, string> = { cancelled: t('已停止'), max_tokens: t('回答太长，停在这里了'), max_turn_requests: t('步数到了上限，停在这里了'), refusal: t('它拒绝了这个请求') };

/** The pictures a tool call read (a plot the agent drew, looked at): their paths. */
export function picturesOf(item: ToolItem): string[] {
	if (item.toolKind !== 'read') return [];
	const input = item.rawInput as { path?: unknown; file_path?: unknown } | null;
	const paths = [...item.locations.map((location) => location.path), input?.path, input?.file_path].filter((path): path is string => typeof path === 'string' && isPicture(path));
	return [...new Set(paths)];
}

/** A path as within the conversation's folder. */
export function relativeTo(conversation: Conversation | null, path: string): string {
	const base = conversation?.cwd ? `${conversation.cwd.replace(/\/$/u, '')}/` : '';
	return base && path.startsWith(base) ? path.slice(base.length) : path;
}

/** A quiet action under something said: its icon, named for those who cannot see it. */
function Act({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick(): void }) {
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

function User({ item }: { item: Extract<ConversationItem, { kind: 'user' }> }) {
	const { actions } = useItems();
	const told = item.context;
	const pages = actions.articles();
	// By the article it was, else (said before that was kept, or renamed since) by its title.
	const find = (title: string, slug?: string | null) => (slug ? pages.find((page) => page.slug === slug) : undefined) ?? pages.find((page) => page.title === title);
	// The articles named with @ are links in what was said (said before that, they were named under it).
	const inText = new Set(mentionsIn(item.text, pages).map((page) => page.slug));
	// Named as they are now (an article renamed since: its new title), as it was said when gone.
	const article = told?.article ? find(told.article, told.articleSlug) : undefined;
	const named = [
		...(told?.article ? [{ label: `${article?.title ?? told.article}${told.selection ? ` · ${told.selection}` : ''}`, page: article }] : []),
		...(told?.mentions ?? [])
			.map((title, at) => {
				const page = find(title, told?.mentionSlugs?.[at]);
				return { label: page?.title ?? title, page };
			})
			.filter(({ page }) => !page || !inText.has(page.slug)),
		// What the widgets in the conversation told of themselves (note.tell), told with it.
		...(told?.widgets ?? []).map((title) => ({ label: t('交互模块：{title}', { title: title || t('交互模块') }), page: undefined })),
	];
	return (
		<div className="ai-user" data-said={item.id}>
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
						<span key={path} className="ai-chip ai-paste-chip" title={path}>
							<Paperclip aria-hidden />
							<span className="ai-chip-label">{path.split(/[\\/]/u).pop()}</span>
						</span>
					))}
				</div>
			) : null}
			{/* As it was written: Markdown, its formulas drawn, the articles named links to them. */}
			{item.text.trim() && <Markdown className="ai-bubble" text={item.text} />}
			{/* What was pasted at length: folded, opened to be read. */}
			{(item.pastes ?? []).map((paste, at) => (
				<details key={at} className="ai-paste">
					<summary>{t('已粘贴 {count} 行', { count: paste.replace(/\n+$/u, '').split('\n').length })}</summary>
					<pre>{paste}</pre>
				</details>
			))}
			{/* Copied; or the conversation gone back to before it, it put back in the input to be changed and said again (a word said while it worked, only put back). */}
			<div className="ai-message-actions ai-user-actions">
				<Act icon={Copy} label={t('复制')} onClick={() => actions.copy(item.text)} />
				{item.steer ? <Act icon={PencilLine} label={t('改一改再问')} onClick={() => actions.ask(item.text)} /> : <Act icon={PencilLine} label={t('回到这里，改一改再问')} onClick={() => actions.rewind(item.id)} />}
			</div>
			{item.steer && <div className="ai-user-context">{t('插话')}</div>}
			{named.length > 0 && (
				<div className="ai-user-context">
					{named.map(({ label, page }, at) => (
						<PageChip key={at} page={page} label={label} />
					))}
				</div>
			)}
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
		<div className="ai-answer ai-quiet" data-item={item.id}>
			<button type="button" className="ai-quiet-line" aria-expanded={open} onClick={() => setOpen(!open)}>
				{time ? t('查过了，没有新东西 · {time}', { time }) : t('查过了，没有新东西')}
			</button>
			{open && text.trim() && <Markdown className="ai-message" text={text} blocks />}
		</div>
	);
}

function Message({ item, last, asides }: { item: Extract<ConversationItem, { kind: 'message' }>; last: boolean; asides?: AsideRecord[] }) {
	const { actions, conversation } = useItems();
	const quiet = splitQuiet(item.text);
	if (quiet.quiet) return <QuietAnswer item={item} text={quiet.text} />;
	const whole = item.text.trim();
	// Its widgets known by it (data-item), what they told of themselves kept for them (AiPanel's useWidgets).
	return (
		<div className="ai-answer" data-item={item.id}>
			<Markdown className="ai-message" text={item.text} blocks streaming={last && conversation?.state === 'running'} />
			{whole && (
				<div className="ai-message-actions">
					<Act icon={FilePlus2} label={t('插入到页面')} onClick={() => actions.insert(whole)} />
					{/* The whole turn's answer, its pieces between the steps too. */}
					<Act icon={Copy} label={t('复制')} onClick={() => actions.copyTurn(item.id)} />
					{!(last && conversation?.state === 'running') && <Act icon={GitBranch} label={t('从这里另开对话')} onClick={() => actions.fork(item.id)} />}
				</div>
			)}
			{/* 问问 asked of it before, kept: each opened again, what was asked and answered in it. */}
			{asides?.length ? (
				<div className="ai-asides">
					{asides.map((aside) => (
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

const CHANGE_MARKS: Record<string, string> = { added: t('新'), changed: t('改'), deleted: t('删') };

/**
 * What a turn changed, at its end: one quiet line (改了 3 个文件 +12 −3); opened, each file, its change looked at,
 * put back as it was before the turn (撤销), or all of them. A picture or a large file changed is not kept as it was:
 * it cannot be put back (one made can: taken away).
 */
function Changes({ item }: { item: Extract<ConversationItem, { kind: 'changes' }> }) {
	const { actions, conversation } = useItems();
	const [open, setOpen] = useState(false);
	const [looked, setLooked] = useState<string | null>(null);
	const [texts, setTexts] = useState<{ path: string; before: string | null; after: string | null } | null>(null);
	const undone = new Set(item.undone ?? []);
	const undoable = (file: ChangedFile) => !undone.has(file.path) && (file.copied || file.status === 'added');
	const left = item.files.filter(undoable);
	const added = item.files.reduce((sum, file) => sum + (file.added ?? 0), 0);
	const removed = item.files.reduce((sum, file) => sum + (file.removed ?? 0), 0);
	const working = conversation?.state === 'running';
	const look = (path: string) => {
		if (looked === path) return setLooked(null);
		setLooked(path);
		setTexts(null);
		actions.changeOf(item.id, path).then(setTexts, () => setTexts({ path, before: null, after: null }));
	};
	return (
		<div className="ai-changes">
			<button type="button" className="ai-changes-head" aria-expanded={open} onClick={() => setOpen(!open)}>
				<span aria-hidden>✎</span>
				<span>{t('改了 {count} 个文件', { count: item.files.length })}</span>
				{added > 0 && <span className="is-added">{`+${added}`}</span>}
				{removed > 0 && <span className="is-removed">{`−${removed}`}</span>}
				{undone.size > 0 && <span>{t('· 撤销了 {count} 个', { count: undone.size })}</span>}
				<span className="ai-changes-chevron" aria-hidden>
					›
				</span>
			</button>
			{open && (
				<div className="ai-changes-body">
					<ul>
						{item.files.map((file) => (
							<li key={file.path} className={`ai-change is-${file.status}${undone.has(file.path) ? ' is-undone' : ''}`}>
								<div className="ai-change-row">
									<span className="ai-change-mark" title={file.status === 'added' ? t('新建') : file.status === 'deleted' ? t('删除') : t('修改')}>
										{CHANGE_MARKS[file.status]}
									</span>
									<button type="button" className="ai-change-path" title={t('看改动')} aria-expanded={looked === file.path} onClick={() => look(file.path)}>
										{file.path}
									</button>
									<span className="ai-change-lines">{file.added !== undefined ? `+${file.added} −${file.removed ?? 0}` : ''}</span>
									{undone.has(file.path) ? (
										<span className="ai-change-undone">{t('已撤销')}</span>
									) : (
										<button
											type="button"
											className="ai-change-undo"
											disabled={working || !undoable(file)}
											title={undoable(file) ? t('放回这一轮之前的样子') : t('图片、视频、大文件没有留底，放不回去')}
											onClick={() => actions.undoChanges(item.id, [file.path])}
										>
											{t('撤销')}
										</button>
									)}
								</div>
								{looked === file.path &&
									(texts ? (
										texts.before === null && texts.after === null ? (
											<p className="ai-change-note">{t('不是文本文件，看不了改动')}</p>
										) : (
											// A file's last line break is not a line of its own.
											<Diff path={file.path} before={(texts.before ?? '').replace(/\n$/u, '')} after={(texts.after ?? '').replace(/\n$/u, '')} />
										)
									) : (
										<p className="ai-change-note">…</p>
									))}
							</li>
						))}
					</ul>
					{left.length > 1 && (
						<button type="button" className="ai-changes-undo-all" disabled={working} onClick={() => actions.undoChanges(item.id, null)}>
							{t('全部撤销')}
						</button>
					)}
				</div>
			)}
		</div>
	);
}

function Thought({ item, last }: { item: Extract<ConversationItem, { kind: 'thought' }>; last: boolean }) {
	const { conversation } = useItems();
	const thinking = last && conversation?.state === 'running';
	// In the dialog of its stretch: open, as it is opened to be read.
	return (
		<details className={`ai-thought${thinking ? ' is-going' : ''}`} open>
			<summary>{thinking ? t('思考中…') : t('思考过程')}</summary>
			<div className="ai-thought-text">{item.text}</div>
		</details>
	);
}

/** A change to a file: its lines taken away and put in, those kept in common at either end left out. */
function Diff({ path, before, after }: { path: string; before: string; after: string }) {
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

function Tool({ item }: { item: ToolItem }) {
	const { conversation } = useItems();
	const [open, setOpen] = useState(false);
	const command = commandOf(item);
	const paths = item.locations.map((location) => relativeTo(conversation, location.path) + (location.line ? `:${location.line}` : ''));
	const texts = item.content.flatMap((content) => (content.type === 'content' && content.content.type === 'text' && content.content.text && content.content.text !== command ? [content.content.text] : []));
	const diffs = item.content.flatMap((content) => (content.type === 'diff' ? [content] : []));
	const pictures = picturesOf(item);
	const output = item.output ? (item.output.length > 20_000 ? `…${item.output.slice(-20_000)}` : item.output) : '';
	const code = exitOf(item);
	const failedExit = code !== null && code !== 0;
	// Ran, and exited other than 0: said as that, in gray, not as a call that failed (its output is there to read).
	const exited = exitedOnly(item);
	const hasDetail = (paths.length > 0 && item.toolKind !== 'edit') || texts.length > 0 || diffs.length > 0 || pictures.length > 0 || Boolean(output) || failedExit;
	const label = command ?? item.title ?? '';
	return (
		<div className={`ai-tool${open ? ' is-open' : ''}${hasDetail ? ' has-detail' : ''}${exited ? ' is-exited' : ''}`} data-status={item.status} data-kind={item.toolKind}>
			<button type="button" className="ai-tool-row" aria-expanded={open} onClick={() => setOpen(!open)}>
				<span className="ai-tool-icon">{TOOL_ICONS[item.toolKind] ?? TOOL_ICONS.other}</span>
				<span className={`ai-tool-title${command ? ' is-command' : ''}`} title={label}>
					{label}
				</span>
				{tookOf(item) !== null && <span className="ai-tool-took">{lasted(tookOf(item)!)}</span>}
				<span className="ai-tool-state" aria-label={exited ? exitWords(item, code!) : { pending: t('等待'), in_progress: t('进行中'), completed: t('完成'), failed: t('失败'), interrupted: t('已中断') }[item.status]}>
					{exited ? exitWords(item, code!) : item.status === 'completed' ? '✓' : item.status === 'failed' ? '✗' : item.status === 'pending' ? t('等待') : item.status === 'interrupted' ? t('已中断') : ''}
				</span>
			</button>
			<div className="ai-tool-detail">
				{paths.length > 0 && item.toolKind !== 'edit' && <p className="ai-tool-paths">{paths.join('  ')}</p>}
				{diffs.map((diff, at) => (
					<Diff key={at} path={diff.path} before={diff.oldText ?? ''} after={diff.newText} />
				))}
				{texts.map((text, at) => (
					<Markdown key={at} className="ai-tool-text" text={text} />
				))}
				{/* A picture it looked at (read): shown, as the agent saw it. */}
				{pictures.map((path) => (
					<img key={path} className="ai-tool-picture" src={pictureUrl(path)} alt={relativeTo(conversation, path)} />
				))}
				{output && <pre className="ai-tool-output">{output}</pre>}
				{failedExit && !exited && <p className="ai-tool-exit">{t('退出码 {code}', { code })}</p>}
			</div>
		</div>
	);
}

/** The time now, again every second while `going` (a subagent's time counting up). */
function useNow(going: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!going) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [going]);
	return now;
}

/** How long, as a person says it: 42 秒, 3 分 05 秒. */
function lasted(ms: number): string {
	const seconds = Math.max(0, Math.round(ms / 1000));
	return seconds < 60 ? t('{seconds} 秒', { seconds }) : t('{minutes} 分 {seconds} 秒', { minutes: Math.floor(seconds / 60), seconds: String(seconds % 60).padStart(2, '0') });
}

/** Tokens, as few figures as tell them: 820, 8.1k, 1.2M. */
function tokensOf(count: number): string {
	if (count < 1000) return String(count);
	if (count < 1_000_000) return `${(count / 1000).toFixed(count < 10_000 ? 1 : 0)}k`;
	return `${(count / 1_000_000).toFixed(1)}M`;
}

const SUBAGENT_MARKS: Record<Subagent['status'], string> = { waiting: '○', running: '', completed: '✓', failed: '✗', interrupted: '–' };

/**
 * The subagents a tool call runs (pi's subagent extension), as Claude Code, opencode and Cline show theirs: a row each,
 * its name and task, what it is doing now, how many tools it called, how many tokens, how long; opened, its steps and
 * what it said. Shown in the conversation, not folded in with the steps: what it does takes long, and is what is waited for.
 */
function Subagents({ item }: { item: ToolItem }) {
	const agents = item.subagents ?? [];
	const now = useNow(agents.some((agent) => agent.status === 'running' || agent.status === 'waiting'));
	const done = agents.filter((agent) => agent.status === 'completed').length;
	const failed = agents.filter((agent) => agent.status === 'failed').length;
	const cut = agents.filter((agent) => agent.status === 'interrupted').length;
	const counts = [agents.length > 1 ? t('{done}/{total} 完成', { done, total: agents.length }) : '', failed ? t('{count} 个失败', { count: failed }) : '', cut ? t('{count} 个中断', { count: cut }) : ''].filter(Boolean).join(' · ');
	return (
		<div className="ai-subagents" data-status={item.status}>
			<p className="ai-subagents-title">
				<span>{item.title || t('子代理')}</span>
				{counts && <span className="ai-subagents-count">{counts}</span>}
			</p>
			{agents.map((agent) => (
				<SubagentRow key={agent.id} agent={agent} now={now} />
			))}
		</div>
	);
}

function SubagentRow({ agent, now }: { agent: Subagent; now: number }) {
	const [open, setOpen] = useState(false);
	const counts = [agent.toolUses ? t('{count} 次工具', { count: agent.toolUses }) : '', agent.tokens ? t('{count} tokens', { count: tokensOf(agent.tokens) }) : '', agent.cost ? `$${agent.cost.toFixed(agent.cost < 0.1 ? 3 : 2)}` : ''].filter(Boolean).join(' · ');
	const going = agent.status === 'running' || agent.status === 'waiting';
	// Under its name: what it is doing now, or what went wrong; how much, beside it.
	const under = going ? (agent.status === 'waiting' ? t('准备中…') : agent.doing || t('思考中…')) : agent.status === 'failed' && !open ? agent.error.split('\n').at(-1) ?? '' : '';
	return (
		<div className={`ai-subagent${open ? ' is-open' : ''}`} data-status={agent.status}>
			<button type="button" className="ai-subagent-row" aria-expanded={open} onClick={() => setOpen(!open)}>
				<span className="ai-subagent-line">
					<span className="ai-subagent-mark" aria-label={{ waiting: t('准备中'), running: t('进行中'), completed: t('完成'), failed: t('失败'), interrupted: t('已中断') }[agent.status]}>
						{SUBAGENT_MARKS[agent.status]}
					</span>
					<span className="ai-subagent-name">{agent.step ? `${agent.step}. ${agent.name}` : agent.name}</span>
					<span className="ai-subagent-task" title={agent.task}>
						{agent.task}
					</span>
					<span className="ai-subagent-time">{lasted((agent.endedAt ?? now) - agent.startedAt)}</span>
				</span>
				{(under || counts) && (
					<span className="ai-subagent-sub">
						<span className={going ? 'ai-subagent-doing' : 'ai-subagent-error'}>{under}</span>
						<span className="ai-subagent-facts">{counts}</span>
					</span>
				)}
			</button>
			{open && (
				<div className="ai-subagent-detail">
					<p className="ai-subagent-given">{agent.task}</p>
					{agent.model && <p className="ai-subagent-model">{agent.model}</p>}
					{agent.toolUses > agent.steps.length && <p className="ai-subagent-more">{t('前面还有 {count} 步', { count: agent.toolUses - agent.steps.length })}</p>}
					{agent.steps.length > 0 && (
						<ol className="ai-subagent-steps">
							{agent.steps.map((step, at) => (
								<li key={at} className={step.failed ? 'is-failed' : undefined}>
									<span className="ai-tool-icon">{TOOL_ICONS[step.kind] ?? TOOL_ICONS.other}</span>
									<span className="ai-subagent-step">{step.title}</span>
								</li>
							))}
						</ol>
					)}
					{agent.output && <Markdown className="ai-subagent-output" text={agent.output} />}
					{agent.error && <pre className="ai-subagent-error">{agent.error}</pre>}
				</div>
			)}
		</div>
	);
}

function Plan({ item }: { item: Extract<ConversationItem, { kind: 'plan' }> }) {
	return (
		<div className="ai-plan">
			<p className="ai-plan-title">{t('计划')}</p>
			<ul>
				{item.entries.map((entry, at) => (
					<li key={at} className={`is-${entry.status}`}>
						<span className="ai-plan-mark">{entry.status === 'completed' ? '✓' : entry.status === 'in_progress' ? '◐' : '○'}</span>
						<span>{entry.content}</span>
					</li>
				))}
			</ul>
		</div>
	);
}

function Permission({ item, tool }: { item: Extract<ConversationItem, { kind: 'permission' }>; tool: ToolItem | undefined }) {
	const { actions } = useItems();
	const [answered, setAnswered] = useState(false);
	const what = (tool && commandOf(tool)) || item.title || t('这一步');
	const chosen = item.chosen ? item.options.find((entry) => entry.optionId === item.chosen) : undefined;
	// What it asks leave for, there to be read before it is allowed: the change to a file, the plan, what it says of it.
	const diffs = tool?.content.flatMap((content) => (content.type === 'diff' ? [content] : [])) ?? [];
	const plan = (tool?.rawInput as { plan?: unknown } | null)?.plan;
	const texts = tool?.content.flatMap((content) => (content.type === 'content' && content.content.type === 'text' && content.content.text && content.content.text !== what ? [content.content.text] : [])) ?? [];
	return (
		<div className={`ai-permission${item.chosen ? ' is-answered' : ''}`}>
			<p className="ai-permission-ask">{t('要允许它这么做吗？')}</p>
			<code className="ai-permission-what">{what}</code>
			{!item.chosen && (diffs.length > 0 || typeof plan === 'string' || texts.length > 0) && (
				<div className="ai-permission-detail">
					{diffs.map((diff, at) => (
						<Diff key={at} path={diff.path} before={diff.oldText ?? ''} after={diff.newText} />
					))}
					{typeof plan === 'string' ? <Markdown className="ai-tool-text" text={plan} /> : texts.map((text, at) => <Markdown key={at} className="ai-tool-text" text={text} />)}
				</div>
			)}
			{item.chosen ? (
				<p className="ai-permission-answer">{chosen ? (PERMISSION_CHOSEN[chosen.kind] ?? t('已{choice}', { choice: chosen.name })) : t('没有回答（已停止）')}</p>
			) : (
				<div className="ai-permission-choices">
					{item.options.map((option) => (
						<button
							key={option.optionId}
							type="button"
							className={option.kind.startsWith('allow') ? 'is-allow' : 'is-reject'}
							title={option.name}
							disabled={answered}
							onClick={() => {
								setAnswered(true);
								actions.answer(item.id, option.optionId);
							}}
						>
							{PERMISSION_NAMES[option.kind] ?? option.name}
						</button>
					))}
				</div>
			)}
		</div>
	);
}

type Choice = { const: string; title?: string; description?: string };

/**
 * A question it asks (Claude Code's AskUserQuestion, as an ACP form): each field a row of choices (one, or several), or
 * words; a field `…_custom` the words of one's own for the question before it. Answered, what was chosen, in a line.
 */
function Question({ item }: { item: Extract<ConversationItem, { kind: 'question' }> }) {
	const { conversation, actions } = useItems();
	const [values, setValues] = useState<Record<string, unknown>>({});
	const [sent, setSent] = useState(false);
	const fields = Object.entries(item.schema?.properties ?? {});
	const own = (key: string) => /_custom$/u.test(key);
	const set = (key: string, value: unknown) => setValues((now) => ({ ...now, [key]: value }));
	const answer = (response: Parameters<typeof actions.answerQuestion>[1]) => {
		setSent(true);
		actions.answerQuestion(item.id, response);
	};
	if (item.answer) {
		return (
			<div className="ai-question is-answered" data-asked={item.id}>
				<p className="ai-question-ask">{item.message}</p>
				<p className="ai-question-answer">{answerWords(item)}</p>
			</div>
		);
	}
	const waiting = conversation?.state === 'running' && !sent;
	return (
		<div className="ai-question" role="group" aria-label={item.message} data-asked={item.id}>
			<p className="ai-question-ask">{item.message}</p>
			{fields.map(([key, field]) => {
				const choices: Choice[] = field.oneOf ?? field.items?.anyOf ?? [];
				const several = Boolean(field.items?.anyOf);
				const value = values[key];
				return (
					<div key={key} className="ai-question-field">
						{!own(key) && (field.title || (fields.filter(([other]) => !own(other)).length > 1 && field.description)) && (
							<p className="ai-question-label">{[field.title, fields.filter(([other]) => !own(other)).length > 1 ? field.description : ''].filter(Boolean).join(' · ')}</p>
						)}
						{choices.length > 0 ? (
							<div className="ai-question-choices">
								{choices.map((choice) => {
									const chosen = several ? Array.isArray(value) && value.includes(choice.const) : value === choice.const;
									return (
										<button
											key={choice.const}
											type="button"
											className={chosen ? 'is-chosen' : ''}
											aria-pressed={chosen}
											title={choice.description}
											disabled={!waiting}
											onClick={() => {
												if (!several) return set(key, chosen ? undefined : choice.const);
												const now = Array.isArray(value) ? (value as string[]) : [];
												set(key, chosen ? now.filter((entry) => entry !== choice.const) : [...now, choice.const]);
											}}
										>
											<span className="ai-question-choice">{choice.title ?? choice.const}</span>
											{choice.description && <span className="ai-question-note">{choice.description}</span>}
										</button>
									);
								})}
							</div>
						) : field.type === 'boolean' ? (
							<input type="checkbox" checked={value === true} disabled={!waiting} onChange={(event) => set(key, event.target.checked)} />
						) : (
							<input
								className="ai-question-words"
								type={field.type === 'number' || field.type === 'integer' ? 'number' : 'text'}
								placeholder={own(key) ? t('或者自己写…') : (field.description ?? '')}
								aria-label={own(key) ? t('自己写的回答') : (field.title ?? key)}
								disabled={!waiting}
								value={typeof value === 'string' || typeof value === 'number' ? value : ''}
								onChange={(event) => set(key, field.type === 'number' || field.type === 'integer' ? Number(event.target.value) : event.target.value)}
							/>
						)}
					</div>
				);
			})}
			<div className="ai-question-actions">
				<button type="button" className="is-answer" disabled={!waiting} onClick={() => answer({ action: 'accept', content: values })}>
					{t('回答')}
				</button>
				<button type="button" disabled={!waiting} onClick={() => answer({ action: 'decline' })}>
					{t('跳过')}
				</button>
			</div>
		</div>
	);
}

/**
 * 记住这条？: a preference the author said in the turn before, offered quietly (a gray card, the author's own words
 * under it): 记住 adds it to the preferences every AI reads first, 不用 takes it away. Remembered, a line saying so.
 */
function Memory({ item }: { item: Extract<ConversationItem, { kind: 'memory' }> }) {
	const { actions } = useItems();
	const [sent, setSent] = useState(false);
	if (item.kept) return <p className="ai-memory is-kept">{t('已记住：{text}', { text: item.text })}</p>;
	const answer = (keep: boolean) => {
		setSent(true);
		actions.answerMemory(item.id, keep);
	};
	return (
		<div className="ai-memory" role="group" aria-label={t('记住这条？')}>
			<p className="ai-memory-ask">{t('记住这条？')}</p>
			<p className="ai-memory-text">{item.text}</p>
			<p className="ai-memory-quote" title={t('你的原话')}>
				{t('「{quote}」', { quote: item.quote })}
			</p>
			<div className="ai-memory-actions">
				<button type="button" className="is-keep" disabled={sent} onClick={() => answer(true)}>
					{t('记住')}
				</button>
				<button type="button" disabled={sent} onClick={() => answer(false)}>
					{t('不用')}
				</button>
			</div>
		</div>
	);
}

/**
 * 记下了: what the turn before wrote into the AIs' memory (.agents/memory), told the author, not hidden from them: each
 * file, the lines added and taken out; 撤销 puts it back as it was. Quiet as 记住这条？ is (a gray card).
 */
function Remembered({ item }: { item: Extract<ConversationItem, { kind: 'remembered' }> }) {
	const { actions } = useItems();
	const [sent, setSent] = useState(false);
	const lines = item.changes.reduce((sum, change) => sum + change.added.length + change.removed.length, 0);
	return (
		<details className={`ai-remembered${item.undone ? ' is-undone' : ''}`} open={!item.undone && lines <= 6}>
			<summary>
				<span className="ai-remembered-title">{item.undone ? t('撤销了记忆的改动') : t('记下了')}</span>
				<span className="ai-remembered-files">{item.changes.map((change) => change.path).join('、')}</span>
			</summary>
			{item.changes.map((change) => (
				<div key={change.path} className="ai-remembered-file">
					{item.changes.length > 1 || change.large || change.before === null || change.after === null ? (
						<p className="ai-remembered-path">{change.large ? change.path : change.before === null ? t('新建 {path}', { path: change.path }) : change.after === null ? t('删掉了 {path}', { path: change.path }) : change.path}</p>
					) : null}
					{change.after === null && !change.large
						? null
						: change.added.map((line, at) => (
								<p key={`+${at}`} className="ai-remembered-line is-added">
									{line}
								</p>
							))}
					{change.removed.map((line, at) => (
						<p key={`-${at}`} className="ai-remembered-line is-removed" title={t('去掉的')}>
							{line}
						</p>
					))}
					{change.more ? <p className="ai-remembered-more">{t('还有 {count} 行没列出', { count: change.more })}</p> : null}
				</div>
			))}
			{item.kept?.length ? <p className="ai-remembered-more">{t('{files} 没有撤销：之后又改过，或者太大', { files: item.kept.join('、') })}</p> : null}
			<div className="ai-memory-actions">
				{item.undone ? null : (
					<button
						type="button"
						disabled={sent}
						onClick={() => {
							setSent(true);
							actions.undoRemembered(item.id);
						}}
					>
						{t('撤销')}
					</button>
				)}
				<button
					type="button"
					onClick={() => {
						// At what it wrote: the file, its first line added (an entry, as the page finds it).
						const written = item.changes.find((change) => change.after !== null);
						actions.openMemory(written?.path, written?.added.find((line) => /^[-*]\s/u.test(line)));
					}}
				>
					{t('查看记忆')}
				</button>
			</div>
		</details>
	);
}

/** Its context compacted: a line across; the summary it keeps of what was said before, opened from it. */
function Compaction({ item }: { item: Extract<ConversationItem, { kind: 'compaction' }> }) {
	const said = { in_progress: t('正在压缩上下文…'), completed: t('上下文已压缩'), failed: t('压缩上下文失败：{error}', { error: item.error }), cancelled: t('压缩上下文停下了') }[item.status];
	if (!item.summary.trim()) return <div className={`ai-compaction is-${item.status}`}>{said}</div>;
	return (
		<details className={`ai-compaction is-${item.status}`}>
			<summary>{said}</summary>
			<Markdown className="ai-tool-text ai-compaction-summary" text={item.summary} />
		</details>
	);
}

/**
 * A notice the Studio sent the author's phone, put in 「QQ 上的对话」 as it came (server/notify/qq-link.mjs): the
 * Studio's, a quiet card apart from what was said, so that what the author says after it is read as about it.
 */
function Notified({ item }: { item: Extract<ConversationItem, { kind: 'notified' }> }) {
	const { actions } = useItems();
	const at = new Date(item.at);
	const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
	return (
		<div className="ai-notified" data-notice={item.notice}>
			<p className="ai-notified-head">
				<BellRing aria-hidden />
				<span className="ai-notified-kind">{t('发到 QQ 的通知 · {kind}', { kind: noticeKindName(item.notice) })}</span>
				<time dateTime={at.toISOString()}>{time}</time>
			</p>
			<p className="ai-notified-title">{item.title}</p>
			{item.body ? <Markdown text={item.body} className="ai-notified-body" /> : null}
			{item.page ? (
				<button type="button" className="ai-status-fix ai-notified-open" onClick={() => actions.openArticle(item.page!)}>
					{t('打开页面')}
				</button>
			) : null}
		</div>
	);
}

/** The fix for what most often fails, a login or a key: where to set them, right there. */
export function SettingsFix() {
	const { actions } = useItems();
	return (
		<button type="button" className="ai-status-fix" onClick={actions.openModels}>
			{t('模型和账号')}
		</button>
	);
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
export function itemProps(item: ConversationItem, items: ConversationItem[], asidesBy?: Map<string, AsideRecord[]>): { item: ConversationItem; last: boolean; tool?: ToolItem; tried?: string; inCard?: boolean; asides?: AsideRecord[]; goBack?: Said } {
	const asides = item.kind === 'message' ? asidesBy?.get(item.id) : undefined;
	const tool = item.kind === 'permission' ? items.find((entry): entry is ToolItem => entry.kind === 'tool' && entry.id === item.toolCallId) : undefined;
	const at = item.kind === 'error' || item.kind === 'notice' ? items.indexOf(item) : -1;
	const before = item.kind === 'error' ? items[at - 1] : undefined;
	const inCard = item.kind === 'notice' && toldWith(item) && items[at + 1]?.kind === 'error';
	// What a turn changed (of the notes, of the memory), listed after it, is not what it ended with (its error's buttons,
	// 继续 after a stop, stay).
	const end = items.findLast((entry) => entry.kind !== 'changes' && entry.kind !== 'remembered' && entry.kind !== 'notified');
	const goBack = item.kind === 'error' && item.refused && end === item ? refusedSince(at, items) : undefined;
	return { item, last: end === item, ...(asides ? { asides } : {}), ...(tool ? { tool } : {}), ...(toldWith(before) ? { tried: before.title } : {}), ...(inCard ? { inCard } : {}), ...(goBack ? { goBack } : {}) };
}

/**
 * A turn gone wrong: what went wrong (the service's words), and, while it is the last thing in the conversation, the
 * ways on: tried again where it broke (nothing said again), by another model, or the key and login looked at.
 */
function Failed({ item, tried, last, goBack }: { item: Extract<ConversationItem, { kind: 'error' }>; tried?: string; last: boolean; goBack?: Said }) {
	const { actions } = useItems();
	// Refused for what is in the conversation: trying again sends it again, so gone back to before it (another
	// service may take it: 换个模型重试).
	if (item.refused) {
		return (
			<div className="ai-failed">
				<p className="ai-failed-title">{t('被服务的内容审核拦下了')}</p>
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
	return (
		<div className="ai-failed">
			<p className="ai-failed-title">{tried ?? t('这一轮没做完')}</p>
			<p className="ai-error">{item.message}</p>
			{last && (
				<div className="ai-failed-actions">
					<button type="button" className="ai-failed-again" onClick={actions.retry}>
						<RotateCcw aria-hidden />
						{t('重试')}
					</button>
					<button type="button" onClick={() => actions.pick('retry')}>
						{t('换个模型重试')}
					</button>
					<SettingsFix />
				</div>
			)}
		</div>
	);
}

/** An item of the conversation as the panel shows it (a stretch of work is shown by its row, WorkRow). */
export const Item = memo(function Item({ item, last, tool, tried, inCard, asides, goBack }: { item: ConversationItem; last: boolean; tool?: ToolItem; tried?: string; inCard?: boolean; asides?: AsideRecord[]; goBack?: Said }) {
	const { actions } = useItems();
	switch (item.kind) {
		case 'user':
			return <User item={item} />;
		case 'message':
			return <Message item={item} last={last} asides={asides} />;
		case 'thought':
			return <Thought item={item} last={last} />;
		case 'tool':
			return item.subagents ? <Subagents item={item} /> : <Tool item={item} />;
		case 'plan':
			return <Plan item={item} />;
		case 'permission':
			return <Permission item={item} tool={tool} />;
		case 'question':
			return <Question item={item} />;
		case 'notice':
			// A passing one (a retry): only while nothing has been said since; what went wrong (the service's words) on hover.
			if ((item.passing && !last) || inCard) return null;
			return (
				<div className={`ai-notice is-${item.severity}`} title={item.passing ? item.description : undefined}>
					<strong>{item.title}</strong>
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
			);
		case 'stop':
			return (
				<div className="ai-stop">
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
			return <Failed item={item} last={last} {...(tried ? { tried } : {})} {...(goBack ? { goBack } : {})} />;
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
	}
});
