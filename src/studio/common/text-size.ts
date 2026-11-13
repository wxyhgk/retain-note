/**
 * How large the article's words are (设置 › 外观 › 正文字号, SiYuan's 字号): the editor's text only, the rest of the
 * window as it is (⌘= ⌘- in the Mac app make all of it larger). Kept in this browser; each window follows the others.
 */
export const TEXT_SIZES = [14, 15, 16, 17, 18, 20] as const;
export const DEFAULT_TEXT_SIZE = 16;

const KEY = 'studio.textSize';

export function textSize(): number {
	try {
		const kept = Number(localStorage.getItem(KEY));
		return (TEXT_SIZES as readonly number[]).includes(kept) ? kept : DEFAULT_TEXT_SIZE;
	} catch {
		return DEFAULT_TEXT_SIZE;
	}
}

function show(): void {
	const size = textSize();
	if (size === DEFAULT_TEXT_SIZE) document.documentElement.style.removeProperty('--studio-editor-font-size');
	else document.documentElement.style.setProperty('--studio-editor-font-size', `${size}px`);
}

export function setTextSize(size: number): void {
	try {
		if (size === DEFAULT_TEXT_SIZE) localStorage.removeItem(KEY);
		else localStorage.setItem(KEY, String(size));
	} catch {
		// Not kept: this time only.
	}
	show();
}

/** The size kept, shown; and what another window chose. */
export function followTextSize(): void {
	window.addEventListener('storage', (event) => {
		if (event.key === KEY || event.key === null) show();
	});
	show();
}
