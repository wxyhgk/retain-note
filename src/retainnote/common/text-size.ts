import { forget, keep, kept } from './kept';

/**
 * How large the article's words are (设置 › 外观 › 正文字号, SiYuan's 字号): the editor's text only, the rest of the
 * window as it is (⌘= ⌘- in the Mac app make all of it larger). Kept in this browser; each window follows the others.
 */
export const TEXT_SIZES = [14, 15, 16, 17, 18, 20] as const;
export const DEFAULT_TEXT_SIZE = 16;

const KEY = 'retainnote.textSize';

export function textSize(): number {
	return kept(KEY, DEFAULT_TEXT_SIZE, (size) => (TEXT_SIZES as readonly unknown[]).includes(size));
}

function show(): void {
	const size = textSize();
	if (size === DEFAULT_TEXT_SIZE) document.documentElement.style.removeProperty('--retainnote-editor-font-size');
	else document.documentElement.style.setProperty('--retainnote-editor-font-size', `${size}px`);
}

export function setTextSize(size: number): void {
	// Kept as the number it is (`17`), as it was kept before.
	if (size === DEFAULT_TEXT_SIZE) forget(KEY);
	else keep(KEY, size);
	show();
}

/** The size kept, shown; and what another window chose. */
export function followTextSize(): void {
	window.addEventListener('storage', (event) => {
		if (event.key === KEY || event.key === null) show();
	});
	show();
}
