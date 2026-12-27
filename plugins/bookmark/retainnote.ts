import { t } from '@blog/i18n/index.mjs';
import type { Context } from '@blog/kernel/index.mjs';
import type { RetainNoteBlock } from '@blog/kernel/retainnote.ts';

import { BOOKMARK_LANGUAGE, parseBookmark, webAddress, type Bookmark } from './bookmark.mjs';
import cardCss from './bookmark.css?raw';
import { BOOKMARK_TYPE, bookmarkBlockPlugins, bookmarkMarkdown, bookmarkPreview, insertBookmark, setBookmarkHost } from './bookmark-block.ts';
import { LINK_MENTION_TYPE, MENTION_CSS, linkMentionPlugins, mentionMarkdown, setMentionHost, type LinkMeta } from './link-mention.ts';

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" class="lucide lucide-bookmark" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M4.5 1.75L19.5 1.75L19.5 22.25L12 17.25L4.5 22.25zM7.1 4.35L16.9 4.35L16.9 17.4L12 14.15L7.1 17.4z" fill="currentColor" stroke="none" fill-rule="evenodd"/></svg>';

/** The editor's own parts of the block: the address field, the buttons, the card selected. */
const EDITOR_CSS = `
.bookmark-block { position: relative; margin: 6px 0; }
.bookmark-block .note-bookmark { margin: 0; }
.bookmark-block.ProseMirror-selectednode .note-bookmark-link { border-color: rgb(var(--gray-dark)); }
.bookmark-block-form { display: flex; gap: 8px; padding: 10px 12px; border: 1px dashed var(--retainnote-line-strong); border-radius: var(--retainnote-radius-md); background: var(--retainnote-card); }
.bookmark-block-form input { flex: 1 1 auto; min-width: 0; border: 0; outline: 0; background: transparent; color: rgb(var(--gray-dark)); font: inherit; font-size: var(--retainnote-fs-body); }
.bookmark-block button { border: 1px solid var(--retainnote-line-strong); border-radius: var(--retainnote-radius-sm); background: var(--surface); color: rgb(var(--gray-dark)); font-size: var(--retainnote-fs-caption); padding: 2px 8px; cursor: pointer; }
.bookmark-block button:hover { background: var(--retainnote-hover); }
.bookmark-block-actions { position: absolute; top: 8px; right: 8px; display: flex; gap: 4px; opacity: 0; transition: opacity var(--retainnote-dur-fast) var(--retainnote-ease); }
.bookmark-block:hover .bookmark-block-actions, .bookmark-block.ProseMirror-selectednode .bookmark-block-actions, .bookmark-block-actions:focus-within { opacity: 1; }
.bookmark-block-reading { position: absolute; inset: 0; display: grid; place-items: center; border-radius: var(--retainnote-radius-md); background: color-mix(in srgb, var(--surface) 70%, transparent); color: rgb(var(--gray)); font-size: var(--retainnote-fs-ui); }
`;

/**
 * The RetainNote: ```bookmark blocks (bookmark-block.ts), in the slash menu as
 * 网页书签; what they show of the page is read by the dev server (server.mjs).
 * And link mentions (link-mention.ts): a page named in a sentence by its icon
 * and title, `[标题](https://… "mention")`, offered as 提及 for an address
 * pasted alone on its line.
 */
export const name = 'block-bookmark';
export const description = t('网页书签（```bookmark）：贴一个网址或 DOI，显示成带标题、简介和图片的卡片；网页只在 RetainNote 里读一次，写进页面。提及：句子里的网页显示成站点图标加标题，文件里是普通链接。');
export const inject = ['retainnote', 'blocks', 'styles'];

export function apply(ctx: Context): void {
	ctx.styles.add(cardCss + EDITOR_CSS + MENTION_CSS);
	ctx.effect(() => {
		setMentionHost({ meta: async (url) => (await ctx.retainnote.api.get<{ meta: LinkMeta }>(`/bookmark/meta?url=${encodeURIComponent(url)}`)).meta });
		return () => setMentionHost(null);
	}, 'link mention host');
	ctx.effect(() => {
		setBookmarkHost({
			preview: async (url) => (await ctx.retainnote.api.get<{ bookmark: Bookmark }>(`/bookmark/preview?url=${encodeURIComponent(url)}`)).bookmark,
			toast: (message, error) => ctx.retainnote.toast(message, error),
		});
		return () => setBookmarkHost(null);
	}, 'bookmark host');
	ctx.blocks.register({
		name,
		fence: BOOKMARK_LANGUAGE,
		milkdown: bookmarkBlockPlugins,
		// Copied to another program: a link titled as the page; in a table's cell, its title.
		clipboard: {
			html(node) {
				const { url, title } = parseBookmark(node.textContent);
				const link = document.createElement('a');
				link.href = url;
				link.textContent = title || url;
				return link;
			},
			text: (node) => parseBookmark(node.textContent).title || parseBookmark(node.textContent).url,
		},
		// Where there is no editor (an AI's answer): its card.
		codeBlock: { preview: bookmarkPreview },
		// Any page's address: its card.
		links: { label: t('网页书签'), matches: (url) => Boolean(webAddress(url)), markdown: bookmarkMarkdown, node: BOOKMARK_TYPE },
		menu: {
			key: 'bookmark',
			label: t('网页书签'),
			description: t('网址或 DOI 显示成卡片'),
			icon: ICON,
			keywords: ['bookmark', 'link', 'url', 'web', 'doi', 'shuqian', 'wangye'],
			insert: insertBookmark,
		},
	} satisfies RetainNoteBlock);
	// A page named in a sentence: no fence of its own; offered after the card for any page's address.
	ctx.blocks.register({
		name: 'link-mention',
		fence: [],
		milkdown: linkMentionPlugins(),
		links: { label: t('提及'), matches: (url) => Boolean(webAddress(url)), markdown: mentionMarkdown, node: LINK_MENTION_TYPE },
	} satisfies RetainNoteBlock);
}
