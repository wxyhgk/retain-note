import { useEffect, useRef, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@studio/lib/utils';
import { Button } from '@studio/ui/button';
import { StudioApiError } from '../../api/http';
import { answerProposal, listMemoryFiles, memoryDream, readMemoryFile, removeMemoryFile, runMemoryDream, writeMemoryFile, type DreamProposal, type DreamRun, type DreamShown, type MemoryFile } from '../../api/memory';
import { Actions, errorText, Frame, Status } from './Frame';
import { emptyLook } from './TrashDialog';

/**
 * 记忆 (shell/dialogs/ask.ts openMemory): `tab` shown first (文件, or 整理 for the proposals waiting), `path` the file
 * chosen first; `openChat` shows a conversation named in it in the AI panel (none: not offered).
 */
export type MemoryAsk = { round: number; tab?: 'files' | 'tidy'; path?: string; openChat: ((id: string) => void) | null; seen?(run: DreamRun | null): void };

/** A conversation as the memory names it, where it was learnt (来源 chat-20261122-101500). */
const CHAT_ID = /chat-\d{8}-\d{6}(?:-\d+)?/gu;
const chatsIn = (text: string): string[] => [...new Set(text.match(CHAT_ID) ?? [])];
/** While a run goes on, how often it is asked whether it is over. */
const RUNNING_EVERY = 2000;

/** A time as the window says it: 今天 03:00, 昨天 03:00, 11-20 03:00. */
function at(ms: number): string {
	const date = new Date(ms);
	const pad = (value: number) => String(value).padStart(2, '0');
	const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
	const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
	if (days === 0) return t('今天 {time}', { time });
	if (days === -1) return t('昨天 {time}', { time });
	return `${date.getMonth() + 1}-${date.getDate()} ${time}`;
}

/**
 * The AIs' memory (.agents/memory/ in the notes, out of git: server/ai/agent-memory.mjs), to see and change: its files
 * on the left (the index and the preferences first), the one chosen as text on the right, saved with the text it was
 * read as (an AI that wrote it meanwhile: said, to load it again); the conversations it names opened. 整理: the
 * changes the nightly tidy-up proposed (server/ai/memory-dream.mjs), each 同意 or 不要.
 */
export function MemoryDialog({ tab: firstTab = 'files', path: firstPath, openChat, seen, onClose }: MemoryAsk & { onClose(): void }) {
	const [tab, setTab] = useState(firstTab);
	const [files, setFiles] = useState<MemoryFile[] | null>(null);
	/** The file open: its text as read (`base`; null: a new one, not there yet) and as changed. */
	const [open, setOpen] = useState<{ path: string; base: string | null; text: string } | null>(null);
	const [status, setStatus] = useState<{ text: string; error: boolean; reload?: boolean }>({ text: '', error: false });
	const [dream, setDream] = useState<DreamShown | null>(null);
	const editor = useRef<HTMLTextAreaElement>(null);
	const dirty = Boolean(open && open.text !== (open.base ?? ''));

	const refreshFiles = () =>
		listMemoryFiles().then(
			(listed) => {
				setFiles(listed.files);
				return listed.files;
			},
			(error: unknown) => {
				setStatus({ text: errorText(error, t('读不到记忆')), error: true });
				return [] as MemoryFile[];
			},
		);
	const refreshDream = () => memoryDream().then(setDream, () => {});

	async function choose(path: string, { fresh = false } = {}): Promise<void> {
		if (!fresh && dirty && open?.path !== path && !window.confirm(t('「{path}」改了还没保存，不要这些改动了？', { path: open!.path }))) return;
		try {
			const { text } = await readMemoryFile(path);
			setOpen({ path, base: text, text: text ?? '' });
			setStatus({ text: '', error: false });
		} catch (error) {
			setStatus({ text: errorText(error, t('读不到这个文件')), error: true });
		}
	}

	useEffect(() => {
		void refreshFiles().then((listed) => {
			const first = firstPath ?? listed[0]?.path;
			if (first) void choose(first, { fresh: true });
		});
		void refreshDream();
	}, []);

	// A run going on (现在整理, or the night's): asked again till it is over.
	useEffect(() => {
		if (!dream?.running) return;
		const timer = window.setInterval(() => void refreshDream(), RUNNING_EVERY);
		return () => clearInterval(timer);
	}, [dream?.running]);

	// The proposals looked at: the toast saying there are some not said again for this run.
	useEffect(() => {
		if (tab === 'tidy' && dream && !dream.running) seen?.(dream.lastRun);
	}, [tab, dream]);

	async function save(): Promise<void> {
		if (!open) return;
		try {
			const saved = await writeMemoryFile(open.path, open.text, open.base);
			setOpen({ path: saved.path, base: saved.text, text: saved.text });
			setStatus({ text: t('已保存'), error: false });
			await refreshFiles();
		} catch (error) {
			if (error instanceof StudioApiError && error.status === 409) setStatus({ text: t('这个文件刚被 AI 改过'), error: true, reload: true });
			else setStatus({ text: errorText(error, t('没能保存')), error: true });
		}
	}

	async function remove(): Promise<void> {
		if (!open || !window.confirm(t('删除记忆文件「{path}」？\nAI 以后就不记得里面写的了。', { path: open.path }))) return;
		try {
			await removeMemoryFile(open.path);
			setOpen(null);
			setStatus({ text: t('已删除「{path}」', { path: open.path }), error: false });
			const listed = await refreshFiles();
			if (listed[0]) await choose(listed[0].path, { fresh: true });
		} catch (error) {
			setStatus({ text: errorText(error, t('没能删除')), error: true });
		}
	}

	async function create(): Promise<void> {
		if (dirty && !window.confirm(t('「{path}」改了还没保存，不要这些改动了？', { path: open!.path }))) return;
		const typed = window.prompt(t('新文件的名字（可以带文件夹，比如 projects/某个项目.md）'), files?.length ? 'lessons.md' : 'MEMORY.md');
		const name = typed?.trim().replace(/^\/+/u, '');
		if (!name) return;
		const path = /\.md$/iu.test(name) ? name : `${name}.md`;
		if (files?.some((file) => file.path === path)) return void choose(path, { fresh: true });
		setOpen({ path, base: null, text: '' });
		setStatus({ text: t('新文件：写好后保存'), error: false });
		setTab('files');
		window.setTimeout(() => editor.current?.focus(), 0);
	}

	function close(): void {
		if (dirty && !window.confirm(t('「{path}」改了还没保存，不要这些改动了？', { path: open!.path }))) return;
		onClose();
	}

	const showChat = openChat
		? (id: string) => {
				if (dirty && !window.confirm(t('「{path}」改了还没保存，不要这些改动了？', { path: open!.path }))) return;
				onClose();
				openChat(id);
			}
		: null;

	/** A proposal answered: the file it changed read again (unless it is being changed here). */
	async function answered(proposal: DreamProposal): Promise<void> {
		await refreshFiles();
		if (open?.path === proposal.file && !dirty) await choose(proposal.file, { fresh: true });
	}

	const waiting = dream?.proposals.length ?? 0;
	const named = open ? chatsIn(open.text) : [];

	return (
		<Frame
			id="memory-dialog"
			title={t('记忆')}
			description={t('AI 在不同对话之间记住的东西：你的偏好、项目做到哪一步、试过管用的做法。MEMORY.md 和 preferences.md 每次对话都会读给 AI，其余的它要用时自己翻。')}
			className="sm:max-w-[900px]"
			onClose={close}
		>
			<div className="flex gap-1 border-b border-border" role="tablist">
				{(
					[
						['files', t('文件')],
						['tidy', waiting ? t('整理（{count}）', { count: waiting }) : t('整理')],
					] as const
				).map(([id, label]) => (
					<button
						key={id}
						type="button"
						role="tab"
						id={`memory-tab-${id}`}
						aria-selected={tab === id}
						className={cn('-mb-px border-b-2 px-3 py-1.5 text-[13px]', tab === id ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
						onClick={() => setTab(id)}
					>
						{label}
					</button>
				))}
			</div>
			{tab === 'files' ? (
				<div className="grid min-h-0 grid-cols-[200px_minmax(0,1fr)] gap-4">
					<div className="grid content-start gap-2">
						<ul id="memory-files" className="grid max-h-[56vh] gap-0.5 overflow-y-auto" aria-label={t('记忆文件')}>
							{files?.map((file) => (
								<li key={file.path}>
									<button
										type="button"
										className={cn('memory-file w-full truncate rounded-md px-2 py-1.5 text-left font-mono text-xs', open?.path === file.path ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground')}
										aria-current={open?.path === file.path}
										title={file.path}
										onClick={() => void choose(file.path)}
									>
										{file.path}
									</button>
								</li>
							))}
							{open && open.base === null && !files?.some((file) => file.path === open.path) && (
								<li>
									<span className="memory-file block truncate rounded-md bg-muted px-2 py-1.5 font-mono text-xs font-medium text-foreground">{open.path}</span>
								</li>
							)}
						</ul>
						<Button id="memory-new" type="button" variant="outline" size="sm" className="h-7 justify-start text-xs" onClick={() => void create()}>
							{t('新建文件')}
						</Button>
					</div>
					{open ? (
						<div className="grid min-w-0 gap-2">
							<textarea
								ref={editor}
								id="memory-text"
								className="h-[46vh] min-h-48 w-full resize-none rounded-md border border-input bg-transparent px-3 py-2 font-mono text-xs leading-relaxed text-foreground outline-none focus-visible:border-ring"
								value={open.text}
								spellCheck={false}
								aria-label={open.path}
								onChange={(event) => setOpen({ ...open, text: event.target.value })}
								onKeyDown={(event) => {
									if ((event.metaKey || event.ctrlKey) && event.key === 's') {
										event.preventDefault();
										void save();
									}
								}}
							/>
							{named.length > 0 && (
								<div id="memory-chats" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
									<span>{t('提到的对话：')}</span>
									{named.map((id) =>
										showChat ? (
											<button key={id} type="button" className="memory-chat font-mono underline-offset-2 hover:text-foreground hover:underline" title={t('在 AI 面板里打开这个对话')} onClick={() => showChat(id)}>
												{id}
											</button>
										) : (
											<span key={id} className="font-mono">
												{id}
											</span>
										),
									)}
								</div>
							)}
						</div>
					) : (
						<p className={cn(emptyLook, 'self-center')}>{files && !files.length ? t('还没有记忆。AI 觉得以后用得着的事（你的偏好、项目进展、试出来的做法）会自己记在这里，你也可以新建文件写给它看。') : ''}</p>
					)}
				</div>
			) : (
				<Tidy dream={dream} setDream={setDream} refresh={refreshDream} openChat={showChat} answered={answered} />
			)}
			{tab === 'files' && (
				<div className="flex items-center justify-between gap-3">
					<span className="flex min-w-0 items-center gap-2">
						<Status id="memory-status" text={status.text} error={status.error} />
						{status.reload && open && (
							<Button id="memory-reload" type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => void choose(open.path, { fresh: true })}>
								{t('重新载入')}
							</Button>
						)}
					</span>
					<Actions>
						<Button id="memory-delete" type="button" variant="ghost" size="sm" disabled={!open || open.base === null} onClick={() => void remove()}>
							{t('删除')}
						</Button>
						<Button id="memory-save" type="button" size="sm" disabled={!open || (!dirty && open.base !== null)} onClick={() => void save()}>
							{t('保存')}
						</Button>
					</Actions>
				</div>
			)}
		</Frame>
	);
}

const ACTION: Record<DreamProposal['action'], () => string> = { replace: () => t('改'), add: () => t('加'), delete: () => t('删') };

/** How the last run went, in a line. */
function lastRunText(run: DreamRun): string {
	const when = at(run.started);
	switch (run.status) {
		case 'running':
			return t('上次整理：{when}，没做完（Studio 关了）', { when });
		case 'proposed':
			return t('上次整理：{when}，读了 {read} 个对话，提了 {count} 条建议', { when, read: run.read, count: run.proposed });
		case 'nothing-new':
			return t('上次整理：{when}，那之前没有新的对话，没有问模型', { when });
		case 'nothing-found':
			return t('上次整理：{when}，读了 {read} 个对话，没有要改的', { when, read: run.read });
		default:
			return t('上次整理：{when}，没成功：{error}', { when, error: run.error });
	}
}

/**
 * 整理: what the last run did, 现在整理; the proposals waiting, each its file and what it changes (the lines taken out
 * and put in), why, the words of the conversation that show it (that conversation opened); 同意 applies it, 不要 drops
 * it; 全部同意.
 */
function Tidy({ dream, setDream, refresh, openChat, answered }: { dream: DreamShown | null; setDream(shown: DreamShown): void; refresh(): Promise<void>; openChat: ((id: string) => void) | null; answered(proposal: DreamProposal): Promise<void> }) {
	const [status, setStatus] = useState({ text: '', error: false });
	const [busy, setBusy] = useState(false);

	async function runNow(): Promise<void> {
		try {
			setDream(await runMemoryDream());
			setStatus({ text: '', error: false });
		} catch (error) {
			setStatus({ text: errorText(error, t('没能开始整理')), error: true });
		}
	}

	async function answer(proposals: DreamProposal[], accept: boolean): Promise<void> {
		setBusy(true);
		const failed: string[] = [];
		for (const proposal of proposals) {
			try {
				await answerProposal(proposal.id, accept);
				await answered(proposal);
			} catch (error) {
				failed.push(errorText(error, t('没能改')));
			}
		}
		await refresh();
		setBusy(false);
		setStatus(failed.length ? { text: failed.join('；'), error: true } : { text: accept ? t('已改好') : t('已去掉'), error: false });
	}

	if (!dream) return <p className={emptyLook}>{t('正在读…')}</p>;
	const run = dream.lastRun;
	return (
		<div id="memory-tidy" className="grid gap-3">
			<div className="flex items-center justify-between gap-3">
				<p id="memory-last-run" className={cn('min-w-0 text-xs text-muted-foreground', run?.status === 'failed' && !dream.running && 'text-destructive')}>
					{dream.running ? t('正在整理…') : run ? lastRunText(run) : t('还没有整理过。')}
					{!dream.model && ` ${t('要先在「模型和账号」里填 DeepSeek 的 key（Claude Code 或 pi 的都行），才能整理。')}`}
				</p>
				<span className="flex flex-none gap-2">
					{dream.proposals.length > 1 && (
						<Button id="memory-accept-all" type="button" variant="outline" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void answer(dream.proposals, true)}>
							{t('全部同意')}
						</Button>
					)}
					<Button id="memory-dream-run" type="button" size="sm" className="h-7 text-xs" disabled={dream.running || !dream.model} onClick={() => void runNow()}>
						{dream.running ? t('整理中…') : t('现在整理')}
					</Button>
				</span>
			</div>
			<ul id="memory-proposals" className="grid max-h-[54vh] gap-2 overflow-y-auto" aria-label={t('整理的建议')}>
				{!dream.proposals.length && <li className={emptyLook}>{t('没有等你看的建议。每天夜里（3 点左右）会拿当天的对话把记忆过一遍：错了的、过时的、重复的、该记下的，列在这里，你同意了才改。')}</li>}
				{dream.proposals.map((proposal) => (
					<li key={proposal.id} className="memory-proposal grid gap-1.5 rounded-md border border-border px-3 py-2.5" data-proposal={proposal.id}>
						<div className="flex items-baseline justify-between gap-3">
							<span className="min-w-0 text-[13px] text-accent-foreground">
								<span className="mr-2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{ACTION[proposal.action]()}</span>
								<span className="font-mono text-xs">{proposal.file}</span>
								<span className="memory-proposal-why ml-2">{proposal.why}</span>
							</span>
							<span className="flex flex-none gap-1">
								<Button type="button" variant="ghost" size="sm" className="memory-reject h-7 px-2 text-xs" disabled={busy} onClick={() => void answer([proposal], false)}>
									{t('不要')}
								</Button>
								<Button type="button" variant="outline" size="sm" className="memory-accept h-7 px-2 text-xs" disabled={busy} onClick={() => void answer([proposal], true)}>
									{t('同意')}
								</Button>
							</span>
						</div>
						<pre className="memory-proposal-change grid overflow-x-auto rounded bg-muted/60 px-2 py-1.5 font-mono text-xs leading-relaxed whitespace-pre-wrap">
							{proposal.old &&
								proposal.old.split('\n').map((line, index) => (
									<span key={`o${index}`} className="text-muted-foreground">
										<span className="select-none">{'− '}</span>
										<span className="line-through">{line}</span>
									</span>
								))}
							{proposal.new &&
								proposal.new.split('\n').map((line, index) => (
									<span key={`n${index}`} className="text-foreground">
										<span className="select-none">{'+ '}</span>
										{line}
									</span>
								))}
						</pre>
						<p className="memory-proposal-evidence text-xs text-muted-foreground">
							{`「${proposal.evidence}」`}
							{proposal.source === 'memory' ? (
								<span className="ml-1">{t('（记忆里原有的）')}</span>
							) : openChat ? (
								<button type="button" className="memory-chat ml-1 font-mono underline-offset-2 hover:text-foreground hover:underline" title={t('在 AI 面板里打开这个对话')} onClick={() => openChat(proposal.source)}>
									{proposal.source}
								</button>
							) : (
								<span className="ml-1 font-mono">{proposal.source}</span>
							)}
						</p>
					</li>
				))}
			</ul>
			<Status id="memory-tidy-status" {...status} />
		</div>
	);
}
