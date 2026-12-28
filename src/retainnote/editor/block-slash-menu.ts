import { placePick, type MenuPlace } from '@milkdown/crepe/feature/block-edit';
import { editorViewCtx } from '@milkdown/kit/core';
import type { EditorView } from 'prosemirror-view';

import { insertInlineFormula } from '@blog/editor-kit/math/inline-math.ts';

import { insertPage, linkArticleAt, type ArticleLinkHost } from './article-links.ts';
import { BLOCK_KEYS, keyHint } from '@blog/editor-kit/blocks/block-actions.ts';
import { colorLabel, colorLine, type ColorMark } from '@blog/editor-kit/color-marks.ts';
import { COLOR_NAMES } from '@blog/markdown/plugins/note-colors.mjs';
import { dispatchBlockAction } from './block-menu.ts';
import { pinyinWords } from './slash-search.ts';
import { turn } from './turn-keys.ts';
import { wrapInCallout } from '@blog/editor-kit/blocks/callout-block.ts';
import { insertColumns } from '@blog/editor-kit/blocks/columns-block.ts';
import { wrapInToggle } from '@blog/editor-kit/blocks/toggle-block.ts';
import { insertToc } from '@blog/editor-kit/blocks/toc-block.ts';
import { insertDatabase } from './database/database-block.ts';
import type { RetainNoteBlock } from '@blog/kernel/retainnote.ts';
import type { RetainNoteCommand } from '@blog/kernel/ui.ts';
import { t } from '@blog/i18n/index.mjs';
import * as actions from '@blog/icons/actions.ts';
import * as objects from '@blog/icons/objects.ts';
import * as icons from '@blog/icons/blocks.ts';
import { markup, type Drawing, type Shape } from '@blog/icons/draw.ts';

/** Crepe's slash menu builder (BlockEdit's `buildMenu`), as much of it as is used here. */
export type SlashMenuBuilder = {
	addGroup: (
		key: string,
		label: string,
	) => {
		addItem: (key: string, item: { label: string; icon: string; keywords?: string[]; description?: string; hint?: string; onRun: (ctx: never) => void }) => unknown;
	};
};

const icon = (drawing: Drawing) => markup(drawing, { size: 20 });

/** The editor, the `/…` typed taken away and room made for what was picked (`how`: see `MenuPlace`). */
function placed(ctx: never, how: MenuPlace): EditorView {
	placePick(ctx, how);
	return (ctx as { get: (slice: unknown) => never }).get(editorViewCtx) as EditorView;
}

/** Notion's blocks in the slash menu: a page under the article, a callout, a toggle, columns, the plugins' blocks (a widget, a calculation…), a link to another article. */
export function buildBlockSlashMenu(builder: SlashMenuBuilder, links: ArticleLinkHost, blocks: RetainNoteBlock[] = [], templates?: { pick(view: EditorView): void }, askAI?: () => void): void {
	const add = (into: ReturnType<SlashMenuBuilder['addGroup']>, block: RetainNoteBlock) => {
		for (const entry of [block.menu ?? []].flat()) {
			into.addItem(entry.key, { label: entry.label, icon: entry.icon, keywords: entry.keywords ?? [], description: entry.description, hint: entry.hint, onRun: (ctx) => entry.insert(placed(ctx, entry.place ?? 'below')) });
		}
	};
	// The plugins' blocks with a group of their own (化学) come first, each group once.
	const groups = new Map<string, ReturnType<SlashMenuBuilder['addGroup']>>();
	for (const block of blocks) {
		if (!block.menuGroup || !block.menu) continue;
		const { key, label } = block.menuGroup;
		if (!groups.has(key)) groups.set(key, builder.addGroup(key, label));
		add(groups.get(key)!, block);
	}
	const group = builder.addGroup('notion', t('块'));
	group.addItem('page', {
		label: t('页面'),
		description: t('在这篇下面新建一个子页面'),
		icon: icon(objects.fileText),
		keywords: ['page', 'subpage', 'new page', '子页面', '新页面', '新建页面', 'yemian', 'ziyemian'], // i18n-ignore: matched against what is typed
		onRun: (ctx) => void insertPage(placed(ctx, 'below'), links),
	});
	if (templates) {
		group.addItem('template', {
			label: t('模板'),
			description: t('把一个模板的内容放在这里'),
			icon: icon(objects.layoutTemplate),
			keywords: ['template', '模板', 'muban', 'mb'], // i18n-ignore: matched against what is typed
			onRun: (ctx) => templates.pick(placed(ctx, 'inline')),
		});
	}
	if (askAI) {
		group.addItem('ai-writing', {
			label: t('AI 写作'),
			description: t('生成、续写或改写，逐处审阅后再采用'),
			icon: icon(objects.sparkles),
			keywords: ['ai', 'write', 'rewrite', '改写', '生成', '续写', '写作', '小结'], // i18n-ignore: search aliases
			onRun: (ctx) => {
				placed(ctx, 'inline');
				// Let the slash menu return focus and remove its query before taking the snapshot.
				queueMicrotask(askAI);
			},
		});
	}
	group.addItem('database', {
		label: t('数据库'),
		description: t('在这里放一个新数据库（它自己是一页，在这一页下面）'),
		icon: icon(icons.database),
		keywords: ['database', 'table', 'board', 'kanban', 'gallery', 'calendar', 'timeline', 'gantt', 'chart', '数据库', '表格', '看板', '画廊', '日历', '时间线', '甘特图', '图表', 'shujuku', 'sjk'], // i18n-ignore: matched against what is typed
		onRun: (ctx) => insertDatabase(placed(ctx, 'below')),
	});
	group.addItem('callout', { label: t('提示块'), description: t('让一段话醒目'), icon: icon(icons.callout), keywords: ['callout', 'note', 'tip', 'admonition'], onRun: (ctx) => void wrapInCallout(placed(ctx, 'turn'), 'tip') });
	group.addItem('toggle', { label: t('折叠块'), description: t('把内容收起来，点开再看'), icon: icon(actions.listCollapse), keywords: ['toggle', 'details', 'fold', 'collapse'], onRun: (ctx) => void wrapInToggle(placed(ctx, 'turn')) });
	for (const [level, drawn] of [[1, icons.toggleHeading1], [2, icons.toggleHeading2], [3, icons.toggleHeading3], [4, icons.toggleHeading4]] as const) {
		group.addItem(`toggle-h${level}`, {
			label: t('折叠标题 {level}', { level }),
			description: t('标题，点开再看它下面的内容'),
			icon: icon(drawn),
			keywords: ['toggle heading', `toggle heading ${level}`, `th${level}`, `h${level}`, 'fold', 'collapse'],
			onRun: (ctx) => turn(placed(ctx, 'turn'), `toggle-h${level}`),
		});
	}
	for (const [key, count, label, description, drawn, words] of [
		['columns', 2, t('两栏'), t('左右并排两块内容'), actions.columns2, ['split', 'side by side', '双栏', 'shuanglan']], // i18n-ignore: keywords matched against what is typed
		['columns-3', 3, t('三栏'), t('并排三块内容'), actions.columns3, ['three', '多栏', 'duolan']], // i18n-ignore: keywords matched against what is typed
		['columns-4', 4, t('四栏'), t('并排四块内容'), actions.columns4, ['four', '多栏', 'duolan']], // i18n-ignore: keywords matched against what is typed
		['columns-5', 5, t('五栏'), t('并排五块内容'), actions.columns5, ['five', '多栏', 'duolan']], // i18n-ignore: keywords matched against what is typed
	] as const) {
		group.addItem(key, { label, description, icon: icon(drawn), keywords: ['columns', 'column', `col${count}`, `${count} columns`, ...words, '分栏', '并排', 'fenlan', 'bingpai'], onRun: (ctx) => void insertColumns(placed(ctx, 'below'), count) }); // i18n-ignore: keywords matched against what is typed
	}
	group.addItem('toc', {
		label: t('目录'),
		description: t('这一页的标题，点一条跳过去'),
		hint: '[TOC]',
		icon: icon(icons.contents),
		keywords: ['toc', 'contents', 'table of contents', 'outline', '目录', '大纲', 'mulu', 'ml', 'dagang'], // i18n-ignore: matched against what is typed
		onRun: (ctx) => insertToc(placed(ctx, 'below')),
	});
	// The others (a widget, a calculation…) are among these.
	for (const block of blocks) if (!block.menuGroup) add(group, block);
	group.addItem('article-link', {
		label: t('链接到页面'),
		description: t('在光标处链接另一篇'),
		hint: '[[',
		icon: icon(objects.fileSymlink),
		keywords: ['link', 'page', 'article', 'mention'],
		onRun: (ctx) => {
			const view = placed(ctx, 'inline');
			void linkArticleAt(view, links, view.state.selection.from);
		},
	});
}

/** The plugins' commands shown in the slash menu (`ctx.commands`, `places: ['slash']`), as a group of their own; `run` runs one, the `/…` typed taken away. */
export function buildCommandSlashMenu(builder: SlashMenuBuilder, commands: RetainNoteCommand[], run: (command: RetainNoteCommand) => void): void {
	if (!commands.length) return;
	const group = builder.addGroup('plugin-commands', t('插件'));
	for (const command of commands) {
		group.addItem(`command:${command.id}`, {
			label: command.label,
			icon: command.icon ?? icon(icons.prompt),
			keywords: [command.id, ...(command.keywords ?? [])],
			onRun: (ctx) => {
				placed(ctx, 'inline');
				run(command);
			},
		});
	}
}

/** An A in a colour, or over one. */
const letter = (color: string | null, back = false) =>
	icon({ ...icons.letter, shapes: [
		...(back ? [['rect', { x: 1.5, y: 1.5, width: 21, height: 21, style: `fill: var(--note-${color}-wash); stroke: none` }] as Shape] : []),
		...icons.letter.shapes.map(([tag, attrs]): Shape => [tag, color ? { ...attrs, style: back ? 'fill: rgb(var(--retainnote-sheet-ink))' : `fill: var(--note-${color})` } : attrs]),
	] });

/**
 * What is done to the line itself, last in the menu, as Notion's: 创建副本, and its colour, the words' or the
 * ground under them (`/红`, `/red`). For the whole line `/` was typed in; in an empty one, for what is typed next.
 */
export function buildLineSlashMenu(builder: SlashMenuBuilder): void {
	builder.addGroup('line-actions', t('操作')).addItem('line-duplicate', {
		label: t('创建副本'),
		description: t('在下面放一份这一块'),
		icon: icon(icons.duplicate),
		keywords: ['duplicate', 'copy', '复制', 'fuzhi', 'fz'], // i18n-ignore: matched against what is typed
		hint: keyHint(BLOCK_KEYS.duplicate),
		onRun: (ctx) => dispatchBlockAction(placed(ctx, 'inline'), { type: 'duplicate' }),
	});

	const colors = builder.addGroup('line-colors', t('颜色'));
	const paint = (key: string, label: string, svg: string, keywords: string[], mark: ColorMark | null, color: string | null) =>
		colors.addItem(key, { label, icon: svg, keywords: ['color', '颜色', 'yanse', ...keywords], onRun: (ctx) => colorLine(placed(ctx, 'inline'), mark, color) }); // i18n-ignore: search aliases
	paint('color-none', t('默认颜色'), letter(null), ['default', 'none'], null, null);
	for (const name of COLOR_NAMES) paint(`color-${name}`, colorLabel(name), letter(name), [name], 'text_color', name);
	for (const name of COLOR_NAMES) {
		paint(`ground-${name}`, t('{color}背景', { color: colorLabel(name) }), letter(name, true), [`${name}background`, 'background'], 'highlight', name);
	}
}

type ItemsOf = { getGroup(key: string): { group: { items: Array<{ key: string } & Record<string, unknown>> } } };

/**
 * 行内公式 in the menu's 插入, after 公式 (as thought-desk has Inline Math beside Math Equation): a formula in the
 * sentence where `/` was typed, being written; ⌘⇧E does the same.
 */
export function addInlineFormulaItem(builder: ItemsOf): void {
	const { items } = builder.getGroup('advanced').group;
	const at = items.findIndex((item) => item.key === 'math');
	items.splice(at < 0 ? items.length : at + 1, 0, {
		key: 'inline-math',
		label: t('行内公式'),
		description: t('句子里的公式，⌘⇧E'),
		hint: '$…$',
		icon: icon(icons.inlineEquation),
		// 行 read hang here (pinyin-pro reads it xing).
		keywords: ['inline math', 'inline', 'math', 'formula', 'equation', 'latex', 'tex', 'katex', '公式', 'hangnei', 'hangneigongshi', 'hngs', 'gongshi', 'gs'], // i18n-ignore: matched against what is typed
		onRun: (ctx: never) => void insertInlineFormula(placed(ctx, 'inline')),
	});
}

type MenuGroup = { key: string; label: string; items: Array<{ key: string } & Record<string, unknown>> };

/** The menu's order, as Notion's: what is written most first. */
const ORDER: { key: string; label: () => string; items: string[] }[] = [
	{ key: 'basic', label: () => t('基本'), items: ['text', 'h1', 'h2', 'h3', 'h4', 'bullet-list', 'ordered-list', 'task-list', 'toggle', 'page', 'callout', 'quote', 'table', 'divider', 'article-link'] },
	{ key: 'ai', label: () => 'AI', items: ['ai-writing'] },
	{ key: 'media', label: () => t('媒体'), items: ['image', 'file', 'video', 'bookmark', 'code', 'embed'] },
	{ key: 'databases', label: () => t('数据库'), items: ['database'] },
	{ key: 'more', label: () => t('高级'), items: ['toggle-h1', 'toggle-h2', 'toggle-h3', 'toggle-h4', 'toc', 'math', 'columns', 'columns-3', 'columns-4', 'columns-5', 'template'] },
	{ key: 'inline', label: () => t('行内'), items: ['inline-math'] },
];

/**
 * The items as they were added put in the menu's groups, last of all (what adds to a group of Crepe's by its key is done
 * by then). 文件 is added here; the plugins' blocks without a group of their own end 高级, those with one (化学) keep it.
 */
export function arrangeSlashMenu(builder: { build(): MenuGroup[] }, chooseFiles: (ctx: never) => void): void {
	const groups = builder.build();
	const held = new Map<string, MenuGroup['items'][number]>();
	for (const key of ['text', 'list', 'advanced', 'notion']) {
		const at = groups.findIndex((group) => group.key === key);
		if (at < 0) continue;
		for (const item of groups.splice(at, 1)[0]!.items) held.set(item.key, item);
	}
	const label = t('文件');
	held.set('file', {
		key: 'file',
		label,
		description: t('PDF、数据、代码……放进这篇的文件夹'),
		icon: icon(objects.paperclip),
		keywords: ['file', 'attachment', 'upload', 'pdf', '附件', '上传', 'fujian', 'shangchuan', ...pinyinWords(label)], // i18n-ignore: matched against what is typed
		onRun: chooseFiles,
	});
	const arranged = ORDER.map(({ key, label, items }) => ({
		key,
		label: label(),
		items: items.flatMap((each) => {
			const item = held.get(each);
			held.delete(each);
			return item ? [item] : [];
		}),
	}));
	arranged.find((group) => group.key === 'more')!.items.push(...held.values());
	groups.unshift(...arranged.filter((group) => group.items.length));
}
