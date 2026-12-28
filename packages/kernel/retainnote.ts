import type { BlockClipboard } from '@blog/editor-kit/clipboard/blocks.ts';
import type { SheetTab } from '@blog/ui/block-sheet.ts';

import { Blocks, type Block } from './blocks.mjs';
import { Context, Service } from './index.mjs';
import { Styles, Theme } from './theme.ts';
import { Commands, Panels, Recognizers } from './ui.ts';
import { Ui } from './slots.ts';

/**
 * The RetainNote (in the browser): each plugin's retainnote.ts puts its block in the
 * editor and the slash menu (`ctx.blocks`), offers a molecule editor
 * (`ctx.molecules`), adds tabs to another block's sheet (`ctx.sheetTabs`),
 * changes how the RetainNote looks (`ctx.theme`, `ctx.styles`: theme.ts), adds
 * a tab to the right column (`ctx.panels`) and commands (`ctx.commands`:
 * ui.ts), changes the RetainNote's own places (`ctx.ui`: slots.ts), and reaches its own API on the dev server (`ctx.retainnote.api`).
 */

/** What the RetainNote gives its plugins. */
/** What a block of an article gives the app's page showing it (`retainnote.block`). */
export type AppBlockLink = {
	/** Its state: the fence's body. */
	state(): string;
	/** Its options: the fence's info string after the fence's name. */
	meta(): string;
	/** Its state changed (by the page): the fence's body written. */
	set(state: string): void;
	/** Its picture for the blog (SVG text, or a PNG's `data:` address), kept in the article: its path there. */
	picture(data: string, type: string): Promise<string>;
};

export type RetainNoteHost = {
	/** The article open (its name); null before one is. */
	slug(): string | null;
	/** Where a file of an article is served from (its path in the article's folder). */
	fileUrl(slug: string, path: string): string;
	/** Saves the article now (what the editor holds). */
	save(): void;
	/** The open article: its name and its title (as typed, saved or not); null before one is open. */
	article(): { slug: string; title: string } | null;
	/**
	 * The open article's file as the editor holds it, saved or not: its
	 * front matter (`---` … `---`) and its body. Null before one is open.
	 * To follow it, listen to `retainnote/source-changed` rather than asking again and again.
	 */
	source(): string | null;
	/**
	 * The article the editor shows, or is about to show: it is set before its blocks are drawn, so a
	 * block drawn with the article's files or saved views has them (`retainnote/article-showing`). Null before one is.
	 */
	shown(): string | null;
	/**
	 * The article shown where `element` is: an article beside the one open (在旁边打开) is another than `shown()` gave when
	 * its blocks were drawn. What a block fetches later (as it comes near the screen) asks this, from its element.
	 * Optional: an older RetainNote has it not (`shown()` then).
	 */
	shownAt?(element: Element): string | null;
	/**
	 * What the article shown keeps of how its blocks are seen (article.views.json: a molecule's
	 * camera, a cube's surfaces…), by key; `save` keeps one (written when the article is saved).
	 */
	views: { get(): Record<string, unknown>; save(key: string, entry: unknown): Promise<void> };
	/** The article's editor. */
	editor: {
		/** Its ProseMirror view; null before an article is open. */
		view(): import('prosemirror-view').EditorView | null;
		/** Puts Markdown in where the caret is, as blocks of their own. */
		insert(markdown: string): void;
		/** Types plain text where the caret is, in its line (over what is selected); nothing without an editor. */
		insertText(text: string): void;
	};
	/**
	 * Puts a file into a folder of an article (`img`, `assets`, or one inside them); a taken name gets a
	 * number (`a-1.png`) unless `replace` is set. Resolves with its path in the article (`img/a.png`).
	 */
	upload(slug: string, folder: string, file: File, options?: { replace?: boolean; onProgress?(loaded: number, total: number): void }): Promise<{ path: string }>;
	/** Moves a file of an article (`assets/a.svg`) to the RetainNote's trash (回收站), where it can be brought back from. */
	trash(slug: string, path: string): Promise<void>;
	/** Says something for a moment at the bottom of the page (in red when it is an error), with a button if given (去看看). */
	toast(message: string, options?: boolean | { error?: boolean; action?: { label: string; run(): void } }): void;
	/**
	 * Says something in the Mac's Notification Center, for what ends while the author is in another app (RetainNote.app only,
	 * and only while none of its windows is in front; nothing in a browser).
	 */
	notice(title: string, body?: string): void;
	/** The pages: one's title as the page tree has it (null: no such page), one opened in the editor. */
	pages: { title(slug: string): string | null; open(slug: string): Promise<void> };
	/** Opens the right column on this tab (the RetainNote's own `files`, `terminal`, `drive`, or a plugin's `ctx.panels`); throws when there is none. */
	showPanel(key: string): void;
	/** Puts `text` in the AI panel's input (the panel shown), for the author to finish and send. */
	askAI(text: string): void;
	/** The author's apps (apps/<id>/, the 小程序). */
	apps: {
		/**
		 * A block of the article shown by the app `id`: its page `entry` in a frame `height` tall, given `retainnote` and the
		 * block (`link`: its state and options, changed by the page, its picture kept for the blog); null: the app's own page,
		 * put in the article whole, which has no state there.
		 */
		frame(id: string, entry: string, height: number, link: AppBlockLink | null): HTMLElement;
		/** The apps there are, each with the blocks it gives the articles (its app.json's `blocks`), or what is wrong with it. */
		list(): Promise<Array<{ id: string; name: string; icon: string; description?: string; height?: number; kind?: 'page' | 'project' | 'package'; problem?: string; blocks: Array<{ fence: string; entry: string; height: number; title: string }> }>>;
	};
	/** The plugins' API on the dev server (plugins/*\/server.mjs), as JSON; a failed request throws its error. */
	api: {
		get<T = unknown>(path: string): Promise<T>;
		post<T = unknown>(path: string, body?: unknown): Promise<T>;
		put<T = unknown>(path: string, body: unknown): Promise<T>;
	};
};

/** An entry of the slash menu: `insert` puts a new block where the cursor is (its line, emptied of the `/…` typed). */
export type SlashEntry = {
	key: string;
	label: string;
	icon: string;
	keywords?: string[];
	/** A line under the label in the menu: what it is for. */
	description?: string;
	/** What written in Markdown makes the same (```xyz), shown at the menu row's end. */
	hint?: string;
	/**
	 * Where it goes when picked in a line with words in it: a block of its own on a new line below (`below`, the
	 * default), the line itself made it (`turn`), or where the caret is (`inline`). On an empty line, there.
	 */
	place?: 'turn' | 'below' | 'inline';
	insert(view: import('prosemirror-view').EditorView): void;
};

/** An entry of a block's menu (the drag handle's): `turn` puts it under 转换成, `danger` under the line (删除). */
export type BlockMenuEntry = {
	key: string;
	label: string;
	current?: boolean;
	danger?: boolean;
	turn?: boolean;
	/** The key it has, as shown (⌘D). */
	hint?: string;
	run(view: import('prosemirror-view').EditorView): void;
};

/**
 * A block in the RetainNote: its editor nodes, its entries in the slash menu and its node's menu,
 * and, for a block that is a code block in its language (```widget), its preview.
 */
export type RetainNoteBlock = Block & {
	/** Milkdown plugins (its node, its view); taken when an article is opened. */
	milkdown?: unknown[];
	/** Its entries in the slash menu: under 块, or in a group of their own when `menuGroup` names one. */
	menu?: SlashEntry | SlashEntry[];
	menuGroup?: { key: string; label: string };
	/**
	 * Its node's menu (the drag handle's, for nodes of these types): the entries it holds, given
	 * those the RetainNote would have put there (to keep some: 复制 is `duplicate`). 问 AI comes after.
	 */
	blockMenu?: { nodes: string[]; entries(node: import('prosemirror-model').Node, pos: number, standard: BlockMenuEntry[]): BlockMenuEntry[] };
	/** The node types its views draw whole: under review, a change inside one replaces it whole. */
	drawnWhole?: string[];
	/**
	 * When it is a code block in its language (a code_block, not a node of its own): the code
	 * editor's languages for it (CodeMirror's LanguageDescription), and its preview, for its language
	 * (null: not its own; the next is asked).
	 */
	/**
	 * A fence edited as code, previewed by `preview` (its placeholder, drawn by `observe`). `keep`: the block was changed
	 * by what its preview shows (an app's page writing its state back): the preview shown is kept, not drawn again.
	 * `answers: false`: only in the articles; an AI's answer shows this language its own way (its Mermaid diagrams).
	 */
	codeBlock?: { languages?: unknown[]; answers?: false; preview?(language: string, content: string, meta: string): HTMLElement | null; keep?(language: string, content: string, meta: string): boolean };
	/**
	 * Links it shows, as Notion takes them: an address pasted alone on its line offers to become this
	 * block (`label`; offered first when `specific`, its sites' addresses only being its own: a video,
	 * before a bookmark of any page), and a line that is only a link can be turned into it (转换成).
	 * `markdown` writes the block for an address; its node (`node`), turned back into a link (转换成 →
	 * 链接), gives the address on its first line.
	 */
	links?: { label: string; specific?: boolean; matches(url: string): boolean; markdown(url: string): string; node: string };
	/**
	 * What its blocks are on the clipboard (@blog/editor-kit/clipboard/blocks.ts): to another program (`html`: a picture of
	 * it, its source after it), in one line (`text`: pasted into a table's cell), the page's files it shows besides its
	 * `@file` lines (`files`: they go with it to another page), and itself made its own when pasted (`adopt`: a
	 * calculation another id). Each may be left out.
	 */
	clipboard?: BlockClipboard;
	/** Watches the editor's page, to draw what its previews left there; returns what stops it. */
	observe?(root: HTMLElement): () => void;
	/**
	 * Files of the article it shows (`@file ./assets/a.xyz`), by extension: one dropped in or
	 * inserted from the file list becomes a ```<extension> block (when that is one of its fences);
	 * the file list marks them with `icon`.
	 */
	files?: {
		extensions: string[];
		icon?: string;
		/** The Markdown it is put in as (`path` in the article: `assets/run.mp4`), when not a ```<extension> block. */
		markdown?(path: string): string;
		/**
		 * Only the files whose start (`head`, their first 8 KB as text) says they are its own: a
		 * Gaussian output among the other `.log` files. The others go on as they would without it.
		 */
		sniff?(head: string): boolean;
	};
};

/**
 * A molecule built or changed in an editor. `sdf`, when given, is `mol` as an SDF record that also
 * keeps what the editor marked on the atoms (RetainMol: its atom groups, in a data field); the
 * editor reads it back when given that text. Absent when there is nothing more than `mol`.
 */
export type BuiltMolecule = { mol: string; xyz: string; atoms: number; formula: string; sdf?: string };

/** A molecule editor open over a place in a sheet. */
export type OpenMoleculeEditor = {
	/** Puts a structure in (MOL/SDF, XYZ; empty for an empty canvas); `report` sends back what it became. */
	load(text: string, options?: { report?: boolean }): void;
	dispose(): void;
};

/** A molecule editor (a seam: RetainMol is one; the blocks that build molecules ask for one, not for it). */
export type MoleculeEditor = {
	name: string;
	label: string;
	/** Over `host` (which it covers while shown), on `text`; `changed` is told the molecule after every edit. */
	open(host: HTMLElement, options: { text: string; report?: boolean; changed(molecule: BuiltMolecule): void; failed?(message: string): void }): Promise<OpenMoleculeEditor>;
	/** Gets ready, so that the first sheet to want it has it at once. */
	preload?(): void;
};

/** `ctx.molecules`: the molecule editors, the first registered first. */
export class Molecules extends Service {
	readonly editors: MoleculeEditor[] = [];

	constructor(ctx: Context) {
		super(ctx, 'molecules');
	}

	register(editor: MoleculeEditor): () => Promise<void> {
		return this.ctx.effect(() => {
			this.editors.push(editor);
			return () => {
				const index = this.editors.indexOf(editor);
				if (index >= 0) this.editors.splice(index, 1);
			};
		}, `molecules.register(${editor.name})`);
	}

	/** The editor by this name, or the first one; null when there is none. */
	editor(name?: string): MoleculeEditor | null {
		return (name ? this.editors.find((editor) => editor.name === name) : this.editors[0]) ?? null;
	}
}

/** A tab another plugin adds to a block's sheet; `detail` is what that block gives its tabs. */
export type ExtraSheetTab = Omit<SheetTab, 'draw'> & { draw(panel: HTMLElement, detail: unknown): void | (() => void) };

/** `ctx.sheetTabs`: tabs added to a block's sheet (by the block's name), after its own. */
export class SheetTabs extends Service {
	readonly byBlock = new Map<string, ExtraSheetTab[]>();

	constructor(ctx: Context) {
		super(ctx, 'sheetTabs');
	}

	register(block: string, tab: ExtraSheetTab): () => Promise<void> {
		return this.ctx.effect(() => {
			const tabs = this.byBlock.get(block) ?? [];
			this.byBlock.set(block, [...tabs, tab]);
			return () => this.byBlock.set(block, (this.byBlock.get(block) ?? []).filter((entry) => entry !== tab));
		}, `sheetTabs.register(${block}, ${tab.key})`);
	}

	/** The tabs added to this block's sheet, each drawn with `detail`. */
	for(block: string, detail: unknown): SheetTab[] {
		return (this.byBlock.get(block) ?? []).map((tab) => ({ ...tab, draw: (panel: HTMLElement) => tab.draw(panel, detail) }) as SheetTab);
	}
}

export interface RetainNoteEvents {
	/**
	 * The editor is about to draw an article (opened, or again for a review): what its blocks draw
	 * with (the article's files, `ctx.retainnote.views`) is this article's from now on.
	 */
	'retainnote/article-showing'(slug: string): void;
	/** An article was opened (another one, or the same one again from disk). */
	'retainnote/article-opened'(slug: string): void;
	/**
	 * The open article's file is other now (typed in, opened, changed on disk), a
	 * moment after the last change: the same as `ctx.retainnote.source()` gives.
	 */
	'retainnote/source-changed'(slug: string, source: string): void;
	/** Files of the open article changed on disk (its paths in the article's folder). */
	'retainnote/files-changed'(slug: string, paths: string[]): void;
	/** Files changed on disk in any article, the open one or not: each article's, its paths in its folder. */
	'retainnote/disk-changed'(changes: Array<{ slug: string; paths: string[] }>): void;
	/** The RetainNote has opened and settled: a time to get ready what will be wanted. */
	'retainnote/ready'(): void;
	/** Plugins were loaded again after an edit (their names), with what went wrong. */
	'retainnote/plugins-reloaded'(changed: string[], problems: string[]): void;
	/** Plugins were taken out or put in, for whatever reason (an edit, a switch): what others registered may be other now. */
	'retainnote/plugins-changed'(changed: string[]): void;
	/** What the editor is made with is other now (a block's plugin, or a slash-menu command, came or went): it must be drawn again. */
	'retainnote/editor-changed'(): void;
}

declare module '@deepseek-ai/cordis' {
	interface Context {
		retainnote: RetainNoteHost;
		molecules: Molecules;
		sheetTabs: SheetTabs;
	}
	interface Events extends RetainNoteEvents {}
}

/** The RetainNote's blocks, read as the RetainNote reads them. */
export function retainnoteBlocks(ctx: Context): RetainNoteBlock[] {
	return ctx.blocks.list() as RetainNoteBlock[];
}

/** Gives `ctx` the RetainNote's services (`ctx.retainnote` is `host`), for its plugins. */
export async function provideRetainNote(ctx: Context, host: RetainNoteHost): Promise<void> {
	ctx.provide('retainnote', host);
	await ctx.plugin(Blocks);
	await ctx.plugin(Molecules);
	await ctx.plugin(SheetTabs);
	await ctx.plugin(Theme);
	await ctx.plugin(Styles);
	await ctx.plugin(Panels);
	await ctx.plugin(Commands);
	await ctx.plugin(Recognizers);
	await ctx.plugin(Ui);
}

/** The plugins among these modules (by path, as import.meta.glob gives them), by their folder's name. */
export function retainnotePluginList(modules: Record<string, unknown>): Array<{ id: string; module: unknown }> {
	return Object.entries(modules).map(([path, module]) => ({ id: /\/plugins\/([^/]+)\//u.exec(path)?.[1] ?? path, module }));
}
