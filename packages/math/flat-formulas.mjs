/**
 * KaTeX lifts and lowers the parts of a formula (an exponent, a numerator, a limit) with `position: relative; top: …`
 * on each row of a `.vlist`. WebKit (the Mac app's) gives every positioned box a layer of its own and goes through all
 * of them at each layout: an article with a few dozen formulas had some two thousand, and opening another article,
 * dragging or scrolling waited on them. Here the rows of a `.vlist` stand in the same places by their margins instead
 * (`margin-top: top; margin-bottom: -top`: each row has no height, so the next one starts where this one would have
 * been), and the `.vlist` and its rows are not positioned (`.vlist-flat`, in the RetainNote's stylesheet): no layers.
 *
 * Only where every row is lifted, not lowered (`top` at most 0): the margins between two rows meet as one, which is
 * their sum when one is above 0 and the other below, as then, and not when both are. A `.vlist` with a row lowered is
 * left as it is, and so is one whose row an absolutely placed part (an SVG: a stretched brace, a big bracket, a slash
 * through) is placed in: it would be placed in what is around the row instead.
 *
 * The same for the other boxes KaTeX positions though nothing needs it: each run of a formula that can break at the
 * end of a line (`.katex-base`) not positioned where no such part is placed in it (`.katex-base-flat`), and the empty
 * box that gives a row its height (`.pstrut`) not clipping what is in it: it has nothing in it.
 */

const TOP = /^(-?\d*\.?\d+)em$/u;
/** What `katex.css` places absolutely, and what it positions that such a part can be placed in (not the rows). */
const PLACED = 'svg, .halfarrow-left, .halfarrow-right, .brace-left, .brace-center, .brace-right';
const POSITIONED = '.katex, .katex-html, .katex-base, .clap, .llap, .rlap, .katex-rule, .delimcenter, .op-symbol, .accent-body, .katex-stretchy, .hide-tail, .cd-vert-arrow';

/** The `.vlist`s a row of which an absolutely placed part is placed in, and the `.katex-base`s one is placed in. */
function holdingPlaced(root) {
	const holding = new Set();
	for (const part of root.querySelectorAll(PLACED)) {
		for (let box = part.parentElement; box; box = box.parentElement) {
			if (box.parentElement?.classList.contains('vlist')) {
				holding.add(box.parentElement);
				break;
			}
			if (box.classList.contains('katex-base')) holding.add(box);
			if (box.matches(POSITIONED)) break;
		}
	}
	return holding;
}

/** The rows of every `.vlist` in `root` put in place by their margins, where they can be. */
export function flattenFormulas(root) {
	const holding = holdingPlaced(root);
	for (const list of root.querySelectorAll('.vlist')) {
		if (holding.has(list)) continue;
		const rows = [...list.children];
		// A row with no `top` (the empty one a `.vlist` of a depth has) stays where it is.
		const tops = rows.map((row) => (row.style.top ? TOP.exec(row.style.top)?.[1] : '0'));
		if (!rows.length || tops.some((top) => top === undefined || Number(top) > 0)) continue;
		if (rows.some((row) => row.style.marginTop || row.style.marginBottom)) continue;
		rows.forEach((row, index) => {
			const top = Number(tops[index]);
			if (!top) return;
			row.style.removeProperty('top');
			row.style.marginTop = `${top}em`;
			row.style.marginBottom = `${-top}em`;
		});
		list.classList.add('vlist-flat');
	}
	for (const base of root.querySelectorAll('.katex-base')) if (!holding.has(base)) base.classList.add('katex-base-flat');
}

/** `html` (KaTeX's) with its rows put in place by their margins; as it is where there is no DOM (on the server). */
export function flatFormulaHtml(html) {
	if (typeof document === 'undefined' || !html.includes('katex-base')) return html;
	const template = document.createElement('template');
	template.innerHTML = html;
	flattenFormulas(template.content);
	return template.innerHTML;
}
