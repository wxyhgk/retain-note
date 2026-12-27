import { t } from '@blog/i18n/index.mjs';
import type { Context } from '@blog/kernel/index.mjs';
import type { RetainNoteBlock } from '@blog/kernel/retainnote.ts';

import { EMBED_LANGUAGE, embedsWell, parseEmbed } from './embed.mjs';
import embedCss from './embed.css?raw';
import { EMBED_TYPE, embedBlockPlugins, embedMarkdown, insertEmbed, setEmbedHost } from './embed-block.ts';

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" class="lucide lucide-embed" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M2 3L22 3L22 7.5L2 7.5zM2 9.5L22 9.5L22 21L2 21zM8.38 17.28L10.99 14.67L9.45 14.67L9.45 12.42L14.83 12.42L14.83 17.8L12.58 17.8L12.58 16.26L9.97 18.87z" fill="currentColor" stroke="none" fill-rule="evenodd"/></svg>';

/** The editor's own parts of the block: the link field, the buttons, the caption. */
const EDITOR_CSS = `
.embed-block { position: relative; margin: 6px 0; }
.embed-block .note-embed { margin: 0 auto; }
.embed-block.ProseMirror-selectednode .note-embed-frame { outline: 2px solid rgb(var(--gray-dark)); outline-offset: 2px; }
.embed-block-form { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border: 1px dashed var(--retainnote-line-strong); border-radius: var(--retainnote-radius-md); background: var(--retainnote-card); }
.embed-block-form input[type="url"] { flex: 1 1 auto; min-width: 0; border: 0; outline: 0; background: transparent; color: rgb(var(--gray-dark)); font: inherit; font-size: var(--retainnote-fs-body); }
.embed-block button { flex: none; border: 1px solid var(--retainnote-line-strong); border-radius: var(--retainnote-radius-sm); background: var(--surface); color: rgb(var(--gray-dark)); font-size: var(--retainnote-fs-caption); padding: 2px 8px; cursor: pointer; }
.embed-block button:hover { background: var(--retainnote-hover); }
.embed-block-actions { position: absolute; z-index: 2; top: 8px; right: 8px; display: flex; align-items: center; gap: 4px; opacity: 0; transition: opacity var(--retainnote-dur-fast) var(--retainnote-ease); }
.embed-block:has(.is-entered) .embed-block-actions { display: none; }
.note-embed-frame:fullscreen { width: 100%; height: 100% !important; border-radius: 0; }
.embed-block:hover .embed-block-actions, .embed-block.ProseMirror-selectednode .embed-block-actions, .embed-block-actions:focus-within { opacity: 1; }
.embed-block .note-embed.is-audio .embed-block-actions { position: static; justify-content: flex-end; margin-top: 4px; }
.embed-block-caption { display: block; width: 100%; margin-top: 6px; padding: 0 2px; border: 0; border-radius: var(--retainnote-radius-xs); outline: none; background: transparent; color: rgb(var(--gray)); font: inherit; font-size: 0.9em; line-height: 1.5; text-align: center; }
.embed-block-caption:focus { background: var(--retainnote-hover); }
.embed-block-caption::placeholder { color: rgb(var(--gray)); opacity: 0.6; }
.embed-block:not(:hover):not(.ProseMirror-selectednode) .embed-block-caption:placeholder-shown:not(:focus) { visibility: hidden; }
`;

/**
 * The RetainNote: ```embed blocks (embed-block.ts), in the slash menu as 嵌入; the address of an audio or video file,
 * a Figma file, a CodePen… pasted alone on its line offers to become one.
 */
export const name = 'block-embed';
export const description = t('嵌入（```embed）：任何网页（Figma、CodePen……）放进页面里的沙盒框，音频、视频文件用浏览器的播放器放；别的 Markdown 软件里是一个写着链接的代码块。');
export const inject = ['retainnote', 'blocks', 'styles'];

export function apply(ctx: Context): void {
	ctx.styles.add(embedCss + EDITOR_CSS);
	ctx.effect(() => {
		setEmbedHost({ toast: (message, error) => ctx.retainnote.toast(message, error) });
		return () => setEmbedHost(null);
	}, 'embed host');
	ctx.blocks.register({
		name,
		fence: EMBED_LANGUAGE,
		milkdown: embedBlockPlugins,
		drawnWhole: [EMBED_TYPE],
		// Copied to another program: a link to it; in a table's cell, its caption or its address.
		clipboard: {
			html(node) {
				const { url, caption } = parseEmbed(node.textContent);
				const link = document.createElement('a');
				link.href = url;
				link.textContent = caption || url;
				return link;
			},
			text: (node) => parseEmbed(node.textContent).caption || parseEmbed(node.textContent).url,
		},
		// An audio or video file's address, a Figma file's, a CodePen's…: its player or embed, first. Any other page is
		// embedded from the slash menu (嵌入), not offered for every link pasted.
		links: { label: t('嵌入'), specific: true, matches: embedsWell, markdown: embedMarkdown, node: EMBED_TYPE },
		menu: {
			key: 'embed',
			label: t('嵌入'),
			description: t('网页（Figma、CodePen……）、音频或视频链接'),
			icon: ICON,
			keywords: ['embed', 'iframe', 'figma', 'codepen', 'audio', 'video', 'mp3', 'web', '嵌入', '网页', '音频', 'qianru', 'qr'], // i18n-ignore: matched against what is typed
			insert: insertEmbed,
		},
	} satisfies RetainNoteBlock);
}
