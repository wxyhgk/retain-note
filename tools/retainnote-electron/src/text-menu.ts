import type { ContextMenuParams, MenuItemConstructorOptions } from 'electron';

/** What the menu does that no role does. */
export type TextMenuActions = {
	replace(word: string): void;
	learn(word: string): void;
	copyImage(x: number, y: number): void;
	copyText(text: string): void;
	open(url: string): void;
};

type Asked = Pick<ContextMenuParams, 'x' | 'y' | 'isEditable' | 'selectionText' | 'linkURL' | 'mediaType' | 'hasImageContents' | 'misspelledWord' | 'dictionarySuggestions' | 'editFlags'>;

/**
 * The menu of a right click the page left alone (words chosen, an input, a picture, a link; ⇧ held): Electron shows none
 * of its own. Where the page has a menu it prevents the event, and this is never asked. Empty: nothing to offer there.
 */
export function textMenu(asked: Asked, act: TextMenuActions): MenuItemConstructorOptions[] {
	const groups: MenuItemConstructorOptions[][] = [];
	const chosen = asked.selectionText.trim() !== '';
	if (asked.isEditable && asked.misspelledWord) {
		const word = asked.misspelledWord;
		groups.push([
			...asked.dictionarySuggestions.slice(0, 5).map((each) => ({ label: each, click: () => act.replace(each) })),
			{ label: '加入词典', click: () => act.learn(word) },
		]);
	}
	if (/^(?:https?|mailto):/iu.test(asked.linkURL)) {
		const url = asked.linkURL;
		groups.push([
			{ label: '在浏览器中打开', click: () => act.open(url) },
			{ label: '复制链接地址', click: () => act.copyText(url) },
		]);
	}
	if (asked.mediaType === 'image' && asked.hasImageContents) groups.push([{ label: '复制图片', click: () => act.copyImage(asked.x, asked.y) }]);
	if (asked.isEditable) {
		groups.push([
			{ role: 'cut', label: '剪切', enabled: asked.editFlags.canCut },
			{ role: 'copy', label: '拷贝', enabled: asked.editFlags.canCopy },
			{ role: 'paste', label: '粘贴', enabled: asked.editFlags.canPaste },
			{ role: 'pasteAndMatchStyle', label: '粘贴为纯文本', enabled: asked.editFlags.canPaste },
		]);
		groups.push([{ role: 'selectAll', label: '全选', enabled: asked.editFlags.canSelectAll }]);
	} else if (chosen) {
		groups.push([{ role: 'copy', label: '拷贝', enabled: asked.editFlags.canCopy }]);
	}
	return groups.flatMap((group, at) => (at ? [{ type: 'separator' as const }, ...group] : group));
}
