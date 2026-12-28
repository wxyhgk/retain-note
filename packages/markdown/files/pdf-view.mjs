import { fenceOption, shownHeight, shownWidth, withFenceOption } from '../widgets/fence-size.mjs';

/**
 * A PDF shown in the page, as Notion's PDF block: a link to it alone in its paragraph, its title saying so (as a link
 * mention's does, remark-link-mentions.mjs), and how large when it was dragged to a size:
 *
 *     [论文](./assets/paper.pdf "view=inline height=640 width=80%")
 *
 * Any other Markdown reader has the link. Without `view=inline` it is a file card, as it always was; words in the
 * title that are none of these stay as written.
 */

/** How tall one is, unless its title says. */
export const PDF_HEIGHT = 640;
export const PDF_LEAST = 240;
export const PDF_MOST = 2000;
/** One larger is left a link: the reader takes it whole into memory. */
export const PDF_MOST_BYTES = 100 * 1024 * 1024;
/** What the browser's reader is told: as wide as the frame, its list of pages closed. */
export const PDF_READER = '#view=FitH&navpanes=0';

/** How a link's title has its PDF shown (null in either: its own size); null: as a file card. */
export function pdfView(title) {
	if (fenceOption(title, 'view') !== 'inline') return null;
	return { height: shownHeight(fenceOption(title, 'height'), PDF_LEAST, PDF_MOST) || null, width: shownWidth(fenceOption(title, 'width')) || null };
}

/** The title with that said in it, or (null) no longer: null when nothing is left of it. */
export function withPdfView(title, view) {
	let next = withFenceOption(title, 'view', view ? 'inline' : '');
	next = withFenceOption(next, 'height', view?.height ? String(view.height) : '');
	next = withFenceOption(next, 'width', view?.width ? `${view.width}%` : '');
	return next || null;
}

/** Whether an address of another site is a PDF's: http(s), `….pdf` (or arXiv's, which leaves that out). */
export function webPdf(address) {
	let url;
	try {
		url = new URL(String(address ?? '').trim());
	} catch {
		return false;
	}
	if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return false;
	return /\.pdf$/iu.test(url.pathname) || (/^(?:www\.|export\.)?arxiv\.org$/iu.test(url.hostname) && /^\/pdf\/./u.test(url.pathname));
}
