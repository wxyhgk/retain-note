import { Crepe, CrepeFeature, type CrepeConfig } from '@milkdown/crepe';
import type { ForkBlockEditFeatureConfig } from '@milkdown/crepe/feature/block-edit';
import { editorStateOptionsCtx, editorViewCtx, editorViewOptionsCtx, serializerCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { blockConfig } from '@milkdown/kit/plugin/block';
import { hardbreakFilterNodes, syncHeadingIds } from '@milkdown/kit/preset/commonmark';
import { strikethroughKeymap, tableKeymap } from '@milkdown/kit/preset/gfm';
import type { Node as ProseNode } from '@milkdown/prose/model';
import { EditorState } from '@milkdown/prose/state';
import { undoPlugins } from './undo';
import { languages as codeMirrorLanguages } from '@codemirror/language-data';
import { codeIndentByContent } from './code-indent';
import { CODE_THEME, codeTheme } from './code-theme.ts';
import { emptyWords } from './empty-words.ts';
import { codeWrapPlugin, codeWrapToggle } from './code-wrap';
import 'katex/contrib/mhchem';
import { blockwiseMarkdown } from './blockwise-markdown';
import { displayMathPlugins } from '@blog/editor-kit/math/display-math.ts';
import { formulaCopyPlugins } from '@blog/editor-kit/math/formula-copy.ts';
import { blockKeyPlugins, type BlockKeysHost } from './block-key-plugins';
import { selectBlockForHandle } from '@blog/editor-kit/blocks/block-range.ts';
import { calloutPlugins } from '@blog/editor-kit/blocks/callout-block.ts';
import { figurePlugins, type FigureHost } from './figure-block';
import { inlineMathPlugins } from '@blog/editor-kit/math/inline-math.ts';
import { tableCellBreaks } from '@blog/editor-kit/blocks/table-breaks.ts';
import { tableEdgePlugins } from '@blog/editor-kit/blocks/table-edges.ts';
import { buildToolbarMarks } from '@blog/editor-kit/inline-marks.ts';
import { annotationPlugins } from '../reading/annotations/index.ts';
import { setArticleSyntax, syntaxPlugins, tableBreaksRemark } from '@blog/editor-kit/syntax.ts';
import { headingFoldPlugins } from '@blog/editor-kit/blocks/heading-fold.ts';
import { headingNumberPlugins } from '@blog/editor-kit/blocks/heading-numbers.ts';
import { SLASH_INLINE_TRIGGERS, SLASH_TRIGGERS } from './slash-search';
import { withoutTrailingEmptyLines } from '@blog/document/index.ts';
import { togglePlugins } from '@blog/editor-kit/blocks/toggle-block.ts';
import { columnsPlugins } from '@blog/editor-kit/blocks/columns-block.ts';
import { listDropPlugin } from '@blog/editor-kit/blocks/list-drop.ts';
import { tocPlugins } from '@blog/editor-kit/blocks/toc-block.ts';
import { EDITOR_KEYS } from '../common/shortcuts.ts';
import { touchPlugins } from '@blog/editor-kit/blocks/touches.ts';
import { popCopyButtons } from './editor-touches';
import { t } from '@blog/i18n/index.mjs';

/** The link preview's: where a link goes (lucide's globe), and copy it (lucide's copy). */
const GLOBE_ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>';
/** The fork's: a copy button of its own (the link icon then only shows); spread, the npm types not knowing it. */
const LINK_COPY = {
	copyButton:
		'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
};

/** The fork's: Crepe made without its own undo (`history: false`); spread, the npm types not knowing it. */
const WITHOUT_HISTORY = { history: false };

/** Each editor's writer: its blocks' Markdown, remembered (a long article is not written whole at every edit). */
const writers = new WeakMap<Crepe, (doc: ProseNode) => string>();

export function writerOf(editor: Crepe): (doc: ProseNode) => string {
	let write = writers.get(editor);
	if (!write) writers.set(editor, (write = editor.editor.action((ctx) => blockwiseMarkdown(ctx.get(serializerCtx)))));
	return write;
}

/** What the editor holds, as Markdown, without empty lines left at the end. */
export function markdownOf(editor: Crepe): string {
	return withoutTrailingEmptyLines(writerOf(editor)(editor.editor.action((ctx) => ctx.get(editorViewCtx).state.doc)));
}

/**
 * `doc` with the ids the editor gives its headings: given as an article is read, not in an edit of the plugin's own
 * once it is shown, which goes over the whole article again (a tenth of a second for one with many headings).
 */
export function withHeadingIds(ctx: Ctx, doc: ProseNode): ProseNode {
	const { tr } = EditorState.create({ doc });
	return syncHeadingIds(ctx, tr) ? tr.doc : doc;
}

type FeatureConfig = NonNullable<CrepeConfig['featureConfigs']>;
type Workspace = {
	keys: BlockKeysHost;
	blockEdit: ForkBlockEditFeatureConfig;
	languages: typeof codeMirrorLanguages;
	buildToolbar: NonNullable<FeatureConfig[CrepeFeature.Toolbar]>['buildToolbar'];
	onCopyLink(): void;
	onUpload(file: File): Promise<string>;
	// Plugin order determines which node view or key handler gets first refusal.
	blocks(crepe: Crepe): void;
	blockFeel(crepe: Crepe): void;
	references(crepe: Crepe): void;
	extras(crepe: Crepe): void;
};

/** Both surfaces use the same editor. Only the workspace may supply file access, previews and commands. */
export function createNoteCrepe({ root, opening, scroller, images, renderPreview, workspace }: {
	root: HTMLElement;
	opening: string;
	scroller(): HTMLElement | null;
	images: FigureHost;
	renderPreview(language: string, content: string, apply: (value: HTMLElement) => void, meta?: string): void | null | string | HTMLElement;
	workspace?: Workspace;
}) {
	// Copy buttons pop when clicked, here and in the rest of the RetainNote (editor-touches.ts; once for the window).
	popCopyButtons();
	const crepe = new Crepe({
		root,
		defaultValue: opening,
		// Undo is the RetainNote's (undo.ts): ProseMirror's, or Yjs's on a page of 实时协同.
		...WITHOUT_HISTORY,
		features: {
			[CrepeFeature.TopBar]: false,
			[CrepeFeature.AI]: false,
		},
		featureConfigs: {
			// The system's caret, not one drawn by script (prosemirror-virtual-cursor): that one read where the caret is and
			// started its blinking again at each key and each selection change anywhere in the window (the AI panel's
			// too), laying the whole article out twice each time; in the Mac app, with its formulas, that was the lag.
			[CrepeFeature.Cursor]: { virtual: false },
			[CrepeFeature.CodeMirror]: {
				// The plugins' code blocks first (```widget is HTML), then code files', then CodeMirror's.
				languages: [...(workspace?.languages ?? []), ...codeMirrorLanguages],
				// Tab and ⇧Tab by the indent the code already uses (four spaces in Python written so); 换行 in its bar (code-wrap.ts).
				extensions: [codeIndentByContent(), codeWrapToggle(), codeTheme()],
				theme: CODE_THEME,
				copyText: t('复制'),
				previewLabel: t('预览'),
				previewLoading: t('正在渲染…'),
				previewOnlyByDefault: true,
				previewToggleText: (previewOnly: boolean) => (previewOnly ? t('编辑') : t('收起')),
				searchPlaceholder: t('搜索语言'),
				noResultText: t('没有匹配的语言'),
				// A block that shows a file of the article (`@file ./assets/opt.log`) previews it as the blog does.
				// It comes later (undefined), once the file is read. The fork passes the fence's
				// `lines=` and `title=` (meta) too, which the npm release's type does not know.
				renderPreview,
			},
			[CrepeFeature.Placeholder]: {
				text: workspace ? t('按空格让 AI 写，输入 / 插入块') : t('输入 / 插入块'),
				mode: 'block',
			},
			// Formulas are drawn by inline-math.ts and display-math.ts; a ```latex fence is code.
			[CrepeFeature.Latex]: { blockPreview: false },
			[CrepeFeature.Toolbar]: {
				boldLabel: t('粗体'),
				italicLabel: t('斜体'),
				strikethroughLabel: t('删除线'),
				codeLabel: t('行内代码'),
				linkLabel: t('链接'),
				latexLabel: t('公式'),
				buildToolbar: workspace?.buildToolbar ?? buildToolbarMarks,
			},
			// Pointed at, a link says where it goes, as Notion's: 🌐 the address, copy, 编辑 (a click opens it: article-links.ts).
			[CrepeFeature.LinkTooltip]: {
				inputPlaceholder: t('粘贴链接…'),
				linkIcon: GLOBE_ICON,
				...LINK_COPY,
				editButton: `<span>${t('编辑')}</span>`,
				removeButton: '',
				onCopyLink: workspace?.onCopyLink,
			},
			[CrepeFeature.ImageBlock]: {
				proxyDomURL: images.fileUrl,
				onUpload: workspace?.onUpload ?? (async () => ''),
				inlineUploadButton: t('上传'),
				inlineUploadPlaceholderText: t('或粘贴链接'),
				blockUploadButton: t('上传图片'),
				blockCaptionPlaceholderText: t('添加说明'),
				blockUploadPlaceholderText: t('或粘贴图片链接'),
				blockConfirmButton: t('确定'),
			},
			[CrepeFeature.BlockEdit]: {
				slashMenu: {
					triggers: SLASH_TRIGGERS,
					inlineTriggers: SLASH_INLINE_TRIGGERS,
					emptyText: (query: string) => t('没有找到「{query}」', { query }),
				},
				textGroup: {
					label: t('文本'),
					text: { label: t('正文') },
					h1: { label: t('标题 1') },
					h2: { label: t('标题 2') },
					h3: { label: t('标题 3') },
					h4: null,
					h5: null,
					h6: null,
					quote: { label: t('引用') },
					divider: { label: t('分割线') },
				},
				listGroup: {
					label: t('列表'),
					bulletList: { label: t('无序列表') },
					orderedList: { label: t('有序列表') },
					taskList: { label: t('待办') },
				},
				advancedGroup: {
					label: t('插入'),
					image: workspace ? { label: t('图片') } : null,
					codeBlock: { label: t('代码') },
					table: { label: t('表格') },
					math: { label: t('公式') },
				},
				...workspace?.blockEdit,
			},
			// The words of a table's buttons (its row's and column's: 上方插入行…). `labels` is the fork's, not the npm release's.
			[CrepeFeature.Table]: {
				labels: {
					add_row: t('添加行'),
					add_col: t('添加列'),
					delete_row: t('删除行'),
					delete_col: t('删除列'),
					align_col_left: t('左对齐'),
					align_col_center: t('居中'),
					align_col_right: t('右对齐'),
					insert_row_above: t('上方插入行'),
					insert_row_below: t('下方插入行'),
					insert_col_left: t('左侧插入列'),
					insert_col_right: t('右侧插入列'),
				},
			} as never,
		},
	});
	crepe.editor.use(undoPlugins);
	workspace?.blocks(crepe);
	// A heading's section folded away, or shown alone (heading-fold.ts): ahead of the margin's box-select, its arrow
	// being in the margin; and of the keys, for Esc.
	crepe.editor.use(headingFoldPlugins);
	// 标题编号: shown, not written (heading-numbers.ts).
	crepe.editor.use(headingNumberPlugins);
	// The margin's drag: in the page's scrolling box, round the editor; a press on the page's header is never one.
	workspace?.blockFeel(crepe);
	crepe.editor.use(inlineMathPlugins);
	crepe.editor.use(displayMathPlugins);
	// Copied, formulas go as MathML too: pasted into Word they are equations it can edit.
	crepe.editor.use(formulaCopyPlugins());
	// How articles are read (\(…\), `**粗体**` next to Chinese punctuation, <sub>, <mark>…), as the AI panel's input
	// reads them too (@blog/editor-kit/syntax.ts).
	crepe.editor.use(syntaxPlugins);
	// 手绘标注: their spans read and written, drawn over the text (reading/annotations/).
	crepe.editor.use(annotationPlugins);
	crepe.editor.use(tableCellBreaks);
	// Wide tables scrolled in a box out to the pane's edges; the「+」bars at each table's bottom and right; Tab in the
	// last cell adds a row (table-edges.ts, table-grow.ts).
	crepe.editor.use(tableEdgePlugins({ pane: scroller }));
	// A code block's 换行: `wrap` on its fence, its lines wrapped (code-wrap.ts).
	crepe.editor.use(codeWrapPlugin);
	crepe.editor.use(figurePlugins(images));
	crepe.editor.use(calloutPlugins());
	workspace?.references(crepe);
	crepe.editor.use(togglePlugins());
	crepe.editor.use(columnsPlugins());
	// After columns: a drop beside a block is theirs; one on a list item's line, in three, this one's.
	crepe.editor.use(listDropPlugin);
	// 目录 in the page, `[TOC]` in the file (toc-block.ts).
	crepe.editor.use(tocPlugins);
	// A task checked springs, a table's column snaps to as wide as the next (ArcMD's touches: touches.ts).
	crepe.editor.use(touchPlugins());
	// What an empty heading, to-do or quote says it is (empty-words.ts).
	crepe.editor.use(emptyWords);
	workspace?.extras(crepe);
	// Last, so Esc and the other keys go to what is open first.
	crepe.editor.use(blockKeyPlugins(workspace?.keys));
	// A line in a table's cell (↩ or ⇧↩ there), written `<br>` and read back so (remark-table-breaks.mjs): its reading
	// last, after the others have read the cells' words.
	crepe.editor.use(tableBreaksRemark);
	crepe.editor
		.config((ctx) => {
			setArticleSyntax(ctx);
			ctx.update(editorStateOptionsCtx, (prev) => (options) => {
				const next = prev(options);
				return next.doc ? { ...next, doc: withHeadingIds(ctx, next.doc) } : next;
			});
			// Notion's key for strikethrough; the toolbar's tooltip follows it.
			ctx.set(strikethroughKeymap.key, { ToggleStrikethrough: { shortcuts: EDITOR_KEYS.strike } });
			// In a table, Tab and ⇧Tab go from cell to cell; ⌘[ ⌘] stay the RetainNote's back and forward (keys.ts), not taken
			// as other ways to the next cell, which left the reader in the table with the page never gone back to.
			ctx.update(tableKeymap.key, (prev) => ({ ...prev, NextCell: { ...prev.NextCell, shortcuts: 'Tab' }, PrevCell: { ...prev.PrevCell, shortcuts: 'Shift-Tab' }, ExitTable: { ...prev.ExitTable, shortcuts: EDITOR_KEYS.tableExit } }));
			// Line breaks in a table's cell are the author's (written `<br>`): Milkdown leaves none in a table, a cell being one line.
			ctx.set(hardbreakFilterNodes.key, ['code_block']);
			// A block's handle selects as Esc and the margin do: one kind of block selection.
			ctx.update(blockConfig.key, (prev) => ({ ...prev, selectBlock: selectBlockForHandle }));
			// Room kept round the caret as it is typed or moved, as SiYuan keeps it: not on the window's edge.
			ctx.update(editorViewOptionsCtx, (prev) => ({
				...prev,
				scrollThreshold: { top: 64, bottom: 120, left: 0, right: 0 },
				scrollMargin: { top: 64, bottom: 120, left: 0, right: 0 },
			}));
		});
	return crepe;
}
