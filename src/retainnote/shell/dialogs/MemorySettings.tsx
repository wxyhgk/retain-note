import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Archive, Check, FilePlus2, Pencil, Plus, Trash2, Undo2 } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { Switch } from '@retainnote/ui/switch';
import { memorySuggest, saveMemorySuggest, type MemorySuggestShown } from '../../api/client';
import { RetainNoteApiError } from '../../api/http';
import {
	answerProposal,
	archiveMemoryEntry,
	archivedMemory,
	changeMemoryEntry,
	listMemoryFiles,
	memoryDream,
	memoryHistory,
	memoryState,
	readMemoryFile,
	removeMemoryFile,
	restoreMemoryEntry,
	runMemoryDream,
	saveMemoryDream,
	saveMemoryState,
	undoMemoryChange,
	writeMemoryFile,
	type ArchivedEntry,
	type DreamProposal,
	type DreamRun,
	type DreamShown,
	type MemoryChange,
	type MemoryChangeBy,
} from '../../api/memory';
import { blocksOf, CHAT_ID, entryHas, entryLine, NOTE_ID, type MemoryBlock, type MemoryEntry } from '../../common/memory-entries';
import { memoryHost } from './ask';
import { errorText, Status } from './Frame';

/** Where 记忆 is opened at: the proposals (`tidy`), 改动记录, the entries set aside; a file, an entry of it (its line). */
export type MemoryFocus = { tab?: 'files' | 'tidy' | 'history' | 'archived'; path?: string; line?: string };

const INDEX = 'MEMORY.md';
const PREFERENCES = 'preferences.md';
/** How much of the index each conversation is told (server/ai/agent-memory.mjs TOLD_LINES). */
const INDEX_LINES = 200;
/** While 整理 runs, how often it is asked whether it is over. */
const RUNNING_EVERY = 2000;

type Shown = { path: string; text: string };
type View = 'memory' | 'history' | 'archived';

/** A time as the page says it: 今天 03:00, 昨天 03:00, 11-20 03:00. */
function at(ms: number): string {
	const date = new Date(ms);
	const pad = (value: number) => String(value).padStart(2, '0');
	const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
	const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
	if (days === 0) return t('今天 {time}', { time });
	if (days === -1) return t('昨天 {time}', { time });
	return `${date.getMonth() + 1}-${date.getDate()} ${time}`;
}

/** Today as entries are dated (2026-11-22). */
function today(): string {
	const date = new Date();
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** How the last 整理 went, in a line. */
function lastRunText(run: DreamRun): string {
	const when = at(run.started);
	switch (run.status) {
		case 'running':
			return t('上次整理：{when}，没做完（RetainNote 关了）', { when });
		case 'proposed':
			return run.notes ? t('上次整理：{when}，读了 {read} 个对话、{notes} 篇笔记，提了 {count} 条建议', { when, read: run.read, notes: run.notes, count: run.proposed }) : t('上次整理：{when}，读了 {read} 个对话，提了 {count} 条建议', { when, read: run.read, count: run.proposed });
		case 'nothing-new':
			return t('上次整理：{when}，那之前没有新的对话，也没有改过的笔记，没有问模型', { when });
		case 'nothing-found':
			return run.notes ? t('上次整理：{when}，读了 {read} 个对话、{notes} 篇笔记，没有要改的', { when, read: run.read, notes: run.notes }) : t('上次整理：{when}，读了 {read} 个对话，没有要改的', { when, read: run.read });
		default:
			return t('上次整理：{when}，没成功：{error}', { when, error: run.error });
	}
}

const BY: Record<MemoryChangeBy, () => string> = { ai: () => t('AI 记的'), tidy: () => t('整理'), remember: () => t('记住这条？'), you: () => t('你改的'), undo: () => t('撤销') };
const ACTION: Record<DreamProposal['action'], () => string> = { replace: () => t('改'), add: () => t('加'), delete: () => t('删') };

/** A file as the page names it: the index and the preferences by what they are, the others by their path. */
function fileName(path: string): string {
	if (path === INDEX) return t('目录');
	if (path === PREFERENCES) return t('你的偏好');
	return path.replace(/\.md$/iu, '');
}

/**
 * 设置 › AI › 记忆: all of the AIs' memory in one place (server/ai/agent-memory.mjs, memory-dream.mjs, memory-suggest.mjs).
 * Above, whether the AIs remember at all, 记住这条？, and the nightly 整理 with how its last run went; then the changes
 * 整理 proposed, each with the words of the conversation or the note that show it, 同意 or 不要. Then the memory itself,
 * entry by entry, each file a group (the index first, how full it is): each entry its day, whether it is confirmed, the
 * conversation it was learnt in (opened in the AI panel) or the note (opened in the RetainNote); 确认, 改, 归档, 删 each; a
 * file written whole as text (原文); 改动记录, every change whoever made it, each undone; 已归档, entries set aside, put back.
 */
export function MemorySettings({ focus, onClose }: { focus?: MemoryFocus; onClose(): void }) {
	const [on, setOn] = useState<boolean | null>(null);
	const [suggest, setSuggest] = useState<MemorySuggestShown | null>(null);
	const [dream, setDream] = useState<DreamShown | null>(null);
	const [files, setFiles] = useState<Shown[] | null>(null);
	const [history, setHistory] = useState<MemoryChange[]>([]);
	const [archived, setArchived] = useState<ArchivedEntry[]>([]);
	const [view, setView] = useState<View>(focus?.tab === 'history' ? 'history' : focus?.tab === 'archived' ? 'archived' : 'memory');
	const [query, setQuery] = useState('');
	const [unconfirmedOnly, setUnconfirmedOnly] = useState(false);
	const [status, setStatus] = useState({ text: '', error: false });
	const [flashed, setFlashed] = useState<string | null>(null);
	const [naming, setNaming] = useState<string | null>(null);
	const page = useRef<HTMLDivElement>(null);
	const focused = useRef(false);
	const { openChat, openArticle, articleTitle, seen } = memoryHost();

	const said = (text: string, error = false) => setStatus({ text, error });
	const failed = (error: unknown, fallback: string) => said(errorText(error, fallback), true);

	async function loadFiles(): Promise<void> {
		const listed = await listMemoryFiles();
		const read = await Promise.all(listed.files.map(async (file) => ({ path: file.path, text: (await readMemoryFile(file.path)).text ?? '' })));
		setFiles(read);
	}

	async function load(): Promise<void> {
		try {
			await Promise.all([
				loadFiles(),
				memoryHistory().then((shown) => setHistory(shown.changes)),
				archivedMemory().then((shown) => setArchived(shown.entries)),
				memoryDream().then(setDream),
			]);
		} catch (error) {
			failed(error, t('读不到记忆'));
		}
	}

	useEffect(() => {
		memoryState().then((state) => setOn(state.on), () => setOn(true));
		memorySuggest().then(setSuggest, () => {});
		void load();
		// Back to the RetainNote (an AI may have written meanwhile, in another window): read again.
		const again = () => void load();
		window.addEventListener('focus', again);
		return () => window.removeEventListener('focus', again);
	}, []);

	// 整理 going on: asked again till it is over, what it proposed then shown.
	useEffect(() => {
		if (!dream?.running) return;
		const timer = window.setTimeout(() => void memoryDream().then(setDream, () => {}), RUNNING_EVERY);
		return () => window.clearTimeout(timer);
	}, [dream]);

	// The proposals seen here: not told of again (wiring/memory-notice.ts).
	useEffect(() => {
		if (dream?.proposals.length) seen?.(dream.lastRun);
	}, [dream, seen]);

	// Opened at something: there, once it is shown, lit up a moment.
	useEffect(() => {
		if (focused.current || !files || !focus) return;
		const target = focus.tab === 'tidy' ? page.current?.querySelector('#memory-proposals') : focus.path ? page.current?.querySelector(`[data-memory-file="${CSS.escape(focus.path)}"]${focus.line ? ` [data-line="${CSS.escape(focus.line)}"]` : ''}`) : null;
		if (!target && focus.tab === 'tidy' && !dream) return;
		focused.current = true;
		if (!target) return;
		target.scrollIntoView({ block: 'center' });
		const key = (target as HTMLElement).dataset.line ?? (target as HTMLElement).dataset.memoryFile ?? 'proposals';
		setFlashed(key);
		window.setTimeout(() => setFlashed(null), 1600);
	}, [files, dream, focus]);

	/** Something done, then the memory read again; what it says, said. */
	async function doing(run: () => Promise<unknown>, done: string, fallback: string): Promise<boolean> {
		try {
			await run();
			said(done);
			return true;
		} catch (error) {
			failed(error, fallback);
			return false;
		} finally {
			await load();
		}
	}

	// What an entry, a proposal or a change is from, opened where it is (this closed first): a conversation in the AI
	// panel, a note in the RetainNote; a note called by its title (null: no such note).
	const sources: Sources = {
		open(id) {
			if (!id) return null;
			if (CHAT_ID.test(id)) return openChat ? () => (onClose(), openChat(id)) : null;
			const slug = NOTE_ID.exec(id)?.[1];
			return slug && openArticle && articleTitle(slug) !== null ? () => (onClose(), openArticle(slug)) : null;
		},
		title(id) {
			const slug = NOTE_ID.exec(id)?.[1];
			return slug ? articleTitle(slug) : null;
		},
	};
	const unconfirmed = (files ?? []).flatMap((file) => blocksOf(file.text)).filter((block) => block.kind === 'entry' && block.status === 'unconfirmed').length;

	return (
		<div ref={page} id="memory-settings" className="grid gap-6">
			<div className="grid gap-0.5">
				<Row id="memory-on" title={t('让 AI 记东西')} about={t('每个对话开头把记忆的目录和你的偏好带给 AI，告诉它记忆是干什么的；它觉得以后用得上的，自己记下来，对话里会出一张「记下了」，可以撤销。关了，AI 就不知道有记忆，也不往里写。')}>
					<Switch
						checked={on ?? true}
						disabled={on === null}
						aria-label={t('让 AI 记东西')}
						onCheckedChange={(value) =>
							void saveMemoryState(value).then(
								(state) => (setOn(state.on), said(state.on ? t('已打开：从下一句话起 AI 就知道记忆') : t('已关上：从下一句话起 AI 不再记'))),
								(error: unknown) => failed(error, t('没能保存')),
							)
						}
					/>
				</Row>
				{suggest && (
					<Row id="memory-suggest" title={t('对话后问要不要记住偏好')} about={suggest.model ? t('你说了「以后都这样」的话，这一轮之后问一句「记住这条？」，点了才记进你的偏好。用 {service} 的 {model}，很便宜。', { service: suggest.model.service, model: suggest.model.model }) : t('要先在「模型和账号」里填 DeepSeek 的 key（Claude Code 或 pi 的都行），没有就不会问。')}>
						<Switch checked={suggest.on} aria-label={t('对话后问要不要记住偏好')} onCheckedChange={(value) => void saveMemorySuggest(value).then(setSuggest, (error: unknown) => failed(error, t('没能保存')))} />
					</Row>
				)}
				{dream && (
					<Row
						id="memory-dream"
						title={t('每天夜里整理记忆')}
						about={dream.model ? t('夜里 3 点左右拿当天的对话和最近改过的笔记把记忆过一遍：错的、过时的、重复的、该记的，还有从笔记里看出的你在做什么、怎么做，提成建议，每条附上对话或笔记里的原话；你同意了才改。用 {service} 的 {model}，很便宜。', { service: dream.model.service, model: dream.model.model }) : t('要先在「模型和账号」里填 DeepSeek 的 key（Claude Code 或 pi 的都行），没有就不整理。')}
						more={
							<span className="mt-1 flex flex-wrap items-center gap-2">
								<span id="memory-last-run" className={cn('text-(length:--retainnote-fs-caption) text-muted-foreground', dream.lastRun?.status === 'failed' && !dream.running && 'text-destructive')}>
									{dream.running ? t('正在整理…') : dream.lastRun ? lastRunText(dream.lastRun) : t('还没有整理过。')}
								</span>
								<Button id="memory-dream-run" type="button" variant="outline" size="sm" className="h-6 px-2 text-(length:--retainnote-fs-caption)" disabled={!dream.model || dream.running} onClick={() => void runMemoryDream().then(setDream, (error: unknown) => failed(error, t('没能开始整理')))}>
									{dream.running ? t('整理中…') : t('现在整理')}
								</Button>
							</span>
						}
					>
						<Switch checked={dream.on} aria-label={t('每天夜里整理记忆')} onCheckedChange={(value) => void saveMemoryDream(value).then(setDream, (error: unknown) => failed(error, t('没能保存')))} />
					</Row>
				)}
			</div>

			{dream && dream.proposals.length > 0 && <Proposals dream={dream} flashed={flashed === 'proposals'} sources={sources} answered={load} said={said} failed={failed} />}

			<div className="grid gap-3">
				<div className="flex items-center gap-1 border-b border-border" role="tablist" aria-label={t('记忆')}>
					<Tab id="memory-tab-memory" shown={view === 'memory'} onClick={() => setView('memory')}>
						{t('记忆')}
					</Tab>
					<Tab id="memory-tab-history" shown={view === 'history'} onClick={() => setView('history')}>
						{t('改动记录')}
					</Tab>
					<Tab id="memory-tab-archived" shown={view === 'archived'} onClick={() => setView('archived')}>
						{archived.length ? t('已归档（{count}）', { count: archived.length }) : t('已归档')}
					</Tab>
				</div>

				{view === 'memory' && (
					<div className="grid gap-4">
						<div className="flex items-center gap-2">
							<input
								id="memory-search"
								className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-(length:--retainnote-fs-ui) outline-none placeholder:text-muted-foreground focus:border-ring"
								placeholder={t('搜索记忆')}
								value={query}
								onChange={(event) => setQuery(event.target.value)}
							/>
							<Button id="memory-unconfirmed" type="button" variant={unconfirmedOnly ? 'secondary' : 'ghost'} size="sm" className="h-8 text-(length:--retainnote-fs-caption)" aria-pressed={unconfirmedOnly} onClick={() => setUnconfirmedOnly(!unconfirmedOnly)}>
								{t('待确认（{count}）', { count: unconfirmed })}
							</Button>
							<Button id="memory-new-file" type="button" variant="ghost" size="sm" className="h-8 gap-1 text-(length:--retainnote-fs-caption)" onClick={() => setNaming('')}>
								<FilePlus2 aria-hidden className="size-3.5" />
								{t('新建文件')}
							</Button>
						</div>
						{naming !== null && (
							<NewFile
								onCancel={() => setNaming(null)}
								onDone={async (path) => {
									if ((files ?? []).some((file) => file.path === path)) return said(t('已经有 {path} 了', { path }), true);
									if (await doing(() => writeMemoryFile(path, `# ${fileName(path)}\n\n`, null), t('建好了 {path}', { path }), t('没能新建'))) setNaming(null);
								}}
							/>
						)}
						{files === null ? (
							<p className="text-(length:--retainnote-fs-ui) text-muted-foreground">{t('正在读…')}</p>
						) : !files.length ? (
							<p id="memory-empty" className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-(length:--retainnote-fs-ui) leading-relaxed text-muted-foreground">
								{t('还没有记忆。AI 在对话里学到以后用得上、笔记里又没写的东西（你的偏好、项目做到哪、试出来的经验），会记在这里。')}
							</p>
						) : (
							files.map((file) => <MemoryFileCard key={file.path} file={file} query={query} unconfirmedOnly={unconfirmedOnly} flashed={flashed} sources={sources} doing={doing} said={said} reload={load} />)
						)}
					</div>
				)}
				{view === 'history' && <History changes={history} sources={sources} doing={doing} />}
				{view === 'archived' && <Archived entries={archived} doing={doing} />}
			</div>
			<Status id="memory-status" {...status} />
		</div>
	);
}

/** A setting: its name and what it does on the left, its switch on the right. */
function Row({ id, title, about, more, children }: { id: string; title: string; about: string; more?: ReactNode; children: ReactNode }) {
	return (
		<div id={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3.5 rounded-sm px-2 py-2.5 hover:bg-(--retainnote-hover)">
			<div className="grid min-w-0 gap-0.5">
				<strong className="text-(length:--retainnote-fs-ui) font-semibold text-accent-foreground">{title}</strong>
				<span className="text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">{about}</span>
				{more}
			</div>
			<span className="pt-0.5">{children}</span>
		</div>
	);
}

function Tab({ id, shown, onClick, children }: { id: string; shown: boolean; onClick(): void; children: ReactNode }) {
	return (
		<button id={id} type="button" role="tab" aria-selected={shown} className={cn('-mb-px border-b-2 border-transparent px-2.5 pb-2 text-(length:--retainnote-fs-ui) text-muted-foreground hover:text-foreground', shown && 'border-foreground font-medium text-foreground')} onClick={onClick}>
			{children}
		</button>
	);
}

/** How 记忆 opens what its entries, proposals and changes are from (MemorySettings' `sources`). */
type Sources = { open(id: string | null): (() => void) | null; title(id: string): string | null };

/**
 * What an entry, a proposal or a change is from: a conversation (opened in the AI panel, when it can be), a note (by
 * its title, opened in the RetainNote), else as it is written.
 */
function SourceLink({ id, sources }: { id: string; sources: Sources }) {
	const open = sources.open(id);
	const note = NOTE_ID.exec(id)?.[1];
	if (note) {
		const label = t('笔记「{title}」', { title: sources.title(id) ?? note });
		if (!open) return <span className="memory-note">{label}</span>;
		return (
			<button type="button" className="memory-note underline-offset-2 hover:text-foreground hover:underline" data-slug={note} title={t('在 RetainNote 里打开这篇笔记')} onClick={open}>
				{label}
			</button>
		);
	}
	if (!open) return <span className="font-mono">{id}</span>;
	return (
		<button type="button" className="memory-chat font-mono underline-offset-2 hover:text-foreground hover:underline" title={t('在 AI 面板里打开这个对话')} onClick={open}>
			{id}
		</button>
	);
}

/** A small icon button of a row, there when the row is hovered. */
function RowAction({ label, onClick, children, className }: { label: string; onClick(): void; children: ReactNode; className?: string }) {
	return (
		<button type="button" aria-label={label} title={label} className={cn('grid size-6 place-items-center rounded-sm text-muted-foreground hover:bg-(--retainnote-hover) hover:text-foreground', className)} onClick={onClick}>
			{children}
		</button>
	);
}

/** The changes 整理 proposed: each what it changes (taken out, put in), why, the words that show it; 同意, 不要, 全部同意. */
function Proposals({ dream, flashed, sources, answered, said, failed }: { dream: DreamShown; flashed: boolean; sources: Sources; answered(): Promise<void>; said(text: string): void; failed(error: unknown, fallback: string): void }) {
	const [busy, setBusy] = useState(false);
	async function answer(proposals: DreamProposal[], accept: boolean): Promise<void> {
		setBusy(true);
		const wrong: string[] = [];
		for (const proposal of proposals) await answerProposal(proposal.id, accept).catch((error: unknown) => wrong.push(errorText(error, t('没能改'))));
		await answered();
		setBusy(false);
		if (wrong.length) failed(new Error(wrong.join(t('；'))), '');
		else said(accept ? t('已改好') : t('已去掉'));
	}
	return (
		<section id="memory-proposals" aria-label={t('整理的建议')} className={cn('grid gap-2 rounded-lg transition-colors', flashed && 'bg-accent')}>
			<div className="flex items-center justify-between gap-3">
				<h3 className="text-(length:--retainnote-fs-ui) font-semibold text-accent-foreground">{t('整理的建议，等你看（{count}）', { count: dream.proposals.length })}</h3>
				{dream.proposals.length > 1 && (
					<Button id="memory-accept-all" type="button" variant="outline" size="sm" className="h-7 text-(length:--retainnote-fs-caption)" disabled={busy} onClick={() => void answer(dream.proposals, true)}>
						{t('全部同意')}
					</Button>
				)}
			</div>
			<ul className="grid gap-2">
				{dream.proposals.map((proposal) => (
					<li key={proposal.id} className="memory-proposal grid gap-1.5 rounded-lg border border-border px-3 py-2.5" data-proposal={proposal.id}>
						<div className="flex items-baseline justify-between gap-3">
							<span className="min-w-0 text-(length:--retainnote-fs-ui) text-accent-foreground">
								<span className="mr-2 rounded-xs bg-(--retainnote-hover) px-1.5 py-0.5 text-(length:--retainnote-fs-caption) text-muted-foreground">{ACTION[proposal.action]()}</span>
								<span className="mr-2 text-(length:--retainnote-fs-caption) text-muted-foreground">{fileName(proposal.file)}</span>
								<span className="memory-proposal-why">{proposal.why}</span>
							</span>
							<span className="flex flex-none gap-1">
								<Button type="button" variant="ghost" size="sm" className="memory-reject h-7 px-2 text-(length:--retainnote-fs-caption)" disabled={busy} onClick={() => void answer([proposal], false)}>
									{t('不要')}
								</Button>
								<Button type="button" variant="outline" size="sm" className="memory-accept h-7 px-2 text-(length:--retainnote-fs-caption)" disabled={busy} onClick={() => void answer([proposal], true)}>
									{t('同意')}
								</Button>
							</span>
						</div>
						<Lines removed={proposal.old ? proposal.old.split('\n') : []} added={proposal.new ? proposal.new.split('\n') : []} />
						<p className="memory-proposal-evidence text-(length:--retainnote-fs-caption) leading-relaxed text-muted-foreground">
							{t('依据：「{words}」', { words: proposal.evidence })}
							<span className="ml-1">{proposal.source === 'memory' ? t('（记忆里原有的）') : <SourceLink id={proposal.source} sources={sources} />}</span>
						</p>
					</li>
				))}
			</ul>
		</section>
	);
}

/** Lines taken out (struck through) and put in, as a change shows them. */
function Lines({ removed, added }: { removed: string[]; added: string[] }) {
	if (!removed.length && !added.length) return null;
	return (
		<div className="memory-lines grid overflow-x-auto rounded-md bg-(--retainnote-card) px-2.5 py-1.5 text-(length:--retainnote-fs-caption) leading-relaxed">
			{removed.map((line, index) => (
				<span key={`o${index}`} className="memory-line-removed text-muted-foreground">
					<span className="mr-1.5 select-none">−</span>
					<span className="line-through">{line}</span>
				</span>
			))}
			{added.map((line, index) => (
				<span key={`n${index}`} className="memory-line-added text-foreground">
					<span className="mr-1.5 select-none">+</span>
					{line}
				</span>
			))}
		</div>
	);
}

/**
 * A file of the memory: its name, what it is (the index and the preferences told each conversation, the others read
 * when wanted), how full the index is; its entries (or, 原文, its whole text to change); 加一条, 删除文件.
 */
function MemoryFileCard({ file, query, unconfirmedOnly, flashed, sources, doing, said, reload }: { file: Shown; query: string; unconfirmedOnly: boolean; flashed: string | null; sources: Sources; doing: Doing; said(text: string, error?: boolean): void; reload(): Promise<void> }) {
	const [raw, setRaw] = useState<string | null>(null);
	const [adding, setAdding] = useState(false);
	const blocks = blocksOf(file.text);
	const filtering = Boolean(query.trim()) || unconfirmedOnly;
	const shown = blocks.filter((block) => !filtering || (block.kind === 'entry' && entryHas(block, query) && (!unconfirmedOnly || block.status === 'unconfirmed')));
	if (filtering && !shown.length) return null;
	const told = file.path === INDEX || file.path === PREFERENCES;
	const lines = file.text.split('\n').length;

	async function saveRaw(): Promise<void> {
		if (raw === null) return;
		try {
			await writeMemoryFile(file.path, raw, file.text);
			setRaw(null);
			await doing(async () => {}, t('已保存 {path}', { path: file.path }), '');
		} catch (error) {
			said(error instanceof RetainNoteApiError && error.status === 409 ? t('{path} 刚被 AI 改过：先「取消」看看它改了什么，再改', { path: file.path }) : errorText(error, t('没能保存')), true);
		}
	}

	return (
		<section className={cn('memory-file grid gap-1 rounded-lg transition-colors', flashed === file.path && 'bg-accent')} data-memory-file={file.path} aria-label={fileName(file.path)}>
			<header className="group flex items-baseline gap-2 px-2">
				<h3 className="text-(length:--retainnote-fs-ui) font-semibold text-accent-foreground">{fileName(file.path)}</h3>
				<span className="min-w-0 flex-1 truncate text-(length:--retainnote-fs-caption) text-muted-foreground">
					{told && <span className="mr-1.5 font-mono">{file.path}</span>}
					{told ? t('每个对话都带上') : t('AI 要用时才读')}
					{file.path === INDEX && <span className={cn('ml-1.5', lines > INDEX_LINES * 0.8 && 'font-medium text-foreground')}>{t('· {lines} / {most} 行', { lines, most: INDEX_LINES })}</span>}
				</span>
				{raw === null && (
					<span className="flex flex-none gap-0.5 opacity-60 group-hover:opacity-100">
						<Button type="button" variant="ghost" size="sm" className="memory-add h-6 gap-1 px-1.5 text-(length:--retainnote-fs-caption)" onClick={() => setAdding(true)}>
							<Plus aria-hidden className="size-3" />
							{t('加一条')}
						</Button>
						<Button type="button" variant="ghost" size="sm" className="memory-raw h-6 px-1.5 text-(length:--retainnote-fs-caption)" onClick={() => setRaw(file.text)}>
							{t('原文')}
						</Button>
						<RowAction label={t('删除这个文件')} onClick={() => window.confirm(t('删除 {path}？里面的记忆都会删掉（在「改动记录」里能撤销）。', { path: file.path })) && void doing(() => removeMemoryFile(file.path), t('删掉了 {path}', { path: file.path }), t('没能删除'))}>
							<Trash2 aria-hidden className="size-3.5" />
						</RowAction>
					</span>
				)}
			</header>
			{raw !== null ? (
				<div className="grid gap-2 px-2">
					<textarea
						className="memory-raw-text min-h-48 w-full resize-y rounded-md border border-border bg-background px-3 py-2 font-mono text-(length:--retainnote-fs-caption) leading-relaxed outline-none focus:border-ring"
						value={raw}
						spellCheck={false}
						aria-label={t('{path} 的原文', { path: file.path })}
						onChange={(event) => setRaw(event.target.value)}
						onKeyDown={(event) => {
							if ((event.metaKey || event.ctrlKey) && event.key === 's') {
								event.preventDefault();
								void saveRaw();
							}
						}}
					/>
					<span className="flex justify-end gap-2">
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="h-7 text-(length:--retainnote-fs-caption)"
							onClick={() => {
								// Read again: what an AI wrote meanwhile, shown.
								setRaw(null);
								void reload();
							}}
						>
							{t('取消')}
						</Button>
						<Button type="button" size="sm" className="memory-raw-save h-7 text-(length:--retainnote-fs-caption)" disabled={raw === file.text} onClick={() => void saveRaw()}>
							{t('保存')}
						</Button>
					</span>
				</div>
			) : (
				<ul className="grid">
					{shown.map((block, index) => (
						<BlockRow key={`${index}:${block.line}`} path={file.path} block={block} flashed={flashed === block.line} sources={sources} doing={doing} />
					))}
					{!blocks.some((block) => block.kind === 'entry') && !filtering && <li className="px-2 py-1 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('还没有一条。')}</li>}
					{adding && (
						<li className="px-2 py-1">
							<OneLine
								placeholder={t('要记住的一句话，回车加上')}
								onCancel={() => setAdding(false)}
								onDone={async (text) => {
									const was = file.text;
									const line = entryLine({ date: today(), text, source: null, status: 'confirmed', notes: [] });
									if (await doing(() => writeMemoryFile(file.path, `${was}${was && !was.endsWith('\n') ? '\n' : ''}${line}\n`, was), t('加上了'), t('没能加上'))) setAdding(false);
								}}
							/>
						</li>
					)}
				</ul>
			)}
		</section>
	);
}

/** A line of a file: a heading, an entry (its words, day, whether confirmed, source; 确认, 改, 归档, 删), or other text. */
function BlockRow({ path, block, flashed, sources, doing }: { path: string; block: MemoryBlock; flashed: boolean; sources: Sources; doing: Doing }) {
	const [editing, setEditing] = useState(false);
	if (block.kind === 'heading') return block.level === 1 ? null : <li className="px-2 pt-2 pb-0.5 text-(length:--retainnote-fs-caption) font-medium text-muted-foreground">{block.text}</li>;
	if (block.kind === 'text') return <li className="px-2 py-0.5 text-(length:--retainnote-fs-caption) leading-relaxed text-muted-foreground">{block.line.trim()}</li>;
	const entry: MemoryEntry = block;
	const change = (to: string | null, done: string) => doing(() => changeMemoryEntry(path, entry.line, to), done, t('没能改'));
	if (editing) {
		return (
			<li className="px-2 py-1" data-line={entry.line}>
				<OneLine
					first={entry.text}
					onCancel={() => setEditing(false)}
					onDone={async (text) => {
						if (await change(entryLine({ ...entry, text }), t('改好了'))) setEditing(false);
					}}
				/>
			</li>
		);
	}
	return (
		<li className={cn('memory-entry group grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-sm px-2 py-1.5 transition-colors hover:bg-(--retainnote-hover)', flashed && 'bg-accent')} data-line={entry.line} data-status={entry.status ?? ''}>
			<div className="grid min-w-0 gap-0.5">
				<span className="memory-entry-text text-(length:--retainnote-fs-ui) leading-relaxed text-foreground">{entry.text}</span>
				<span className="flex flex-wrap items-center gap-x-2 text-(length:--retainnote-fs-caption) text-muted-foreground">
					{entry.date && <span>{entry.date}</span>}
					{entry.status && <span className={cn('memory-entry-status rounded-xs px-1 py-px', entry.status === 'unconfirmed' ? 'border border-dashed border-border' : 'bg-(--retainnote-hover)')}>{entry.status === 'confirmed' ? t('已确认') : t('待确认')}</span>}
					{entry.source && <SourceLink id={entry.source} sources={sources} />}
					{entry.notes.map((note) => (
						<span key={note}>{note}</span>
					))}
				</span>
			</div>
			<span className="flex gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
				{entry.status === 'unconfirmed' && (
					<RowAction label={t('确认')} className="memory-confirm" onClick={() => void change(entryLine({ ...entry, status: 'confirmed' }), t('标成已确认了'))}>
						<Check aria-hidden className="size-3.5" />
					</RowAction>
				)}
				<RowAction label={t('改')} className="memory-edit" onClick={() => setEditing(true)}>
					<Pencil aria-hidden className="size-3.5" />
				</RowAction>
				<RowAction label={t('归档：放一边，不再告诉 AI')} className="memory-archive" onClick={() => void doing(() => archiveMemoryEntry(path, entry.line), t('归档了：在「已归档」里能放回去'), t('没能归档'))}>
					<Archive aria-hidden className="size-3.5" />
				</RowAction>
				<RowAction label={t('删除')} className="memory-delete" onClick={() => window.confirm(t('删除这条记忆？\n{text}\n（在「改动记录」里能撤销）', { text: entry.text })) && void change(null, t('删掉了'))}>
					<Trash2 aria-hidden className="size-3.5" />
				</RowAction>
			</span>
		</li>
	);
}

/** One line typed: Enter takes it, Esc gives up. */
function OneLine({ first = '', placeholder, onDone, onCancel }: { first?: string; placeholder?: string; onDone(text: string): Promise<void>; onCancel(): void }) {
	const [text, setText] = useState(first);
	return (
		<input
			className="memory-line-input h-8 w-full rounded-md border border-ring bg-background px-2.5 text-(length:--retainnote-fs-ui) outline-none"
			autoFocus
			value={text}
			placeholder={placeholder}
			onChange={(event) => setText(event.target.value)}
			onBlur={() => !text.trim() && onCancel()}
			onKeyDown={(event) => {
				if (event.key === 'Escape') {
					event.preventDefault();
					event.stopPropagation();
					onCancel();
				} else if (event.key === 'Enter' && !event.nativeEvent.isComposing && text.trim()) {
					event.preventDefault();
					void onDone(text.trim());
				}
			}}
		/>
	);
}

/** 新建文件: its name typed (projects/hf, lessons…), .md added. */
function NewFile({ onDone, onCancel }: { onDone(path: string): Promise<void>; onCancel(): void }) {
	return (
		<div className="grid gap-1">
			<OneLine
				placeholder={t('文件名，比如 projects/hf 或 lessons，回车建好')}
				onCancel={onCancel}
				onDone={(name) => onDone(/\.md$/iu.test(name) ? name : `${name}.md`)}
			/>
			<span className="px-1 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('一个项目或一类经验一个文件；在「目录」里留一行指过去，AI 才知道去读。')}</span>
		</div>
	);
}

/** 改动记录: every change, the latest first, who made it, when, the lines; 撤销 (one changed since: 还是撤销, asked first). */
function History({ changes, sources, doing }: { changes: MemoryChange[]; sources: Sources; doing: Doing }) {
	if (!changes.length) return <p className="text-(length:--retainnote-fs-ui) text-muted-foreground">{t('还没有改动。AI 记的、整理改的、你改的，都会列在这里，每一次都能撤销。')}</p>;
	return (
		<ul id="memory-history" className="grid gap-2">
			{changes.map((change) => (
				<li key={change.id} className="memory-change grid gap-1.5 rounded-lg border border-border px-3 py-2" data-by={change.by}>
					<div className="flex items-baseline gap-2 text-(length:--retainnote-fs-caption) text-muted-foreground">
						<span className="rounded-xs bg-(--retainnote-hover) px-1.5 py-0.5 text-foreground">{BY[change.by]()}</span>
						<span>{at(change.at)}</span>
						<span>{fileName(change.path)}</span>
						{change.conversation && <SourceLink id={change.conversation} sources={sources} />}
						<span className="ml-auto flex-none">
							{change.undone ? (
								<span>{t('已撤销')}</span>
							) : change.by === 'undo' ? null : change.canUndo ? (
								<Button type="button" variant="ghost" size="sm" className="memory-undo h-6 gap-1 px-1.5 text-(length:--retainnote-fs-caption)" onClick={() => void doing(() => undoMemoryChange(change.id), t('撤销了'), t('没能撤销'))}>
									<Undo2 aria-hidden className="size-3" />
									{t('撤销')}
								</Button>
							) : (
								<Button
									type="button"
									variant="ghost"
									size="sm"
									className="memory-undo-anyway h-6 px-1.5 text-(length:--retainnote-fs-caption)"
									title={t('这个文件在这之后又改过')}
									onClick={() => window.confirm(t('{path} 在这之后又改过。还是恢复成这次改动之前的样子？之后的改动会一起丢掉（这一步也能再撤销）。', { path: change.path })) && void doing(() => undoMemoryChange(change.id, true), t('恢复了'), t('没能恢复'))}
								>
									{t('之后又改过 · 还是撤销')}
								</Button>
							)}
						</span>
					</div>
					<Lines removed={change.removed} added={change.added} />
				</li>
			))}
		</ul>
	);
}

/** 已归档: entries set aside, each where it was and when; 放回去. */
function Archived({ entries, doing }: { entries: ArchivedEntry[]; doing: Doing }) {
	if (!entries.length) return <p className="text-(length:--retainnote-fs-ui) text-muted-foreground">{t('没有归档的记忆。不想让 AI 再用、又不想删的，可以归档：放在这里，随时能放回去。')}</p>;
	return (
		<ul id="memory-archived" className="grid gap-1">
			{entries.map((entry) => {
				const parsed = blocksOf(entry.line)[0];
				return (
					<li key={entry.raw} className="memory-archived-entry group grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-sm px-2 py-1.5 hover:bg-(--retainnote-hover)">
						<div className="grid min-w-0 gap-0.5">
							<span className="text-(length:--retainnote-fs-ui) leading-relaxed text-foreground">{parsed?.kind === 'entry' ? parsed.text : entry.line}</span>
							<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('{day} 从「{file}」归档', { day: entry.day, file: fileName(entry.from) })}</span>
						</div>
						<Button type="button" variant="ghost" size="sm" className="memory-restore h-6 px-1.5 text-(length:--retainnote-fs-caption)" onClick={() => void doing(() => restoreMemoryEntry(entry.raw), t('放回「{file}」了', { file: fileName(entry.from) }), t('没能放回去'))}>
							{t('放回去')}
						</Button>
					</li>
				);
			})}
		</ul>
	);
}

/** Something done, then the memory read again, what it says said (MemorySettings' `doing`). */
type Doing = (run: () => Promise<unknown>, done: string, fallback: string) => Promise<boolean>;
