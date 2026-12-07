import { holdsEncryptedPackage, isOle2, type DocumentFailure } from './bytes.ts';

/**
 * A Word document's pages one under another, drawn by docx-preview into a shadow root on `host`: its styles (and the
 * font faces, classes it writes) can never reach the page, nor the page's reach it. What the AI panel's file view shows a
 * `.docx` with (src/retainnote/ai/panel/WordView.tsx); the files panel's preview and the viewer window draw one into the
 * page itself (render.ts).
 */

// From Kettu: src/renderer/src/features/files/word-viewer.tsx and word-document.css (AGPL-3.0, THIRD_PARTY_NOTICES.md):
// its options, font fallbacks, shadow root and links; its zoom is the view's (WordView.tsx).

/**
 * Pictures come out as data URLs (nothing to revoke). Embedded fonts stay off: a font face written into a shadow root does
 * not apply, and one written outside it would put a document's fonts in the page. Linked content and embedded HTML are
 * never read.
 */
const RENDER = {
	className: 'docx',
	inWrapper: true,
	breakPages: true,
	ignoreLastRenderedPageBreak: false,
	renderHeaders: true,
	renderFooters: true,
	renderFootnotes: true,
	renderEndnotes: true,
	renderAltChunks: false,
	useBase64URL: true,
	ignoreFonts: true,
	experimental: true,
};

/**
 * Inside the shadow root, after the styles docx-preview writes there. The page's custom properties (its colours) still
 * reach in; nothing else of the page does. Pages are white in both themes, as paper is.
 */
const DOCUMENT_STYLES = `
:host { all: initial; display: block; -webkit-user-select: text; user-select: text; }
.docx-wrapper { box-sizing: border-box; width: max-content; min-width: 100%; padding: 24px 24px 12px; align-items: flex-start; background: transparent; }
.docx-wrapper > section.docx { flex: none; margin: 0 auto 12px; background: #ffffff; color: #000000; box-shadow: var(--retainnote-shadow-sm); }
.docx a[href] { cursor: pointer; }
::selection { background: var(--retainnote-text-select); }
`;

const SERIF = /times|georgia|cambria|garamond|palatino|book antiqua|century|constantia|baskerville|simsun|song|mincho|batang|fangsong|kai|宋|仿宋|楷/iu; // i18n-ignore
const MONOSPACE = /courier|consolas|menlo|monaco|lucida console|mono|fixedsys/iu;

/** The installed family that stands closest to a document's own font where that is missing. */
export function genericFor(family: string): string {
	const first = family.split(',')[0] ?? '';
	if (MONOSPACE.test(first)) return 'monospace';
	return SERIF.test(first) ? 'serif' : 'sans-serif';
}

function addFallback(style: CSSStyleDeclaration): void {
	const family = style.getPropertyValue('font-family');
	if (family) style.setProperty('font-family', `${family}, ${genericFor(family)}`);
}

/** Ends every font list the document writes with a generic family. */
function addFontFallbacks(shadow: ShadowRoot): void {
	for (const sheet of shadow.styleSheets) for (const rule of sheet.cssRules) if (rule instanceof CSSStyleRule) addFallback(rule.style);
	for (const element of shadow.querySelectorAll<HTMLElement>('[style*="font-family"]')) addFallback(element.style);
}

export type DrawnWord = { pages: number; widest: number; stop(): void };

/**
 * Draws the document `bytes` into `host`'s shadow root. Links in it: one to a place in it scrolls there, an http(s)
 * one opens in a new tab, any other goes nowhere. Throws a `DocumentFailure` (`encrypted`, `invalid`) when it cannot.
 */
export async function drawWord(bytes: Uint8Array, host: HTMLElement): Promise<DrawnWord> {
	// A password-protected Word file is an OLE2 container, not an archive; so is an old `.doc`.
	if (isOle2(bytes)) throw (holdsEncryptedPackage(bytes) ? 'encrypted' : 'invalid') satisfies DocumentFailure;
	const { renderAsync } = await import('docx-preview');
	const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
	const styles = document.createElement('div');
	const body = document.createElement('div');
	const base = new CSSStyleSheet();
	base.replaceSync(DOCUMENT_STYLES);
	shadow.adoptedStyleSheets = [base];
	shadow.replaceChildren(styles, body);
	try {
		await renderAsync(bytes, body, styles, RENDER);
	} catch {
		throw 'invalid' satisfies DocumentFailure;
	}
	addFontFallbacks(shadow);
	const onLink = (event: Event) => {
		const link = (event.target as Element | null)?.closest('a');
		if (!link) return;
		event.preventDefault();
		if (event.type !== 'click') return;
		const href = link.getAttribute('href') ?? '';
		if (href.startsWith('#')) return void shadow.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView();
		const target = URL.canParse(href) ? new URL(href) : null;
		if (target?.protocol === 'https:' || target?.protocol === 'http:') window.open(target.href, '_blank', 'noopener,noreferrer');
	};
	shadow.addEventListener('click', onLink);
	shadow.addEventListener('auxclick', onLink);
	const pages = [...shadow.querySelectorAll<HTMLElement>('section.docx')];
	return {
		pages: pages.length,
		widest: pages.length ? Math.max(...pages.map((page) => page.offsetWidth)) : 794,
		stop() {
			shadow.removeEventListener('click', onLink);
			shadow.removeEventListener('auxclick', onLink);
			shadow.replaceChildren();
		},
	};
}
