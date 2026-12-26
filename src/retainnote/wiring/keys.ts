// What the whole page does on its keys (⌘K, ⌘S, ⌫ where nothing takes it) and on leaving.
import type { ArticleSession } from '../state/article-session';
import { APP_KEYS, comboKey } from '../common/shortcuts';
import { desktopBridge } from '../common/desktop-bridge';

/** The keys' names (common/shortcuts.ts, where 设置 › 快捷键 lists them too), as `KeyboardEvent.key` has them. */
const FIND = APP_KEYS.find.map(comboKey);
const FIND_KEY = comboKey(APP_KEYS.findInArticle);
const BACK = comboKey(APP_KEYS.back);
const FORWARD = comboKey(APP_KEYS.forward);
const SAVE = APP_KEYS.save.map(comboKey);
const SIDEBAR = comboKey(APP_KEYS.toggleSidebar);
const SHORTCUTS = comboKey(APP_KEYS.shortcuts);

export function bindPageKeys(
	session: ArticleSession,
	{ find, go, findInArticle, findEverywhere, toggleSidebar, shortcuts }: { find(): void; go(by: -1 | 1): void; findInArticle(): void; findEverywhere(): void; toggleSidebar(): void; shortcuts(): void },
): void {
	const bridge = desktopBridge();
	if (bridge?.platform === 'electron') {
		bridge.electron.window.onPrepareUpgrade?.(async () => await session.flush() && !session.hasUnsavedEdits());
	}
	// ⌘K or ⌘P (Ctrl elsewhere) finds an article, from anywhere; ⌘K on text selected in the editor links it instead.
	document.addEventListener('keydown', (event) => {
		if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || !FIND.includes(event.key.toLowerCase())) return;
		event.preventDefault();
		find();
	});

	// ⌘F finds in the article open, ⌘⇧F in all of them (查找替换); where nothing took it first (a code block's own ⌘F,
	// a dialog's).
	document.addEventListener('keydown', (event) => {
		if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== FIND_KEY) return;
		// A dialog showing has the keys (the hidden ones the page keeps, AI's box say, do not count).
		if ([...document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"]')].some((element) => !element.closest('[hidden]') && element.getClientRects().length > 0)) return;
		event.preventDefault();
		if (event.shiftKey) findEverywhere();
		else findInArticle();
	});

	// ⌘[ and ⌘] go back and forward among the pages opened, as ‹ › do (as in Notion), where nothing took them (in a list,
	// the editor's: out and in a level); so do the mouse's side buttons.
	document.addEventListener('keydown', (event) => {
		if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || (event.key !== BACK && event.key !== FORWARD)) return;
		event.preventDefault();
		go(event.key === BACK ? -1 : 1);
	});
	window.addEventListener('mouseup', (event) => {
		if (event.button !== 3 && event.button !== 4) return;
		event.preventDefault();
		go(event.button === 3 ? -1 : 1);
	});

	// ⌘\ (Ctrl+\ elsewhere) folds or unfolds the left column, from anywhere (as in Notion and Ramet); by the key's place
	// too, for a keyboard whose \ is typed otherwise.
	document.addEventListener('keydown', (event) => {
		if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || (event.key !== SIDEBAR && event.code !== 'Backslash')) return;
		event.preventDefault();
		toggleSidebar();
	});

	// ⇧⌘/ (⌘?; Ctrl+Shift+/ elsewhere) shows the keys, from anywhere, and hides them again (APP_KEYS.shortcuts says why
	// not ⌘/). By the key's place too: ⇧/ is ? on most layouts, something else on some.
	document.addEventListener('keydown', (event) => {
		if (event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey) || event.altKey || !event.shiftKey || (event.code !== 'Slash' && event.key !== '?' && event.key !== SHORTCUTS)) return;
		event.preventDefault();
		shortcuts();
	});

	// Saving is automatic; ⌘S (or ⌘↩) saves at once (in a plugin's frame too, through its `ctx.retainnote.save`).
	document.addEventListener('keydown', (event) => {
		if (!(event.metaKey || event.ctrlKey) || event.altKey || !SAVE.includes(event.key.length === 1 ? event.key.toLowerCase() : event.key)) return;
		event.preventDefault();
		void session.flush();
	});
	// ⌫ that nothing took (a structure editor with nothing left to delete) is "back" to WebKit, the Mac
	// app's browser: the RetainNote would leave for the app's start page. Where it isn't typed into, it does nothing.
	window.addEventListener('keydown', (event) => {
		if (event.key !== 'Backspace' || event.defaultPrevented) return;
		const target = event.target instanceof Element ? event.target : null;
		if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
		event.preventDefault();
	});
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden' && session.hasUnsavedEdits()) void session.flush();
	});
	window.addEventListener('beforeunload', (event) => {
		if (!session.hasUnsavedEdits()) return;
		void session.flush();
		event.preventDefault();
	});
}
