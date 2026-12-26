import rehypeStringify from 'rehype-stringify';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

import remarkCallouts from '@blog/markdown/plugins/remark-callouts.mjs';
import { articleParser } from '@blog/markdown/syntax.mjs';
import { renderMathHtml } from '@blog/math/render.ts';

/**
 * A template's text drawn to be looked at in 从模板新建 (TemplatePicker.tsx), as a page would show it: read as articles
 * are (GFM's task lists and tables, formulas), its callouts (`> [!TIP]`) boxes as the editor's, its formulas drawn with
 * KaTeX. Raw HTML in it is dropped; nothing in it is a link that goes anywhere. An earlier version of a page is drawn so
 * too (HistoryDialog.tsx), its pictures read from where `picture` says.
 */

const toHtml = unified().use(remarkRehype).use(rehypeStringify).freeze();

export function drawTemplatePreview(markdown: string, into: HTMLElement, picture?: (src: string) => string): void {
	const tree = articleParser.runSync(articleParser.parse(markdown));
	remarkCallouts()(tree);
	const template = document.createElement('template');
	template.innerHTML = toHtml.stringify(toHtml.runSync(tree as never) as never);
	const fragment = template.content;
	for (const code of fragment.querySelectorAll('code.language-math')) {
		const display = code.classList.contains('math-display');
		const holder = document.createElement(display ? 'div' : 'span');
		holder.className = display ? 'template-preview-math' : '';
		const tex = code.textContent ?? '';
		const drawn = renderMathHtml(tex, display);
		if (drawn.error) holder.textContent = tex;
		else holder.innerHTML = drawn.html;
		(display && code.parentElement?.tagName === 'PRE' ? code.parentElement : code).replaceWith(holder);
	}
	for (const link of fragment.querySelectorAll('a')) link.removeAttribute('href');
	for (const box of fragment.querySelectorAll('input[type="checkbox"]')) box.setAttribute('tabindex', '-1');
	if (picture) for (const image of fragment.querySelectorAll('img')) image.src = picture(image.getAttribute('src') ?? '');
	into.replaceChildren(fragment);
}
