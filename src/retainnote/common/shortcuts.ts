// After Ramet: packages/web/src/editor/shortcuts.ts (AGPL; the list of keys and the bindings from one table), written
// anew for the RetainNote's keys, which are bound in many places.
import { t } from '@blog/i18n/index.mjs';
import { blockActionItems } from '@blog/editor-kit/blocks/block-actions.ts';
import { INLINE_MARKS } from '@blog/editor-kit/inline-marks.ts';
import { INLINE_FORMULA_KEY } from '@blog/editor-kit/math/inline-math.ts';
import { SIDEBAR_KEY } from '../shell/sidebar-sizes';

/**
 * The RetainNote's keys, and the list of them in 设置 › 通用 › 快捷键 (ShortcutSettings.tsx), from the same names: keys
 * given as data where they are bound (the marks' `shortcut` in inline-marks.ts, a block menu item's in block-actions.ts,
 * a plugin's command's `keys`) are listed from there; those bound by hand (the page's ⌘K, the editor's ⌘D, 书签's ⇧⌘D)
 * are named here, and their bindings read the names from here. What Milkdown binds by itself (⌘B, ⌘Z…) is listed as
 * it binds it. A key changed is changed here, or in the data it is listed from.
 *
 * Keys are written as ProseMirror's keymaps name them: `Mod-Shift-f` (Mod: ⌘ on a Mac, Ctrl elsewhere).
 */

/** The page's (wiring/keys.ts). */
export const APP_KEYS = {
	find: ['Mod-k', 'Mod-p'],
	findInArticle: 'Mod-f',
	findEverywhere: 'Mod-Shift-f',
	back: 'Mod-[',
	forward: 'Mod-]',
	save: ['Mod-s', 'Mod-Enter'],
	/** 对话管理 (wiring/ai-chat.ts). */
	manageChats: 'Mod-Shift-o',
	/** The left column folded or unfolded (shell/sidebar-edge.ts), as Notion's and Ramet's ⌘\. */
	toggleSidebar: SIDEBAR_KEY,
	/**
	 * This list over the page (shell/dialogs/ShortcutsDialog.tsx), from anywhere. Not Kettu's ⌘/: the AI panel's ⌘/
	 * opens its model picker, and a code block's (CodeMirror's) comments a line; ⇧⌘/ (⌘?) is nobody's.
	 */
	shortcuts: 'Mod-Shift-/',
} as const;

/** The editor's, bound by the RetainNote (editor/block-key-plugins.ts, retainnote-editor.ts). */
export const EDITOR_KEYS = {
	strike: 'Mod-Shift-s',
	link: 'Mod-k',
	selectAll: 'Mod-a',
	askAI: 'Mod-j',
	/** Out of a table, to the line under it. */
	tableExit: 'Mod-Enter',
} as const;

/** Reading's (wiring/reading.ts). */
export const READING_KEYS = {
	bookmark: 'Mod-Shift-d',
	focus: 'Mod-Alt-f',
} as const;

/** The key a combination ends with, as `KeyboardEvent.key` (lower case) has it: `Mod-Shift-f` → `f`. */
export function comboKey(combo: string): string {
	const key = combo.slice(combo.lastIndexOf('-') + 1) || '-';
	return key.length === 1 ? key.toLowerCase() : key;
}

/** The key a combination ends with, as `KeyboardEvent.code` has it for a letter (whatever the layout): `KeyF`. */
export function comboCode(combo: string): string {
	return `Key${comboKey(combo).toUpperCase()}`;
}

export type ShortcutRow = { label: string; keys: string[] };
export type ShortcutGroup = { id: string; title: string; rows: ShortcutRow[] };

const MAC = () => /Mac|iPhone|iPad/u.test(globalThis.navigator?.platform ?? '');

/**
 * A key written for the list as the menus write keys (@blog/editor-kit/key-hint.ts): `⇧⌘F` on a Mac (⌃⌥⇧⌘ in that
 * order), `Ctrl+Shift+F` elsewhere; `↩`, `Esc`, `⌫` for keys of their own.
 */
export function shownKey(key: string): string {
	const minus = key.endsWith('--');
	const parts = minus ? [...key.slice(0, -2).split('-'), '-'] : key.split('-');
	const last = parts.pop()!;
	const names: Record<string, string> = { Enter: '↩', Escape: 'Esc', Backspace: '⌫', Tab: 'Tab', Space: t('空格'), ArrowUp: '↑', ArrowDown: '↓' };
	const shown = names[last] ?? (last.length === 1 ? last.toUpperCase() : last);
	if (MAC()) {
		const order = ['Ctrl', 'Alt', 'Shift', 'Mod'];
		const glyphs: Record<string, string> = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Mod: '⌘' };
		return [...parts].sort((left, right) => order.indexOf(left) - order.indexOf(right)).map((part) => glyphs[part] ?? part).join('') + shown;
	}
	const words: Record<string, string> = { Mod: 'Ctrl' };
	return [...parts.map((part) => words[part] ?? part), shown].join('+');
}

/** A command a plugin gave a key (`ctx.commands`, keys: …). */
export type KeyedCommand = { label: string; keys?: string | string[] };

/** Every key, in groups as 设置 lists them; `commands`: the plugins' commands that have keys. */
export function shortcutGroups(commands: readonly KeyedCommand[] = []): ShortcutGroup[] {
	const blockKeys = blockActionItems({ type: { name: 'paragraph' }, attrs: {}, firstChild: null }).filter((item) => item.shortcut && item.shortcut !== 'Backspace');
	const marks = INLINE_MARKS.filter((mark) => mark.shortcut).map((mark) => ({ label: mark.name === 'highlight' ? t('高亮，或上次用的颜色') : mark.label, keys: [mark.shortcut!] }));
	const groups: ShortcutGroup[] = [
		{
			id: 'app',
			title: t('全局'),
			rows: [
				{ label: t('搜索页面、命令（输入 > 找命令）'), keys: [...APP_KEYS.find] },
				{ label: t('立刻保存（平时自动保存）'), keys: [...APP_KEYS.save] },
				{ label: t('后退、前进'), keys: [APP_KEYS.back, APP_KEYS.forward] },
				{ label: t('按住或右键 ‹ ›：最近去过的页面、全部历史'), keys: [] },
				{ label: t('在新标签页打开页面'), keys: ['Mod-t'] },
				{ label: t('重新打开关闭的标签页'), keys: ['Mod-Shift-t'] },
				{ label: t('下一个、上一个标签页'), keys: ['Ctrl-Tab', 'Ctrl-Shift-Tab'] },
				{ label: t('第 1 到 8 个、最后一个标签页'), keys: ['Mod-1', 'Mod-9'] },
				{ label: t('在这一页里查找替换'), keys: [APP_KEYS.findInArticle] },
				{ label: t('在全部页面里查找替换'), keys: [APP_KEYS.findEverywhere] },
				{ label: t('对话管理'), keys: [APP_KEYS.manageChats] },
				{ label: t('收起、展开左边栏'), keys: [APP_KEYS.toggleSidebar] },
				{ label: t('快捷键一览'), keys: [APP_KEYS.shortcuts] },
			],
		},
		{
			id: 'format',
			title: t('文字格式'),
			rows: [
				{ label: t('粗体'), keys: ['Mod-b'] },
				{ label: t('斜体'), keys: ['Mod-i'] },
				{ label: t('删除线'), keys: [EDITOR_KEYS.strike] },
				...marks,
				{ label: t('行内代码'), keys: ['Mod-e'] },
				{ label: t('行内公式'), keys: [INLINE_FORMULA_KEY] },
				{ label: t('链接（先选中文字；没选中时是搜索）'), keys: [EDITOR_KEYS.link] },
				{ label: t('文字颜色、背景颜色：选中文字后点工具条上的「颜色」'), keys: [] },
			],
		},
		{
			id: 'blocks',
			title: t('块'),
			rows: [
				{ label: t('选中光标所在的块'), keys: ['Escape'] },
				{ label: t('选中的块扩到上一块、下一块'), keys: ['Shift-ArrowUp', 'Shift-ArrowDown'] },
				...blockKeys.map((item) => ({ label: item.label, keys: [item.shortcut!] })),
				{ label: t('先选这一块，再选全部'), keys: [EDITOR_KEYS.selectAll] },
				{ label: t('删除选中的块'), keys: ['Backspace'] },
				{ label: t('表格里：下一格、上一格'), keys: ['Tab', 'Shift-Tab'] },
				{ label: t('离开表格'), keys: [EDITOR_KEYS.tableExit] },
				{ label: t('列表里：缩进、取消缩进'), keys: ['Tab', 'Shift-Tab'] },
				{ label: t('勾选待办；折叠块标题里：展开、收起'), keys: ['Mod-Enter'] },
				{ label: t('全部折叠块：展开、收起'), keys: ['Mod-Alt-t'] },
				{ label: t('换行不分段'), keys: ['Shift-Enter'] },
			],
		},
		{
			id: 'edit',
			title: t('编辑'),
			rows: [
				{ label: t('撤销'), keys: ['Mod-z'] },
				{ label: t('重做'), keys: ['Mod-Shift-z'] },
				{ label: t('刚变完（**粗** → 粗体、-- → —）变回原来打的字'), keys: ['Backspace'] },
				{ label: t('斜杠菜单：插入块'), keys: ['/'] },
			],
		},
		{
			id: 'ai',
			title: 'AI',
			rows: [
				{ label: t('让 AI 改写选中的文字或块'), keys: [EDITOR_KEYS.askAI] },
				{ label: t('空的一行里：让 AI 在这里写'), keys: ['Space'] },
			],
		},
		{
			id: 'reading',
			title: t('阅读'),
			rows: [
				{ label: t('给这一块加书签，或去掉'), keys: [READING_KEYS.bookmark] },
				{ label: t('上一个、下一个书签'), keys: MAC() ? ['Ctrl-Mod-ArrowUp', 'Ctrl-Mod-ArrowDown'] : ['Ctrl-Alt-ArrowUp', 'Ctrl-Alt-ArrowDown'] },
				{ label: t('专注模式'), keys: [READING_KEYS.focus] },
			],
		},
	];
	const plugins = commands.filter((command) => command.keys && [command.keys].flat().length).map((command) => ({ label: command.label, keys: [command.keys!].flat() }));
	if (plugins.length) groups.push({ id: 'plugins', title: t('插件'), rows: plugins });
	if (MAC()) {
		groups.push({
			id: 'mac-app',
			title: t('Mac 应用'),
			rows: [
				{ label: t('放大、缩小、原来大小'), keys: ['Mod-=', 'Mod--', 'Mod-0'] },
				{ label: t('关闭标签页，只剩一个时关掉窗口'), keys: ['Mod-w'] },
				{ label: t('退出'), keys: ['Mod-q'] },
			],
		});
	}
	return groups;
}

// From Kettu: src/renderer/src/features/shell/shortcuts-dialog.tsx (the rows narrowed by their names or their key caps).
/**
 * The groups with only the rows whose name, or keys as shown (`shown`: ⇧⌘F, Ctrl+Shift+F), have every word of `query`
 * (any case); groups left empty, left out. An empty query keeps them all.
 */
export function filterShortcuts(groups: readonly ShortcutGroup[], query: string, shown: (key: string) => string = shownKey): ShortcutGroup[] {
	const words = query.trim().toLocaleLowerCase('zh-CN').split(/\s+/u).filter(Boolean);
	if (!words.length) return [...groups];
	return groups.flatMap((group) => {
		const rows = group.rows.filter((row) => {
			const text = [group.title, row.label, ...row.keys.map(shown)].join(' ').toLocaleLowerCase('zh-CN');
			return words.every((word) => text.includes(word));
		});
		return rows.length ? [{ ...group, rows }] : [];
	});
}
