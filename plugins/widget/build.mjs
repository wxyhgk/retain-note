import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fromHtmlIsomorphic } from 'hast-util-from-html-isomorphic';
import { visit } from 'unist-util-visit';
import { t } from '@blog/i18n/index.mjs';
import { siteColors } from '@blog/ui/palette.mjs';

import {
	DEFAULT_WIDGET_HEIGHT,
	WIDGET_LANGUAGE,
	WIDGET_SANDBOX,
	publicArticlePath,
	staticWidgetShadow,
	unpinnedScripts,
	widgetDocument,
	widgetFile,
	widgetIsStatic,
	widgetOptions,
	widgetReads,
} from '@blog/markdown/widgets/widgets.mjs';

import { guide } from './guide.mjs';

/**
 * The blog's build: ```widget fences become their frame (widgets.mjs): a
 * figure with a sandboxed iframe, and the fence's title under it. The page
 * the frame shows waits in `data-widget` until `rehype` makes it the frame's
 * `srcdoc`: the article HTML policy, which runs between, takes `srcdoc` from
 * any frame, so a frame written by hand stays without one.
 *
 * A widget that is a file of the article (`@file ./assets/….html`) is read
 * here, at build time. Reported for the check before publishing: a script
 * loaded from elsewhere without a version (ruleId `widget-script`), and a
 * file `note.file()` names that is not published with the article
 * (`widget-file`). A widget file that is not there is reported with the
 * article's other missing files (`missing-file`).
 */
export const name = 'block-widget';
export const inject = ['blocks'];

export function apply(ctx) {
	ctx.blocks.register({ name, fence: WIDGET_LANGUAGE, remark: widgetFigure, rehype: widgetFrames, guide });
}

export function widgetFigure(node, file) {
	const article = file.path ? dirname(file.path) : null;
	/** Where a published file of the article is; null when it is not there. */
	const locate = (path) => {
		const published = publicArticlePath(path);
		if (!article || !published) return null;
		const target = join(article, ...published.split('/'));
		return existsSync(target) && statSync(target).isFile() ? target : null;
	};
	const read = (path) => {
		const target = locate(path);
		return target ? readFileSync(target, 'utf8') : null;
	};
	const { title, height, fixedHeight, width } = widgetOptions(node.meta);
	const properties = { className: ['note-widget'], ...(width ? { style: `width: ${width}%` } : {}) };
	const place = { place: node.position, source: name };
	const named = widgetFile(node.value);
	let source = node.value;
	if (named) {
		source = read(named);
		if (source === null) {
			file.message(t('找不到交互模块文件 ./{path}', { path: named }), { ...place, ruleId: 'missing-file' });
			source = `<p style="color: var(--muted)">找不到交互模块文件 ./${named.replace(/[<&]/gu, '')}</p>`; // i18n-ignore: the blog's page
		}
	}
	for (const wanted of widgetReads(source)) {
		const published = publicArticlePath(wanted);
		if (!published) {
			file.message(t('交互模块读的 {path} 不在页面的 img/ 或 assets/ 里，发布后读不到', { path: wanted }), { ...place, ruleId: 'widget-file' });
		} else if (article && !locate(published)) {
			file.message(t('交互模块读的 ./{path} 不存在', { path: published }), { ...place, ruleId: 'widget-file' });
		}
	}
	for (const url of unpinnedScripts(source)) {
		file.message(t('交互模块加载的 {url} 没写版本号，以后它一变，模块可能就打不开了', { url }), { ...place, ruleId: 'widget-script' });
	}
	const caption = title ? [{ type: 'element', tagName: 'figcaption', properties: {}, children: [{ type: 'text', value: title }] }] : [];
	if (widgetIsStatic(source)) {
		// Nothing in it runs: in the page, in a shadow root written in it (its words the article's; widget-host.ts keeps its links in it).
		const view = { type: 'element', tagName: 'div', properties: { className: ['note-widget-static'], role: 'group', ariaLabel: title || '交互模块', ...(fixedHeight ? { style: `height:${fixedHeight}px;overflow:auto` } : {}), dataWidgetStatic: staticWidgetShadow(source) }, children: [] }; // i18n-ignore: the blog's page
		return { type: 'widget', data: { hName: 'figure', hProperties: properties, hChildren: [view, ...caption] } };
	}
	const frame = {
		type: 'element',
		tagName: 'iframe',
		properties: {
			className: ['note-widget-frame'],
			sandbox: WIDGET_SANDBOX,
			loading: 'lazy',
			title: title || '交互模块', // i18n-ignore: the blog's page
			style: `height:${fixedHeight || height || DEFAULT_WIDGET_HEIGHT}px`,
			// That tall whatever it holds (widget-host.ts: it scrolls, and does not grow).
			...(fixedHeight ? { dataFills: '', dataFixed: String(fixedHeight) } : {}),
			// Light until the page tells it the theme (widget-host.ts), with the colors it has then.
			dataWidget: widgetDocument(source, siteColors('light')),
		},
		children: [],
	};
	return { type: 'widget', data: { hName: 'figure', hProperties: properties, hChildren: [frame, ...caption] } };
}

/**
 * After the article HTML policy: the frames widgetFigure drew get their page (and the widgets drawn in the page, theirs),
 * `data-widget` becoming `srcdoc`, and are sandboxed (WIDGET_SANDBOX: scripts and forms only), whoever wrote them.
 */
export function widgetFrames(tree) {
	visit(tree, 'element', (node) => {
		// One drawn in the page: its shadow root, declared (<template shadowrootmode>), made of what widgetFigure left.
		if (node.tagName === 'div' && typeof node.properties?.dataWidgetStatic === 'string') {
			node.children = fromHtmlIsomorphic(`<template shadowrootmode="open">${node.properties.dataWidgetStatic}</template>`, { fragment: true }).children;
			delete node.properties.dataWidgetStatic;
			return 'skip';
		}
		if (node.tagName !== 'iframe' || typeof node.properties?.dataWidget !== 'string') return;
		node.properties.srcDoc = node.properties.dataWidget;
		delete node.properties.dataWidget;
		node.properties.sandbox = WIDGET_SANDBOX;
	});
}
