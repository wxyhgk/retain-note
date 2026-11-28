import { forget, keep, kept, STORED } from './kept';
import { DEFAULT_TEXT_SIZE, isTextSize } from './appearance-values.mjs';
export { DEFAULT_TEXT_SIZE, TEXT_SIZES } from './appearance-values.mjs';

/**
 * How large the article's words are (设置 › 外观 › 正文字号, SiYuan's 字号): the editor's text only, the rest of the
 * window as it is (⌘= ⌘- in the Mac app make all of it larger). Kept in this browser; each window follows the others.
 */
const KEY = STORED.textSize;

export function textSize(): number {
	return kept(KEY, DEFAULT_TEXT_SIZE, isTextSize);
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
