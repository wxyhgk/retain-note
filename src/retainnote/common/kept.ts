/**
 * What the RetainNote keeps in this browser (localStorage): the author's choices of this computer (how the right column was
 * left, the pages starred, where a window was put…). Storage may be refused (a private window, storage turned off) or
 * full, and what is kept may be from an older RetainNote: reading then gives the fallback, writing does nothing, quietly —
 * the choice lasts for this visit only.
 *
 * Values are kept as JSON (`kept`, `keep`), except the few kept as plain words since before (`keptText`, `keepText`:
 * the theme, the article open last…), which other code reads as they are.
 */

/**
 * The keys read in more than one place: by their module, and by the script page/render.tsx puts in the page, which
 * reads them before anything else loads (the theme, the right column as it was left, the article to open and its
 * picture).
 */
export const STORED = {
	/** `light`, `dark`, none for the system's (plain words; the blog keeps it so too). common/theme.ts. */
	theme: 'theme',
	/** The right column: open, its tab and width (JSON). panels/side-panel.ts. */
	sidePanel: 'retainnote.side-panel',
	/** The left column's width, dragged (JSON: a number). shell/sidebar-edge.ts. */
	sidebarWidth: 'retainnote.sidebar-width',
	/** The article open last (plain words: its folder name). wiring/pages.ts. */
	lastArticle: 'retainnote.lastArticle',
	/** The page as it was left (JSON). pages/page-snapshot.ts. */
	snapshot: 'retainnote.snapshot',
	/** The article's text size (JSON). common/text-size.ts. */
	textSize: 'retainnote.textSize',
} as const;

/** A dragged size is kept once it has rested this long (ms); while it moves it is only shown. */
export const SAVE_REST_MS = 300;

/**
 * The value kept under `key` (JSON), or `fallback` when there is none, it cannot be read, or it fails `check` (kept by
 * an older RetainNote, changed by hand).
 */
export function kept<T>(key: string, fallback: T, check?: (value: unknown) => boolean): T {
	try {
		const text = localStorage.getItem(key);
		if (text === null) return fallback;
		const value: unknown = JSON.parse(text);
		return value !== null && (!check || check(value)) ? (value as T) : fallback;
	} catch {
		return fallback;
	}
}

/** `value` kept under `key`, as JSON; nothing when storage refuses it. */
export function keep(key: string, value: unknown): void {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		// Storage refused (a private window) or full: kept for this visit only.
	}
}

/** What is kept under `key` let go. */
export function forget(key: string): void {
	try {
		localStorage.removeItem(key);
	} catch {
		// No storage: nothing kept.
	}
}

/** The words kept under `key` as they are (not JSON), or null. */
export function keptText(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

/** `text` kept under `key` as it is (not JSON). */
export function keepText(key: string, text: string): void {
	try {
		localStorage.setItem(key, text);
	} catch {
		// Storage refused (a private window) or full: kept for this visit only.
	}
}
