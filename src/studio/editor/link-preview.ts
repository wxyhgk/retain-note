import type { MilkdownPlugin } from '@milkdown/ctx';
import { Plugin, PluginKey } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose } from '@milkdown/utils';

import { t } from '@blog/i18n/index.mjs';
import { ARTICLE_ADDRESS } from '@blog/markdown/articles/rules.mjs';
import { renderMathHtml } from '@blog/math/render.ts';
import type { ArticleGlance } from '../api/articles.ts';

/**
 * A link to another page pointed at a moment (as SiYuan's and Notion's): a card above it with the page's title and its
 * first words, or, for a link to a heading, the heading and the words under it, formulas drawn. Only a glance: it
 * takes no clicks and goes as the pointer leaves the link, the page scrolls or a key is pressed. Crepe's own card
 * (where the link goes, 编辑) stays under the link.
 */

/** The heading a link to an article goes to: its `#…`, as the blog's id for it (heading-anchors.mjs); '' for none. */
export function linkedHeading(href: string): string {
	const hash = href.indexOf('#');
	if (hash < 0) return '';
	try {
		return decodeURIComponent(href.slice(hash + 1));
	} catch {
		return href.slice(hash + 1);
	}
}

/** How long the pointer rests on a link before its page is shown. */
const REST = 450;
/** How long a glance is kept before it is asked for again (the page may have changed). */
const KEPT = 30_000;

type Glance = (slug: string, heading: string) => Promise<ArticleGlance>;

/** The card's words: the glance's, its formulas drawn. */
function glanceBody(glance: ArticleGlance, heading: string): HTMLElement {
	const card = document.createElement('div');
	card.className = 'link-glance';
	card.setAttribute('role', 'tooltip');
	const title = document.createElement('div');
	title.className = 'link-glance-title';
	title.textContent = glance.heading ? `${glance.title} › ${glance.heading.text}` : glance.title;
	card.append(title);
	const words = document.createElement('div');
	words.className = 'link-glance-words';
	if (!glance.words.length) {
		words.classList.add('is-empty');
		words.textContent = heading && !glance.heading ? t('这页没有找到这个标题') : t('还没有内容');
	}
	for (const word of glance.words) {
		if (typeof word === 'string') {
			words.append(word);
			continue;
		}
		const math = document.createElement('span');
		math.innerHTML = renderMathHtml(word.math, false).html;
		words.append(math);
	}
	card.append(words);
	return card;
}

export function linkPreviewPlugins(glance: Glance): MilkdownPlugin[] {
	const kept = new Map<string, { at: number; glance: Promise<ArticleGlance> }>();
	const ask = (slug: string, heading: string): Promise<ArticleGlance> => {
		const key = `${slug}#${heading}`;
		const found = kept.get(key);
		if (found && Date.now() - found.at < KEPT) return found.glance;
		const asked = glance(slug, heading);
		kept.set(key, { at: Date.now(), glance: asked });
		asked.catch(() => kept.delete(key));
		return asked;
	};

	let timer = 0;
	let shown: HTMLElement | null = null;
	/** The link the pointer is on (its glance shown, or coming). */
	let over: HTMLAnchorElement | null = null;

	function hide(): void {
		window.clearTimeout(timer);
		timer = 0;
		over = null;
		shown?.remove();
		shown = null;
	}

	function show(link: HTMLAnchorElement, slug: string, heading: string): void {
		void ask(slug, heading).then(
			(found) => {
				if (over !== link || !link.isConnected) return;
				shown?.remove();
				shown = glanceBody(found, heading);
				document.body.append(shown);
				// Above the link (under it is Crepe's card), inside the window.
				const box = link.getBoundingClientRect();
				const card = shown.getBoundingClientRect();
				const left = Math.max(8, Math.min(box.left, window.innerWidth - card.width - 8));
				const top = box.top - card.height - 6 >= 8 ? box.top - card.height - 6 : box.bottom + 36;
				shown.style.left = `${left}px`;
				shown.style.top = `${top}px`;
			},
			() => {},
		);
	}

	function pointed(view: EditorView, event: MouseEvent): void {
		const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
		if (link === over) return;
		hide();
		if (!link || !view.dom.contains(link)) return;
		const href = link.getAttribute('href') ?? '';
		const slug = ARTICLE_ADDRESS.exec(href)?.[2];
		if (!slug) return;
		over = link;
		timer = window.setTimeout(() => show(link, slug, linkedHeading(href)), REST);
	}

	const plugin = $prose(
		() =>
			new Plugin({
				key: new PluginKey('link-preview'),
				props: {
					handleDOMEvents: {
						mouseover: (view, event) => {
							pointed(view, event);
							return false;
						},
						mouseleave: () => {
							hide();
							return false;
						},
						mousedown: () => {
							hide();
							return false;
						},
						keydown: () => {
							hide();
							return false;
						},
					},
				},
				view: () => {
					const gone = () => hide();
					window.addEventListener('scroll', gone, true);
					return {
						destroy() {
							window.removeEventListener('scroll', gone, true);
							hide();
						},
					};
				},
			}),
	);
	return [plugin];
}
