import { t } from '@blog/i18n/index.mjs';
import type { Context } from '@blog/kernel/index.mjs';
import type { RetainNoteBlock } from '@blog/kernel/retainnote.ts';

import { LOCAL_ONLY_EXTENSIONS } from '@blog/markdown/articles/rules.mjs';
import { articleFile, onlineVideo, parseVideo, VIDEO_LANGUAGE } from './video.mjs';
import videoCss from './video.css?raw';
import { insertVideo, setVideoHost, VIDEO_TYPE, videoBlockPlugins, videoMarkdown } from './video-block.ts';

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" class="lucide lucide-video" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M1.5 5L16 5L16 19L1.5 19zM18 10.25L22.75 6.5L22.75 17.5L18 13.75z" fill="currentColor" stroke="none" fill-rule="evenodd"/></svg>';

/** The editor's own parts of the block: the link field, the buttons, the caption, what is being done. */
const EDITOR_CSS = `
.video-block { position: relative; margin: 6px 0; }
.video-block .note-video { position: relative; margin: 0 auto; }
.video-block.ProseMirror-selectednode .note-video-frame { outline: 2px solid rgb(var(--gray-dark)); outline-offset: 2px; }
.video-block-form { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border: 1px dashed var(--retainnote-line-strong); border-radius: var(--retainnote-radius-md); background: var(--retainnote-card); }
.video-block-form input[type="url"] { flex: 1 1 auto; min-width: 0; border: 0; outline: 0; background: transparent; color: rgb(var(--gray-dark)); font: inherit; font-size: var(--retainnote-fs-body); }
.video-block button { flex: none; border: 1px solid var(--retainnote-line-strong); border-radius: var(--retainnote-radius-sm); background: var(--surface); color: rgb(var(--gray-dark)); font-size: var(--retainnote-fs-caption); padding: 2px 8px; cursor: pointer; }
.video-block button:hover { background: var(--retainnote-hover); }
.video-block-actions { position: absolute; top: 8px; right: 8px; display: flex; align-items: center; gap: 4px; opacity: 0; transition: opacity var(--retainnote-dur-fast) var(--retainnote-ease); }
.video-block:hover .video-block-actions, .video-block.ProseMirror-selectednode .video-block-actions, .video-block-actions:focus-within { opacity: 1; }
.video-block-note { padding: 1px 7px; border-radius: var(--retainnote-radius-sm); background: rgb(0 0 0 / 60%); color: #fff; font-size: var(--retainnote-fs-caption); line-height: 20px; }
.video-block-caption { display: block; width: 100%; margin-top: 6px; padding: 0 2px; border: 0; border-radius: var(--retainnote-radius-xs); outline: none; background: transparent; color: rgb(var(--gray)); font: inherit; font-size: 0.9em; line-height: 1.5; text-align: center; }
.video-block-caption:focus { background: var(--retainnote-hover); }
.video-block-caption::placeholder { color: rgb(var(--gray)); opacity: 0.6; }
.video-block:not(:hover):not(.ProseMirror-selectednode) .video-block-caption:placeholder-shown:not(:focus) { visibility: hidden; }
.video-block-busy { position: absolute; top: 8px; left: 8px; padding: 1px 8px; border-radius: var(--retainnote-radius-sm); background: rgb(0 0 0 / 60%); color: #fff; font-size: var(--retainnote-fs-caption); line-height: 20px; }
.video-block-busy.is-alone { position: static; display: block; padding: 10px 12px; border: 1px dashed var(--retainnote-line-strong); border-radius: var(--retainnote-radius-md); background: var(--retainnote-card); color: rgb(var(--gray)); font-size: var(--retainnote-fs-body); }
.video-block-missing { position: absolute; inset: 0; display: grid; place-items: center; padding: 16px; background: rgb(0 0 0 / 70%); color: #fff; font-size: var(--retainnote-fs-ui); text-align: center; }
`;

/**
 * The RetainNote: ```video blocks (video-block.ts), in the slash menu as 视频; a
 * video file dropped into the article becomes one. Bilibili's short links are
 * opened by the dev server (server.mjs).
 */
export const name = 'block-video';
export const description = t('视频（```video）：B 站或 YouTube 的链接显示成它们的播放器；本机的视频放在页面的 assets/ 里（不进 git），RetainNote 里能放，博客上显示它的封面。');
export const inject = ['retainnote', 'blocks', 'styles'];

export function apply(ctx: Context): void {
	ctx.styles.add(videoCss + EDITOR_CSS);
	ctx.effect(() => {
		const shown = () => {
			const slug = ctx.retainnote.shown();
			if (!slug) throw new Error(t('没有打开页面'));
			return slug;
		};
		setVideoHost({
			fileUrl: (path) => {
				const slug = ctx.retainnote.shown();
				return slug ? ctx.retainnote.fileUrl(slug, path) : path;
			},
			upload: async (folder, file, options) => (await ctx.retainnote.upload(shown(), folder, file, options)).path,
			resolve: async (url) => (await ctx.retainnote.api.get<{ url: string }>(`/video/resolve?url=${encodeURIComponent(url)}`)).url,
			toast: (message, error) => ctx.retainnote.toast(message, error),
		});
		return () => setVideoHost(null);
	}, 'video host');
	ctx.blocks.register({
		name,
		fence: VIDEO_LANGUAGE,
		milkdown: videoBlockPlugins,
		drawnWhole: [VIDEO_TYPE],
		// Its file and its cover go with it to another page; copied to another program, a link to it.
		clipboard: {
			html(node) {
				const { src, caption } = parseVideo(node.textContent);
				if (articleFile(src)) return null;
				const link = document.createElement('a');
				link.href = src;
				link.textContent = caption || src;
				return link;
			},
			text: (node) => parseVideo(node.textContent).caption || parseVideo(node.textContent).src,
			files: (node) => {
				const { src, cover } = parseVideo(node.textContent);
				return [src, cover].flatMap((written) => (articleFile(written) ? [`./${articleFile(written)}`] : []));
			},
		},
		files: { extensions: [...LOCAL_ONLY_EXTENSIONS], icon: '▶', markdown: videoMarkdown },
		// A link to a video on Bilibili or YouTube (a Bilibili short link too, opened once in): its player.
		links: {
			label: t('视频'),
			specific: true,
			matches: (url) => Boolean(onlineVideo(url)) || /^https?:\/\/b23\.tv\//iu.test(url),
			markdown: (url) => `\`\`\`${VIDEO_LANGUAGE}\n${url}\n\`\`\``,
			node: VIDEO_TYPE,
		},
		menu: {
			key: 'video',
			label: t('视频'),
			description: t('本地视频或 B 站、YouTube 链接'),
			icon: ICON,
			keywords: ['video', 'movie', 'bilibili', 'youtube', 'mp4', 'shipin', 'sp'],
			insert: insertVideo,
		},
	} satisfies RetainNoteBlock);
}
