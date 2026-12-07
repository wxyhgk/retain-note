// ⌘K's `> …`: what can be done by name: a database or a page from a template, the places of the left column, the
// plugins' commands, each 小程序 (opened, or at a command it gives), importing, and the like.
import { t } from '@blog/i18n/index.mjs';
import { listMiniApps, listTemplates } from '../api/client';
import { changeAppearance } from '../common/appearance';
import { openAssistant } from '../common/assistant';
import { toReview } from '../common/to-review';
import type { createMiniApps } from '../panels/mini-apps';
import { pluginCommands } from '../plugins';
import { openMemory, openVisits, toggleShortcuts } from '../shell/dialogs/ask';
import { keyHint } from '@blog/editor-kit/key-hint.ts';
import { APP_KEYS } from '../common/shortcuts';
import { openCustom } from '../shell/sidebar-layout';
import type { createPages } from './pages';
import type { createReading } from './reading';
import type { RetainNote } from './retainnote';

type Parts = {
	pages: ReturnType<typeof createPages>;
	miniApps: ReturnType<typeof createMiniApps>;
	reading: ReturnType<typeof createReading>;
	/** 查找替换 in all the pages. */
	findEverywhere(): void;
	/** 从模板新建: the templates shown to choose from (wiring/templates.ts). */
	fromTemplate(): void;
};

export function quickCommands(retainnote: RetainNote, { pages, miniApps, reading, findEverywhere, fromTemplate }: Parts) {
	return async function commands() {
		const { session, showView } = retainnote;
		const plugin = (pluginCommands()?.list() ?? []).map((command) => ({
			key: `plugin:${command.id}`,
			label: command.label,
			icon: command.icon && [...command.icon].length <= 2 ? command.icon : '›',
			hint: command.keys,
			run: () => void command.run({ from: 'call' }),
		}));
		// A database, the templates to choose from, and a page from each template (templates/, the RetainNote's own).
		const templates = (await listTemplates().catch(() => ({ templates: [] }))).templates;
		const fromTemplates = [
			{ key: 'retainnote:new-database', label: t('新建数据库'), icon: '▦', hint: t('一个整页的数据库，它下面的页面就是各行'), run: () => void pages.newDatabase() },
			{ key: 'retainnote:from-template', label: t('从模板新建…'), icon: '＋', hint: t('看着预览选一个模板'), run: () => fromTemplate() },
			...templates.map((template) => ({ key: `template:${template.id}`, label: t('新建：{name}', { name: template.name }), icon: '＋', hint: template.description, run: () => void pages.newFromTemplate(template.id) })),
		];
		const apps = (await listMiniApps().catch(() => [])).filter((app) => !app.problem);
		const fromApps = apps.flatMap((app) => [
			{ key: `app:${app.id}`, label: t('打开小程序「{name}」', { name: app.name }), icon: app.icon, run: () => void miniApps.open(app.id) },
			...app.commands.map((command) => ({ key: `app:${app.id}:${command.id}`, label: `${app.name}：${command.title}`, icon: app.icon, run: () => void miniApps.open(app.id, command.entry) })),
		]);
		const imports = [
			{ key: 'retainnote:import-files', label: t('导入 Markdown 文件…'), icon: '⇪', hint: '.md .zip', run: () => void pages.importMarkdown('files') },
			{ key: 'retainnote:import-folder', label: t('导入 Markdown 文件夹…'), icon: '⇪', run: () => void pages.importMarkdown('folder') },
			{ key: 'retainnote:import-notion', label: t('从 Notion 导入…'), icon: '⇪', run: () => pages.importNotion() },
			{ key: 'retainnote:clip-web', label: t('剪藏网页…'), icon: '⇣', hint: t('网址上的文章存成一个页面'), run: () => void pages.clipWeb() },
		];
		const theme = { key: 'retainnote:theme', label: t('切换亮色 / 暗色'), icon: '◐', run: () => changeAppearance({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' }) };
		const spacing = { key: 'retainnote:cjk-spacing', label: t('中英文之间加空格'), icon: '␣', hint: t('选中的，或整页'), run: () => pages.spaceOut() };
		const pictures = { key: 'retainnote:web-pictures', label: t('把网络图片存到本页'), icon: '⇩', run: () => void pages.keepWebPictures() };
		const finding = { key: 'retainnote:replace', label: t('在全部页面里查找替换…'), icon: '⌕', hint: '⌘⇧F', run: () => findEverywhere() };
		// The functions at the foot of the left column, by name: what the author hid from it (自定义侧栏) is still here.
		const places = [
			{ key: 'retainnote:go-table', label: t('打开：全部页面'), icon: '▦', run: () => showView('table') },
			{ key: 'retainnote:go-drive', label: t('打开：资料库'), icon: '▢', run: () => showView('drive') },
			{ key: 'retainnote:go-apps', label: t('打开：小程序'), icon: '▣', run: () => showView('apps') },
			{ key: 'retainnote:go-assistant', label: t('打开：助手'), icon: '◔', hint: t('和助手说话，看全部通知'), run: () => void openAssistant() },
			...(toReview.get().pages.length ? [{ key: 'retainnote:go-review', label: t('打开：待看'), icon: '◉', run: () => toReview.set({ open: true }) }] : []),
			{ key: 'retainnote:sidebar-custom', label: t('自定义侧栏…'), icon: '⚙', hint: t('左栏底部的图标：要哪些、什么顺序'), run: () => openCustom() },
		];
		// The keys, over the page (as ⇧⌘/ shows them); the pages ‹ › can go to, all of them.
		const keys = { key: 'retainnote:shortcuts', label: t('快捷键'), icon: '⌨', hint: keyHint(APP_KEYS.shortcuts), run: () => toggleShortcuts() };
		const visits = { key: 'retainnote:history', label: t('全部历史…'), icon: '↺', hint: t('后退、前进能去的页面'), run: () => openVisits() };
		const memory = { key: 'retainnote:memory', label: t('记忆'), icon: '◎', hint: t('AI 跨对话记住的东西，和夜里整理的建议'), run: () => openMemory() };
		const open = Boolean(session.slug);
		return [...fromTemplates, ...places, finding, keys, visits, memory, ...(open ? [pictures, spacing] : []), ...reading.commands(open), theme, ...imports, ...plugin, ...fromApps, { key: 'retainnote:new-app', label: t('新建小程序…'), icon: '＋', run: () => miniApps.create() }];
	};
}
