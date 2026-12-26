import { Plugin } from '@milkdown/prose/state';
import { $prose } from '@milkdown/utils';
import { t } from '@blog/i18n/index.mjs';

/** What each part of the card does, by its class (the fork draws them, with no words of their own but 编辑). */
const WORDS: Record<string, () => string> = {
	'link-display': () => t('打开链接'),
	'link-copy-button': () => t('复制链接'),
	'link-edit-button': () => t('编辑链接'),
	'link-remove-button': () => t('取消链接'),
};

/**
 * The card under a link pointed at (Crepe's link preview), as Notion's: where it goes, which clicked opens it, copy, 编辑,
 * and the link taken off the words. Here: what each does said, and a page's address opened in the RetainNote
 * (`openPage`; false for what is not a page's) rather than in another window.
 */
export const linkCardPlugin = (openPage?: (href: string, event: MouseEvent) => boolean) =>
	$prose(
		() =>
			new Plugin({
				view: (view) => {
					const root = view.dom.parentElement;
					const over = (event: Event) => {
						const part = event.target instanceof Element ? event.target.closest<HTMLElement>('.link-preview > *') : null;
						if (!part || part.title) return;
						const words = Object.entries(WORDS).find(([name]) => part.classList.contains(name))?.[1]();
						if (words) Object.assign(part, { title: words, ariaLabel: words });
					};
					const click = (event: MouseEvent) => {
						const link = event.target instanceof Element ? event.target.closest('.link-preview a.link-display') : null;
						if (!link || !openPage?.(link.getAttribute('href') ?? '', event)) return;
						event.preventDefault();
						event.stopPropagation();
					};
					root?.addEventListener('pointerover', over);
					root?.addEventListener('click', click, true);
					return {
						destroy: () => {
							root?.removeEventListener('pointerover', over);
							root?.removeEventListener('click', click, true);
						},
					};
				},
			}),
	);
