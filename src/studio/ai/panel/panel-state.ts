import { t } from '@blog/i18n/index.mjs';
import { parseGoalCommand, type GoalCommand } from '@blog/agents/goal.mjs';
import { splitQuiet } from '@blog/agents/quiet.mjs';
import { saidWhole } from '@blog/agents/telling.mjs';
import type { ConversationApi } from './conversation-api.ts';
import { followedAfter } from './panel-events.ts';
import type { AsideRecord, Conversation, ConversationEvent, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import type { AsideAsk } from './Aside.tsx';
import { ARTICLE_ADDRESS } from '@blog/markdown/articles/rules.mjs';
import type { MenuItem } from '../../common/context-menu.ts';
import { keepText, keptText, forget } from '../../common/kept.ts';
import type { ArticleSummary } from '../../types.ts';
import { createStore, type Store } from '../../shell/create-store.ts';
import type { ModelsHost } from '../../shell/dialogs/ModelsSettings.tsx';
import type { AutomationsAsk } from '../../shell/dialogs/AutomationsDialog.tsx';

// This module loads in node (tests/ai-panel-state.test.ts): what it takes of the browser and of the Studio's shell
// (dialogs, menus, storage, frames, timers) comes in through PanelServices; nothing of React or the page at its top.

/** What the AI panel needs of the Studio around it. */
export type AiPanelHost = {
	/** The article open, if one is. */
	article(): { slug: string; title: string } | null;
	/** The articles, to name one with @, and to show one the conversation names. */
	articles(): PageInfo[];
	/** Opens one of the articles (from AI 问答, back in the editor). */
	openArticle(slug: string): void;
	/** Opens one at lines `from`–`to` of its file (an AI's citation of them, `[slug#L12-L18]`), shown and marked. */
	openLines?(slug: string, from: number, to: number): void;
	/** Whether something is selected in the article open. */
	hasSelection(): boolean;
	/** The lines of the article selected (the article saved first, so they are the file's), and the words selected of them; null when none. */
	selection(): Promise<{ start: number; end: number; text: string; words?: string } | null>;
	/** `action`: a button in it (打开). */
	toast(message: string, action?: { label: string; run(): void }): void;
	/** Runs a command in the 终端 tab (an account's login). */
	runInTerminal(command: string): void;
	/** Puts Markdown in the article open, where its caret is, as blocks; false when no article is open. */
	insert(markdown: string): boolean;
	/** ⤢: the panel whole, in the middle (AI 问答); ⤡: back in the side. */
	openWhole?(): void;
	closeWhole?(): void;
	/** 显示方式 (侧栏, 悬浮, 全屏) under `anchor`: whether it is whole now, and how to make it so. */
	layout?(anchor: HTMLElement, now: { full: boolean; whole(): void }): void;
	/** Another conversation shown (chosen, begun): the one AI 问答 lists as shown. */
	followed?(id: string): void;
	/** The conversation shown was given a title, or spoken in (listed anew). */
	changed?(id: string): void;
	/** Its turn is over (done, stopped, failed): what it changed on disk meanwhile can be looked over now. */
	turnOver?(): void;
	/**
	 * What the author is wanted for, in the conversation shown: it waits for them (leave asked, a question), or its turn
	 * is over; null when nothing. Said to them where they are when the panel is not in sight (ai-chat.ts).
	 */
	attention?(what: { kind: 'asking' | 'done'; title: string } | null): void;
};

/** Where the panel's choices are kept (the AI, the conversation left open, the options, the models starred). */
export type ChoiceStorage = {
	get(key: string): string | null;
	/** null: let go. */
	set(key: string, value: string | null): void;
};

/** This browser's (common/kept.ts): reading gives null and writing does nothing where storage is refused. */
export const keptChoices: ChoiceStorage = {
	get: keptText,
	set: (key, value) => (value === null ? forget(key) : keepText(key, value)),
};

/**
 * What the panel opens and uses of the Studio's shell and of the browser: the dialogs, the menu, storage, frames and
 * timers. ai-panel.ts gives the Studio's (the same in its window and in a window of its own); a test, stand-ins.
 */
export type PanelServices = {
	/**
	 * 回到这里，改一改再问 asked (shell/dialogs/ask.ts askRewind): `turns` said from there on, `files` the AI changed since.
	 * Resolves with the files put back too (`files`), only what was said (`talk`), or not (null).
	 */
	askRewind(turns: number, files: string[]): Promise<'files' | 'talk' | null>;
	/** 搜索对话 (shell/dialogs/ask.ts searchChats): the one chosen shown by `open`. */
	searchChats(open: (id: string) => void): void;
	/**
	 * 整理成笔记 (shell/dialogs/ask.ts askOrganize): how (摘要, 详细, 问答) and under which page (`parent` first; '' the top);
	 * null when given up.
	 */
	askOrganize(ask: { title: string; pages: PageInfo[]; parent: string }): Promise<{ style: OrganizeStyle; parent: string } | null>;
	/** 定时任务 (shell/dialogs/ask.ts scheduledTasks): a run's conversation shown by `open`; a new task's AI the panel's. */
	scheduledTasks(ask: AutomationsAsk): void;
	/** 导入其他 AI 的对话 (shell/dialogs/ask.ts importChats): `done` given the conversations imported, why the others were not. */
	importChats(done: (ids: string[], failed: string[]) => void): void;
	/** ⚙: 设置 › AI › 模型和账号. */
	openModels(): void;
	/** 设置 › AI › 记忆 (shell/dialogs/ask.ts openMemory): the AIs' memory, at the file `path` and its entry `line`. */
	openMemory(path?: string, line?: string): void;
	/** A menu under `anchor` (common/context-menu.ts). */
	showMenu(items: readonly MenuItem[], anchor: HTMLElement): void;
	/** Asked yes or no (window.confirm: a dialog of the system's in the Mac app). */
	confirm(message: string): boolean;
	storage: ChoiceStorage;
	/** Told each time the selection in the page changes (the document's selectionchange). */
	onSelectionChange(listener: () => void): void;
	/** `run` before the next frame is drawn (requestAnimationFrame). */
	nextFrame(run: () => void): void;
	/** `run` every `ms` until the function returned is called (setInterval). */
	every(run: () => void, ms: number): () => void;
};

export type ArticleRef = { slug: string; title: string };
/** An article as the panel shows one it names: its link, and what its card says of it as the pointer rests on it. */
export type PageInfo = ArticleRef & Pick<ArticleSummary, 'icon' | 'parent' | 'description' | 'pubDate' | 'tags' | 'draft' | 'kind' | 'modified'>;

/** What the panel shows (AiPanel.tsx draws it). */
export type PanelState = {
	agents: Array<{ id: string; name: string; kind?: 'claude' | 'pi' | 'other' }>;
	/** The AI chosen for what is begun next. */
	agent: string;
	conversation: Conversation | null;
	items: ConversationItem[];
	/** A conversation being begun (said by `status` meanwhile). */
	starting: boolean;
	/** `retry`: what 重试 does after it (said again what failed, the last thing said, the AI started again). */
	status: { text: string; error: boolean; retry?: 'send' | 'last' | 'start' };
	/** Whole in the middle (AI 问答). */
	full: boolean;
	/** Floating over the Studio (显示方式 › 悬浮). */
	floating: boolean;
	/** What is told with what is said: the article open (unless left out), whether something is selected in it (and not left out); the articles named with @ are links in what is written. */
	article: ArticleRef | null;
	leftOut: string | null;
	selected: boolean;
	selectionLeftOut: boolean;
	/** What is typed. */
	draft: string;
	/** Asked to take the keys (focus): counted, so each ask is one. */
	focusAsked: number;
	/** The models starred in the model menu, first in it. */
	favorites: ModelChoice[];
	/** Gone on with by another service or AI (switchTo), until it can be spoken to. */
	switching: boolean;
	/** Pictures given with what is said next (pasted, dropped), shown small by `url`. */
	pictures: Picture[];
	/** Files given with what is said next (pasted, dropped): kept in the conversation's folder, their paths told the AI. */
	files: Attachment[];
	/** What was quoted of the conversation (Markdown, formulas as written), said before what is said next. */
	quotes: string[];
	/** What was pasted at length (a log, an output), a chip each: said after what is said next. */
	pastes: string[];
	/** Said while it worked, to one that cannot take words then: each said in turn once it is done. */
	queued: Said[];
	/**
	 * The model picker asked open (⌘/, 换个模型重试): what the model chosen is for, counted so each ask is one (0: not
	 * asked yet).
	 */
	picking: { purpose: 'switch' | 'retry'; at: number };
	/** 问问 asked beside the conversation shown, kept with it (each under the answer it was asked of). */
	asides: AsideRecord[];
	/** The 问问 card open (Aside.tsx): a new one, or one kept, opened again. */
	aside: AsideAsk | null;
};

export type Picture = { id: string; blob: Blob; url: string };
export type Attachment = { id: string; file: File };
/**
 * Something to say: the words, the articles named with @, the pictures and files (`kept`, `keptFiles`: sent before),
 * what was quoted and pasted; `alone`, told without where the author is (the article open, what is selected in it):
 * 整理成笔记's ask, which says where the note goes itself.
 */
export type Said = { id: string; text: string; mentions: ArticleRef[]; pictures: Picture[]; files: Attachment[]; quotes: string[]; pastes: string[]; kept?: string[]; keptFiles?: string[]; alone?: boolean };

/** Pasted text this long (lines, or characters) is a chip, not words in the input. */
export const PASTE_LINES = 10;
export const PASTE_CHARACTERS = 1500;

/** How big a picture given is sent at most, on its longer side (larger, it is made smaller first). */
const PICTURE_SIDE = 2000;

/** A picture as it is sent: as it is, or made smaller (a screen's screenshot is larger than an AI reads). */
async function fitted(file: Blob): Promise<Blob> {
	if (file.type === 'image/gif') return file;
	try {
		const bitmap = await createImageBitmap(file);
		const scale = Math.min(1, PICTURE_SIDE / Math.max(bitmap.width, bitmap.height));
		if (scale === 1 && file.size < 4 * 1024 * 1024) return file;
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(bitmap.width * scale);
		canvas.height = Math.round(bitmap.height * scale);
		canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
		const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
		return await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob ?? file), type, 0.9));
	} catch {
		return file;
	}
}

/**
 * A model as the model menu offers it: of which AI, run for which service (Claude Code's or pi's; null: the one the
 * conversation has), its value in the conversation's model option, its name.
 */
export type ModelChoice = { agent: string; provider: string | null; value: string; name: string };
/** The services the model menu lists for an AI: their models, whether they can be used (a key saved). */
export type MenuService = { id: string; name: string; usable: boolean; models: Array<{ value: string; name: string }> };

const CONVERSATION_KEY = 'studio.ai.conversation';
const AGENT_KEY = 'studio.ai.agent';
/** The options the author chooses (the model menu, the bars): who decides, which model, how hard it thinks. */
const SHOWN_OPTIONS = ['mode', 'model', 'thought_level'];
/** The options the author chose for an AI, given again to each conversation begun with it. */
const OPTIONS_KEY = (agent: string) => `studio.ai.options.${agent}`;

const FAVORITES_KEY = 'studio.ai.favorites';

function readFavorites(storage: ChoiceStorage): ModelChoice[] {
	try {
		const kept = JSON.parse(storage.get(FAVORITES_KEY) ?? '[]') as unknown;
		return Array.isArray(kept) ? kept.filter((entry): entry is ModelChoice => typeof entry?.agent === 'string' && typeof entry?.value === 'string' && typeof entry?.name === 'string') : [];
	} catch {
		return [];
	}
}

/**
 * The articles named in what is written (with @: a link to each, `[标题](/blog/slug/)`), each once, as the list has
 * them.
 */
export function mentionsIn(markdown: string, pages: ArticleRef[]): ArticleRef[] {
	const slugs = new Set([...markdown.matchAll(/\]\((\/(?:blog|wiki)\/[^)\s]+)\)/gu)].map((found) => ARTICLE_ADDRESS.exec(found[1]!)?.[2]).filter((slug): slug is string => Boolean(slug)));
	return pages.filter((page) => slugs.has(page.slug)).map(({ slug, title }) => ({ slug, title }));
}

const LEVEL_NAMES: Record<string, string> = { default: t('默认'), off: t('关'), minimal: t('最低'), low: t('低'), medium: t('中'), high: t('高'), xhigh: t('很高'), max: t('最高'), ultra: t('极限') };
/** How hard it thinks, as the Studio says it. */
export const levelName = (choice: { value: string; name: string }): string => LEVEL_NAMES[choice.value] ?? choice.name;

export const sameChoice = (one: ModelChoice, other: ModelChoice): boolean => one.agent === other.agent && (one.provider ?? '') === (other.provider ?? '') && one.value === other.value;

/** When a conversation was last spoken in: the time today, else the day (and the year, another year's). */
function when(iso: string | undefined): string {
	const date = new Date(iso ?? '');
	if (Number.isNaN(date.getTime())) return '';
	const now = new Date();
	const pad = (value: number) => String(value).padStart(2, '0');
	if (date.toDateString() === now.toDateString()) return t('今天 {time}', { time: `${pad(date.getHours())}:${pad(date.getMinutes())}` });
	return `${date.getFullYear() === now.getFullYear() ? '' : `${date.getFullYear()}-`}${date.getMonth() + 1}-${date.getDate()}`;
}

export type PanelActions = ReturnType<typeof createPanelState>['actions'];

/**
 * What the AI answered in the turn `id` is of (from what the author said before it to what they say next), its pieces
 * one after another: an answer split by the steps between them is copied whole (SiYuan's), not its last piece.
 */
export function turnAnswer(items: readonly ConversationItem[], id: string): string {
	const at = items.findIndex((item) => item.id === id);
	if (at < 0) return '';
	const said = (item: ConversationItem) => item.kind === 'user' && !item.steer;
	let from = at;
	while (from > 0 && !said(items[from - 1]!)) from -= 1;
	let to = at + 1;
	while (to < items.length && !said(items[to]!)) to += 1;
	return items
		.slice(from, to)
		.flatMap((item) => (item.kind === 'message' && item.text.trim() ? [item.text.trim()] : []))
		.join('\n\n');
}

/** 整理成笔记: how the conversation is made a note. */
export type OrganizeStyle = 'summary' | 'detailed' | 'qna';

/** The ways of 整理成笔记, as the dialog offers them and as the AI is asked (ReinAgent's three, the ideas of them). */
export const ORGANIZE_STYLES: Record<OrganizeStyle, { label: string; about: string; ask: string }> = {
	summary: {
		label: t('摘要'),
		about: t('只留结论和要点，几百字'),
		ask: '摘要式：只留下结论和要点，精简到几百字；推导只写关键的一两步。', // i18n-ignore: for the AI
	},
	detailed: {
		label: t('详细'),
		about: t('保留推导、数据和代码，分节组织'),
		ask: '详细式：保留对话里有用的全部内容（推导的每一步、数据、代码、计算的输入输出），按主题分节组织，结构清楚；去掉来回试错和闲话。', // i18n-ignore: for the AI
	},
	qna: {
		label: t('问答'),
		about: t('一问一答，每个问题一个小标题'),
		ask: '问答式：把对话改写成一问一答，每个问题是一个小标题（###），下面是整理好的回答。', // i18n-ignore: for the AI
	},
};

/** What the author said, whole (@blog/agents/telling.mjs: its JSDoc not read through the destructured parameter). */
const whole = saidWhole as (said: { text: string; quotes?: string[]; pastes?: string[] }) => string;

/** How much of a conversation goes with 整理成笔记's ask, at most (characters): the end of a longer one. */
const TRANSCRIPT_MAX = 80_000;

/**
 * What was said in a conversation, as 整理成笔记 gives it the AI: the author's words (with what they quoted and pasted)
 * and the answers, each marked whose (as 问问 is told it: @blog/agents/ai-aside.mjs); the steps between left out.
 */
export function transcriptOf(items: readonly ConversationItem[]): string {
	const lines: string[] = [];
	for (const item of items) {
		if (item.kind === 'user' && !item.steer) lines.push(`【作者】${whole({ text: item.text, quotes: item.quotes ?? [], pastes: item.pastes ?? [] })}`); // i18n-ignore: for the AI
		else if (item.kind === 'user') lines.push(`【作者插话】${item.text}`); // i18n-ignore: for the AI
		else if (item.kind === 'message' && item.text.trim()) lines.push(`【AI】${item.text.trim()}`); // i18n-ignore: for the AI
	}
	const told = lines.join('\n\n');
	return told.length > TRANSCRIPT_MAX ? `（前面还有，太长省略了）\n\n${told.slice(-TRANSCRIPT_MAX)}` : told; // i18n-ignore: for the AI
}

/** The page a conversation is about: the one open when the author last spoke (still there), else none (''). */
export function pageAbout(items: readonly ConversationItem[], pages: readonly ArticleRef[]): string {
	for (const item of [...items].reverse()) {
		const slug = item.kind === 'user' ? item.context?.articleSlug : null;
		if (slug && pages.some((page) => page.slug === slug)) return slug;
	}
	return '';
}

/**
 * 整理成笔记's ask: the conversation (`title`) made a note of the Studio's, by create_page under `parent` (null: at the
 * top), written as the notes are (blog/AGENTS.md and the skills: headings, formulas, molecules, code and outputs in
 * their blocks). What was said goes after it, pasted.
 */
export function organizeAsk(style: OrganizeStyle, title: string, parent: ArticleRef | null): string {
	return [
		`把下面这段对话「${title}」整理成一篇笔记，${ORGANIZE_STYLES[style].ask}`, // i18n-ignore: for the AI
		'',
		`- 用 create_page 新建一个页面（没有这个工具就用 \`retainnote create-page\` 命令），${parent ? `parent 是 ${parent.slug}（《${parent.title}》），放在它下面` : '不给 parent，放在最上层'}；标题你来起，说清内容，不要叫「对话整理」这类。`, // i18n-ignore: for the AI
		'- 正文照 blog/AGENTS.md 和技能里的笔记写法：分级标题；公式用 $…$ 和 $$…$$；对话里有分子结构、代码、计算的输入输出的，用对应的代码块放进去（见 notes-molecules、notes-calc-output 技能）。', // i18n-ignore: for the AI
		'- 写成笔记本身：不写「在对话中」「AI 说」「作者问」这类话；对话里错了又改正的，只写对的。', // i18n-ignore: for the AI
		'- 只新建这一个页面，别的页面不要动；写好后用 check_page 检查一遍，有问题就改。', // i18n-ignore: for the AI
		'- 最后用一句话告诉我新页面的标题。', // i18n-ignore: for the AI
		'',
		'对话记录在下面：【作者】是作者说的话，【AI】是回答。', // i18n-ignore: for the AI
	].join('\n');
}

/**
 * The AI panel's conversation and what goes with it: which AI, the conversation followed (@blog/agents/agent-sessions.mjs,
 * over the Agent Client Protocol), what is typed and told with it. The panel (AiPanel.tsx) draws `store`; its buttons
 * call `actions`. `api`: what it asks the server, `services`: what it uses of the shell and the browser (stand-ins in
 * a test: tests/ai-panel-state.test.ts). `models`, returned: what 设置 › AI › 模型和账号 asks of it (given to the
 * dialogs where it is made: wiring/ai-chat.ts, windows/window-main.ts).
 */
export function createPanelState(pane: HTMLElement, host: AiPanelHost, api: ConversationApi, services: PanelServices) {
	// The choices kept; where storage is refused (a private window), the panel starts afresh each visit.
	const remembered = (key: string): string | null => services.storage.get(key);
	const remember = (key: string, value: string | null): void => services.storage.set(key, value);
	const store: Store<PanelState> = createStore<PanelState>({
		agents: [],
		agent: '',
		conversation: null,
		items: [],
		starting: false,
		status: { text: '', error: false },
		full: false,
		floating: false,
		article: null,
		leftOut: null,
		selected: false,
		selectionLeftOut: false,
		draft: '',
		focusAsked: 0,
		favorites: readFavorites(services.storage),
		switching: false,
		pictures: [],
		files: [],
		quotes: [],
		pastes: [],
		queued: [],
		picking: { purpose: 'switch', at: 0 },
		asides: [],
		aside: null,
	});
	const get = store.get;
	const set = store.set;

	let unfollow: (() => void) | null = null;
	let starting: Promise<Conversation | null> | null = null;
	/** The AIs and conversations read (once; again after a failure): what is said waits for it. */
	let loading: Promise<void> | null = null;
	/** The conversation chosen being found, to be followed (open): what is said waits for it. */
	let showing: Promise<void> = Promise.resolve();
	/** A conversation was asked for (open, newChat): none is begun or taken up by itself once the list is read. */
	let asked = false;

	/** What 设置 › AI › 模型和账号 tells: a service saved for `agent`, for conversations begun with it from now on. */
	const modelsHost: ModelsHost = {
		runInTerminal: (command) => host.runInTerminal(command),
		saved(agent, name) {
			// What was saved is for conversations begun from now on: one begun with that AI, with it.
			if (get().agent === agent) beginAfresh();
			host.toast(name ? t('AI 面板的 {agent} 改用「{name}」', { agent: agent === 'pi' ? 'pi' : 'Claude Code', name }) : t('已保存'));
		},
	};

	function say(text: string, error = false, retry?: PanelState['status']['retry']): void {
		set({ status: { text, error, ...(retry ? { retry } : {}) } });
	}

	/** Its connection to the server gone (followConversation follows it again): said until it is back. */
	let lost = false;


	function load(): Promise<void> {
		loading ??= read();
		return loading;
	}

	async function read(): Promise<void> {
		try {
			const known = await api.listConversations();
			const chosen = remembered(AGENT_KEY);
			const agents = known.agents;
			set({ agents, agent: agents.some((agent) => agent.id === chosen) ? chosen! : agents.some((agent) => agent.id === known.default) ? known.default : (agents[0]?.id ?? '') });
			if (!agents.length) {
				say(t('没有能在面板里用的 AI'));
				return;
			}
			// The one left open, kept in chats/ across restarts.
			const kept = known.conversations.find((entry) => entry.id === remembered(CONVERSATION_KEY));
			// Spoken to while the list was read, or one asked for (open, newChat): that one is the one.
			if (get().conversation || starting || asked) return;
			if (kept) follow(kept);
			else void begin();
		} catch (error) {
			loading = null;
			say(error instanceof Error ? error.message : t('读不到 AI 列表'));
		}
	}

	/** A new conversation with the AI chosen, in the article open; the one before goes on in the list. */
	function begin(): Promise<Conversation | null> {
		const agent = get().agent;
		follow(null);
		set({ starting: true });
		say(t('正在启动 {name}…', { name: get().agents.find((entry) => entry.id === agent)?.name ?? 'AI' }));
		// Listed (AI 问答) once something is said in it, not before.
		const started = api.startConversation(agent).then(chosenAgain).then(
			(made) => {
				if (starting === started) {
					starting = null;
					set({ starting: false });
					follow(made);
				}
				return made;
			},
			(error: unknown) => {
				if (starting === started) {
					starting = null;
					set({ starting: false });
				}
				say(error instanceof Error ? error.message : t('没能启动'), true, 'start');
				return null;
			},
		);
		starting = started;
		return started;
	}

	/** Another conversation begun; the one shown, never spoken to, let go (no empty 新对话 left behind). */
	function beginAfresh(): Promise<Conversation | null> {
		const { conversation, items } = get();
		const unused = conversation && !items.length ? conversation : null;
		const made = begin();
		if (unused) void api.closeConversation(unused.id).catch(() => {});
		return made;
	}

	/** A conversation just begun, given the options the author chose last time for its AI (those it still has). */
	async function chosenAgain(made: Conversation): Promise<Conversation> {
		let chosen: Record<string, string> = {};
		try {
			chosen = JSON.parse(remembered(OPTIONS_KEY(made.agent.id)) ?? '{}') as Record<string, string>;
		} catch {
			// Kept wrong: as the AI offers them.
		}
		let now = made;
		for (const option of made.configOptions) {
			const value = chosen[option.id];
			if (typeof value !== 'string' || value === option.currentValue || !SHOWN_OPTIONS.includes(option.category ?? option.id)) continue;
			const choices = (option.options ?? []).flatMap((entry) => ('options' in entry ? entry.options : [entry]));
			if (!choices.some((choice) => choice.value === value)) continue;
			now = await api.setConversationOption(made.id, option.id, value).catch(() => now);
		}
		return now;
	}

	/** Shows `next` (or nothing yet), following it. */
	function follow(next: Conversation | null): void {
		unfollow?.();
		unfollow = null;
		set({ conversation: next, items: [], asides: [], aside: null });
		remember(CONVERSATION_KEY, next?.id ?? null);
		if (next) host.followed?.(next.id);
		sessionSaid();
		if (next) unfollow = api.followConversation(next.id, receive);
	}

	/** Words streaming in, by item: drawn once a frame, not once a piece. */
	const pieces = new Map<string, string>();
	let framed = false;
	function flushPieces(): void {
		framed = false;
		if (!pieces.size) return;
		set({ items: get().items.map((item) => (pieces.has(item.id) && 'text' in item ? { ...item, text: item.text + pieces.get(item.id)! } : item)) });
		pieces.clear();
	}

	function receive(event: ConversationEvent): void {
		if (event.type !== 'append') flushPieces();
		// What it shows of the conversation (its items, the 问问 kept with it), as the event changes it.
		const was = get();
		const change = followedAfter(was, event);
		if (change) set(change);
		switch (event.type) {
			case 'all':
				lost = false;
				break;
			case 'lost':
				lost = true;
				break;
			case 'item': {
				const { conversation } = get();
				// Something said: the conversation is listed now.
				if (event.item.kind === 'user' && conversation) host.changed?.(conversation.id);
				break;
			}
			case 'append':
				pieces.set(event.id, (pieces.get(event.id) ?? '') + event.text);
				if (!framed) {
					framed = true;
					services.nextFrame(flushPieces);
				}
				return;
			case 'session': {
				const before = was.conversation;
				if (before?.id === event.session.id && (before.title !== event.session.title || before.updated !== event.session.updated)) host.changed?.(event.session.id);
				if (before?.state === 'running' && event.session.state === 'running') runningSince ??= Date.now();
				if (before?.state !== 'running' && event.session.state === 'running') runningSince = Date.now();
				if (before?.state === 'running' && event.session.state !== 'running') {
					runningSince = null;
					host.turnOver?.();
					// A scheduled task's run that found nothing ([quiet]): not called for.
					const answer = get().items.findLast((item) => item.kind === 'message');
					const quiet = answer?.kind === 'message' && splitQuiet(answer.text).quiet;
					if ((event.session.state === 'idle' || event.session.state === 'saved') && !quiet) host.attention?.({ kind: 'done', title: event.session.title || t('AI 做完了') });
					// Its turn over: what was said meanwhile, said now.
					const [next, ...rest] = get().queued;
					if (next && event.session.state === 'idle') {
						set({ queued: rest });
						void send(next);
					}
				}
				break;
			}
		}
		sessionSaid();
	}

	/** The status line, as the conversation is. */
	/** Since when its turn has gone on (said in the status, and ticked); null when it is not at work. */
	let runningSince: number | null = null;
	let ticking: (() => void) | null = null;

	function sessionSaid(): void {
		const { conversation, items } = get();
		const running = conversation?.state === 'running';
		// What waits for the author, said to them if the panel is not in sight.
		const waiting = items.find(
			(item): item is Extract<ConversationItem, { kind: 'permission' | 'question' }> => (item.kind === 'permission' && !item.chosen) || (item.kind === 'question' && !item.answer),
		);
		if (waiting) host.attention?.({ kind: 'asking', title: waiting.kind === 'permission' ? waiting.title : waiting.message });
		// How long it has been at work: said each second, after the first few.
		if (running) {
			runningSince ??= Date.now();
			ticking ??= services.every(sessionSaid, 1000);
		} else if (ticking) {
			ticking();
			ticking = null;
		}
		if (lost) return say(t('和 RetainNote 服务器断开了，正在重新连上…'), true);
		if (conversation?.state === 'starting' && items.length) say(t('正在接上之前的对话（启动 {name}）…', { name: conversation.agent.name }));
		else if (conversation?.state === 'starting' || (!conversation && starting)) {
			// Said by begin().
		} else if (conversation?.state === 'failed') say(conversation.error || t('它停了'), true, items.some((item) => item.kind === 'user') ? 'last' : 'start');
		else if (conversation?.state === 'closed') say(t('这个对话停下了；再说话会接着聊'));
		else if (running) {
			// Subagents at work, counted: what is waited for.
			const agents = items.flatMap((item) => (item.kind === 'tool' && item.subagents ? item.subagents : [])).filter((agent) => agent.status === 'running' || agent.status === 'waiting').length;
			const seconds = Math.floor((Date.now() - (runningSince ?? Date.now())) / 1000);
			const lasted = seconds < 10 ? '' : seconds < 60 ? t('{seconds} 秒', { seconds }) : t('{minutes} 分 {seconds} 秒', { minutes: Math.floor(seconds / 60), seconds: String(seconds % 60).padStart(2, '0') });
			const said = agents ? t('正在做… · {count} 个子代理在跑', { count: agents }) : t('正在做…');
			if (get().status.text !== (lasted ? `${said} · ${lasted}` : said)) say(lasted ? `${said} · ${lasted}` : said);
		}
		else say('');
	}

	/** `queue`: while it works, said once it is done (⌘Enter), not as words in between. */
	async function submit(queue = false): Promise<void> {
		const { draft, pictures, files, quotes, pastes } = get();
		const text = draft.trim();
		if (!text && !pastes.length) return;
		// /goal: the Studio's, not the AI's (its goal set, shown, paused…), whether or not it is at work.
		const goalAsked = /^\/goal(?:\s+([\s\S]*))?$/u.exec(text);
		if (goalAsked) {
			set({ draft: '' });
			return goal(parseGoalCommand(goalAsked[1] ?? ''));
		}
		const said: Said = { id: crypto.randomUUID(), text, mentions: mentionsIn(text, host.articles()), pictures, files, quotes, pastes };
		const shown = get().conversation;
		if (shown?.state === 'running') {
			// While it works: to one that can take it, words it reads as soon as it can (插话); else said once it is done (with
			// what it takes: the pictures, the files, the articles named, whose files words in between do not tell).
			// Words in between go alone: with something selected in the article (its chip shown), said once it is done, with it.
			const { article, leftOut, selectionLeftOut } = get();
			const selecting = Boolean(article && leftOut !== article.slug && !selectionLeftOut && host.hasSelection());
			if (!queue && shown.canSteer && !pictures.length && !files.length && !quotes.length && !pastes.length && !said.mentions.length && !selecting) await steer(shown.id, text);
			else set({ queued: [...get().queued, said], draft: '', pictures: [], files: [], quotes: [], pastes: [] });
			return;
		}
		set({ draft: '', pictures: [], files: [], quotes: [], pastes: [] });
		await send(said);
	}

	/** Back where it was typed, not said (failed, or taken back from the queue). */
	function unsay(said: Said): void {
		set({ draft: said.text, pictures: said.pictures, files: said.files, quotes: said.quotes, pastes: said.pastes });
	}

	/**
	 * The conversation what is said goes to: the one shown, once it is followed (the AIs read first, the tab just opened);
	 * one over goes on (its agent started again), unless nothing was said in it: then, and with none, one begun.
	 */
	async function addressee(): Promise<Conversation | null> {
		await load();
		await showing;
		const target = get().conversation;
		if (!target || ((target.state === 'closed' || target.state === 'failed') && !get().items.length)) return starting ?? begin();
		return starting ?? target;
	}

	async function send(said: Said): Promise<void> {
		const { text, mentions: named, quotes, pastes } = said;
		const target = await addressee();
		if (!target) return;
		const { article, leftOut, selectionLeftOut } = get();
		const open = article && leftOut !== article.slug && !said.alone ? article : null;
		const selecting = Boolean(open && !selectionLeftOut && host.hasSelection());
		const selection = selecting ? await host.selection() : null;
		// The lines not found (the article not saved, the selection not in its text): said, not sent as if they were.
		if (selecting && !selection) host.toast(t('选中的内容没能附上（页面没保存好），这句话只带了页面'));
		const widgets = said.alone ? [] : toldSince(target.id);
		try {
			const pictures = [...(said.kept ?? []), ...(await Promise.all(said.pictures.map((picture) => api.keepConversationPicture(target.id, picture.blob))))];
			const files = [...(said.keptFiles ?? []), ...(await Promise.all(said.files.map((attachment) => api.keepConversationFile(target.id, attachment.file))))];
			await api.tellConversation(
				target.id,
				text,
				{
					...(open ? { article: open.slug } : {}),
					...(selection ? { selection } : {}),
					...(named.length ? { mentions: named.map((entry) => entry.slug) } : {}),
					...(widgets.length ? { widgets } : {}),
				},
				{ pictures, files, quotes, pastes },
			);
			for (const picture of said.pictures) URL.revokeObjectURL(picture.url);
		} catch (error) {
			unsay(said);
			say(error instanceof Error ? error.message : t('没发出去'), true, 'send');
		}
	}

	/** The service a conversation runs for: Claude Code's Claude account, pi's own setting (`pi-own`), when it names none. */
	function currentService(shown: Conversation): string | null {
		const kind = get().agents.find((entry) => entry.id === shown.agent.id)?.kind;
		return shown.serviceId ?? (kind === 'claude' ? 'claude-account' : kind === 'pi' ? 'pi-own' : null);
	}

	/** The model it speaks with now, as the model menu has it (a starred one is the same). */
	function currentChoice(shown: Conversation): ModelChoice | null {
		const model = shown.configOptions.find((option) => option.category === 'model' && option.type === 'select');
		if (!model) return null;
		const kind = get().agents.find((entry) => entry.id === shown.agent.id)?.kind;
		return { agent: shown.agent.id, provider: kind === 'claude' ? currentService(shown) : null, value: String(model.currentValue), name: '' };
	}

	/**
	 * A model chosen in the menu: one of the conversation's, set; one of another service (Claude Code's) or another
	 * AI's, the conversation gone on with by it first.
	 */
	/** Whether it was switched. */
	async function switchTo(choice: ModelChoice): Promise<boolean> {
		const shown = get().conversation;
		if (!shown) return false;
		if (shown.state === 'running') {
			host.toast(t('它还在做事：等它做完再换'));
			return false;
		}
		const otherAgent = choice.agent !== shown.agent.id;
		const otherService = choice.provider !== null && choice.provider !== currentService(shown);
		let now = shown;
		if (otherAgent || otherService) {
			set({ switching: true });
			say(t('正在换到 {name}…', { name: choice.name || (get().agents.find((agent) => agent.id === choice.agent)?.name ?? 'AI') }));
			try {
				now = await api.switchConversation(shown.id, { ...(otherAgent ? { agent: choice.agent } : {}), ...(otherService ? { provider: choice.provider! } : {}) });
			} catch (error) {
				say(error instanceof Error ? error.message : t('没能换'), true);
				return false;
			} finally {
				set({ switching: false });
			}
			if (get().conversation?.id === now.id) set({ conversation: now });
			remember(AGENT_KEY, choice.agent);
			set({ agent: choice.agent });
			sessionSaid();
		}
		const model = now.configOptions.find((option) => option.category === 'model');
		if (choice.value && model && model.currentValue !== choice.value) return setOption(model.id, choice.value);
		return true;
	}

	/** An option of the conversation (mode, model, effort) changed; given again to the next conversation with this AI. */
	async function setOption(id: string, value: string): Promise<boolean> {
		const shown = get().conversation;
		if (!shown) return false;
		const agent = shown.agent.id;
		try {
			const changed = await api.setConversationOption(shown.id, id, value);
			if (get().conversation?.id === changed.id) set({ conversation: changed });
			let chosen: Record<string, string> = {};
			try {
				chosen = JSON.parse(remembered(OPTIONS_KEY(agent)) ?? '{}') as Record<string, string>;
			} catch {
				// Kept wrong: started afresh.
			}
			remember(OPTIONS_KEY(agent), JSON.stringify({ ...chosen, [id]: value }));
			return true;
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('没能改'));
			return false;
		}
	}

	/** The last turn, gone wrong or stopped, gone on with where it was (重试, 继续): nothing said again. */
	async function again(): Promise<void> {
		const shown = get().conversation;
		if (!shown || shown.state === 'running') return;
		try {
			await api.againConversation(shown.id);
		} catch (error) {
			say(error instanceof Error ? error.message : t('没能重试'), true);
		}
	}

	/**
	 * 回到这里，改一改再问: the conversation gone back to before `item` (what the author said), what was said there put
	 * back in the input; asked first, with the files the AI changed since, whether they go back too.
	 */
	async function rewind(item: string): Promise<void> {
		const { conversation: shown, items } = get();
		if (!shown) return;
		if (shown.state === 'running' || shown.state === 'starting') return host.toast(t('它还在做事：等它做完，或者先停下'));
		const at = items.findIndex((entry) => entry.id === item);
		if (at < 0) return;
		const since = items.slice(at);
		const files = [...new Set(since.flatMap((entry) => (entry.kind === 'changes' ? entry.files.filter((file) => !(entry.undone ?? []).includes(file.path)).map((file) => file.path) : [])))];
		const turns = since.filter((entry) => entry.kind === 'user' && !entry.steer).length;
		const choice = await services.askRewind(turns, files);
		if (!choice) return;
		try {
			const back = await api.rewindConversation(shown.id, item, choice === 'files');
			set({ draft: back.text, quotes: back.quotes, focusAsked: get().focusAsked + 1 });
			if (back.failed.length) host.toast(t('有 {count} 个文件放不回去：{paths}', { count: back.failed.length, paths: back.failed.map((entry) => entry.path).join('、') }));
			else if (back.restored.length) host.toast(t('已退回 {count} 个文件', { count: back.restored.length }));
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('没能回退'));
		}
	}

	/** 另开对话: a conversation of its own through the turn of `item`, shown; this one left as it is. */
	async function fork(item: string): Promise<void> {
		const shown = get().conversation;
		if (!shown) return;
		try {
			const made = await api.forkConversation(shown.id, item);
			follow(made);
			host.changed?.(made.id);
			host.toast(t('已另开一个对话，原来的那个照旧'));
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('没能另开对话'));
		}
	}

	/** What a turn changed put back (`paths`, or all of it); those changed again since, asked about first. */
	async function undoChanges(item: string, paths: string[] | null): Promise<void> {
		const shown = get().conversation;
		if (!shown) return;
		try {
			let done = await api.undoConversationChanges(shown.id, item, paths);
			if (done.changedSince.length) {
				if (!services.confirm(t('这些文件在这一轮之后又改过：\n{paths}\n撤销会把之后的改动也一起去掉。还是撤销？', { paths: done.changedSince.join('\n') }))) return;
				done = await api.undoConversationChanges(shown.id, item, paths, true);
			}
			if (done.failed.length) host.toast(t('有 {count} 个文件放不回去：{paths}', { count: done.failed.length, paths: done.failed.map((entry) => entry.path).join('、') }));
			else if (done.restored.length) host.toast(t('已撤销 {count} 个文件的改动', { count: done.restored.length }));
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('没能撤销'));
		}
	}

	/** 搜索对话: the one chosen shown. */
	function search(): void {
		services.searchChats((id) => {
			void api.listConversations().then((known) => {
				const found = known.conversations.find((entry) => entry.id === id);
				if (found) follow(found);
				else host.toast(t('没有这个对话了'));
			});
		});
	}

	/**
	 * 定时任务: a new task's AI and model those of the panel now (the conversation shown's model, if it is with that AI); a
	 * run's conversation shown here.
	 */
	function scheduledTasks(): void {
		const { agent, agents, conversation } = get();
		const chosen = chosenAI(services.storage);
		const model = conversation?.agent.id === agent ? conversation.configOptions.find((option) => option.category === 'model' && option.type === 'select') : undefined;
		const models = (model?.options ?? []).flatMap((entry) => ('options' in entry ? entry.options : [entry])).map((choice) => ({ value: choice.value, name: choice.name }));
		services.scheduledTasks({
			open: (id) => {
				void api.listConversations().then((known) => {
					const found = known.conversations.find((entry) => entry.id === id);
					if (found) follow(found);
					else host.toast(t('没有这个对话了'));
				});
			},
			chosen: { agent, options: { ...(chosen.agent === agent ? chosen.options : {}), ...(model ? { model: String(model.currentValue) } : {}) } },
			agents: agents.map(({ id, name }) => ({ id, name })),
			models,
		});
	}

	/** 导入其他 AI 的对话: the first of those imported shown (listed on the left too, as one followed is). */
	function importOthers(): void {
		services.importChats((ids, failed) => {
			const said = failed.length ? t('，{count} 个没能导入：{why}', { count: failed.length, why: failed[0] }) : '';
			void api.listConversations().then((known) => {
				const first = known.conversations.find((entry) => entry.id === ids[0]);
				if (first) follow(first);
				host.toast(t('导入了 {count} 个对话', { count: ids.length }) + said);
			});
		});
	}

	async function steer(id: string, text: string): Promise<void> {
		set({ draft: '' });
		try {
			await api.tellConversation(id, text, {}, { steer: true });
		} catch (error) {
			set({ draft: text });
			say(error instanceof Error ? error.message : t('没发出去'), true);
		}
	}

	/**
	 * /goal (@blog/agents/goal.mjs): the conversation's goal shown, or set, paused, gone on with, cleared (the conversation
	 * begun first, when there is none); told its AI with each thing said from then on.
	 */
	async function goal(command: GoalCommand): Promise<void> {
		if (command.action === 'show') {
			const now = get().conversation?.goal;
			return host.toast(now ? (now.status === 'paused' ? t('目标（已暂停）：{objective}', { objective: now.objective }) : t('目标：{objective}', { objective: now.objective })) : t('这段对话还没有目标：/goal 后面写上要达成的事'));
		}
		const target = await addressee();
		if (!target) return;
		try {
			const changed = await api.setConversationGoal(target.id, command);
			if (get().conversation?.id === changed.id) set({ conversation: changed });
			const said = { set: t('目标已设定：之后每一轮都会提醒 AI'), pause: t('目标已暂停'), resume: t('目标继续'), clear: t('目标已清除') } as const;
			host.toast(said[command.action]);
		} catch (error) {
			host.toast(error instanceof Error ? error.message : t('没能设定目标'));
		}
	}

	/**
	 * 整理成笔记: asked how and where (the page the conversation is about first), a new conversation of the AI chosen is
	 * asked to make a note of this one, by create_page, as the notes are written; it is shown (the author sees it work,
	 * answers what it asks). Once its turn is over, the page it made is offered to be opened.
	 */
	async function organize(): Promise<void> {
		const { conversation: source, items } = get();
		if (!source || !items.some((item) => item.kind === 'user')) return host.toast(t('这段对话还没有内容可以整理'));
		const pages = host.articles();
		const title = source.title || t('新对话');
		const asked = await services.askOrganize({ title, pages, parent: pageAbout(items, pages) });
		if (!asked) return;
		const parent = pages.find((page) => page.slug === asked.parent) ?? null;
		const said: Said = { id: crypto.randomUUID(), text: organizeAsk(asked.style, title, parent), mentions: [], pictures: [], files: [], quotes: [], pastes: [transcriptOf(items)], alone: true };
		// The pages there are before, to find the one it makes.
		const before = new Set((await api.listArticles().catch(() => pages)).map((page) => page.slug));
		const made = await beginAfresh();
		if (!made) return;
		madeNote(made.id, before, parent?.slug ?? '');
		host.toast(t('正在整理成笔记：在新对话里'));
		await send(said);
	}

	/**
	 * The conversation `id` making a note followed (whichever is shown meanwhile): once its turn is over, the page it made
	 * (one not among `before`; under `parent` first) offered to be opened.
	 */
	function madeNote(id: string, before: ReadonlySet<string>, parent: string): void {
		let began = false;
		let over = false;
		let stop: (() => void) | null = null;
		stop = api.followConversation(id, (event) => {
			if (over || (event.type !== 'all' && event.type !== 'session')) return;
			const state = event.session.state;
			// Over before it was followed: what was said there already.
			if (state === 'running' || (event.type === 'all' && event.items.some((item) => item.kind === 'user'))) began = true;
			if (!began || state === 'running' || state === 'starting') return;
			over = true;
			stop?.();
			void api.listArticles().then(
				(pages) => {
					const fresh = pages.filter((page) => !before.has(page.slug));
					const page = fresh.find((entry) => (entry.parent ?? '') === parent) ?? fresh[0];
					if (page) host.toast(t('整理好了：《{title}》', { title: page.title || page.slug }), { label: t('打开'), run: () => host.openArticle(page.slug) });
					else if (state === 'idle') host.toast(t('整理完了，但没有找到它新建的页面'));
				},
				() => {},
			);
		});
		if (over) stop();
	}

	/**
	 * What the widgets in the answers told of themselves (note.tell), as ChatGPT's and Claude's apps do: kept by widget
	 * (`<conversation>/<answer>/<n>`), given back when one is drawn again (note.state); what changed since the AI was
	 * last spoken to, told it with what is said next.
	 */
	const widgetStates = new Map<string, unknown>();
	const toldWidgets = new Map<string, { conversation: string; title: string; state: unknown }>();
	function toldSince(conversation: string): Array<{ title: string; state: unknown }> {
		const told = [...toldWidgets.entries()].filter(([, entry]) => entry.conversation === conversation);
		for (const [key] of told) toldWidgets.delete(key);
		return told.map(([, { title, state }]) => ({ title, state }));
	}

	// The selection in the article, followed: a chip while there is one.
	function followSelection(): void {
		const selected = host.hasSelection();
		if (selected === get().selected) return;
		set(selected ? { selected, selectionLeftOut: false } : { selected });
	}
	services.onSelectionChange(followSelection);

	const actions = {
		say,
		/** ⚙: 设置 › AI › 模型和账号. */
		openModels: () => services.openModels(),
		openMemory: (path?: string, line?: string) => services.openMemory(path, line),
		/** `queue`: while it works, said once it is done (⌘Enter), not as words in between. */
		submit: (queue = false) => void submit(queue),
		/** The model picker opened (⌘/), or opened to try the last turn again by the model chosen (换个模型重试). */
		pick: (purpose: 'switch' | 'retry' = 'switch') => set({ picking: { purpose, at: get().picking.at + 1 } }),
		/** How hard it thinks, the next level of those it has (Shift+Tab): said, as it is not seen while typing. */
		cycleEffort(): void {
			const option = get().conversation?.configOptions.find((entry) => entry.type === 'select' && entry.category === 'thought_level');
			if (!option) return host.toast(t('这个模型不能调思考强度'));
			const choices = (option.options ?? []).flatMap((entry) => ('options' in entry ? entry.options : [entry]));
			if (choices.length < 2) return;
			const at = choices.findIndex((choice) => choice.value === String(option.currentValue));
			const next = choices[(at + 1) % choices.length]!;
			void setOption(option.id, next.value).then((changed) => changed && host.toast(t('思考强度：{level}', { level: levelName(next) })));
		},
		/** The next (or the one before) of the models starred (⌥⌘↓, ⌥⌘↑): the conversation gone on with by it. */
		cycleFavorite(step: 1 | -1): void {
			const { favorites, conversation } = get();
			if (!favorites.length) return host.toast(t('先在模型菜单里给几个模型点 ☆，设为常用'));
			const current = conversation ? currentChoice(conversation) : null;
			const at = current ? favorites.findIndex((choice) => sameChoice(choice, current)) : -1;
			const next = favorites[(at + step + favorites.length) % favorites.length]!;
			if (current && sameChoice(next, current)) return;
			void switchTo(next).then((switched) => switched && host.toast(t('换到 {name}', { name: next.name })));
		},
		/** Stopped while it works, else what is typed said. */
		sendOrStop(): void {
			const shown = get().conversation;
			if (shown?.state !== 'running') return void submit();
			void api.stopConversation(shown.id).catch((error: unknown) => {
				host.toast(error instanceof Error ? error.message : t('没能停下'));
				// Perhaps not going on any more (its server restarted): shown as it is now.
				follow(get().conversation);
			});
		},
		type: (draft: string) => set({ draft }),
		/** `text` in the input, for the author to finish and send. */
		ask: (text: string) => set({ draft: text, focusAsked: get().focusAsked + 1 }),
		/** Another AI: the conversation gone on with by it (what was said kept); one not yet spoken to, begun afresh. */
		chooseAgent(agent: string): void {
			remember(AGENT_KEY, agent);
			set({ agent });
			if (get().conversation && get().items.length) void switchTo({ agent, provider: null, value: '', name: '' });
			else void beginAfresh();
		},
		switchTo: (choice: ModelChoice) => void switchTo(choice),
		currentService,
		/** ☆: a model first in the menu, or no longer. */
		toggleFavorite(choice: ModelChoice): void {
			const { favorites } = get();
			const next = favorites.some((entry) => sameChoice(entry, choice)) ? favorites.filter((entry) => !sameChoice(entry, choice)) : [...favorites, choice];
			remember(FAVORITES_KEY, JSON.stringify(next));
			set({ favorites: next });
		},
		/** The services the model menu lists for `agent` (Claude Code's, pi's; none for another AI). */
		async services(agent: string): Promise<MenuService[]> {
			const kind = get().agents.find((entry) => entry.id === agent)?.kind;
			if (kind === 'claude') {
				const shown = await api.panelModels();
				return shown.providers.map((entry) => ({
					id: entry.id,
					name: entry.name,
					usable: entry.id === 'claude-account' || entry.hasKey,
					models: entry.main ? [{ value: 'default', name: entry.main }, ...(entry.fast && entry.fast !== entry.main ? [{ value: 'haiku', name: t('{fast}（快）', { fast: entry.fast }) }] : [])] : [],
				}));
			}
			if (kind === 'pi') return (await api.piModels()).providers.filter((entry) => entry.env).map((entry) => ({ id: entry.id, name: entry.name, usable: entry.hasKey, models: [] }));
			return [];
		},
		newConversation(): void {
			void beginAfresh().then(() => set({ focusAsked: get().focusAsked + 1 }));
		},
		/** An option of the conversation (mode, model, effort) changed; given again to the next conversation with this AI. */
		setOption: (id: string, value: string) => void setOption(id, value),
		/** 重试 after what the status says went wrong. */
		retryStatus(): void {
			const { retry } = get().status;
			if (retry === 'send') void submit();
			else if (retry === 'last') actions.retry();
			else if (retry === 'start') void beginAfresh();
		},
		/** The last turn, gone wrong or stopped, gone on with where it was (重试, 继续): what was said not said again. */
		retry: () => void again(),
		/** 回到这里，改一改再问: gone back to before what was said in `item`, it put back in the input. */
		rewind: (item: string) => void rewind(item),
		/** 另开对话: a conversation of its own through the turn of `item`. */
		fork: (item: string) => void fork(item),
		/** What a turn changed put back: some files, or all (null). */
		undoChanges: (item: string, paths: string[] | null) => void undoChanges(item, paths),
		/** A file a turn changed, before and after. */
		changeOf: (item: string, path: string) => {
			const shown = get().conversation;
			return shown ? api.conversationChange(shown.id, item, path) : Promise.reject(new Error(t('没有对话')));
		},
		/** 搜索对话. */
		search,
		/** The goal's chip: paused, gone on with, cleared (as /goal pause, resume, clear). */
		goal: (action: 'pause' | 'resume' | 'clear') => void goal({ action }),
		/** 整理成笔记: this conversation made a note, by the AI in a new conversation. */
		organize: () => void organize(),
		/** 问问: its card opened (a new one, or one kept, again); closed. */
		openAside: (ask: AsideAsk) => set({ aside: ask }),
		closeAside: () => set({ aside: null }),
		/** The last turn tried again by another model (it failed with this one): switched to it, then gone on with. */
		retryWith(choice: ModelChoice): void {
			void switchTo(choice).then((switched) => (switched ? again() : undefined));
		},
		/**
		 * Files given with what is said next (pasted, dropped): pictures shown to it, when it takes pictures (or has not
		 * said yet); the rest, and pictures for one that takes none, files it is told of (it reads them on this machine).
		 */
		async addFiles(given: File[]): Promise<void> {
			const shown = get().conversation;
			const seen = shown?.seesPictures !== false;
			const pictures = seen ? given.filter((file) => /^image\/(png|jpeg|gif|webp)$/u.test(file.type)) : [];
			const others = given.filter((file) => !pictures.includes(file));
			if (others.length) set({ files: [...get().files, ...others.map((file) => ({ id: crypto.randomUUID(), file }))], focusAsked: get().focusAsked + 1 });
			if (!pictures.length) return;
			const added = await Promise.all(pictures.map(async (file) => {
				const blob = await fitted(file);
				return { id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) };
			}));
			set({ pictures: [...get().pictures, ...added], focusAsked: get().focusAsked + 1 });
		},
		removeFile(id: string): void {
			set({ files: get().files.filter((entry) => entry.id !== id) });
		},
		removePicture(id: string): void {
			const picture = get().pictures.find((entry) => entry.id === id);
			if (picture) URL.revokeObjectURL(picture.url);
			set({ pictures: get().pictures.filter((entry) => entry.id !== id) });
		},
		/** What was selected of the conversation (Markdown), quoted in what is said next. */
		quote(markdown: string): void {
			if (markdown.trim()) set({ quotes: [...get().quotes, markdown.trim()], focusAsked: get().focusAsked + 1 });
		},
		unquote: (at: number) => set({ quotes: get().quotes.filter((_, index) => index !== at) }),
		paste: (text: string) => set({ pastes: [...get().pastes, text] }),
		unpaste: (at: number) => set({ pastes: get().pastes.filter((_, index) => index !== at) }),
		/** Taken back from the queue, to be changed (or left unsaid). */
		unqueue(id: string): void {
			const said = get().queued.find((entry) => entry.id === id);
			if (!said) return;
			set({ queued: get().queued.filter((entry) => entry.id !== id) });
			if (!get().draft.trim()) unsay(said);
		},
		/** Said now: what it is doing stopped, this first of the queue, said once it has stopped. */
		sayNow(id: string): void {
			const { queued, conversation } = get();
			const said = queued.find((entry) => entry.id === id);
			if (!said || !conversation) return;
			set({ queued: [said, ...queued.filter((entry) => entry !== said)] });
			void api.stopConversation(conversation.id).catch((error: unknown) => host.toast(error instanceof Error ? error.message : t('没能停下')));
		},
		/** A question it asked, answered. */
		answerQuestion(item: string, answer: Parameters<ConversationApi['answerQuestion']>[2]): void {
			const shown = get().conversation;
			if (!shown) return;
			api.answerQuestion(shown.id, item, answer).catch((error: unknown) => host.toast(error instanceof Error ? error.message : t('没能回答')));
		},
		/** 记住这条？ answered: 记住 (`keep`) or 不用. */
		answerMemory(item: string, keep: boolean): void {
			const shown = get().conversation;
			if (!shown) return;
			api.answerMemory(shown.id, item, keep).then(
				() => keep && host.toast(t('已记进偏好（.agents/memory/preferences.md）')),
				(error: unknown) => host.toast(error instanceof Error ? error.message : t('没能记住')),
			);
		},
		/** 记下了 undone: what the turn wrote into the memory put back (some changed since: left, and said). */
		undoRemembered(item: string): void {
			const shown = get().conversation;
			if (!shown) return;
			api.undoRemembered(shown.id, item).then(
				(undone) => host.toast(undone.kept?.length ? t('撤销了；{files} 没有动：之后又改过，或者太大', { files: undone.kept.join('、') }) : t('撤销了，记忆恢复成这一轮之前的样子')),
				(error: unknown) => host.toast(error instanceof Error ? error.message : t('没能撤销')),
			);
		},
		answer(item: string, option: string): void {
			const shown = get().conversation;
			if (!shown) return;
			api.answerConversation(shown.id, item, option).catch((error: unknown) => host.toast(error instanceof Error ? error.message : t('没能回答')));
		},
		/** Nothing said after its work: asked to say it. */
		resume(): void {
			set({ draft: '接着说：把你刚才的结论告诉我。' }); // i18n-ignore: said to the AI
			void submit();
		},
		insert(markdown: string): void {
			host.toast(host.insert(markdown) ? t('已插入到页面') : t('先打开一个页面'));
		},
		/** `text` copied; `said`, what is said once it is. */
		copy(text: string, said = t('已复制 Markdown')): void {
			navigator.clipboard.writeText(text).then(() => host.toast(said), () => host.toast(t('没能复制')));
		},
		/** 复制 under an answer: the whole of its turn's answer (turnAnswer). */
		copyTurn(id: string): void {
			actions.copy(turnAnswer(get().items, id));
		},
		leaveOutArticle: () => set({ leftOut: get().article?.slug ?? null }),
		leaveOutSelection: () => set({ selectionLeftOut: true }),
		articles: () => host.articles(),
		openArticle: (slug: string) => host.openArticle(slug),
		openLines: (slug: string, from: number, to: number) => (host.openLines ? host.openLines(slug, from, to) : host.openArticle(slug)),
		/** ⤢: the panel whole, in the middle; the conversation listed there (in chats/) though nothing was said yet. ⤡: back. */
		toggleWhole(): void {
			if (get().full) return host.closeWhole?.();
			const shown = get().conversation;
			// Listed there once it is kept.
			void (shown ? api.pageConversation(shown.id).catch(() => null) : Promise.resolve(null)).then(() => host.openWhole?.());
		},
		/** 显示方式: in the side, floating, or whole (as Notion's AI chat). */
		layout(anchor: HTMLElement): void {
			host.layout?.(anchor, { full: get().full, whole: () => actions.toggleWhole() });
		},
		/** 对话记录: the other conversations, to go on with; the one shown, to delete. */
		history(anchor: HTMLElement): void {
			void api.listConversations().then((known) => {
				const shown = get().conversation;
				const entries = known.conversations.filter((entry) => entry.id !== shown?.id);
				const found: MenuItem[] = [{ label: t('搜索对话…'), action: search }, { label: t('定时任务…'), action: scheduledTasks }, { label: t('导入其他 AI 的对话…'), action: importOthers }, 'separator'];
				const menu: MenuItem[] = entries.length
					? entries.map((entry) => ({
							label: entry.title || t('（还没说话）'),
							hint: entry.state === 'running' ? t('{agent} · {when} · 进行中', { agent: entry.agent.name, when: when(entry.updated) }) : `${entry.agent.name} · ${when(entry.updated)}`,
							action: () => follow(entry),
						}))
					: [{ label: t('还没有别的对话'), action: () => {} }];
				// The one shown, gone (its folder of chats/ too), after asking.
				if (shown && get().items.length) {
					menu.push({
						label: t('删除这个对话'),
						action: () => {
							if (!services.confirm(t('删除对话「{title}」？\n它在 chats/ 里的记录也会删掉，不能恢复。', { title: shown.title || t('新对话') }))) return;
							void api.deleteConversation(shown.id).then(
								() => void begin(),
								(error: unknown) => host.toast(error instanceof Error ? error.message : t('没能删除')),
							);
						},
					});
				}
				services.showMenu([...found, ...menu], anchor);
			});
		},
		/** What a widget in an answer told of itself before (`key`: its conversation's, its answer's, its place in it). */
		widgetState: (key: string): unknown => widgetStates.get(key),
		/** What a widget in an answer is at now: kept for it, and told the AI with what is said next. */
		widgetTold(key: string, title: string, state: unknown): void {
			widgetStates.set(key, state);
			const conversation = key.split('/')[0];
			toldWidgets.set(key, { conversation, title, state });
		},
		/** What a widget in an answer asks, for the reader (a button in it clicked): said, after what is being done. */
		widgetAsked(text: string): boolean {
			const shown = get().conversation;
			if (!shown) return false;
			const said: Said = { id: crypto.randomUUID(), text, mentions: [], pictures: [], files: [], quotes: [], pastes: [] };
			if (shown.state === 'running') set({ queued: [...get().queued, said] });
			else void send(said);
			return true;
		},
	};

	/** What the Studio around it asks of the panel. */
	const panel = {
		/** The conversation `id` named anew (in the left column): its name here too. */
		renamed(id: string, title: string): void {
			const shown = get().conversation;
			if (shown?.id === id) set({ conversation: { ...shown, title } });
		},
		/** The tab is on screen: the AIs read, and a conversation begun if none goes on (once). */
		shown(): void {
			void load();
		},
		/** The article open changed (null: none); a conversation begun later goes on in it. */
		showArticle(next: ArticleRef | null): void {
			set(next?.slug !== get().article?.slug ? { article: next, leftOut: null, selectionLeftOut: false } : { article: next });
			sessionSaid();
		},
		/**
		 * The editor shown another article (after showArticle, which comes first): what was selected in the last one
		 * gone, which WebKit tells no selectionchange of.
		 */
		articleShown(): void {
			followSelection();
		},
		/** Shown whole in the middle (AI 问答), or in the side: the same panel, its ⤢ then ⤡. */
		/** Floating over the Studio, or not: its bar says which way it is shown. */
		setFloating(on: boolean): void {
			set({ floating: on });
		},
		setFull(on: boolean): void {
			pane.classList.toggle('is-full', on);
			set({ full: on });
			if (on) void load();
		},
		/** Whether the AI is at work (a turn going on), changing files perhaps. */
		working: (): boolean => get().conversation?.state === 'running',
		/** The conversation shown (null: none yet). */
		current: (): string | null => get().conversation?.id ?? null,
		/** The conversation `id` shown, followed. */
		open(id: string): Promise<void> {
			asked = true;
			if (get().conversation?.id === id) return showing;
			follow(null);
			showing = (async () => {
				try {
					await load();
					const entry = (await api.listConversations()).conversations.find((candidate) => candidate.id === id);
					if (entry) follow(entry);
					else say(t('找不到这个对话（可能已经删了）'), true);
				} catch (error) {
					say(error instanceof Error ? error.message : t('读不到对话'), true);
				}
			})();
			return showing;
		},
		/** A new conversation, with the AI chosen and its options (listed at once when whole); its id, once begun. */
		async newChat(): Promise<string | null> {
			asked = true;
			await load();
			// What is typed meanwhile is said in it, once it is there (submit waits for `starting`).
			return (await beginAfresh())?.id ?? null;
		},
		focus(): void {
			set({ focusAsked: get().focusAsked + 1 });
		},
		/** Puts `text` in the input, for the author to finish and send. */
		ask(text: string): void {
			set({ draft: text, focusAsked: get().focusAsked + 1 });
		},
	};

	return { store, actions, panel, models: modelsHost };
}

/** The AI chosen in the panel (the one asked by the AI in the editor too), and the options chosen for it. */
export function chosenAI(storage: ChoiceStorage = keptChoices): { agent: string; options: Record<string, string> } {
	const agent = storage.get(AGENT_KEY) || 'pi';
	try {
		return { agent, options: JSON.parse(storage.get(OPTIONS_KEY(agent)) ?? '{}') as Record<string, string> };
	} catch {
		return { agent, options: {} };
	}
}
