import { expect, test } from '@playwright/test';

import { appendToFixture, editor, openRetainNote, resetFixture } from './retainnote.ts';

// A formula's parts put in place by their margins, not positioned (flat-formulas.mjs): no layer each in WebKit, and
// every part where KaTeX's positioning put it.

const FORMULAS = [
	String.raw`x^{2}_{i}`,
	String.raw`\frac{\partial^2 \psi}{\partial x^2}`,
	String.raw`\sqrt[3]{\frac{x^2+1}{y}}`,
	String.raw`\sum_{i=1}^{n} e^{-\frac{E_a}{RT}}`,
	String.raw`\overbrace{a+b}^{n}`,
	String.raw`\overrightarrow{AB}`,
	String.raw`\begin{pmatrix}1&2\\3&4\end{pmatrix}`,
	String.raw`\ce{A <=>[k_1][k_{-1}] B}`,
];

test.beforeEach(async ({ page }) => {
	resetFixture();
	appendToFixture(`\n${FORMULAS.map((formula) => `式 $${formula}$ 完。`).join('\n\n')}\n\n$$\n\\int_0^\\infty \\frac{x^3}{e^x - 1}\\,dx = \\frac{\\pi^4}{15}\n$$\n`);
	await openRetainNote(page);
});

test('a formula has no positioned parts but the ones that need it, and they stand where KaTeX put them', async ({ page }) => {
	const formulas = editor(page).locator('.katex-html');
	// Those the fixture has, and these.
	await expect.poll(() => formulas.count()).toBeGreaterThanOrEqual(FORMULAS.length + 1);
	const found = await formulas.evaluateAll((all) =>
		all.map((html) => {
			// What needs to be positioned: the parts KaTeX places absolutely (an SVG: a brace, a slash through; what
			// overlaps, in a reaction's arrow), and what they are placed in.
			const needed = (box: Element) => box.matches('svg, svg *, .katex-html, .hide-tail, .katex-stretchy, .op-symbol, .delimcenter, .accent-body, .rlap, .llap, .clap, .katex-inner') || box.querySelector('svg') !== null;
			const positioned = [...html.querySelectorAll('*')].filter((box) => getComputedStyle(box).position !== 'static' && !needed(box)).length;
			// The same formula as KaTeX drew it: its rows lifted by `top` again, positioned.
			const copy = html.cloneNode(true) as HTMLElement;
			for (const list of copy.querySelectorAll('.vlist-flat')) {
				list.classList.remove('vlist-flat');
				for (const row of list.children as HTMLCollectionOf<HTMLElement>) {
					if (!row.style.marginTop) continue;
					row.style.top = row.style.marginTop;
					row.style.removeProperty('margin-top');
					row.style.removeProperty('margin-bottom');
				}
			}
			for (const base of copy.querySelectorAll('.katex-base-flat')) base.classList.remove('katex-base-flat');
			html.after(copy);
			const [left, right] = [[html, ...html.querySelectorAll('*')], [copy, ...copy.querySelectorAll('*')]];
			const [a0, b0] = [html.getBoundingClientRect(), copy.getBoundingClientRect()];
			let moved = 0;
			left.forEach((box, index) => {
				const [a, b] = [box.getBoundingClientRect(), right[index].getBoundingClientRect()];
				moved = Math.max(moved, Math.abs(a.left - a0.left - (b.left - b0.left)), Math.abs(a.top - a0.top - (b.top - b0.top)), Math.abs(a.width - b.width), Math.abs(a.height - b.height));
			});
			copy.remove();
			return { lists: html.querySelectorAll('.vlist').length, flat: html.querySelectorAll('.vlist-flat').length, positioned, moved };
		}),
	);
	expect(found.filter(({ lists }) => lists > 0).length).toBeGreaterThanOrEqual(FORMULAS.length);
	for (const { lists, flat, positioned, moved } of found) {
		if (lists) expect(flat).toBeGreaterThan(0);
		expect(positioned).toBe(0);
		expect(moved).toBeLessThan(0.01);
	}
});
