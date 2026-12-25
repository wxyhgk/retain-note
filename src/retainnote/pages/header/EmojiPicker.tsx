// From Ramet: packages/web/src/EmojiPicker.tsx (AGPL-3.0; see THIRD_PARTY_NOTICES.md). Native emoji instead of Twemoji's
// pictures: the page tree, the tabs, ⌘K and the blog show the icon as text, in the system's emoji font, and so does this.
import { useEffect, useRef, useState } from 'react';

import { locale, t } from '@blog/i18n/index.mjs';
import dataUrl from '@emoji-mart/data/sets/15/native.json?url';
import zhUrl from '@emoji-mart/data/i18n/zh.json?url';
import zhKeywordsUrl from './emoji-zh.json?url';
import { addZhKeywords, type EmojiMartData, type ZhKeywords } from './emoji-search';

/**
 * The emoji picker of the page's icon (emoji-mart): its categories, 最近使用 (kept in this browser, as emoji-mart keeps
 * it), search in English and Chinese. Loaded only once the icon's picker is opened (PageHeader loads this file lazily):
 * the library a chunk of its own, its data (all of it shipped with the RetainNote, no network) fetched as files.
 *
 * emoji-mart is a Web Component (its own shadow DOM): it is styled through its CSS variables (page-header.css, and the
 * colours of the popover it is in, as `r, g, b`, here), its light or dark told as the page's changes.
 */

/** The library's element: update() changes its props without making it again (its scroll and search kept). */
type PickerElement = HTMLElement & { update(props: { theme: 'light' | 'dark' }): void };

const pageTheme = (): 'light' | 'dark' => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

/** A colour as `r, g, b`, as emoji-mart's variables take it. */
function rgbOf(color: string): string | null {
	const match = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/u.exec(color);
	return match ? `${match[1]}, ${match[2]}, ${match[3]}` : null;
}

/** The picker in the colours of what it is in (the popover): not a darker card on it. */
function applyTheme(picker: HTMLElement): void {
	const around = picker.closest<HTMLElement>('.page-popover') ?? document.body;
	const style = getComputedStyle(around);
	const vars: Array<[string, string | null]> = [
		['--rgb-background', rgbOf(style.backgroundColor)],
		['--rgb-color', rgbOf(style.color)],
		['--rgb-accent', rgbOf(style.color)],
		['--rgb-input', rgbOf(style.backgroundColor)],
	];
	for (const [name, value] of vars) if (value) picker.style.setProperty(name, value);
}

/** The data, with the Chinese words put in (emoji-mart's are English); without them when they cannot be had. */
async function loadData(): Promise<unknown> {
	const [data, zh] = await Promise.all([
		fetch(dataUrl).then((response) => response.json() as Promise<EmojiMartData>),
		fetch(zhKeywordsUrl)
			.then((response) => response.json() as Promise<ZhKeywords>)
			.catch(() => null),
	]);
	return zh ? addZhKeywords(data, zh) : data;
}

export default function EmojiPicker({ onPick }: { onPick(emoji: string): void }) {
	const host = useRef<HTMLDivElement>(null);
	// Through a ref: the picker is made once, not again each time what is around it changes.
	const pick = useRef(onPick);
	pick.current = onPick;
	const [failed, setFailed] = useState(false);

	useEffect(() => {
		let cancelled = false;
		let picker: PickerElement | null = null;
		const retheme = () => {
			if (!picker) return;
			picker.update({ theme: pageTheme() });
			applyTheme(picker);
		};
		void (async () => {
			try {
				const chinese = locale().startsWith('zh');
				const [{ Picker }, i18n] = await Promise.all([import('emoji-mart'), chinese ? fetch(zhUrl).then((response) => response.json() as Promise<unknown>) : Promise.resolve(undefined)]);
				if (cancelled || !host.current) return;
				picker = new Picker({
					data: loadData,
					...(i18n ? { i18n, locale: 'zh' } : {}),
					set: 'native',
					theme: pageTheme(),
					// The popover already focused the custom icon field. Loading the search index
					// must not steal Enter from someone who just typed an emoji.
					autoFocus: false,
					previewPosition: 'none',
					skinTonePosition: 'search',
					navPosition: 'top',
					// Nine to a line: with its padding (12) and scrollbar (16), as wide as the popover (page-header.css).
					perLine: 9,
					emojiButtonSize: 36,
					emojiSize: 24,
					maxFrequentRows: 2,
					onEmojiSelect: (picked: { native?: string }) => {
						if (picked.native) pick.current(picked.native);
					},
				}) as unknown as PickerElement;
				host.current.append(picker);
				applyTheme(picker);
				window.addEventListener('themechange', retheme);
			} catch (error) {
				console.error(error);
				if (!cancelled) setFailed(true);
			}
		})();
		return () => {
			cancelled = true;
			window.removeEventListener('themechange', retheme);
			picker?.remove();
		};
	}, []);

	return failed ? <p className="icon-picker-error">{t('表情库没有载入，可以在上面输入或粘贴 emoji')}</p> : <div ref={host} className="icon-picker-host" data-emoji-picker />;
}
