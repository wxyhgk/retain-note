import { shownKey } from '../../common/shortcuts';
import { useEffect, useRef, useState } from 'react';

import { locale, t } from '@blog/i18n/index.mjs';
import { searchArticleFiles, searchArticles, searchDrive } from '../../api/client';
import { searchMeaning, type SemanticHit } from '../../api/semantic';
import type { ArticleSummary } from '../../types';
import { filterArticles } from '../../pages/tree/page-tree';
import { fuzzyFilter, fuzzyMarks, prepareFuzzy } from '../../common/fuzzy-find';
import { fileSize } from '@blog/markdown/files/file-kinds.mjs';
import { Finder, type FinderRow } from './Finder';
import { mentionDates } from '../../editor/mention-dates';
import { recentAmong, recentTimes } from '../../state/recent-pages';
import { dayGroup, shortDay } from '../../common/days';
import { FindFilters, filterLines, filtering, NO_FILTER, type FindFilter } from './FindFilters';
import type { HeadingAnchor } from '@blog/markdown/articles/heading-anchors.mjs';

/** What the quick find needs from the RetainNote around it. */
export type QuickFindHost = {
	/** The articles, to offer before anything is typed and to match titles at once. */
	articles(): ArticleSummary[];
	/** Opens an article; `text` is what was searched for, to show where it is. */
	open(slug: string, text?: string): void;
	/** `open`, in a tab of its own (the tab strip's ＋). */
	openInNewTab(slug: string, text?: string): void;
	/** 在旁边打开 (⌘↵): an article in the column beside the article open. */
	openBeside?(slug: string, list?: string[]): void;
	/** Shows a file of the drive (资料库) that was found. */
	openDriveFile(path: string): void;
	/** Opens a file attached to a page (`assets/a.pdf` of it) whose words were found: the page, then the file. */
	openArticleFile(slug: string, path: string): void;
	/** Shows a conversation of the AI panel (按意思搜 finds them too). */
	openChat(id: string): void;
	/** 设置 › AI › 按意思搜, for want of a model to search with. */
	openSearchSettings(): void;
	/** What can be run from here (`> …`, as Emacs's M-x): the plugins', the apps', the RetainNote's. */
	commands(): Promise<QuickCommand[]>;
	/** A page's headings, with the blog's ids for them (`页面#标题` when linking). */
	headings?(slug: string): Promise<HeadingAnchor[]>;
	/** The page open: not among those opened last (最近打开) offered before anything is typed. */
	current?(): string | null;
};

/** A command ⌘K runs: what it says, its mark, its keys (if it has some). */
export type QuickCommand = { key: string; label: string; icon?: string; hint?: string; run(): void };

/** What was picked when an article was asked for: one there is, or a new page under the open one, of this title. */
export type Picked = { slug: string; heading?: { id: string; text: string } } | { create: string };

/** What `@` puts in (`mention`): a page, a file of the open article, a file of the drive (copied into it), a date. */
export type Mentioned = { slug: string } | { file: string } | { drive: string } | { date: string };

/**
 * ⌘K, as Notion's search (`find`); or asked which article (`pick`: to link, a new one made by its title), or where pages
 * go (`place`: a page's folder name, '' for the top unless `top` is false; not `excluded`, the pages moved and those under them). `done` hears
 * what was taken, or null when given up.
 */
export type QuickFindAsk = { round: number; host: QuickFindHost } & (
	| { mode: 'find' }
	| { mode: 'pick'; current?: string | null; done(picked: Picked | null): void }
	| { mode: 'place'; excluded: Set<string>; placeholder: string; top?: boolean; databases?: boolean; done(parent: string | null): void }
	| { mode: 'mention'; files: Array<{ path: string; size?: number }>; done(picked: Mentioned | null): void }
);

/**
 * An article, a file of the drive (`drivePath`), a file of the open article (`file`), the row making a page (`create`),
 * where pages go (`place`), or a command.
 */
type Row = FinderRow & { slug: string; text?: string; drivePath?: string; attached?: string; file?: string; create?: string; place?: string; command?: string; chat?: string; settings?: boolean; date?: string; heading?: { id: string; text: string }; modified?: number };

/** How many pages opened last ⌘K lists (`@` and the like list 8). */
const RECENT = 20;

/** Where, in what is typed to link a page, its heading begins (`页面#标题`); -1 when not asked for. */
const headingMark = (query: string) => query.search(/[#＃]/u);

/** What is typed to find commands, as in VS Code: `>` and their words. */
const COMMANDS = '>';

/** A line the server found the words on (cut round them), what it marks in it, and the first of them, to show where it is. */
function foundLine(line: { text: string; ranges?: Array<[number, number]> } | undefined, wanted: string): Pick<Row, 'snippet' | 'snippetMarks' | 'text'> {
	if (!line) return {};
	const first = line.ranges?.[0];
	return { snippet: line.text, snippetMarks: line.ranges, text: first ? line.text.slice(first[0], first[1]) : wanted };
}

/** An article's row; duplicate titles get their parent path so they can be distinguished. */
const article = (entry: { slug: string; title: string; icon?: string; modified?: number }, query = '', where?: string): Row => ({
	key: `a:${entry.slug}`,
	slug: entry.slug,
	title: entry.title,
	icon: entry.icon ?? '',
	...(where ? { where } : {}),
	...(entry.modified === undefined ? {} : { modified: entry.modified, when: shortDay(entry.modified), whenTitle: t('编辑于 {time}', { time: new Date(entry.modified).toLocaleString(locale()) }) }),
	...(query.trim() ? { marks: fuzzyMarks(query, entry.title) } : {}),
});

/** A passage's words on a line: Markdown's marks taken out, spaces made one. */
const passageLine = (passage: string) =>
	passage
		.replace(/^#{1,6}\s+/gmu, '')
		.replace(/[*_`>~]+/gu, '')
		.replace(/\s+/gu, ' ')
		.trim();

/**
 * What the page is shown at once a passage is opened: its heading (the editor finds the block holding it), or, under
 * none, the first words of its first line of plain text (a formula, a link, a picture are not as written there).
 */
function whereIn(hit: SemanticHit): string {
	if (hit.heading) return hit.heading;
	const plain = hit.passage.split('\n').map((line) => line.trim()).find((line) => line && !/[$`[\]()<>|*_#]/u.test(line));
	return plain ? plain.slice(0, 24) : '';
}

/** A passage found by its meaning, as a line: where it is (a page › its heading, a drive file, a conversation), its words. */
function meaningRow(hit: SemanticHit, index: number, icons: Map<string, string>): Row {
	const words = passageLine(hit.passage);
	const shared = { key: `m:${index}:${hit.kind}:${hit.slug ?? hit.path ?? hit.chat}`, snippet: words.length > 180 ? `${words.slice(0, 180)}…` : words, long: true };
	if (hit.kind === 'drive') return { ...shared, slug: '', drivePath: hit.path, drive: true, title: hit.title, icon: '▢' };
	if (hit.kind === 'chat') return { ...shared, slug: '', chat: hit.chat, title: hit.title || t('AI 对话'), icon: '◇' };
	return { ...shared, slug: hit.slug ?? '', text: whereIn(hit), title: hit.heading ? `${hit.title} › ${hit.heading}` : hit.title, icon: icons.get(hit.slug ?? '') ?? '' };
}

/** Titles match as they are typed; the text (and the drive's files) is asked of the server a moment later. */
export function QuickFindDialog({ ask, onClose }: { ask: QuickFindAsk; onClose(): void }) {
	const { host } = ask;

	/** The pages a page is under, as a path: `项目 › 方法`; empty at the top. */
	function pathOf(slug: string): string {
		const bySlug = new Map(host.articles().map((entry) => [entry.slug, entry]));
		const titles: string[] = [];
		const seen = new Set<string>();
		for (let at = bySlug.get(slug)?.parent; at && bySlug.has(at) && !seen.has(at); at = bySlug.get(at)?.parent) {
			seen.add(at);
			titles.unshift(bySlug.get(at)!.title);
		}
		return titles.join(' › ');
	}

	const commands = useRef<QuickCommand[]>([]);
	/** The headings of the pages asked about after `#`, by page (asked of the server once). */
	const headingsOf = useRef(new Map<string, HeadingAnchor[] | 'asking'>());

	/** Linking a page: `页面#标题`: the headings of the page named (`#` alone: the open one's), those matching what follows. */
	function headingRows(query: string): Row[] {
		if (ask.mode !== 'pick') return [];
		const at = headingMark(query);
		const named = query.slice(0, at).trim();
		const wanted = query.slice(at + 1).trim();
		const page = named ? filterArticles(host.articles(), named)[0] : host.articles().find((entry) => entry.slug === ask.current);
		if (!page) return [];
		const known = headingsOf.current.get(page.slug);
		if (!known || known === 'asking') {
			if (!known) askHeadings(page.slug);
			return [{ key: 'h:asking', slug: '', title: t('正在读「{title}」的标题…', { title: page.title }), icon: '…' }];
		}
		const headings = fuzzyFilter(known, wanted, { title: (heading) => heading.text });
		return headings.map((heading) => ({
			key: `h:${page.slug}:${heading.id}`,
			slug: page.slug,
			heading: { id: heading.id, text: heading.text },
			title: heading.text,
			icon: '#',
			snippet: page.title,
			...(wanted ? { marks: fuzzyMarks(wanted, heading.text) } : {}),
		}));
	}

	/** A page's headings asked for; once they come, what is offered for what is typed shown anew. */
	function askHeadings(slug: string): void {
		if (!host.headings) return;
		headingsOf.current.set(slug, 'asking');
		host.headings(slug).then(
			(headings) => headingsOf.current.set(slug, headings.filter((heading) => heading.top)),
			() => headingsOf.current.set(slug, []),
		).then(() => {
			setQuery((now) => {
				if (headingMark(now) >= 0) {
					const next = atOnce(now.trim());
					setRows(next);
					setSelected(next[0]?.key ?? '');
				}
				return now;
			});
		});
	}
	/** ⌘K searching by meaning (按意思), not by the words typed: notes, the drive's files, the AI's conversations. */
	const [meaning, setMeaning] = useState(false);
	/** What the search by meaning says at the foot: indexing still going on, nothing set, an error. */
	const [meaningNote, setMeaningNote] = useState('');
	const [searching, setSearching] = useState(false);
	const [textBusy, setTextBusy] = useState(false);
	const [partial, setPartial] = useState(false);
	const [semanticFailed, setSemanticFailed] = useState(false);
	const [commandState, setCommandState] = useState<'loading' | 'ready' | 'failed'>('loading');
	const [commandAttempt, retryCommands] = useState(0);
	const [attempt, retrySearch] = useState(0);

	/** What is offered for `query` at once: where pages can go, the commands, or the titles (and, asked to link, the page to make). */
	function atOnce(query: string, byMeaning = meaning): Row[] {
		// By meaning: nothing until the server answers (a title holding the words typed is not what was asked).
		if (ask.mode === 'find' && byMeaning && !query.startsWith(COMMANDS)) return [];
		if (ask.mode === 'find' && query.startsWith(COMMANDS)) {
			const wanted = query.slice(COMMANDS.length).trim();
			// What has the words as typed, in the order the commands are given (an app opened before what it offers); then
			// what only its pinyin or initials find, best first.
			const words = wanted.toLocaleLowerCase('zh-CN').split(/\s+/u).filter(Boolean);
			const typed = commands.current.filter((command) => words.every((word) => command.label.toLocaleLowerCase('zh-CN').includes(word)));
			const byPinyin = fuzzyFilter(commands.current, wanted, { title: (command) => command.label }).filter((command) => !typed.includes(command));
			return [...typed, ...byPinyin].map((command) => ({
				key: `c:${command.key}`,
				slug: '',
				title: command.label,
				icon: command.icon ?? '›',
				snippet: command.hint,
				command: command.key,
				...(wanted ? { marks: fuzzyMarks(wanted, command.label) } : {}),
			}));
		}
		if (ask.mode === 'place') {
			// `top` false (blocks moved to a page: 移到…): no 最上层, which is no page.
			const top: Row[] = query || ask.top === false ? [] : [{ key: 'p:', slug: '', title: t('最上层'), icon: '⇱', place: '', snippet: t('不放在任何页面下面') }];
			const pages = filterArticles(host.articles(), query).filter((entry) => !ask.excluded.has(entry.slug));
			const isDatabase = (entry: ArticleSummary) => entry.type === 'database';
			const where = (entry: ArticleSummary) => [isDatabase(entry) ? t('数据库') : '', pathOf(entry.slug)].filter(Boolean).join(' · ');
			const row = (entry: ArticleSummary): Row => ({ ...article(entry, query), key: `p:${entry.slug}`, place: entry.slug, snippet: where(entry) || undefined });
			if (ask.databases && !query) return [...pages.filter(isDatabase).map(row), ...top, ...pages.filter((entry) => !isDatabase(entry)).map(row)];
			return [...top, ...pages.map(row)];
		}
		if (ask.mode === 'pick' && headingMark(query) >= 0) return headingRows(query);
		const allArticles = host.articles();
		const named = new Map<string, number>();
		for (const entry of allArticles) named.set(entry.title, (named.get(entry.title) ?? 0) + 1);
		// One at the top with another of its title: its folder name says which.
		const row = (entry: ArticleSummary) => article(entry, query, pathOf(entry.slug) || (named.get(entry.title)! > 1 ? entry.slug : undefined));
		// From Ramet: packages/web/src/editor/mention-sources.ts (`recent`; AGPL). Nothing typed: the pages opened last on
		// this machine first, under 最近打开, then the others, under 页面 (and, for `@`, the open page's files between).
		const recent = query ? [] : recentAmong(allArticles, { except: host.current?.() ?? (ask.mode === 'pick' ? ask.current : null) ?? null, ...(ask.mode === 'find' ? { count: RECENT } : {}) });
		const opened = ask.mode === 'find' ? recentTimes() : {};
		const recentSlugs = new Set(recent.map((entry) => entry.slug));
		// ⌘K lists them by the day they were opened, as Notion's search does.
		const recentRows: Row[] = recent.map((entry) => {
			const time = opened[entry.slug];
			if (time === undefined) return { ...row(entry), group: t('最近打开') };
			const group = dayGroup(time);
			return { ...row(entry), group, when: group === t('今天') || group === t('昨天') ? undefined : shortDay(time), whenTitle: t('打开于 {time}', { time: new Date(time).toLocaleString(locale()) }) };
		});
		const found = filterArticles(allArticles, query)
			.filter((entry) => !recentSlugs.has(entry.slug))
			.map((entry): Row => (recent.length ? { ...row(entry), group: t('页面') } : row(entry)));
		// `@`: the open article's files first (those named so, typed), then the pages.
		if (ask.mode === 'mention') {
			const name = (path: string) => path.split('/').pop() ?? path;
			const files = fuzzyFilter(ask.files, query, { title: (entry) => name(entry.path), hint: (entry) => entry.path })
				.map((entry): Row => ({ key: `f:${entry.path}`, slug: '', file: entry.path, title: name(entry.path), ...(query ? { marks: fuzzyMarks(query, name(entry.path)) } : {}), icon: '▢', snippet: entry.size === undefined ? t('这篇的文件') : t('这篇的文件 · {size}', { size: fileSize(entry.size) }) }));
			// 今天, 明天, 昨天 (`@jt`, `@today`): first, once typed.
			const dates = mentionDates(new Date(), query).map((day): Row => ({ key: `t:${day.date}`, slug: '', date: day.date, title: day.label, icon: '◷', snippet: day.date }));
			return [...dates, ...recentRows, ...(recent.length ? files.map((entry) => ({ ...entry, group: t('这篇的文件') })) : files), ...found];
		}
		if (ask.mode !== 'pick' || !query || found.some((entry) => entry.title === query)) return [...recentRows, ...found];
		return [...found, { key: 'c:', slug: '', title: t('新建子页面「{query}」', { query }), icon: '＋', create: query }];
	}

	const [query, setQuery] = useState('');
	const commandMode = ask.mode === 'find' && query.trimStart().startsWith(COMMANDS);
	const [rows, setRows] = useState(() => atOnce(''));
	const [selected, setSelected] = useState(rows[0]?.key ?? '');
	/** ⌘K's 只搜标题, 排序, 编辑日期: over the titles and the text, not the commands nor what is found by meaning. */
	const [filter, setFilter] = useState<FindFilter>(NO_FILTER);
	const filterable = ask.mode === 'find' && !commandMode && !meaning;
	const shown = filterable ? filterLines(rows, filter) : rows;
	const focusField = () => document.querySelector<HTMLInputElement>('#quick-find-input')?.focus();
	// The line chosen left out or put elsewhere by the filter: the first of those shown.
	useEffect(() => setSelected(shown[0]?.key ?? ''), [filter]);
	useEffect(() => {
		if (shown.length && !shown.some((row) => row.key === selected)) setSelected(shown[0]!.key);
	}, [rows]);

	// The titles' pinyin worked out as it opens, not at the first key typed (kept for the next time).
	useEffect(() => {
		const timer = window.setTimeout(() => prepareFuzzy(host.articles().map((entry) => entry.title)));
		return () => window.clearTimeout(timer);
	}, []);

	// The commands, asked for as ⌘K opens: offered once `>` is typed.
	useEffect(() => {
		if (ask.mode !== 'find') return;
		let gone = false;
		setCommandState('loading');
		void host.commands().then((listed) => {
			if (gone) return;
			setCommandState('ready');
			commands.current = listed;
			setQuery((now) => {
				if (now.trim().startsWith(COMMANDS)) {
					const next = atOnce(now.trim());
					setRows(next);
					setSelected(next[0]?.key ?? '');
				}
				return now;
			});
		}, () => { if (!gone) setCommandState('failed'); });
		return () => {
			gone = true;
		};
	}, [commandAttempt]);

	function typed(value: string, semantic = meaning): void {
		if (ask.mode === 'find' && value.trimStart().startsWith(COMMANDS)) semantic = false;
		setMeaning(semantic);
		setQuery(value);
		const next = atOnce(value.trim(), semantic);
		setRows(next);
		setSelected((filterable ? filterLines(next, filter) : next)[0]?.key ?? '');
	}

	function switchCommands() {
		typed(commandMode ? query.trimStart().slice(1).trimStart() : COMMANDS + query.trimStart(), false);
		document.querySelector<HTMLInputElement>('#quick-find-input')?.focus();
	}

	/** 按意思 on or off (its button, or Tab in the field): what is shown for the words typed, found the other way. */
	function toggleMeaning(): void {
		setMeaningNote('');
		typed(commandMode ? query.trimStart().slice(1).trimStart() : query, !meaning);
	}

	// By meaning: asked of the server once typing pauses (each question costs the model a vector).
	useEffect(() => {
		const wanted = query.trim();
		setSemanticFailed(false);
		if (ask.mode !== 'find' || !meaning || !wanted || wanted.startsWith(COMMANDS)) {
			setSearching(false);
			return;
		}
		const controller = new AbortController();
		setSearching(true);
		const timer = window.setTimeout(() => {
			searchMeaning(wanted, controller.signal).then(
				(found) => {
					if (controller.signal.aborted) return;
					setSearching(false);
					const icons = new Map(host.articles().map((entry) => [entry.slug, entry.icon ?? '']));
					const next: Row[] = found.configured
						? found.results.map((hit, index) => meaningRow(hit, index, icons))
						: [{ key: 's:settings', slug: '', settings: true, icon: '⚙', title: t('按意思搜还没有设置向量模型'), snippet: t('在「设置 › AI › 按意思搜」里填一个 OpenAI 兼容的 /embeddings 接口（比如本机 Ollama 的 bge-m3）。按 ↵ 打开设置') }];
					setRows(next);
					setSelected(next[0]?.key ?? '');
					setMeaningNote(found.indexing ? (found.total ? t('还在建立索引（{done}/{total}），结果可能不全', { done: found.done, total: found.total }) : t('还在建立索引，结果可能不全')) : '');
				},
				(error: unknown) => {
					if (controller.signal.aborted) return;
					setSearching(false);
					setRows([]);
					setSemanticFailed(true);
					setMeaningNote(error instanceof Error ? error.message : t('没能按意思搜'));
				},
			);
		}, 300);
		return () => {
			window.clearTimeout(timer);
			controller.abort();
		};
	}, [query, meaning, attempt]);

	useEffect(() => {
		const wanted = query.trim();
		setTextBusy(false);
		setPartial(false);
		// 只搜标题: the titles are here already; what the text had found before it was chosen goes.
		if (ask.mode === 'find' && !meaning && filter.titles && !wanted.startsWith(COMMANDS)) return setRows(atOnce(wanted));
		if (ask.mode === 'place' || meaning || !wanted || wanted.startsWith(COMMANDS) || (ask.mode === 'pick' && headingMark(wanted) >= 0)) return;
		setTextBusy(true);
		const controller = new AbortController();
		let incomplete = false;
		const timer = window.setTimeout(() => {
			// The drive's files follow the articles; not offered when an article is asked for.
			const missed = () => { incomplete = true; return null; };
			const drive = ask.mode === 'pick' ? Promise.resolve(null) : searchDrive(wanted, controller.signal).catch(missed);
			// The files attached to the pages whose words hold it (a PDF, a Word file in a page's assets/), after the pages.
			const attached = ask.mode === 'find' ? searchArticleFiles(wanted, controller.signal).catch(missed) : Promise.resolve(null);
			const articles = searchArticles(wanted, controller.signal).then((results) => {
				if (controller.signal.aborted) return [];
				const allArticles = host.articles();
				const listed = atOnce(wanted).filter((row) => !row.create).map((row) => ({ ...row }));
				const create = atOnce(wanted).filter((row) => row.create);
				const seen = new Set(listed.map((row) => row.slug));
				for (const result of results) {
					const line = result.matches[0];
					const existing = listed.find((row) => row.slug === result.slug);
					if (existing && line && !existing.snippet) Object.assign(existing, foundLine(line, wanted));
					if (seen.has(result.slug)) continue;
					seen.add(result.slug);
					const duplicates = allArticles.filter((candidate) => candidate.title === result.title);
					listed.push({ ...article({ ...result, modified: allArticles.find((candidate) => candidate.slug === result.slug)?.modified }, wanted, duplicates.length > 1 ? pathOf(result.slug) || result.slug : undefined), ...foundLine(line, wanted) });
				}
				const next = [...listed, ...create];
				setRows(next);
				setSelected(current => next.some(row => row.key === current) ? current : next[0]?.key ?? '');
				return results;
			}, () => { incomplete = true; return []; });
			void Promise.all([drive, articles, attached]).then(([found, articleResults, inPages]) => {
				if (controller.signal.aborted) return;
				setTextBusy(false);
				setPartial(incomplete);
				const articlesNow = host.articles();
				const titles = new Map(articlesNow.map((entry) => [entry.slug, entry.title]));
				const pageFiles: Row[] = (inPages?.results ?? []).map((result) => ({
					key: `af:${result.slug}/${result.path}`,
					slug: result.slug,
					attached: result.path,
					title: result.path.slice(result.path.lastIndexOf('/') + 1),
					where: t('「{page}」的附件', { page: titles.get(result.slug) || result.slug }),
					icon: '▢',
					snippet: result.snippet,
				}));
				if (inPages?.indexing) pageFiles.push({ key: 'n:attached-indexing', slug: '', title: t('页面的附件还在读文字，结果可能不全'), icon: '…' });
				const files: Row[] = (found?.results ?? []).map((result) => {
					const slash = result.path.lastIndexOf('/');
					return { key: `d:${result.path}`, slug: '', drivePath: result.path, drive: true, title: result.path.slice(slash + 1), icon: '▢', snippet: result.snippet ?? (slash > 0 ? t('资料库 / {folder}', { folder: result.path.slice(0, slash) }) : t('资料库')) };
				});
				if (found?.indexing) files.push({ key: 'n:indexing', slug: '', title: t('资料库还在建立文字索引，结果可能不全'), icon: '…' });
				setRows((before) => {
					return [...before.filter((row) => !row.attached && !row.drivePath), ...pageFiles, ...files];
				});
				if (!articleResults.length) setSelected(current => current || atOnce(wanted)[0]?.key || pageFiles[0]?.key || files[0]?.key || '');
			});
		}, 120);
		return () => {
			window.clearTimeout(timer);
			controller.abort();
		};
	}, [query, meaning, attempt, filter.titles]);

	function choose(key: string): void {
		const row = rows.find((entry) => entry.key === key);
		if (!row || (!row.slug && !row.drivePath && !row.file && !row.date && !row.create && !row.command && !row.chat && !row.settings && row.place === undefined)) return;
		onClose();
		if (row.settings) return host.openSearchSettings();
		if (row.chat) return host.openChat(row.chat);
		if (row.command) return commands.current.find((command) => command.key === row.command)?.run();
		if (ask.mode === 'mention') ask.done(row.date ? { date: row.date } : row.file ? { file: row.file } : row.drivePath ? { drive: row.drivePath } : { slug: row.slug });
		else if (ask.mode === 'place') ask.done(row.place ?? row.slug);
		else if (ask.mode === 'pick') ask.done(row.create ? { create: row.create } : row.heading ? { slug: row.slug, heading: row.heading } : { slug: row.slug });
		else if (row.drivePath) host.openDriveFile(row.drivePath);
		else if (row.attached) host.openArticleFile(row.slug, row.attached);
		else host.open(row.slug, row.text);
	}

	/** ⌘↵ on a page found: beside the article open (a page, not a file, a command or a conversation). */
	function chooseAside(key: string): void {
		const row = rows.find((entry) => entry.key === key);
		if (ask.mode !== 'find' || !host.openBeside || !row?.slug || row.drivePath || row.attached || row.command || row.chat || row.settings) return;
		onClose();
		host.openBeside(row.slug, [...new Set(rows.filter((entry) => entry.slug && !entry.drivePath && !entry.attached && !entry.command && !entry.chat && !entry.settings).map((entry) => entry.slug!))]);
	}

	/** ⌘-click on a page found: in a tab of its own. */
	function chooseNewTab(key: string): void {
		const row = rows.find((entry) => entry.key === key);
		if (!row?.slug || row.drivePath || row.attached || row.command || row.chat || row.settings) return choose(key);
		onClose();
		host.openInNewTab(row.slug, row.text);
	}

	return (
		<Finder
			id="quick-find-dialog"
			inputId="quick-find-input"
			icon="⌕"
			placeholder={
				ask.mode === 'place'
					? ask.placeholder
					: ask.mode === 'pick'
						? t('链接到哪个页面…（后面打 # 链到它的标题）')
						: ask.mode === 'mention'
							? t('插入页面或文件…（这篇的文件、页面、资料库）')
							: meaning
								? t('按意思搜笔记和资料库…（问一个问题也行）')
								: t('搜索页面和资料库…（输入 > 找命令）')
			}
			needle={meaning ? '' : commandMode ? query.trimStart().slice(1).trim() : undefined}
			busy={commandMode ? commandState === 'loading' : meaning ? searching : textBusy}
			failure={commandMode ? (commandState === 'failed' ? t('暂时无法加载命令') : '') :
				meaning ? (semanticFailed ? meaningNote : '') : partial ? t('部分内容搜索失败，结果可能不全') : ''}
			retry={() => commandMode ? retryCommands(n => n + 1) : retrySearch(n => n + 1)}
			aside={
				ask.mode === 'find' && (
					<div className="quick-find-modes" role="group" aria-label={t('搜索方式')}
						onKeyDown={event => { if (event.key === 'Enter' || event.key.startsWith('Arrow')) event.stopPropagation(); }}>
					<button id="quick-find-commands" type="button" aria-pressed={commandMode}
						title={t('命令（>）')} onClick={switchCommands}>{t('命令')}</button>
					<button
						id="quick-find-meaning"
						type="button"
						aria-pressed={meaning}
						title={t('按意思搜（Tab）：不要求字面一样，找意思相近的段落')}
						onClick={() => {
							toggleMeaning();
							document.querySelector<HTMLInputElement>('#quick-find-input')?.focus();
						}}
					>
						{t('按意思')}
					</button>
					</div>
				)
			}
			filters={filterable && <FindFilters filter={filter} onFilter={setFilter} done={focusField} />}
			onChooseNewTab={ask.mode === 'find' ? chooseNewTab : undefined}
			onTab={ask.mode === 'find' ? toggleMeaning : undefined}
			onChooseAside={ask.mode === 'find' && !commandMode && host.openBeside ? chooseAside : undefined}
			query={query}
			onQuery={typed}
			rows={shown}
			selected={selected}
			onSelected={setSelected}
			onChoose={choose}
			empty={meaning ? (searching ? t('正在按意思找…') : query.trim() ? meaningNote || t('没有找到意思相近的段落') : t('问一个问题，或者描述要找的内容')) : filterable && filtering(filter) && rows.length ? t('没有符合筛选的页面') : query.trim() ? t('没有找到') : t('还没有页面')}
			title={ask.mode === 'mention' ? t('插入') : t('搜索')}
			hint={
				<>
					<kbd>↑</kbd>
					<kbd>↓</kbd> {t('选择')} · <kbd>↵</kbd> {commandMode ? t('执行') : { find: t('打开'), pick: t('链接'), place: t('移动'), mention: t('插入') }[ask.mode]} · {ask.mode === 'find' && !commandMode && host.openBeside && <><kbd>{shownKey('Mod-Enter')}</kbd> {t('在旁边打开')} · <kbd>{shownKey(`Mod-${t('点击')}`)}</kbd> {t('新标签页')} · </>}{ask.mode === 'find' && <><kbd>Tab</kbd> {meaning ? t('按字') : t('按意思')} · </>}<kbd>Esc</kbd> {t('关闭')}
					{meaning && meaningNote && shown.length > 0 && <span id="quick-find-meaning-note" className="float-right">{meaningNote}</span>}
				</>
			}
			onClose={() => {
				onClose();
				if (ask.mode !== 'find') ask.done(null);
			}}
		/>
	);
}
