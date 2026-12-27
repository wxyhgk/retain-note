/**
 * The RetainNote's own kind on the clipboard: blocks copied in one of its editors (an article, the article beside, an
 * AI's answer), whole, for a paste in another to have them as they were, whatever the HTML and plain text beside them
 * (what other programs read) make of them. On the clipboard as its own type, and the same inside the HTML (an
 * attribute round it): WebKit (RetainNote.app) may keep only the standard types, and a page's HTML is kept.
 * After open-vetta's clipboard-segments (its own type, and the same in an attribute of the HTML).
 */

export const COPIED_TYPE = 'application/x-retainnote-blocks+json';
const ATTRIBUTE = 'data-retainnote-blocks';
const VERSION = 1;

/** What was copied. */
export type Copied = {
	/** The page it is from (its files are in its folder), or null (an AI's answer). */
	from: string | null;
	/** It as Markdown: what any of the editors reads. */
	markdown: string;
	/** It as the editor had it (ProseMirror's slice, as JSON): the same editor takes it back exactly. */
	slice?: unknown;
	/** The page's files it shows (`assets/paper.pdf`), to go with it to another page. */
	files?: string[];
	/** Cut, not copied: the pages it is blocks of go with it to another page. */
	cut?: true;
};

function parsed(text: string): Copied | null {
	if (!text || text.length > 20_000_000) return null;
	try {
		const value = JSON.parse(text) as Partial<Copied> & { v?: number };
		if (value?.v !== VERSION || typeof value.markdown !== 'string') return null;
		return {
			from: typeof value.from === 'string' ? value.from : null,
			markdown: value.markdown,
			...(value.slice !== undefined ? { slice: value.slice } : {}),
			...(value.cut === true ? { cut: true as const } : {}),
			...(Array.isArray(value.files) ? { files: value.files.filter((file): file is string => typeof file === 'string') } : {}),
		};
	} catch {
		return null;
	}
}

const encoded = (copied: Copied) => JSON.stringify({ v: VERSION, ...copied });

/** The HTML with what was copied in an attribute round it. */
export function htmlWithCopied(html: string, copied: Copied): string {
	return `<div ${ATTRIBUTE}="${encodeURIComponent(encoded(copied))}">${html}</div>`;
}

/** Puts what was copied on the clipboard: its own type, and in the HTML there (or made of the Markdown). */
export function writeCopied(data: DataTransfer, copied: Copied): void {
	data.setData(COPIED_TYPE, encoded(copied));
	const html = data.getData('text/html');
	if (html) data.setData('text/html', htmlWithCopied(html, copied));
}

/** What the RetainNote copied, from its own type or from the HTML; null for anything else. */
export function readCopied(data: Pick<DataTransfer, 'getData'>): Copied | null {
	const get = (type: string) => {
		try {
			return data.getData(type);
		} catch {
			return '';
		}
	};
	const own = parsed(get(COPIED_TYPE));
	if (own) return own;
	const found = new RegExp(`${ATTRIBUTE}="([^"]+)"`, 'u').exec(get('text/html'));
	if (!found) return null;
	try {
		return parsed(decodeURIComponent(found[1]!));
	} catch {
		return null;
	}
}

/**
 * What the RetainNote copied, when it is one block of code or one formula: its code, its TeX. Pasted into code or a
 * formula's source that is what goes in (not its fence, its `$$`); anything else goes in as its Markdown.
 */
export function codeOfCopied(copied: Copied): string | null {
	const markdown = copied.markdown.replace(/\n+$/u, '');
	const fenced = /^(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n?\1$/u.exec(markdown);
	if (fenced && !fenced[2]!.split('\n').some((line) => line.startsWith(fenced[1]!))) return fenced[2]!;
	const formula = /^\$\$\n?([\s\S]*?)\n?\$\$$/u.exec(markdown) ?? /^\\\[\n?([\s\S]*?)\n?\\\]$/u.exec(markdown);
	if (!formula) return /^\$([^$\n]+)\$$/u.exec(markdown)?.[1] ?? null;
	return formula ? formula[1]! : null;
}
