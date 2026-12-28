import { Service, type Context } from '@deepseek-ai/cordis';

/** One of a block's parameters: on its fence's line (`height=360`), or on a line of its text (`caption: …`). */
export type BlockOption = { name: string; in: 'fence' | 'line'; values: string; ok: (value: string) => boolean };

/** How a block is written, told to an AI that asks (the RetainNote's block_guide): checked against the block's own reader. */
export type BlockGuide = {
	/** Its name, as the author says it. */
	name: string;
	/** Other words it is asked for by; its fences are known. */
	words?: string[];
	/** When to use it: one line, in the list of all. */
	when: string;
	format: string;
	options: BlockOption[];
	/** What its content may use (a widget's `note`). */
	inside?: string[];
	/** Shortest whole ones, to be copied as they are. */
	examples: { says: string; markdown: string }[];
	mistakes: string[];
	/** This or another block. */
	choose: string[];
};

/** A block of an article written as a fence; each environment reads its own fields. */
export type Block = {
	name: string;
	fence: string | string[];
	/** The build: what its fence becomes in the page (mdast), or nothing to leave it. */
	remark?: (node: { type: 'code'; lang?: string | null; meta?: string | null; value: string; position?: unknown }, file: { path?: string; message(reason: string, options?: unknown): unknown }) => unknown;
	/**
	 * The build, once the page is HTML and made safe (no scripts, no handlers, no `srcdoc`):
	 * the whole page (hast), for what only the block may add after that (a frame's page).
	 */
	rehype?: (tree: { type: 'root'; children: unknown[] }, file: { path?: string; message(reason: string, options?: unknown): unknown }) => void;
	/** The build: how it is written, for the AI (block_guide). */
	guide?: BlockGuide;
	/**
	 * The build: how it shows, in words, for an AI that cannot look (preview_page): what it is drawn as, then what else
	 * there is to say. Without a browser: what only the page can tell is said to be so. `article.file` is a file of the
	 * article (null when it is not there). Without it, preview_page says the block's name and what the check found.
	 */
	preview?: (node: { type: 'code'; lang: string; meta?: string | null; value: string }, article: { file(path: string): Promise<{ size: number; text(): Promise<string> } | null> }) => string[] | Promise<string[]>;
	[key: string]: unknown;
};

export declare class Blocks extends Service {
	constructor(ctx: Context);
	readonly byFence: Map<string, Block>;
	register<B extends Block>(block: B): () => Promise<void>;
	get(fence: string | null | undefined): Block | null;
	list(): Block[];
	fences(): string[];
}

declare module '@deepseek-ai/cordis' {
	interface Context {
		blocks: Blocks;
	}
}
