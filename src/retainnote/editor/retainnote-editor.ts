import { Crepe, CrepeFeature } from '@milkdown/crepe';
import type { ForkBlockEditFeatureConfig } from '@milkdown/crepe/feature/block-edit';
import { editorStateCtx, editorStateOptionsCtx, editorViewCtx, editorViewOptionsCtx, parserCtx, serializerCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { diffComponent, diffComponentConfig } from '@milkdown/kit/component/diff';
import {
	acceptAllDiffsCmd,
	clearDiffReviewCmd,
	computeDocDiff,
	diff,
	diffConfig,
	diffPluginKey,
	getPendingChanges,
	startDiffReviewCmd,
} from '@milkdown/kit/plugin/diff';
import { blockConfig } from '@milkdown/kit/plugin/block';
import { hardbreakFilterNodes, syncHeadingIds } from '@milkdown/kit/preset/commonmark';
import { strikethroughKeymap, tableKeymap } from '@milkdown/kit/preset/gfm';
import { Fragment, Slice, type Node as ProseNode } from '@milkdown/prose/model';
import { EditorState, Plugin, PluginKey, TextSelection, type Transaction } from '@milkdown/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/prose/view';
import { $prose, callCommand, insert } from '@milkdown/utils';
import { undoBoundary } from '@blog/editor-kit/undo-boundary.ts';
import { bindCollab, isBound, unbindCollab, type CollabBind } from './collab-binding';
import { undoPlugins } from './undo';
import { languages as codeMirrorLanguages } from '@codemirror/language-data';
import { codeIndentByContent } from './code-indent';
import { codeWrapPlugin, codeWrapToggle } from './code-wrap';
import '@milkdown/crepe/theme/common/style.css';
import '@milkdown/crepe/theme/classic.css';
import 'katex/contrib/mhchem';
import { linkPath } from '../files/article-files';
import { blockFeelPlugins, buildBlockMenu, buildToolbarAsk, buildToolbarClear, buildToolbarCopy, buildToolbarTurn } from './block-menu';
import { filesNamed } from '@blog/document/files-named.ts';
import { headingSection } from './split-section';
import type { FileClick } from '../files/file-open';
import { openFileLinks } from './file-links';
import { DATABASE_TYPE, databasePlugins } from './database/database-block';
import { findPlugins } from './find-in-article';
import { annotationPositions } from './annotation-positions';
import { canSaveAsFile, codeFileLanguageDescriptions, codeFilePath, codeFilePreview, observeCodeFiles, redrawCodeFiles, saveCodeBlockAsFile } from './code-files';
import type { HastElement } from '@blog/markdown/code-files/render.mjs';
import { blockwiseMarkdown } from './blockwise-markdown';
import { isLongArticle, LONG, OPENING, setReach } from '@blog/editor-kit/near-screen.ts';
import { displayMathPlugins } from '@blog/editor-kit/math/display-math.ts';
import { formulaCopyPlugins } from '@blog/editor-kit/math/formula-copy.ts';
import { setBlockClipboards } from '@blog/editor-kit/clipboard/blocks.ts';
import { articleFileDrop, replaceSlashImageItem, type ArticleFileDropHost } from './file-drop';
import { filesInSlice, pasteFilesPlugin, type PasteFilesHost } from './paste-files';
import { holdBlocks, movedBlocksPlugins, pageBlockDropPlugins, putBack, takeOut, type HeldBlocks, type PageBlockDrop } from './move-blocks';
import { isTouchScreen, touchHandlePlugins } from './touch-handles';
import { articleLinkPlugins, refreshPageLines, type ArticleLinkHost } from './article-links';
import { blockToLink, linkTargets, replaceBlock } from './link-embeds';
import { smartPastePlugins } from './smart-paste';
import { blockKeyPlugins } from './block-key-plugins';
import { BlockRangeSelection, selectBlockForHandle } from '@blog/editor-kit/blocks/block-range.ts';
import { addInlineFormulaItem, buildBlockSlashMenu, buildCommandSlashMenu, type SlashMenuBuilder } from './block-slash-menu';
import { calloutPlugins } from '@blog/editor-kit/blocks/callout-block.ts';
import { citationPlugins, setCitationLibrary, type CitationHost } from './citations';
import { officeCardPlugins } from './office-card-block';
import type { BibEntry } from '@blog/markdown/references/bibtex.mjs';
import { FIGURE_TYPE, figurePlugins } from './figure-block';
import { inlineMathPlugins } from '@blog/editor-kit/math/inline-math.ts';
import { tableCellBreaks } from '@blog/editor-kit/blocks/table-breaks.ts';
import { tableEdgePlugins } from '@blog/editor-kit/blocks/table-edges.ts';
import { buildToolbarMarks } from '@blog/editor-kit/inline-marks.ts';
import { annotationPlugins, buildToolbarAnnotate } from '../reading/annotations/index.ts';
import { setArticleSyntax, syntaxPlugins, tableBreaksRemark } from '@blog/editor-kit/syntax.ts';
import { foldAt, headingFoldPlugins } from '@blog/editor-kit/blocks/heading-fold.ts';
import { headingNumberPlugins } from '@blog/editor-kit/blocks/heading-numbers.ts';
import { addSearchWords, SLASH_INLINE_TRIGGERS, SLASH_TRIGGERS } from './slash-search';
import { clickIntoCodeBlocks } from './code-block-clicks';
import { withoutTrailingEmptyLines } from '@blog/document/index.ts';
import { bodyParts } from '@blog/document/parse.ts';
import { BookText, bookHeadings, CHUNK, formulaCount, isBook, type BookHeading } from './book-window.ts';
import { ANCHORED, type Anchored } from '../pages/scroll-anchor.ts';
import type { MarkdownBlockSlice } from '@blog/document/types.ts';
import { SELECTION_END, SELECTION_START, shownBlocksOf } from '@blog/document/source-lines.ts';
import { parseRetainNoteDocument } from '@blog/document/parse.ts';
import { togglePlugins } from '@blog/editor-kit/blocks/toggle-block.ts';
import { columnsPlugins } from '@blog/editor-kit/blocks/columns-block.ts';
import { listDropPlugin } from '@blog/editor-kit/blocks/list-drop.ts';
import { TOC_TYPE, tocPlugins } from '@blog/editor-kit/blocks/toc-block.ts';
import { EDITOR_KEYS } from '../common/shortcuts.ts';
import { touchPlugins } from '@blog/editor-kit/blocks/touches.ts';
import { popCopyButtons } from './editor-touches';
import { sourcePlugins } from './retainpdf-source';
import { pluginBlocks, pluginSlashCommands } from '../plugins';
import { runCommand } from '../plugin-ui';
import { t } from '@blog/i18n/index.mjs';
import { articleAddress } from '@blog/markdown/articles/rules.mjs';
import { showToast } from '../common/toast';

/** What the editor needs from the RetainNote around it. */
export type RetainNoteEditorHost = {
	/** Uploads for files dropped, pasted or picked in the editor. */
	files: ArticleFileDropHost & PasteFilesHost;
	/** Where to load a file the article links to (`./img/a.png`) from. */
	fileUrl(src: string): string;
	/** A code block's `@file ./assets/opt.log`, drawn as the blog draws it. */
	codeFile(reference: string, language: string, meta: string): Promise<HastElement>;
	/** A file of the article opened to edit (a code file's 编辑, or a double-click on it). */
	editFile(path: string): void;
	/** /模板: a template chosen, its content put where the caret is in `view`. */
	insertTemplate(view: EditorView): void;
	/** A file of the article a link names, clicked: opened as chosen for that click (file-open.ts). */
	openFile(path: string, click: FileClick): void;
	/** A file card's ⋯: what can be done to its file, by `anchor`. */
	fileMenu(path: string, anchor: HTMLElement): void;
	/** The author edited: the whole body as Markdown. */
	changed(markdown: string): void;
	/** The editor's selection changed, including ranges drawn by the editor itself. */
	selectionChanged?(): void;
	/** How many changes are left to review, or null when none is under review. */
	reviewing(pending: number | null): void;
	/** The article mounted is on the page: a long one's first part, the rest coming in after. */
	shown(): void;
	/** The AI in the editor, on the selected blocks (⌘J, 「AI」): `markSelection` tells which. */
	askAI(): void;
	/** Space on an empty line: the AI in the editor, to write there. */
	writeWithAI(): void;
	/** OCR 成子页面: the PDF the line at `pos` links to (`path` in the article) read into a page under it, linked under that line. */
	ocrPdf(view: EditorView, pos: number, path: string): void;
	/** 识别…: the picture at `pos` read by the large model of AI 设置. */
	recognize(view: EditorView, pos: number): void;
	/**
	 * 转成子页面: the folder name a page made now under the open article
	 * would get (null when none is open), and making it with this text and the
	 * article's files it names; whether it was made.
	 */
	subPage: { plan(): string | null; make(slug: string, title: string, body: string, files: string[]): Promise<boolean> };
	/**
	 * 移到…: blocks of the page moved to another (wiring/move-blocks.ts): dropped on a page block of it, or the block
	 * menu's「移到…」(`choose`, which asks which page). The open article's editor only.
	 */
	moveBlocks?: PageBlockDrop & { choose(): void };
	/** The main editor's reading plugins (书签 in the margin, 专注模式: wiring/reading.ts); none in another editor. */
	reading?: readonly unknown[];
	/**
	 * An editor of an article not the one open (beside it, wiring/side-article.ts): its pictures' sizes, its own (the
	 * page's are the article open's, figure-block.ts `usePictureSizes`).
	 */
	pictureSizes?(): Record<string, [number, number]> | undefined;
	/**
	 * Such an editor's drawing: whatever is drawn in `draw` (its blocks made, a plugin's preview) told it is its article's
	 * (the plugins' `ctx.retainnote.shown()`), not the article open's. Every new state the editor shows goes through it.
	 */
	drawing?<T>(draw: () => T): T;
} & ArticleLinkHost &
	CitationHost;

export type RetainNoteEditor = {
	/**
	 * Shows a Markdown body, replacing what was shown; the Markdown the editor writes for it. A long one is shown a
	 * part at a time (the first at once), unless `whole`; it resolves once all of it is.
	 */
	/** Shows a body (book-window.ts for a book's); `again`: the article open, shown anew where it was. Resolves with its Markdown. */
	/** `key`: which article it is (its slug): one shown before, unchanged since, comes back with its undo history (⌘Z). */
	/**
	 * `collab`: 实时协同, asked for the shared document to bind the body to (null: none, shown as written), while
	 * nothing is reported yet; not for a book's window. The body then shows the shared document, all of it at once.
	 */
	mount(body: string, again?: boolean, options?: { windowed?: boolean; from?: number; key?: string; collab?: () => Promise<CollabBind | null> }): Promise<string>;
	/** Whether the body shown is bound to a shared document (实时协同). */
	shared(): boolean;
	/** The body no longer bound to a shared document: what it shows stays, as this page's own. */
	unshare(): void;
	/** A book's: where its window starts in it (characters before it); null for an article held whole. */
	bookStart(): number | null;
	/** A book's headings, all of them (the outline's); null for an article held whole. */
	bookHeadings(): BookHeading[] | null;
	/** A book's window opened at `at` (an offset in it): what is there shown, to be gone to. */
	revealBook(at: number): Promise<void>;
	/** The caret at the start of the body. */
	focusStart(): void;
	/** A new block at the top, holding `text`, the caret at its start (Enter in the title); the empty one there, if it is. */
	startNewBlock(text?: string): void;
	/** Reports the edits not reported yet (`changed` follows the typing by a moment). */
	settle(): void;
	/**
	 * Shows how `body` differs from the body shown, each change to accept or
	 * reject; resolves with the Markdown shown once every one is decided.
	 */
	review(body: string): Promise<string>;
	/**
	 * Puts `body` in place of the body shown, as one edit: only what differs is replaced, the caret and the place read
	 * stay where they were, and ⌘Z takes it back in one step (unless `undoable` is false: a step of a review, not an
	 * edit). A review open is over. Resolves with the Markdown the editor then holds (all of it, a book's too).
	 */
	apply(body: string, options?: { undoable?: boolean }): Promise<string>;
	acceptAll(): void;
	rejectAll(): void;
	/**
	 * The body as Markdown with the blocks the selection is in marked
	 * (source-lines.ts): which lines of the file they are. Null with nothing shown.
	 */
	markSelection(exact?: boolean): string | null;
	/**
	 * The top-level blocks (their elements) that show lines `from`–`to` of `source`, the article's file as on disk (an
	 * AI's citation of them gone to, source-lines.ts shownBlocksOf): a book's window opened there first. Empty when
	 * they cannot be told.
	 */
	blocksAtLines(source: string, from: number, to: number): Promise<HTMLElement[]>;
	/** Whether something is selected in the article (not a caret alone). */
	hasSelection(): boolean;
	/** The exact selected text, or the selected blocks as Markdown. */
	selectedContent(): { text: string; wholeBlocks: boolean } | null;
	/** The article's library (assets/refs.bib), to number its citations by; null when it has none. */
	setLibrary(library: Map<string, BibEntry> | null): void;
	/**
	 * Puts Markdown in as blocks of their own: where the caret is, or after the last block (`end`, the caret then in
	 * an empty paragraph after it); scrolled to. The first block put in (its element), to show it; null when nothing was put in.
	 * `focus`: the keys given the editor after, the caret after what was put in (摘到笔记 from a book beside: written on at once).
	 */
	/** `{ after }`: at that place between blocks (a passage's end), the caret left where it is. */
	insertMarkdown(markdown: string, where?: 'caret' | 'end' | { after: number }, options?: { focus?: boolean }): HTMLElement | null;
	/** The ProseMirror view of the article shown; null before one is. */
	view(): EditorView | null;
	/** 移到…: the blocks selected (by their handle, or as blocks), held to be moved (move-blocks.ts); null when none are. */
	holdBlocks(): HeldBlocks | null;
	/** Those blocks taken out of the page shown, one step to undo; false when they are no longer there as they were. */
	takeOut(blocks: HeldBlocks): boolean;
	/** Those blocks put back in the page shown (theirs), where they were; whether they are. */
	putBack(blocks: HeldBlocks): boolean;
	/** The article's files listed anew (their sizes known): the file cards drawn again. */
	filesListed(): void;
	/** The previews of the article's file `path` drawn again: it was changed (edited, saved). */
	redrawCodeFile(path: string): void;
};

/** Each editor's writer: its blocks' Markdown, remembered (a long article is not written whole at every edit). */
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

const writers = new WeakMap<Crepe, (doc: ProseNode) => string>();

function writerOf(editor: Crepe): (doc: ProseNode) => string {
	let write = writers.get(editor);
	if (!write) writers.set(editor, (write = editor.editor.action((ctx) => blockwiseMarkdown(ctx.get(serializerCtx)))));
	return write;
}

/** What the editor holds, as Markdown, without empty lines left at the end. */
function markdownOf(editor: Crepe): string {
	return withoutTrailingEmptyLines(writerOf(editor)(editor.editor.action((ctx) => ctx.get(editorViewCtx).state.doc)));
}

/**
 * A body longer than this (in characters; the longest article in this blog has about 24 000) is shown a part at a
 * time, as SiYuan shows a long document: a book's blocks take seconds to make and lay out, a few screens' a moment.
 */
const IN_PARTS = 50_000;
/** How many articles left are kept with their undo (the editor's keptStates). */
const KEPT_STATES = 12;
/** About how long the first part is (a few screens), and each after it (a frame's work). */
const FIRST_PART = 12_000;
const PART = 12_000;

/** Where the next part of an article shown a part at a time goes: after those in, moved by what is typed meanwhile. */
const nextPartKey = new PluginKey<number>('retainnote-next-part');
const nextPart = $prose(
	() =>
		new Plugin<number>({
			key: nextPartKey,
			state: {
				init: (_, state) => state.doc.content.size,
				// What is put in right there (an empty line the editor keeps last) stays after the parts.
				apply: (tr, at) => (tr.getMeta(nextPartKey) as number | undefined) ?? tr.mapping.map(at, -1),
			},
		}),
);

/**
 * The selection keys made (Shift+←) read at once: the browser tells the editor of it a moment later (selectionchange),
 * and a busy one takes a press elsewhere first (a toolbar button: bold, 手绘标注…; the AI panel's input, which keeps what
 * is selected), which would then have the selection before it. Read as the key is let go, and as the toolbar is
 * pressed.
 */
const toolbarReadsSelection = $prose(
	() =>
		new Plugin({
			props: {
				handleDOMEvents: {
					keyup(view) {
						if (!view.composing) (view as unknown as { domObserver: { flush(): void } }).domObserver.flush();
						return false;
					},
				},
			},
			view(view) {
				const area = view.dom.parentElement ?? view.dom;
				const read = (event: Event) => {
					if (!view.composing && (event.target as Element).closest?.('.milkdown-toolbar')) (view as unknown as { domObserver: { flush(): void } }).domObserver.flush();
				};
				area.addEventListener('pointerdown', read, true);
				return { destroy: () => area.removeEventListener('pointerdown', read, true) };
			},
		}),
);

/**
 * What is selected, still shown when the article is left for something else (the AI panel's input, a menu): the
 * browser shows no selection where it has no focus, and what the AI is told of (选中的内容) would not be seen.
 */
const keptSelectionKey = new PluginKey<boolean>('retainnote-kept-selection');
const keptSelection = $prose(
	() =>
		new Plugin<boolean>({
			key: keptSelectionKey,
			state: {
				init: () => false,
				apply: (tr, away) => (tr.getMeta(keptSelectionKey) as boolean | undefined) ?? away,
			},
			props: {
				decorations(state) {
					const { selection } = state;
					if (!keptSelectionKey.getState(state) || selection.empty || !(selection instanceof TextSelection)) return null;
					return DecorationSet.create(state.doc, [Decoration.inline(selection.from, selection.to, { class: 'is-kept-selection' })]);
				},
				handleDOMEvents: {
					blur(view) {
						if (!view.state.selection.empty) view.dispatch(view.state.tr.setMeta(keptSelectionKey, true).setMeta('addToHistory', false));
						return false;
					},
					focus(view) {
						if (keptSelectionKey.getState(view.state)) view.dispatch(view.state.tr.setMeta(keptSelectionKey, false).setMeta('addToHistory', false));
						return false;
					},
				},
			},
		}),
);

/** ProseMirror's own step of applying a transaction, without the plugins' answers to it (appendTransaction). */
type Applying = EditorState & { applyInner(tr: Transaction): EditorState };

/**
 * `doc` with the ids the editor gives its headings: given as an article is read, not in an edit of the plugin's own
 * once it is shown, which goes over the whole article again (a tenth of a second for one with many headings).
 */
function withHeadingIds(ctx: Ctx, doc: ProseNode): ProseNode {
	const { tr } = EditorState.create({ doc });
	return syncHeadingIds(ctx, tr) ? tr.doc : doc;
}

/** Whether two lists hold the same things, in order. */
const sameItems = (one: readonly unknown[], other: readonly unknown[]) => one.length === other.length && one.every((item, index) => item === other[index]);

/** A book's window (book-window.ts): the next chunk taken in this many screens from its end; kept at most this many screens long, what is more than KEPT_SCREENS from the screen let go. */
const BOOK_LOAD_SCREENS = 2;
const WINDOW_SCREENS = 12;
const KEPT_SCREENS = 3;
/** What of a book's window is drawn at once (near-screen.ts): once something waits within a screen of it, the screen and half a screen round it. */
const BOOK_REACH = { look: [-1, 2] as [number, number], draw: [-0.5, 1.5] as [number, number] };
/** How long after the last scroll the window's far ends are let go (ms). */
const TRIM_AFTER = 300;
/** How long the page has to have stood still for the text above the screen to be moved (ms): put in, let go. */
const STILL_AFTER = 150;

/** How many blocks of an article just opened are written as Markdown at a frame (a few milliseconds' work). */
const WRITTEN_AT_A_FRAME = 40;

const nextFrame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));

/** A change the editor makes itself (an article shown anew): let through in a read-only editor (`readOnlyGuard`). */
const OWN_CHANGE = 'retainnote-own-change';

/**
 * A read-only editor keeps its text as shown: no change of the author's goes in (a block's own buttons, a table's, a
 * code block's editor dispatch them even where nothing can be typed); what it is shown (`mount`, `apply`) does.
 */
const readOnlyGuard = $prose(() => new Plugin({ filterTransaction: (tr) => !tr.docChanged || tr.getMeta(OWN_CHANGE) === true }));

/**
 * The RetainNote's editor: Crepe with the plugins' blocks, formulas, file drops and block feel. `readonly`: to read only
 * (an article beside the one open, wiring/side-article.ts): selected and copied from, not typed in; the block handle,
 * the slash menu and the toolbar do not show where nothing can be edited (Milkdown's own checks).
 */
export function createRetainNoteEditor(root: HTMLElement, host: RetainNoteEditorHost, { readonly = false }: { readonly?: boolean } = {}): RetainNoteEditor {
	clickIntoCodeBlocks(root);
	let crepe: Crepe | null = null;
	let mounting = false;
	/** The article is being opened, till it is first shown: its formulas far from the screen are drawn after (near-screen.ts). */
	let beingOpened = false;
	/** The article shown is a long one, put in a part at a time; `loading` till the last is in. */
	let inParts = false;
	/** About how many formulas the article shown has, all of it (its `$`s halved): a book's are drawn only near the screen. */
	let formulas = 0;
	let loading = false;
	/** Done once the article shown is all in. */
	let loaded: Promise<unknown> = Promise.resolve();
	/**
	 * How many times an article has been shown: what is still being done for one (the rest of a long one put in,
	 * its Markdown written) stops once another is. Not the editor: it is kept from one article to the next
	 * (showDocument), and the rest of a long article left early went on into the next one shown.
	 */
	let shownCount = 0;
	/** The plugins' blocks and commands the editor was made with: made again only when they change. */
	let madeWith: { blocks: readonly unknown[]; commands: readonly unknown[] } | null = null;
	/** The review under way: what to call once every change is decided. */
	let review: ((markdown: string) => void) | null = null;
	/** The body as last reported, or as mounted. */
	let reported: ProseNode | null = null;
	/** A book's text round the window the editor holds (book-window.ts); null for an article held whole. */
	let book: BookText | null = null;
	/**
	 * The articles shown before, as they were left (SiYuan keeps each document's undo): one shown again unchanged (its
	 * Markdown as on disk) is given back as it was, its ⌘Z going back over what was done before it was left. By the key
	 * `mount` is given; the last `KEPT_STATES`; not a long one (a part at a time) or a book's window.
	 */
	// The exact text that produced each document, along with its normalized roundtrip.
	// Re-opening it can skip both the Markdown parser and the incremental serializer.
	type Parsed = { body: string; normalized: string };
	const keptStates = new Map<string, { state: EditorState; parsed?: Parsed }>();
	let shownText: (Parsed & { doc: ProseNode }) | undefined;
	/** Which article is shown, and whether it is one to keep so. */
	let shownKey: string | null = null;
	let shownKeepable = false;
	/** The whole body, from what the editor holds as Markdown: a book's window put back between what is round it. */
	const whole = (markdown: string): string => (book ? book.full(markdown) : markdown);

	/** Reports the body, when it is an edit and not what was reported already. */
	function report(): void {
		if (!crepe || mounting || loading || review) return;
		crepe.editor.action((ctx) => {
			const { doc } = ctx.get(editorViewCtx).state;
			if (reported?.eq(doc)) return;
			reported = doc;
			const normalized = markdownOf(crepe!);
			if (shownKeepable) shownText = { doc, body: normalized, normalized };
			host.changed(whole(normalized));
		});
	}
	/**
	 * A book's window moved as it is scrolled (book-window.ts), as SiYuan's: near its end, the next chunk in after it;
	 * near its start, the one before; once it is more than WINDOW_SCREENS screens, the blocks far from the screen at
	 * the other end let go (written back as Markdown round it). Where the reader is stays where it is: a block kept is
	 * measured before and after, and the editor scrolled by the difference. Not edits: nothing to undo, nothing reported.
	 */
	const scroller = (): HTMLElement | null => root.closest<HTMLElement>('.editor-scroll');
	let sliding = 0;
	/** Let go once the scrolling stops, not as it goes (it is a frame's work of its own). */
	let trimming = 0;
	/** The next chunk read (a frame's work), to be put in at the next frame: read and put in at once, a frame was long. */
	let prepared: { book: BookText; side: 'after' | 'before'; text: string; parsed: ProseNode } | null = null;
	/** When the page was last scrolled: what moves the text above the screen waits till it has stopped a while. */
	let scrolledAt = 0;
	let waitingStill = 0;
	const still = () => performance.now() - scrolledAt > STILL_AFTER;
	function slideSoon(): void {
		if (!book) return;
		sliding ||= requestAnimationFrame(slide);
	}
	document.addEventListener(
		'scroll',
		() => {
			if (!book) return;
			scrolledAt = performance.now();
			slideSoon();
			window.clearTimeout(trimming);
			trimming = window.setTimeout(trimSoon, TRIM_AFTER);
		},
		{ capture: true, passive: true },
	);

	function slide(): void {
		sliding = 0;
		const port = scroller();
		if (!book || !crepe || !port || mounting || loading || review) return;
		const shown = book;
		crepe.editor.action((ctx) => {
			const view = ctx.get(editorViewCtx);
			const screen = port.clientHeight;
			const box = view.dom.getBoundingClientRect();
			const sight = port.getBoundingClientRect();
			// More at that end: in the text round the window, or read already to be put in.
			const more = (side: 'after' | 'before') => (prepared?.book === shown && prepared.side === side) || (side === 'after' ? shown.hasAfter : shown.hasBefore);
			const side = box.bottom - sight.bottom < BOOK_LOAD_SCREENS * screen && more('after') ? 'after' : sight.top - box.top < BOOK_LOAD_SCREENS * screen && more('before') ? 'before' : null;
			// Scrolled on and on: let go as it goes too, once the window is more than twice as long as it is kept (one
			// piece a frame, before anything is put in). Not above the screen while it is being scrolled (unless it is
			// far too long): what goes there moves the text, the scroll keeps it in place, and WebKit stops the wheel's.
			const far = side === 'before' ? 'after' : 'before';
			if (box.height > 2 * WINDOW_SCREENS * screen && (far === 'after' || still() || box.height > 4 * WINDOW_SCREENS * screen) && letGo(view, far)) {
				slideSoon();
				return;
			}
			if (!side) return;
			// What goes in above the screen, the same: once the scrolling has stopped (read meanwhile).
			if (side === 'before' && prepared?.side === 'before' && prepared.book === shown && !still()) {
				window.clearTimeout(waitingStill);
				waitingStill = window.setTimeout(slideSoon, STILL_AFTER);
				return;
			}
			// Read this frame, put in the next.
			if (prepared?.book !== shown || prepared.side !== side) {
				unprepare();
				const text = side === 'after' ? shown.takeAfter() : shown.takeBefore();
				if (text !== null) prepared = { book: shown, side, text, parsed: ctx.get(parserCtx)(text) };
			} else {
				takeIn(ctx, view, prepared.side, prepared.parsed);
				prepared = null;
			}
			slideSoon();
		});
	}

	/** A chunk read and not put in (scrolled the other way meanwhile): back where it was. */
	function unprepare(): void {
		if (!prepared) return;
		if (prepared.side === 'after') prepared.book.putAfter(prepared.text);
		else prepared.book.putBefore(prepared.text);
		prepared = null;
	}

	/** A chunk read (`parsed`) put in after the window's end, or before its start. */
	function takeIn(ctx: Ctx, view: EditorView, side: 'after' | 'before', parsed: ProseNode): void {
		// Typed and not reported yet: reported with the window as it is, before it moves.
		report();
		const { state } = view;
		let tr = state.tr;
		if (side === 'after') {
			// Before the empty line the editor keeps last.
			const $at = state.doc.resolve(nextPartKey.getState(state)!);
			const at = $at.depth ? $at.after(1) : $at.pos;
			tr = tr.insert(at, parsed.content).setMeta(nextPartKey, at + parsed.content.size);
		} else {
			tr = tr.insert(0, parsed.content);
		}
		tr.setMeta('addToHistory', false);
		syncHeadingIds(ctx, tr);
		stayingPut(view, () => view.updateState((view.state as Applying).applyInner(tr)));
		reported = view.state.doc;
	}

	/** Scrolling stopped: the window's far ends let go, a piece a frame, till it is WINDOW_SCREENS screens or less. */
	function trimSoon(): void {
		trimming = 0;
		if (!book || !crepe || mounting || loading || review) return;
		const more = crepe.editor.action((ctx) => {
			const view = ctx.get(editorViewCtx);
			return letGo(view, 'before') || letGo(view, 'after');
		});
		if (more) trimming = window.setTimeout(trimSoon, 0);
	}

	/**
	 * Lets the window's blocks at `side` go, far from the screen, while it is longer than WINDOW_SCREENS screens: they
	 * go back to the text round it as Markdown. The caret in one of them is put where they were (the window's edge): far
	 * from the screen it is not being typed at, and kept, it would keep all the book between it and the screen.
	 */
	function letGo(view: EditorView, side: 'before' | 'after'): boolean {
		const port = scroller();
		if (!book || !crepe || !port) return false;
		const screen = port.clientHeight;
		if (view.dom.getBoundingClientRect().height < WINDOW_SCREENS * screen) return false;
		const sight = port.getBoundingClientRect();
		const { doc } = view.state;
		/** The top-level blocks, each where it starts and its element. */
		const blocks: Array<{ from: number; to: number; node: ProseNode; element: Element | null }> = [];
		doc.forEach((node, offset) => blocks.push({ from: offset, to: offset + node.nodeSize, node, element: view.nodeDOM(offset) as Element | null }));
		// Not the empty line the editor keeps last.
		if (doc.lastChild?.type.name === 'paragraph' && !doc.lastChild.content.size) blocks.pop();
		const far = side === 'before'
			? (block: (typeof blocks)[number]) => block.element !== null && block.element.getBoundingClientRect().bottom < sight.top - KEPT_SCREENS * screen
			: (block: (typeof blocks)[number]) => block.element !== null && block.element.getBoundingClientRect().top > sight.bottom + KEPT_SCREENS * screen;
		// A chunk's worth at most, from the far end: let go a piece at a time, each a chunk to come back as.
		const gone: typeof blocks = [];
		let size = 0;
		const order = side === 'before' ? blocks.slice(0, -1) : blocks.slice(1).reverse();
		for (const block of order) {
			if (!far(block) || size >= CHUNK) break;
			gone.push(block);
			size += block.node.textContent.length + 2;
		}
		if (!gone.length) return false;
		if (side === 'after') gone.reverse();
		const [from, to] = [gone[0]!.from, gone.at(-1)!.to];
		const markdown = withoutTrailingEmptyLines(writerOf(crepe)(doc.copy(doc.slice(from, to).content)));
		if (side === 'before') book.putBefore(markdown);
		else book.putAfter(markdown);
		const tr = view.state.tr.delete(from, to).setMeta('addToHistory', false);
		stayingPut(view, () => view.updateState((view.state as Applying).applyInner(tr)));
		reported = view.state.doc;
		return true;
	}

	/**
	 * Does `change` to the window with what is read kept where it is: the first block on the screen measured before and
	 * after, the page scrolled by the difference; the page's own keeping (scroll-anchor.ts) told, not to do it again.
	 * ProseMirror keeps a place of its own as it draws a new state, by scrolling every element round the editor (the
	 * editor's panel too, which does not scroll, and was left moved, the wheel no longer reaching the page): undone.
	 */
	function stayingPut(view: EditorView, change: () => void): void {
		const port = scroller();
		const sight = port?.getBoundingClientRect();
		const blocks = [...view.dom.children] as HTMLElement[];
		const anchor = (sight && blocks.find((block) => block.getBoundingClientRect().bottom > sight.top)) || blocks[0];
		const before = anchor?.getBoundingClientRect().top;
		const round: Array<[Element, number, number]> = [];
		for (let element: Element | null = view.dom.parentElement; element; element = element.parentElement) round.push([element, element.scrollTop, element.scrollLeft]);
		change();
		for (const [element, top, left] of round) {
			if (element.scrollTop !== top) element.scrollTop = top;
			if (element.scrollLeft !== left) element.scrollLeft = left;
		}
		if (port && anchor?.isConnected && before !== undefined) port.scrollTop += anchor.getBoundingClientRect().top - before;
		port?.dispatchEvent(new CustomEvent<Anchored | undefined>(ANCHORED, { detail: anchor && before !== undefined ? { block: anchor, top: before } : undefined }));
	}

	observeCodeFiles(root);
	// A link to a file of the article: a click opens it (in the RetainNote, with its program, in Finder: as chosen).
	openFileLinks(root, (path, click) => host.openFile(path, click), (path, anchor) => host.fileMenu(path, anchor));
	// A file's preview: 编辑, or a double-click on it, opens the file to edit. Before ProseMirror (it would select the block).
	root.addEventListener(
		'click',
		(event) => {
			const shown = (event.target as Element).closest('[data-code-action="edit"]')?.closest('figure.code-file');
			const path = shown && codeFilePath(shown);
			if (!path) return;
			event.preventDefault();
			event.stopPropagation();
			host.editFile(path);
		},
		true,
	);
	root.addEventListener(
		'dblclick',
		(event) => {
			const target = event.target as Element;
			const shown = target.closest('figure.code-file[data-file-path]');
			const path = shown && !target.closest('button, a') ? codeFilePath(shown) : null;
			if (!path) return;
			event.preventDefault();
			event.stopPropagation();
			host.editFile(path);
		},
		true,
	);
	/** What the plugins' blocks watch on the page (to draw what their previews left), for the article shown. */
	let unobserve: Array<() => void> = [];

	/** Ends the review, with the Markdown the editor now holds. */
	function endReview(): void {
		const finish = review;
		if (!finish) return;
		review = null;
		host.reviewing(null);
		// The review's outcome goes to `finish`; it is not an edit to report again.
		crepe?.editor.action((ctx) => { reported = ctx.get(editorViewCtx).state.doc; });
		finish(crepe ? markdownOf(crepe) : '');
	}

	/**
	 * A long article (a book's worth of blocks) marked so: its formulas are drawn as they come near (near-screen.ts),
	 * and the outline goes to a heading at once (outline.ts). And an article being opened: its formulas far from the
	 * screen are drawn after it is shown.
	 */
	const longArticle = $prose(
		() =>
			new Plugin({
				props: {
					attributes: (state): Record<string, string> => {
						const long = inParts || book !== null || isLongArticle(state.doc);
						const classes = [...(long ? [LONG] : []), ...(beingOpened ? [OPENING] : [])];
						return { ...(classes.length ? { class: classes.join(' ') } : {}), ...(long ? { 'data-formulas': String(formulas) } : {}) };
					},
				},
			}),
	);

	/** Follows the review: what is left of it, and its end. */
	const reviewWatch = $prose(
		() =>
			new Plugin({
				view: () => ({
					update: (view) => {
						if (!review) return;
						const state = diffPluginKey.getState(view.state);
						const pending = state?.active ? getPendingChanges(state).length : 0;
						// Changes inside a block drawn by its own view show as one: count what is shown.
						if (pending) host.reviewing(view.dom.querySelectorAll('.milkdown-diff-controls').length || pending);
						// Ended by accepting or rejecting the last change, or nothing to review.
						else queueMicrotask(() => {
							if (diffPluginKey.getState(view.state)?.active) view.dispatch(view.state.tr.setMeta(diffPluginKey, { type: 'clear' }));
							endReview();
						});
					},
				}),
			}),
	);

	/**
	 * Makes the editor, showing `opening`: with the plugins' `blocks` (their nodes) and `commands` (in the slash menu).
	 * Made once, and again only when they change: the other articles are shown in it (showDocument).
	 */
	async function make(blocks: Awaited<ReturnType<typeof pluginBlocks>>, commands: Awaited<ReturnType<typeof pluginSlashCommands>>, opening: string): Promise<void> {
		if (crepe) {
			unshare();
			await crepe.destroy();
		}
		// States of another editor: not to be given to this one.
		keptStates.clear();
		madeWith = null;
		root.replaceChildren();
		for (const stop of unobserve) stop();
		unobserve = blocks.flatMap((block) => (block.observe ? [block.observe(root)] : []));
		const codeBlocks = blocks.flatMap((block) => (block.codeBlock ? [block.codeBlock] : []));
		const links = linkTargets(blocks);
		// What the plugins' blocks are on the clipboard (a molecule's picture, a calculation pasted another id).
		setBlockClipboards(blocks.flatMap((block) => (block.clipboard ? [{ fences: [block.fence].flat().map(String), clipboard: block.clipboard }] : [])));
		const fileDrop = articleFileDrop(host.files);
		// Crepe's own config, plus the block menu only the Milkdown fork has.
		const saveAsFile = saveCodeBlockAsFile(host.files);
		const filePreview = codeFilePreview(host.codeFile);
		const blockEdit: ForkBlockEditFeatureConfig = {
			// A block in a column has its handle close by, in the gap between the columns; others, in the margin; a heading
			// that folds, past its arrow (heading-fold.ts).
			// On a touch screen, close to the block: the handle is larger there (touch.css), the margin as narrow.
			blockHandle: { getOffset: ({ active }) => (active.$pos.parent.type.name === 'column' ? 2 : isTouchScreen() ? 4 : active.$pos.parent.type.name === 'doc' && active.node.type.name === 'heading' ? 28 : 16) },
			buildBlockMenu: (builder, target) =>
				buildBlockMenu(builder, target, {
					page: () => host.files.page(),
					saveAsFile: { can: canSaveAsFile, run: (view, pos) => void saveAsFile(view, pos) },
					ask: () => host.askAI(),
					split: (view, pos) => void splitToPage(view, pos),
					...(host.moveBlocks ? { moveTo: () => host.moveBlocks!.choose() } : {}),
					foldAt: (pos) => crepe!.editor.action((ctx) => foldAt(ctx.get(editorViewCtx).state, pos)),
					recognize: (view, pos) => host.recognize(view, pos),
					ocr: (view, pos, path) => host.ocrPdf(view, pos, path),
					blocks,
					links: {
						targets: links,
						turn: (view, pos, markdown) => replaceBlock(view, pos, markdown, (text) => crepe!.editor.action((ctx) => ctx.get(parserCtx)(text))),
						back: blockToLink,
					},
				}),
			buildMenu: (builder) => {
				buildBlockSlashMenu(builder as unknown as SlashMenuBuilder, host, blocks, { pick: (view) => host.insertTemplate(view) }, () => host.askAI());
				buildCommandSlashMenu(builder as unknown as SlashMenuBuilder, commands, (command) => runCommand(command, 'slash'));
				replaceSlashImageItem(builder, fileDrop.chooseImages);
				addInlineFormulaItem(builder as unknown as Parameters<typeof addInlineFormulaItem>[0]);
				addSearchWords(builder);
			},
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
				image: { label: t('图片') },
				codeBlock: { label: t('代码') },
				table: { label: t('表格') },
				math: { label: t('公式') },
			},
		};
		// Copy buttons pop when clicked, here and in the rest of the RetainNote (editor-touches.ts; once for the window).
		popCopyButtons();
		crepe = new Crepe({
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
					languages: [...(codeBlocks.flatMap((code) => code.languages ?? []) as typeof codeMirrorLanguages), ...codeFileLanguageDescriptions, ...codeMirrorLanguages],
					// Tab and ⇧Tab by the indent the code already uses (four spaces in Python written so); 换行 in its bar (code-wrap.ts).
					extensions: [codeIndentByContent(), codeWrapToggle()],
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
					renderPreview: (language: string, content: string, apply: (value: HTMLElement) => void, meta = '') => {
						const preview = () => {
							// A plugin's code block (a widget's frame) previews as its plugin says; one changed by what its
							// preview shows keeps it (undefined: what is shown stays), not drawn again (a frame would load again).
							if (codeBlocks.some((code) => code.keep?.(language, content, meta))) return undefined;
							for (const code of codeBlocks) {
								const shown = code.preview?.(language, content, meta);
								if (shown) return shown;
							}
							return filePreview(language, content, apply, meta);
						};
						// Drawn by the code block's own view, after the editor's state is shown: as its article's too.
						return host.drawing ? host.drawing(preview) : preview();
					},
				},
				[CrepeFeature.Placeholder]: {
					text: t('按空格让 AI 写，输入 / 插入块'),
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
					buildToolbar: (builder) => {
						buildToolbarTurn(builder);
						buildToolbarMarks(builder);
						buildToolbarAnnotate(builder);
						buildToolbarCopy(builder);
						buildToolbarClear(builder);
						buildToolbarAsk(builder, () => host.askAI());
					},
				},
				// Pointed at, a link says where it goes, as Notion's: 🌐 the address, copy, 编辑 (a click opens it: article-links.ts).
				[CrepeFeature.LinkTooltip]: {
					inputPlaceholder: t('粘贴链接…'),
					linkIcon: GLOBE_ICON,
					...LINK_COPY,
					editButton: `<span>${t('编辑')}</span>`,
					removeButton: '',
					onCopyLink: () => showToast(t('已复制链接')),
				},
				[CrepeFeature.ImageBlock]: {
					proxyDomURL: host.fileUrl,
					onUpload: async (file: File) => linkPath((await host.files.upload([file]))[0]),
					inlineUploadButton: t('上传'),
					inlineUploadPlaceholderText: t('或粘贴链接'),
					blockUploadButton: t('上传图片'),
					blockCaptionPlaceholderText: t('添加说明'),
					blockUploadPlaceholderText: t('或粘贴图片链接'),
					blockConfirmButton: t('确定'),
				},
				[CrepeFeature.BlockEdit]: blockEdit,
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
		for (const block of blocks) if (block.milkdown) crepe.editor.use(block.milkdown as never);
		// A heading's section folded away, or shown alone (heading-fold.ts): ahead of the margin's box-select, its arrow
		// being in the margin; and of the keys, for Esc.
		crepe.editor.use(headingFoldPlugins);
		// 标题编号: shown, not written (heading-numbers.ts).
		crepe.editor.use(headingNumberPlugins);
		// The margin's drag: in the page's scrolling box, round the editor; a press on the page's header is never one.
		crepe.editor.use(blockFeelPlugins({ scroller, ignore: ['.document-header'] }));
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
		crepe.editor.use(figurePlugins({ fileUrl: host.fileUrl, upload: (files) => host.files.upload(files), ...(host.pictureSizes ? { pictureSizes: host.pictureSizes } : {}) }));
		crepe.editor.use(calloutPlugins());
		crepe.editor.use(citationPlugins(host));
		// Where a passage quoted from RetainPDF is: its mark (retainpdf-source.ts).
		crepe.editor.use(sourcePlugins());
		crepe.editor.use(officeCardPlugins(host.fileUrl));
		crepe.editor.use(togglePlugins());
		crepe.editor.use(columnsPlugins());
		// After columns: a drop beside a block is theirs; one on a list item's line, in three, this one's.
		crepe.editor.use(listDropPlugin);
		// 目录 in the page, `[TOC]` in the file (toc-block.ts).
		crepe.editor.use(tocPlugins);
		// A task checked springs, a table's column snaps to as wide as the next (ArcMD's touches: touches.ts).
		crepe.editor.use(touchPlugins());
		crepe.editor.use(articleLinkPlugins(host));
		// 移到…: blocks held to be moved followed as the page changes; dropped on a page block, into its page (move-blocks.ts).
		crepe.editor.use(movedBlocksPlugins);
		if (host.moveBlocks) crepe.editor.use(pageBlockDropPlugins(host.moveBlocks));
		// A block's handle with a finger: tapped, its menu; held, the block dragged (touch-handles.ts).
		crepe.editor.use(touchHandlePlugins);
		// ```database: the pages under this one as a table or a board (database/).
		crepe.editor.use(databasePlugins);
		// ⌘F in the article: the places found marked (find-in-article.ts).
		crepe.editor.use(findPlugins());
		if (!readonly) crepe.editor.use(annotationPositions);
		// Ahead of the other pastes: blocks from another page bring its files first.
		crepe.editor.use(pasteFilesPlugin(host.files));
		crepe.editor.use(smartPastePlugins({ articleTitle: (slug) => host.articleTitle(slug), links: () => links }));
		crepe.editor.use(fileDrop.plugin);
		// 书签, 专注模式 (its Esc before the blocks'): the main editor's.
		if (host.reading) crepe.editor.use(host.reading as never);
		// Last, so Esc and the other keys go to what is open first.
		crepe.editor.use(blockKeyPlugins(host));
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
				ctx.update(diffConfig.key, (prev) => ({ ...prev, ignoreAttrs: { heading: ['id'] } }));
				// A block's handle selects as Esc and the margin do: one kind of block selection.
				ctx.update(blockConfig.key, (prev) => ({ ...prev, selectBlock: selectBlockForHandle }));
				// Room kept round the caret as it is typed or moved, as SiYuan keeps it: not on the window's edge.
				ctx.update(editorViewOptionsCtx, (prev) => ({
					...prev,
					scrollThreshold: { top: 64, bottom: 120, left: 0, right: 0 },
					scrollMargin: { top: 64, bottom: 120, left: 0, right: 0 },
				}));
				ctx.update(diffComponentConfig.key, (prev) => ({
					...prev,
					acceptLabel: t('接受'),
					rejectLabel: t('拒绝'),
					// Blocks drawn by their own views: a change inside one replaces it whole.
					customBlockTypes: ['table', 'image-block', FIGURE_TYPE, DATABASE_TYPE, TOC_TYPE, 'code_block', ...blocks.flatMap((block) => block.drawnWhole ?? [])],
				}));
			})
			.use(diff)
			.use(diffComponent)
			.use(reviewWatch)
			.use(longArticle)
			.use(nextPart)
			.use(toolbarReadsSelection)
			.use(keptSelection);
		if (readonly) {
			crepe.editor.use(readOnlyGuard);
			crepe.setReadonly(true);
		}
		crepe.on((listener) => {
			// Opening the body is not an edit, nor is deciding a change under review.
			listener.updated(() => report());
			listener.selectionUpdated(() => host.selectionChanged?.());
		});
		await crepe.create();
		// ProseMirror keeps the text where it was itself, at a change that does not go to the caret (a click, an article
		// shown), where it finds no scroll anchoring (it reads `style.overflowAnchor`, which WebKit has not got): it
		// measures the page before the change and after it, which lays all of it out in the middle; in the Mac app, with
		// its formulas, that was most of opening another article. The RetainNote does it there (scroll-anchor.ts), as Chrome
		// does by itself: told so.
		crepe.editor.action((ctx) => Object.assign(ctx.get(editorViewCtx).dom.style, { overflowAnchor: 'auto' }));
		// An editor of another article than the one open: each state it shows drawn as its article's (its blocks, the
		// plugins' previews); ProseMirror's own dispatch goes through updateState too.
		if (host.drawing) {
			const drawing = host.drawing;
			crepe.editor.action((ctx) => {
				const view = ctx.get(editorViewCtx);
				const update = view.updateState.bind(view);
				view.updateState = (state) => drawing(() => update(state));
			});
		}
		madeWith = { blocks, commands };
	}

	/**
	 * Shows `markdown` in the editor there is, in place of what it shows: a new state (no undo of the article before),
	 * the editor, its menus and toolbar kept. Made anew, they took a while at every article opened.
	 */
	/** The article shown kept as it is now, to be given back (keptStates). */
	function keepShown(shown: Crepe): void {
		if (!shownKey || !shownKeepable) return;
		const state = shown.editor.action((ctx) => ctx.get(editorViewCtx).state);
		keptStates.delete(shownKey);
		keptStates.set(shownKey, { state, parsed: shownText?.doc === state.doc ? shownText : undefined });
		while (keptStates.size > KEPT_STATES) keptStates.delete(keptStates.keys().next().value!);
	}

	/** A state kept (keepShown) shown again, as showDocument shows a new one. */
	function showKept(shown: Crepe, state: EditorState): void {
		shown.editor.action((ctx) => {
			const view = ctx.get(editorViewCtx);
			(state as unknown as { config: { plugins: readonly Plugin[] } }).config.plugins = view.state.plugins;
			// Not scrolled to its caret, as the steps typed before asked it to be (ProseMirror counts them): shown from its
			// top, then where it was read (reading-place.ts), as an article opened anew.
			(state as unknown as { scrollToSelection: number }).scrollToSelection = (view.state as unknown as { scrollToSelection: number }).scrollToSelection;
			view.updateState(state);
			ctx.set(editorStateCtx, state);
		});
	}

	/** The article's Markdown read, as the editor shows it (its headings' ids given). */
	function readDocument(shown: Crepe, markdown: string): ProseNode {
		return shown.editor.action((ctx) => withHeadingIds(ctx, ctx.get(parserCtx)(markdown)));
	}

	function showDocument(shown: Crepe, doc: ProseNode): void {
		shown.editor.action((ctx) => {
			const view = ctx.get(editorViewCtx);
			const state = EditorState.create({ doc, plugins: view.state.plugins });
			// The same plugins, told so: ProseMirror knows them by their list, a new one with every state made, and at a new
			// list it made all their views anew (the menus, the toolbar, the block handle) and scrolled its own element (which
			// does not scroll) to the top, laying the whole page out in the middle of the change; in the Mac app, much of
			// opening another article.
			(state as unknown as { config: { plugins: readonly Plugin[] } }).config.plugins = view.state.plugins;
			view.updateState(state);
			ctx.set(editorStateCtx, state);
		});
	}

	/**
	 * Shows `body` in the editor. `again`: the article open shown anew (changed on disk), where it was: all at once, not a
	 * part at a time. A book is shown a window at a time (book-window.ts), opened where the window was (`again`), or at
	 * `from` (an offset in it), unless `windowed` is false (to be reviewed, all of it). Resolves with the Markdown the
	 * editor writes for all of the body.
	 */
	async function mount(fullBody: string, again = false, { windowed = true, from = 0, key, collab }: { windowed?: boolean; from?: number; key?: string; collab?: () => Promise<CollabBind | null> } = {}): Promise<string> {
		const opened = windowed && isBook(fullBody) ? BookText.open(fullBody, again && book ? book.start : from) : null;
		const shownBook = (book = opened?.book ?? null);
		const body = opened?.window ?? fullBody;
		// A book's window is never shared (实时协同): its text round the window is not in the editor.
		const markdown = await mountShown(body, again, opened ? undefined : key, opened ? undefined : collab);
		// A book's window: its formulas drawn near the screen only at once (near-screen.ts), the rest a few at a frame.
		const element = root.querySelector<HTMLElement>('.ProseMirror');
		if (element && book === shownBook) setReach(element, book ? BOOK_REACH : null);
		// Shown as written, or another article shown meanwhile: the body as it was.
		if (markdown === body) return fullBody;
		return shownBook ? shownBook.full(markdown) : markdown;
	}

	async function mountShown(body: string, wholeAsked: boolean, key?: string, collab?: () => Promise<CollabBind | null>): Promise<string> {
		mounting = true;
		const showing = ++shownCount;
		// What was being done for the article before (left while it was put in) is over.
		loading = false;
		root.removeAttribute('aria-busy');
		let mounted: Crepe;
		/** Where the first part ends, as shown: the next goes there. */
		let firstEnd = 0;
		// The article shown before kept with its undo (keptStates), before its body is let go of a shared document.
		if (crepe && madeWith) keepShown(crepe);
		shownText = undefined;
		let parsed: Parsed | undefined;
		shownKeepable = false;
		// The article before no longer shared (its plugins off before another state is made with them).
		unshare();
		// 实时协同: the shared document joined first (nothing reported meanwhile: `mounting`), then shown all at once.
		const shared = collab ? await collab().catch(() => null) : null;
		// Another article shown meanwhile: it is the one being shown (and `mounting` is its own).
		if (showing !== shownCount) return body;
		const whole = wholeAsked || shared !== null;
		// Browser tests show short articles a part at a time too, in small parts.
		const sizes = { from: IN_PARTS, first: FIRST_PART, rest: PART, ...(window as { RETAINNOTE_PARTS?: object }).RETAINNOTE_PARTS };
		const parts = !whole && body.length > sizes.from ? bodyParts(body, sizes.first, sizes.rest) : null;
		const first = parts?.next().value;
		const opening = first?.length ? body.slice(0, first.at(-1)!.end) : body;
		inParts = opening !== body;
		// A book's window: its formulas all drawn, a few at a frame (near-screen.ts), as a short article's.
		formulas = book ? 0 : formulaCount(body);
		beingOpened = true;
		try {
			// Another article, or this one anew: a review still open is over.
			endReview();
			// The blocks of the project's plugins (plugins/*/retainnote.ts): their nodes, their slash-menu entries.
			const blocks = await pluginBlocks();
			const commands = await pluginSlashCommands();
			const same = Boolean(crepe && madeWith && sameItems(madeWith.blocks, blocks) && sameItems(madeWith.commands, commands));
			// An editor drawing for an article of its own (host.drawing) is made empty, the article shown after, in its
			// drawing: made with it, its blocks were made outside it (the editor is made over a few moments).
			if (!same) await make(blocks, commands, host.drawing ? '' : opening);
			if (same || host.drawing) {
				const kept = key && !inParts && same && !shared ? keptStates.get(key) : undefined;
				if (key) keptStates.delete(key);
				if (kept && kept.parsed?.body === opening) {
					parsed = kept.parsed;
					showKept(crepe!, kept.state);
				} else {
					const doc = readDocument(crepe!, opening);
					if (kept?.state.doc.eq(doc)) showKept(crepe!, kept.state);
					else showDocument(crepe!, doc);
				}
			}
			// Shared: the body bound to the shared document, which it then shows (filled from what is shown, if this
			// page seeds it). Not kept with its undo when left (its undo is Yjs's, over the others' edits too).
			if (shared) crepe!.editor.action((ctx) => bindCollab(ctx, shared));
			shownKey = key ?? null;
			shownKeepable = !inParts && !book && !shared;
			mounted = crepe!;
			applyLibrary();
			mounted.editor.action((ctx) => {
				const { state } = ctx.get(editorViewCtx);
				reported = state.doc;
				firstEnd = nextPartKey.getState(state)!;
			});
		} finally {
			mounting = false;
		}
		// Shown with what is near the screen drawn (in the frame before it is shown): what is made from now on is drawn at once.
		beingOpened = false;
		root.querySelector('.ProseMirror')?.classList.remove(OPENING);
		// Shown first: what it holds as Markdown (whether it reads back as written) is worked out after, a long
		// article's taking a while. Another article shown meanwhile: this one's text as it was.
		await nextFrame();
		if (showing !== shownCount) return body;
		host.shown();
		if (!inParts) {
			const doc = reported!;
			const normalized = parsed?.normalized ?? await writeOpened(mounted, doc, showing);
			if (normalized !== null && showing === shownCount && shownKeepable) shownText = { doc, body, normalized };
			return normalized ?? body;
		}
		const rest = showRest(mounted, body, parts!, reported!, firstEnd, showing);
		loaded = rest;
		return (await rest) ?? body;
	}

	/**
	 * The Markdown of the article as opened (`doc`), written a few blocks at a frame: written whole, an article of
	 * formulas took a frame of its own right after it was shown. What is typed meanwhile is reported after. Null:
	 * another article was shown meanwhile.
	 */
	async function writeOpened(shown: Crepe, doc: ProseNode, showing: number): Promise<string | null> {
		loading = true;
		const write = writerOf(shown);
		try {
			for (let from = 0; from < doc.childCount; from += WRITTEN_AT_A_FRAME) {
				const blocks: ProseNode[] = [];
				for (let index = from; index < Math.min(doc.childCount, from + WRITTEN_AT_A_FRAME); index += 1) blocks.push(doc.child(index));
				write(doc.copy(Fragment.from(blocks)));
				await nextFrame();
				if (showing !== shownCount) return null;
			}
			reported = doc;
			setTimeout(report);
			return withoutTrailingEmptyLines(write(doc));
		} finally {
			// Another article shown meanwhile: its loading is its own.
			if (showing === shownCount) loading = false;
		}
	}

	/**
	 * Puts the rest of a long article after its first part, a part a frame: it is shown, scrolled and typed in
	 * meanwhile, and what is typed is reported once all is in. `opening` is the first part as shown, the next going at
	 * `end`. The Markdown the article as written is (null: another article was shown meanwhile).
	 */
	async function showRest(shown: Crepe, body: string, parts: Iterator<MarkdownBlockSlice[]>, opening: ProseNode, end: number, showing: number): Promise<string | null> {
		loading = true;
		root.setAttribute('aria-busy', 'true');
		const write = writerOf(shown);
		try {
			/** The article as shown, without what is typed meanwhile: each part put in where it goes in the editor. */
			let asShown = opening;
			/** The part put in last, its Markdown not written yet. */
			let unwritten: Fragment | null = null;
			// Two frames a part, each a short while's work: the part is read (and the one before written as Markdown, a
			// part at a time rather than all at the end); then put in, made and laid out.
			for (let part = parts.next(); !part.done; part = parts.next()) {
				const blocks = part.value;
				const doc = shown.editor.action((ctx) => ctx.get(parserCtx)(body.slice(blocks[0]!.start, blocks.at(-1)!.end)));
				if (unwritten) write(opening.copy(unwritten));
				await nextFrame();
				if (showing !== shownCount) return null;
				unwritten = shown.editor.action((ctx) => {
					const view = ctx.get(editorViewCtx);
					const $at = view.state.doc.resolve(nextPartKey.getState(view.state)!);
					const at = $at.depth ? $at.after(1) : $at.pos;
					const tr = view.state.tr.insert(at, doc.content).setMeta(nextPartKey, at + doc.content.size).setMeta('addToHistory', false);
					// The ids the editor gives headings, given here, not in an edit of its own after each part.
					syncHeadingIds(ctx, tr);
					// Not an edit: the plugins' answers to an edit (paragraph breaks, a last empty line) are not given it,
					// as they are not given the first part.
					view.updateState((view.state as Applying).applyInner(tr));
					return tr.doc.slice(at, at + doc.content.size).content;
				});
				asShown = asShown.replace(end, end, new Slice(unwritten, 0, 0));
				end += unwritten.size;
				await nextFrame();
				if (showing !== shownCount) return null;
			}
			reported = asShown;
			// What was typed meanwhile, as an edit: once the article is settled as shown (when mount has returned).
			setTimeout(report);
			return withoutTrailingEmptyLines(write(asShown));
		} finally {
			if (showing === shownCount) {
				loading = false;
				root.removeAttribute('aria-busy');
			}
		}
	}

	/** The library the citations are numbered by; kept for the next article shown too, until it is set again. */
	let library: Map<string, BibEntry> | null = null;
	function applyLibrary(): void {
		crepe?.editor.action((ctx) => setCitationLibrary(ctx.get(editorViewCtx), library));
	}

	function markSelection(exact = false): string | null {
		if (!crepe) return null;
		return crepe.editor.action((ctx) => {
			const { state } = ctx.get(editorViewCtx);
			const paragraph = state.schema.nodes.paragraph;
			if (!paragraph || !state.doc.childCount) return null;
			const { from, to } = state.selection;
			const $from = state.doc.resolve(from);
			const $to = state.doc.resolve(to);
			if (exact) {
				// Only offer a text-only range if the two markers round-trip without moving formatting.
				if (!(state.selection instanceof TextSelection) || from === to || !$from.sameParent($to) || $from.parent.type.spec.code) return null;
				const slice = state.doc.cut(from, to);
				if (slice.textContent.trim() === '' || $from.parentOffset === 0 && $to.parentOffset === $to.parent.content.size) return null;
				const first = $from.nodeAfter;
				const last = $to.nodeBefore;
				if (!first?.isText || !last?.isText || !first.sameMarkup(last)) return null;
				const tr = state.tr.insert(to, state.schema.text(SELECTION_END, last.marks)).insert(from, state.schema.text(SELECTION_START, first.marks));
				const serialize = ctx.get(serializerCtx);
				const marked = withoutTrailingEmptyLines(serialize(tr.doc));
				if (marked.replace(SELECTION_START, '').replace(SELECTION_END, '') !== withoutTrailingEmptyLines(serialize(state.doc))) return null;
				return whole(marked);
			}
			// Whole blocks: from the start of the one the selection starts in to the end of the one it ends in.
			const start = $from.depth ? $from.before(1) : from;
			const end = $to.depth ? $to.after(1) : to;
			const mark = (text: string) => paragraph.create(null, state.schema.text(text));
			const marked = state.tr.insert(end, mark(SELECTION_END)).insert(start, mark(SELECTION_START)).doc;
			return whole(withoutTrailingEmptyLines(ctx.get(serializerCtx)(marked)));
		});
	}

	/**
	 * A heading's section made a page under the article (as SiYuan turns a
	 * heading into a document): its text there, the heading its title, the
	 * files it names copied along; in its place, a link to the new page. Taken
	 * back (⌘Z) if the page could not be made.
	 */
	async function splitToPage(view: EditorView, pos: number): Promise<void> {
		if (!crepe) return;
		const section = headingSection(view.state.doc, pos);
		const slug = host.subPage.plan();
		if (!section || !slug) return;
		const { doc, schema } = view.state;
		const heading = doc.nodeAt(section.from)!;
		const content = doc.slice(section.from + heading.nodeSize, section.to).content;
		const page = schema.topNodeType.createAndFill(null, content) ?? schema.topNodeType.createAndFill()!;
		const body = crepe.editor.action((ctx) => withoutTrailingEmptyLines(ctx.get(serializerCtx)(page)));
		const title = section.title || '无标题'; // i18n-ignore: saved as the page's title
		const link = schema.marks.link?.create({ href: articleAddress('blog', slug), title: null });
		const paragraph = schema.nodes.paragraph!.create(null, schema.text(title, link ? [link] : []));
		const before = view.state.doc;
		view.dispatch(view.state.tr.replaceWith(section.from, section.to, paragraph).scrollIntoView());
		const after = view.state.doc;
		if (await host.subPage.make(slug, title, body, filesNamed(body))) return;
		// Not made: the section back, if nothing was done since.
		if (view.state.doc === after) view.dispatch(view.state.tr.replaceWith(0, after.content.size, before.content));
	}

	function startNewBlock(text = ''): void {
		crepe?.editor.action((ctx) => {
			const view = ctx.get(editorViewCtx);
			const { state } = view;
			const paragraph = state.schema.nodes.paragraph;
			const first = state.doc.firstChild;
			if (!paragraph) return;
			let tr = state.tr;
			if (first?.type === paragraph && !first.content.size) {
				if (text) tr = tr.insertText(text, 1);
			} else tr = tr.insert(0, paragraph.create(null, text ? state.schema.text(text) : null));
			view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 1)).scrollIntoView());
			view.focus();
		});
	}

	function focusStart(): void {
		crepe?.editor.action((ctx) => {
			const view = ctx.get(editorViewCtx);
			view.dispatch(view.state.tr.setSelection(TextSelection.atStart(view.state.doc)).scrollIntoView());
			view.focus();
		});
	}

	function startReview(body: string): Promise<string> {
		if (!crepe) return Promise.resolve(body);
		const editor = crepe;
		return new Promise((resolve) => {
			// A newer version on disk takes over a review still open.
			const overtaken = review;
			review = resolve;
			overtaken?.(markdownOf(editor));
			editor.editor.action(callCommand(startDiffReviewCmd.key, body));
		});
	}

	async function apply(body: string, { undoable = true }: { undoable?: boolean } = {}): Promise<string> {
		if (!crepe) return body;
		// A long article still coming in: all of it first. A book's window: shown anew, where it was.
		await loaded;
		if (!crepe) return body;
		if (book) {
			await mount(body, true);
			return wholeNow();
		}
		const editor = crepe;
		endReview();
		editor.editor.action((ctx) => {
			const view = ctx.get(editorViewCtx);
			if (diffPluginKey.getState(view.state)?.active) view.dispatch(view.state.tr.setMeta(diffPluginKey, { type: 'clear' }));
			const next = readDocument(editor, body);
			const { doc } = view.state;
			if (doc.eq(next)) return;
			// What differs, put in from the last to the first (the places before stay where they are): the caret in a
			// paragraph not changed is mapped along, as it is through any edit.
			const ignoreAttrs = { heading: ['id'] };
			// The same but for the ids the editor gives headings (given again as it is edited).
			const reached = (made: ProseNode) => made.eq(next) || computeDocDiff(made, next, { ignoreAttrs }).length === 0;
			let tr = view.state.tr;
			try {
				const changes = computeDocDiff(doc, next, { ignoreAttrs });
				if (!changes.length) return;
				for (let index = changes.length - 1; index >= 0; index -= 1) {
					const change = changes[index]!;
					tr.replace(change.fromA, change.toA, next.slice(change.fromB, change.toB));
				}
			} catch {
				// Not one the differences can be put in by: tried as a whole, below.
			}
			if (!reached(tr.doc)) {
				// The one stretch from the first difference to the last, at least.
				tr = view.state.tr;
				const start = doc.content.findDiffStart(next.content);
				const end = doc.content.findDiffEnd(next.content);
				if (start !== null && end) {
					const overlap = Math.max(0, start - Math.min(end.a, end.b));
					tr.replace(start, end.a + overlap, next.slice(start, end.b + overlap));
				}
				if (!reached(tr.doc)) tr = view.state.tr.replaceWith(0, doc.content.size, next.content);
			}
			// A step of its own to undo, not joined to what was typed just before.
			if (undoable) undoBoundary(view.state, tr);
			else tr.setMeta('addToHistory', false);
			tr.setMeta(OWN_CHANGE, true);
			stayingPut(view, () => view.dispatch(tr));
			// Told by the caller, who gave it: not an edit to report again.
			reported = view.state.doc;
		});
		return markdownOf(editor);
	}

	/** Markdown put in as blocks (insertMarkdown, without what is done after). */
	function putMarkdown(markdown: string, where: 'caret' | 'end' | { after: number }): HTMLElement | null {
		return (
			crepe?.editor.action((ctx) => {
				const view = ctx.get(editorViewCtx);
				if (typeof where === 'object') {
					const parsed = ctx.get(parserCtx)(markdown);
					if (!parsed?.content.size) return null;
					const at = Math.max(0, Math.min(where.after, view.state.doc.content.size));
					view.dispatch(view.state.tr.insert(at, parsed.content));
					return view.nodeDOM(at) instanceof HTMLElement ? (view.nodeDOM(at) as HTMLElement) : null;
				}
				if (where === 'end') {
					const parsed = ctx.get(parserCtx)(markdown);
					if (!parsed?.content.size) return null;
					const at = view.state.doc.content.size;
					// An empty paragraph after it for the caret: written on below what was put in, not inside it (the
					// caret at the end of a code block would open it for editing).
					const tr = view.state.tr.insert(at, parsed.content.append(Fragment.from(view.state.schema.nodes.paragraph.create())));
					view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.doc.content.size - 1)).scrollIntoView());
					return view.nodeDOM(at) instanceof HTMLElement ? (view.nodeDOM(at) as HTMLElement) : null;
				}
				insert(markdown)(ctx);
				// The block put in: the top-level one the caret is left in (at its end), or the one before when the
				// caret is between blocks or in the empty paragraph left after it.
				const { doc, selection } = view.state;
				const { $from } = selection;
				let index = $from.depth === 0 ? $from.index(0) - 1 : $from.index(0);
				if ($from.depth > 0 && index > 0 && doc.child(index).isTextblock && !doc.child(index).content.size) index -= 1;
				index = Math.max(0, Math.min(index, doc.childCount - 1));
				let pos = 0;
				for (let i = 0; i < index; i += 1) pos += doc.child(i).nodeSize;
				const dom = view.nodeDOM(pos);
				return dom instanceof HTMLElement ? dom : null;
			}) ?? null
		);
	}

	/** Blocks written one by one to line them up with the file's: around the lines, in a long article (each takes a while). */
	const LINED_UP_MOST = 800;

	/** A book's window opened at `at` (an offset in its body). */
	async function revealBook(at: number): Promise<void> {
		if (!book || !crepe || mounting || loading || review) return;
		// Typed and not reported: reported first, the window's place left after.
		report();
		await mount(wholeNow(), false, { from: at });
	}

	async function blocksAtLines(source: string, from: number, to: number): Promise<HTMLElement[]> {
		if (!crepe || mounting) return [];
		const lines = source.split('\n');
		if (from < 1 || from > lines.length) return [];
		// A book: its window opened at the lines first.
		if (book) {
			const at = lines.slice(0, from - 1).reduce((sum, line) => sum + line.length + 1, 0) - parseRetainNoteDocument(source).body.start;
			await revealBook(Math.max(0, at));
			if (!crepe || mounting) return [];
		}
		return crepe.editor.action((ctx) => {
			const view = ctx.get(editorViewCtx);
			const serialize = ctx.get(serializerCtx);
			const { doc } = view.state;
			const count = doc.childCount;
			if (!count) return [];
			// In a long article, the blocks about as far through it as the lines are through the file.
			let first = 0;
			let last = count - 1;
			if (count > LINED_UP_MOST) {
				const middle = Math.round((from / lines.length) * count);
				first = Math.max(0, Math.min(count - LINED_UP_MOST, middle - LINED_UP_MOST / 2));
				last = first + LINED_UP_MOST - 1;
			}
			const shown: string[] = [];
			const starts: number[] = [];
			doc.forEach((node, offset, index) => {
				if (index < first || index > last) return;
				starts.push(offset);
				shown.push(serialize(doc.type.create(doc.attrs, [node])));
			});
			const found = shownBlocksOf(source, from, to, shown);
			if (!found) return [];
			const elements: HTMLElement[] = [];
			for (let index = found.first; index <= found.last; index += 1) {
				const dom = view.nodeDOM(starts[index]!);
				if (dom instanceof HTMLElement) elements.push(dom);
			}
			return elements;
		});
	}

	/** The whole body as the editor holds it now, a book's window and all. */
	const wholeNow = (): string => (crepe ? whole(markdownOf(crepe)) : '');

	/** The body no longer bound to a shared document (实时协同), what it shows kept. */
	function unshare(): void {
		crepe?.editor.action((ctx) => unbindCollab(ctx));
	}

	return {
		bookStart: () => book?.start ?? null,
		bookHeadings: () => (book ? bookHeadings(wholeNow()) : null),
		revealBook,
		markSelection,
		blocksAtLines,
		hasSelection: () => crepe?.editor.action((ctx) => !ctx.get(editorViewCtx).state.selection.empty) ?? false,
		selectedContent: () =>
			crepe?.editor.action((ctx) => {
				const { selection, doc } = ctx.get(editorViewCtx).state;
				if (selection.empty) return null;
				const { from, to } = selection;
				if (selection instanceof TextSelection) return { text: doc.textBetween(from, to, '\n', ' '), wholeBlocks: false };
				if (!(selection instanceof BlockRangeSelection)) return null;
				return { text: ctx.get(serializerCtx)(doc.cut(from, to)).trim(), wholeBlocks: true };
			}) ?? null,
		holdBlocks: () =>
			(!mounting &&
				crepe?.editor.action((ctx) =>
					holdBlocks(
						ctx.get(editorViewCtx),
						(page) => withoutTrailingEmptyLines(ctx.get(serializerCtx)(page)),
						(slice, markdown) => [...new Set([...filesInSlice(slice), ...filesNamed(markdown)])],
					),
				)) ||
			null,
		takeOut: (blocks) => (!mounting && crepe?.editor.action((ctx) => takeOut(ctx.get(editorViewCtx), blocks))) || false,
		putBack: (blocks) => (!mounting && crepe?.editor.action((ctx) => putBack(ctx.get(editorViewCtx), blocks, (markdown) => ctx.get(parserCtx)(markdown)))) || false,
		insertMarkdown(markdown, where = 'caret', { focus = false } = {}) {
			const placed = putMarkdown(markdown, where);
			if (placed && focus) crepe?.editor.action((ctx) => ctx.get(editorViewCtx).focus());
			return placed;
		},
		redrawCodeFile(path) {
			redrawCodeFiles(root, path, host.codeFile);
		},
		filesListed() {
			if (!crepe || mounting) return;
			try {
				crepe.editor.action((ctx) => refreshPageLines(ctx.get(editorViewCtx)));
			} catch {
				// Not made yet: drawn with the sizes as it is made.
			}
		},
		view() {
			if (!crepe || mounting) return null;
			let view: EditorView | null = null;
			try {
				crepe.editor.action((ctx) => {
					view = ctx.get(editorViewCtx);
				});
			} catch {
				// Not made yet.
			}
			return view;
		},
		setLibrary(next) {
			library = next;
			applyLibrary();
		},
		mount,
		shared() {
			try {
				return crepe?.editor.action((ctx) => isBound(ctx.get(editorViewCtx))) ?? false;
			} catch {
				return false;
			}
		},
		unshare,
		focusStart,
		startNewBlock,
		settle: report,
		// A review of a long article waits for all of it to be in; a book's, for all of it to be in the editor (the
		// differences may be anywhere in it), as a long article's is.
		async review(body) {
			if (book && crepe) await mount(book.full(markdownOf(crepe)), false, { windowed: false });
			return loaded.then(() => startReview(body));
		},
		apply,
		acceptAll: () => crepe?.editor.action(callCommand(acceptAllDiffsCmd.key)),
		rejectAll: () => crepe?.editor.action(callCommand(clearDiffReviewCmd.key)),
	};
}
