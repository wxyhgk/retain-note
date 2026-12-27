import { t } from '@blog/i18n/index.mjs';
import type { AiSettingsShown } from '../../api/client';
import type { DreamRun } from '../../api/memory';
import type { ArticleIssue } from '../../types';
import type { AutomationsAsk } from './AutomationsDialog';
import type { CiteHost } from './CiteDialog';
import { closeDialog, dialogOpen, openDialog } from './Dialogs';
import type { MemoryFocus } from './MemorySettings';
import type { ModelsHost } from './ModelsSettings';
import type { OrganizeAsk } from './OrganizeDialog';
import type { OrganizeStyle } from '../../ai/panel/panel-state';
import type { PluginsHost } from './PluginSettings';
import type { SettingsSection } from './settings-registry';
import type { Mentioned, Picked, QuickFindHost } from './QuickFindDialog';
import type { TemplatePickerAsk } from './TemplatePicker';

// What the rest of the RetainNote asks through the dialogs: each opened with what it shows, answering when it is closed.

/** Ready to ask: a key there and, for an OpenAI-compatible service, its address and model. */
export function aiReady(settings: AiSettingsShown): boolean {
	return settings.hasKey && (settings.provider === 'anthropic' || Boolean(settings.baseUrl && settings.model));
}

/** The RetainNote's plugins as 设置 › 插件 asks them (main.ts gives them once they are known). */
let plugins: PluginsHost | null = null;
export function providePlugins(host: PluginsHost): void {
	plugins = host;
}

/** What 设置 › AI asks of the AI panel (given where the panel is made: wiring/ai-chat.ts, windows/window-main.ts). */
let models: ModelsHost | null = null;
export function provideModels(host: ModelsHost): void {
	models = host;
}

/** A page opened where it shows `text` (a path: the picture or file it points at), for 设置 › 诊断 › 文件检查; given by main.ts. */
let pageOpener: ((slug: string, text: string) => void) | null = null;
export function providePageOpener(open: (slug: string, text: string) => void): void {
	pageOpener = open;
}
export function openPageAt(slug: string, text: string): void {
	pageOpener?.(slug, text);
}

/**
 * 设置 (shell/dialogs/SettingsDialog.tsx) opened at `section`: a page (通用 first by default: 'general', 'ai', 'auto',
 * 'connect', 'plugins', 'upkeep'), or a part by its name before 设置 was six pages ('ai-models', 'ai-search', 'notion',
 * 'ai-memory'…: settings-registry.ts says where each is now); at its card `card` (`data-settings-card`), pointed at;
 * `begin`: what that card is for begun as well (the DeepSeek card: its sign-in, OpenCode's: its download). On the AI
 * page, `card` chooses what it sets up in the list at the left (opencode, deepseek, pi, claude, codex, a connected AI's
 * id), or 通用 (`general`), 识别图片 (`ai-vision`), 按意思搜 (`ai-search`), 用量 (`ai-usage`), 接入更多 AI (`catalog`).
 */
export function openSettings(section: SettingsSection = 'general', card?: string, begin = false): void {
	openDialog('settings', { section, plugins, models, ...(card ? { card } : {}), ...(begin ? { begin } : {}) });
}

/**
 * 设置 › AI › 识别图片 opened for want of a setting, saying `why` above; resolves with the settings saved (it closes then, the
 * work asked for going on), or null when it is closed without.
 */
export function openAiSettings(why = ''): Promise<AiSettingsShown | null> {
	return new Promise((done) => openDialog('settings', { section: 'ai-vision', plugins, models, why, done }));
}

/**
 * Whether to publish with what the check before publishing found (shell/dialogs/AskDialogs.tsx): at once when it found
 * nothing.
 */
export function confirmPublish(issues: ArticleIssue[]): Promise<boolean> {
	if (!issues.length) return Promise.resolve(true);
	return new Promise((done) => openDialog('publishCheck', { issues, done }));
}

/**
 * 回到这里，改一改再问 (shell/dialogs/AskDialogs.tsx): `turns`, what is said from there on; `files`, what the AI changed
 * since. Resolves with the files put back too (`files`), only what was said (`talk`), or not (null).
 */
export function askRewind(turns: number, files: string[]): Promise<'files' | 'talk' | null> {
	return new Promise((done) => openDialog('rewind', { turns, files, done: (choice) => done(choice === 'cancel' ? null : choice) }));
}

/**
 * 整理成笔记 (shell/dialogs/OrganizeDialog.tsx): how the conversation `title` is made a note (摘要, 详细, 问答) and under
 * which page (`parent` first, '' the top); null when given up.
 */
export function askOrganize(ask: Omit<OrganizeAsk, 'done'>): Promise<{ style: OrganizeStyle; parent: string } | null> {
	return new Promise((done) => openDialog('organize', { ...ask, done }));
}

/** 搜索对话 (shell/dialogs/ChatSearchDialog.tsx): the one chosen shown by `open`. */
export function searchChats(open: (id: string) => void, query?: string): void {
	openDialog('chatSearch', { open, ...(query ? { query } : {}) });
}

/** 定时任务 (shell/dialogs/AutomationsDialog.tsx): the tasks, made and changed; a run's conversation shown by `open`. */
export function scheduledTasks(ask: AutomationsAsk): void {
	openDialog('automations', ask);
}

/** 导入其他 AI 的对话 (shell/dialogs/ImportChatsDialog.tsx): `done` given the conversations imported, why the others were not. */
export function importChats(done: (ids: string[], failed: string[]) => void): void {
	openDialog('importChats', { done });
}

/**
 * What 记忆 (MemorySettings.tsx) is given of the RetainNote around it (main.ts gives it; none in a window of its own): how a
 * conversation it names is opened in the AI panel, how a note it names is opened (`openArticle`) and called (its title,
 * null when there is no such note), the last run of 整理记忆 whose proposals the author has seen (wiring/memory-notice.ts).
 */
export type MemoryHost = { openChat(id: string): void; openArticle?(slug: string): void; articleTitle?(slug: string): string | null; seen?(run: DreamRun | null): void };
let memoryGiven: MemoryHost | null = null;
export function provideMemory(host: MemoryHost): void {
	memoryGiven = host;
}

/** What 记忆 (MemorySettings.tsx) is given of the RetainNote around it (provideMemory): what it was not given, null. */
export function memoryHost(): { openChat: ((id: string) => void) | null; openArticle: ((slug: string) => void) | null; articleTitle(slug: string): string | null; seen?(run: DreamRun | null): void } {
	return { openChat: memoryGiven?.openChat ?? null, openArticle: memoryGiven?.openArticle ?? null, articleTitle: (slug) => memoryGiven?.articleTitle?.(slug) ?? null, seen: memoryGiven?.seen };
}

/**
 * 记忆 (shell/dialogs/MemorySettings.tsx), a window of its own: the AIs' memory, all of it; opened at the changes 整理
 * proposed (`tab: 'tidy'`), 改动记录 or 已归档, or at a file (`path`) and an entry of it (`line`, as it is in the file), lit
 * up. Its switches are in 设置 › 自动帮你做 (openSettings('ai-memory')).
 */
let memoryRound = 0;
export function openMemory(focus: MemoryFocus = {}): void {
	openDialog('memory', { focus, round: ++memoryRound });
}

/** 从模板新建 / 插入模板 (shell/dialogs/TemplatePicker.tsx): a new one each time it is asked for. */
let templatesRound = 0;
export function openTemplatePicker(ask: Omit<TemplatePickerAsk, 'round'>): void {
	openDialog('templates', { ...ask, round: ++templatesRound });
}

/**
 * 快捷键一览 (ShortcutsDialog.tsx) over the page, the plugins' commands with keys listed too (as 设置 lists them); asked
 * again while open (its key pressed again), closed.
 */
let shortcutsRound = 0;
export function toggleShortcuts(): void {
	if (dialogOpen('shortcuts')) return closeDialog('shortcuts');
	openDialog('shortcuts', { round: ++shortcutsRound, commands: plugins?.commands?.() ?? [] });
}

/** 全部历史… (VisitsDialog.tsx): every page ‹ and › can go to, the one open among them. */
let visitsRound = 0;
export function openVisits(): void {
	openDialog('visits', { round: ++visitsRound });
}

/** The finder asked last (one at a time): given up when another is asked for. */
let round = 0;
let givenUp: (() => void) | null = null;

/** ⌘K, and the questions asked through it (shell/dialogs/QuickFindDialog.tsx): which article to link, where pages go. */
export function createQuickFind(host: QuickFindHost) {
	function ask<T>(mode: 'pick' | 'place' | 'mention', more: { excluded?: Set<string>; placeholder?: string; top?: boolean; databases?: boolean; files?: Array<{ path: string; size?: number }>; current?: string | null } = {}): Promise<T | null> {
		givenUp?.();
		return new Promise((resolve) => {
			let answered = false;
			const done = (answer: T | null) => {
				if (answered) return;
				answered = true;
				givenUp = null;
				resolve(answer);
			};
			givenUp = () => done(null);
			openDialog('finder', { round: ++round, host, mode, ...more, done } as never);
		});
	}

	return {
		/** ⌘K: finds an article or a file of the drive; open already, its words selected to be typed over. `newTab`: the page found opens in a tab of its own. */
		open(newTab = false): void {
			const field = document.querySelector<HTMLInputElement>('#quick-find-dialog #quick-find-input');
			if (field && !givenUp) {
				field.select();
				return;
			}
			givenUp?.();
			openDialog('finder', { round: ++round, host: newTab ? { ...host, open: host.openInNewTab } : host, mode: 'find' });
		},
		/**
		 * 移到…: asks where these pages go, by a page's title (each shown with its path): that page's folder name, `''`
		 * for the top, null when given up. Not among the pages moved, nor under them.
		 */
		pickPlace(moving: string[]): Promise<string | null> {
			const all = host.articles();
			const excluded = new Set(moving);
			// (Where all of them are already is no place to go.)
			const parents = new Set(all.filter((article) => excluded.has(article.slug)).map((article) => article.parent ?? ''));
			// And all under them.
			for (let grew = true; grew; ) {
				grew = false;
				for (const article of all) {
					if (article.parent && excluded.has(article.parent) && !excluded.has(article.slug)) {
						excluded.add(article.slug);
						grew = true;
					}
				}
			}
			const [from] = parents;
			if (parents.size === 1 && from) excluded.add(from);
			// Rows of a database: the other databases first.
			const databases = all.some((article) => article.type === 'database' && parents.has(article.slug));
			return ask<string>('place', { excluded, databases, placeholder: moving.length > 1 ? t('把 {count} 个页面移到哪个页面或数据库…', { count: moving.length }) : t('移到哪个页面或数据库…') });
		},
		/**
		 * 移到… for blocks (wiring/move-blocks.ts): asks which page they go to, by its title (each shown with its path):
		 * its folder name, null when given up. Not those `excluded`.
		 */
		pickPage: (excluded: Set<string>, placeholder: string): Promise<string | null> => ask<string>('place', { excluded, placeholder, top: false }),
		/**
		 * Asks which article: one there is (at one of its headings, typed after `#`; `#` alone: the open one's,
		 * `current`), a new one to make (its title typed), or null when given up.
		 */
		pick: (current: string | null = null): Promise<Picked | null> => ask<Picked>('pick', { current }),
		/** `@`: which page, file of the open article (`files`) or file of the drive to put in; null when given up. */
		mention: (files: Array<{ path: string; size?: number }>): Promise<Mentioned | null> => ask<Mentioned>('mention', { files }),
	};
}

/** The work to cite, asked when `[@` is typed (shell/dialogs/CiteDialog.tsx). */
export function createCitePicker(host: CiteHost) {
	let round = 0;
	let givenUp: (() => void) | null = null;
	return {
		/** Asks which work to cite: its key, or null when given up. */
		pick(): Promise<string | null> {
			givenUp?.();
			return new Promise((resolve) => {
				const done = (key: string | null) => {
					givenUp = null;
					resolve(key);
				};
				givenUp = () => done(null);
				openDialog('cite', { round: ++round, host, done });
			});
		},
	};
}
