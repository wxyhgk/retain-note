import { t } from '@blog/i18n/index.mjs';
import { listBookmarks, saveBookmarks } from '../api/bookmarks';
import { showToast } from '../common/toast';
import { createBookmarkList } from '../reading/bookmark-list';
import type { ReadingBookmark } from '../reading/bookmark-model';
import { createBookmarks } from '../reading/bookmarks';
import { createFocusMode } from '../reading/focus-mode';
import { glidingCaret, glidingCaretOn, setGlidingCaret } from '../reading/gliding-caret';
import { openDialog } from '../shell/dialogs/Dialogs';
import { comboCode, READING_KEYS, shownKey } from '../common/shortcuts';
import '../reading/reading.css';

/**
 * Reading (reading/): 书签 in the margin, listed in the outline and found by ⌘K's 搜索书签; 专注模式 and 打字机模式; 平滑光标
 * (off unless turned on in ⌘K).
 * Their keys (checked free in the RetainNote's: ⌘D duplicates a block, ⇧⌘F finds in all the pages):
 * - ⇧⌘D marks the caret's block, or unmarks it; ⌃⌘↑ / ⌃⌘↓ go to the bookmark before or after it;
 * - ⌥⌘F turns focus mode on or off (Esc leaves it too).
 */

/** As 设置 › 快捷键 lists them (common/shortcuts.ts). */
export const BOOKMARK_KEYS = shownKey(READING_KEYS.bookmark);
export const FOCUS_KEYS = shownKey(READING_KEYS.focus);

type ReadingParts = {
	/** The editor's panel, the box that scrolls the editor, the outline at its right edge. */
	panel: HTMLElement;
	scroller: HTMLElement;
	rail: HTMLElement;
	outline: { draw(): void };
	/** Whether the article is what the page shows now (not the drive, AI 问答…). */
	showing(): boolean;
	/** The articles' titles, by their folder names (null: no longer there). */
	title(slug: string): string | null;
	/** Another article opened (for a bookmark of it chosen in ⌘K). */
	open(slug: string): void;
};

/** Typed in a field of its own (the AI panel's, a dialog's), not the article. */
const elsewhere = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('input, textarea, select, [contenteditable="true"]:not(.ProseMirror), .cm-editor')) && !target.closest('#crepe-editor');

export function createReading(parts: ReadingParts) {
	const bookmarks = createBookmarks({
		scroller: () => parts.scroller,
		load: listBookmarks,
		save: saveBookmarks,
		changed: () => list.draw(),
		say: (message) => showToast(message),
		keys: BOOKMARK_KEYS,
	});
	const list = createBookmarkList(parts.rail, bookmarks, () => parts.outline.draw());
	const focus = createFocusMode({ panel: parts.panel, scroller: () => parts.scroller });
	let round = 0;

	function searchBookmarks(): void {
		openDialog('bookmarks', {
			round: ++round,
			current: bookmarks.slug(),
			list: () => {
				bookmarks.flush();
				return listBookmarks();
			},
			title: parts.title,
			choose(bookmark: ReadingBookmark) {
				bookmarks.revealWhenOpened({ slug: bookmark.slug, created: bookmark.created });
				if (bookmark.slug !== bookmarks.slug()) parts.open(bookmark.slug);
			},
		});
	}

	document.addEventListener('keydown', (event) => {
		if (event.defaultPrevented || event.isComposing || !parts.showing() || elsewhere(event.target)) return;
		const mod = event.metaKey || event.ctrlKey;
		// ⇧⌘D (Ctrl+Shift+D elsewhere).
		if (mod && event.shiftKey && !event.altKey && event.code === comboCode(READING_KEYS.bookmark)) {
			if (bookmarks.toggleAtCaret()) event.preventDefault();
			return;
		}
		// ⌃⌘↑ ⌃⌘↓ (Ctrl+Alt+↑ ↓ elsewhere).
		if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.shiftKey && ((event.metaKey && event.ctrlKey && !event.altKey) || (!event.metaKey && event.ctrlKey && event.altKey))) {
			if (bookmarks.step(event.key === 'ArrowDown' ? 1 : -1)) event.preventDefault();
			return;
		}
		// ⌥⌘F (Ctrl+Alt+F elsewhere): its key, not the letter ⌥ makes of it.
		if (mod && event.altKey && !event.shiftKey && event.code === comboCode(READING_KEYS.focus)) {
			event.preventDefault();
			focus.toggle();
		}
	});

	return {
		/** The main editor's plugins: the bookmarks, focus mode, the gliding caret. */
		plugins: [bookmarks.plugin, focus.plugin, glidingCaret].flat(),
		/** Another article is about to be shown. */
		leave: () => bookmarks.leave(),
		/** An article shown, all of it: its bookmarks found again (not a book's window: they are kept for none). */
		opened: (slug: string, whole: boolean) => bookmarks.opened(whole ? slug : null),
		searchBookmarks,
		/** ⌘K's commands (`>`). */
		commands: (article: boolean) => [
			{ key: 'reading:bookmarks', label: t('搜索书签…'), icon: '⚑', hint: t('所有页面的书签'), run: searchBookmarks },
			...(article
				? [
						{ key: 'reading:bookmark', label: t('添加或移除书签'), icon: '⚑', hint: BOOKMARK_KEYS, run: () => void bookmarks.toggleAtCaret() },
						{ key: 'reading:focus', label: focus.on() ? t('离开专注模式') : t('专注模式'), icon: '◉', hint: FOCUS_KEYS, run: () => focus.toggle() },
					]
				: []),
			{ key: 'reading:caret', label: glidingCaretOn() ? t('关闭平滑光标') : t('平滑光标'), icon: '⎸', hint: t('光标滑到新的位置（打字时不滑）'), run: () => setGlidingCaret(!glidingCaretOn()) },
			{ key: 'reading:typewriter', label: focus.typewriter() ? t('关闭打字机模式') : t('打字机模式'), icon: '⇕', hint: t('光标所在的行停在页面中间'), run: () => focus.setTypewriter(!focus.typewriter()) },
		],
		bookmarks,
		focus,
	};
}

export type Reading = ReturnType<typeof createReading>;
