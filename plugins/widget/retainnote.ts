import { t } from '@blog/i18n/index.mjs';
import type { Context } from '@blog/kernel/index.mjs';
import type { RetainNoteBlock } from '@blog/kernel/retainnote.ts';

import { stageViews } from '@blog/editor-kit/blocks/block-stage.ts';
import { WIDGET_LANGUAGE, publicArticlePath, widgetFile } from '@blog/markdown/widgets/widgets.mjs';
import { setWidgetFiles, showWidgetErrors, widgetFilesChanged } from './widget-host.ts';
import { backToFile, htmlLine, insertWidget, observeWidgets, showHtmlLine, widgetKept, widgetLanguageDescription, widgetMarkdown, widgetPreview } from './widget-block.ts';
import widgetCss from './widgets.css?raw';

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" class="lucide lucide-widget" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M2 3L22 3L22 7.5L2 7.5zM2 9.5L22 9.5L22 21L2 21zM10.75 17.35L8.64 15.25L10.75 13.15L9.15 11.55L5.46 15.25L9.15 18.95zM13.25 13.15L15.36 15.25L13.25 17.35L14.85 18.95L18.54 15.25L14.85 11.55z" fill="currentColor" stroke="none" fill-rule="evenodd"/></svg>';

/**
 * The RetainNote: ```widget blocks are code blocks whose HTML is edited as HTML
 * and previewed as the frame the blog shows (widget-block.ts), redrawn as
 * they change and when a file of the article they read changes; in the slash
 * menu as 交互模块.
 */
export const name = 'block-widget';
export const description = t('交互模块（```widget）：一小段 HTML（滑块、画布、脚本），有脚本的在沙盒框里运行，没有的直接画在页面里，博客和 RetainNote 里一样；大的可以是页面里的一个文件（@file ./assets/….html）。');
export const inject = ['retainnote', 'blocks', 'styles'];

export function apply(ctx: Context): void {
	ctx.styles.add(widgetCss);
	ctx.effect(() => {
		setWidgetFiles((path, at) => {
			// The article the widget is in (one beside the article open has its own files).
			const slug = (at && ctx.retainnote.shownAt?.(at)) || ctx.retainnote.shown();
			return slug ? ctx.retainnote.fileUrl(slug, path) : path;
		});
		return () => setWidgetFiles(null);
	}, 'widget files');
	// What goes wrong in a widget said under it, for the author to see (and tell the AI of).
	ctx.effect(() => {
		showWidgetErrors(true);
		return () => showWidgetErrors(false);
	}, 'widget errors');
	ctx.on('retainnote/files-changed', (_slug, paths) => widgetFilesChanged(paths));
	ctx.blocks.register({
		name,
		fence: WIDGET_LANGUAGE,
		// In a table's cell, its title (its page is not words).
		clipboard: { text: (node) => /title="([^"]*)"/u.exec(String(node.attrs.meta ?? ''))?.[1] || t('交互模块') },
		codeBlock: { languages: [widgetLanguageDescription], preview: widgetPreview, keep: widgetKept },
		milkdown: [stageViews()],
		// A page dropped in, or put in from the file list, is shown, not only named.
		files: { extensions: ['html', 'htm'], icon: '▤', markdown: widgetMarkdown },
		// A line that is only a link to one: into the page it names, and back.
		blockMenu: {
			nodes: ['paragraph', 'code_block'],
			entries(node, pos, standard) {
				if (node.type.name === 'paragraph') {
					const path = htmlLine(node);
					return path ? [...standard, { key: 'widget', label: t('显示网页'), turn: true, run: (view) => showHtmlLine(view, pos, path) }] : standard;
				}
				const named = String(node.attrs.language ?? '').toLowerCase() === WIDGET_LANGUAGE ? widgetFile(node.textContent) : null;
				const path = named ? publicArticlePath(named) : null;
				return path ? [...standard, { key: 'widget-file', label: t('文件链接'), turn: true, run: (view) => backToFile(view, pos, path) }] : standard;
			},
		},
		observe: observeWidgets,
		menu: {
			key: 'widget',
			label: t('交互模块'),
			description: t('能动的小页面：滑块、画图'),
			hint: '```widget',
			icon: ICON,
			keywords: ['widget', 'html', 'interactive', 'embed', 'demo'],
			insert: insertWidget,
		},
	} satisfies RetainNoteBlock);
}
