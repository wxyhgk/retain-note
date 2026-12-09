/**
 * The page's stylesheets, by how they are imported (found as the page's scripts find them: Milkdown's from its source),
 * each in its head (not added by its scripts later): the first picture is drawn as the editor draws it. In this order:
 * the blog's own, the editor's, the RetainNote's, the page's last.
 */
const CSS = {
	globalCss: '@blog/ui/global.css',
	katexCss: 'katex/dist/katex.min.css',
	crepeCommonCss: '@milkdown/crepe/theme/common/style.css',
	crepeClassicCss: '@milkdown/crepe/theme/classic.css',
	mathCss: '@blog/editor-kit/math/math.css',
	calloutsCss: '@blog/markdown/callouts/callouts.css',
	codeFilesCss: '@blog/markdown/code-files/code-files.css',
	figuresCss: '@blog/markdown/figures/figures.css',
	referencesCss: '@blog/markdown/references/references.css',
	fileCardsCss: '@blog/markdown/files/file-cards.css',
	officeCss: '@blog/office/office.css',
	xtermCss: '@xterm/xterm/css/xterm.css',
	tokensCss: '../tokens.css',
	interCss: '@fontsource-variable/inter/opsz.css',
	// Inter's own italic: *斜体* slants the Latin letters with it, and the Chinese ones not at all (retainnote-page.css).
	interItalicCss: '@fontsource-variable/inter/opsz-italic.css',
	designCss: '../design.css',
	// How things move, by attribute (common/motion.css): after the look's own, before the parts' styles.
	motionCss: '../common/motion.css',
	shellCss: '../shell/shell.css',
	pageHeaderCss: '../pages/page-header.css',
	filePanelCss: '../files/file-panel.css',
	sidebarHostsCss: '../shell/sidebar-hosts.css',
	driveCss: '../files/drive.css',
	articleTableCss: '../pages/article-table.css',
	aiPanelCss: '../ai/ai-panel.css',
	// What the AI says, laid out to be read (after Tailwind Typography's prose, as ChatGPT's): after the panel's own.
	aiProseCss: '../ai/ai-prose.css',
	blockSheetCss: '@blog/ui/block-sheet.css',
	filePreviewCss: '../files/file-preview.css',
	// The editor's blocks (toggles, columns, headings folded, blocks selected): where their rules were in the page's own,
	// just before the rest of it.
	blocksCss: '@blog/editor-kit/blocks/blocks.css',
	retainnotePageCss: './retainnote-page.css',
	// 在旁边打开: the article open and another beside it (wiring/side-article.ts).
	sideArticleCss: './side-article.css',
	// The page on a touch screen and a narrow one (an iPad, a phone): last, over the rest.
	touchCss: './touch.css',
	windowPageCss: './window-page.css',
};

/**
 * The RetainNote's pages (render.tsx): each its script, and its stylesheets in order. Served as they are on this machine;
 * built into one for other devices (client-build.mjs), in the same order.
 * @type {Record<'retainnote' | 'window', { entry: string, styles: string[] }>}
 */
export const PAGES = {
	retainnote: {
		entry: '/src/retainnote/main.ts',
		styles: [CSS.globalCss, CSS.katexCss, CSS.crepeCommonCss, CSS.crepeClassicCss, CSS.mathCss, CSS.calloutsCss, CSS.codeFilesCss, CSS.figuresCss, CSS.referencesCss, CSS.fileCardsCss, CSS.officeCss, CSS.xtermCss, CSS.tokensCss, CSS.interCss, CSS.interItalicCss, CSS.designCss, CSS.motionCss, CSS.shellCss, CSS.pageHeaderCss, CSS.filePanelCss, CSS.sidebarHostsCss, CSS.driveCss, CSS.articleTableCss, CSS.aiPanelCss, CSS.aiProseCss, CSS.blockSheetCss, CSS.filePreviewCss, CSS.blocksCss, CSS.retainnotePageCss, CSS.sideArticleCss, CSS.touchCss],
	},
	window: {
		entry: '/src/retainnote/windows/window-main.ts',
		styles: [CSS.globalCss, CSS.katexCss, CSS.mathCss, CSS.calloutsCss, CSS.codeFilesCss, CSS.tokensCss, CSS.interCss, CSS.designCss, CSS.motionCss, CSS.shellCss, CSS.aiPanelCss, CSS.aiProseCss, CSS.blockSheetCss, CSS.filePreviewCss, CSS.windowPageCss],
	},
};
