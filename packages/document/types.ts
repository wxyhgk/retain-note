export type SourceRange = {
	/** Inclusive UTF-16 offset in the complete Markdown source. */
	readonly start: number;
	/** Exclusive UTF-16 offset in the complete Markdown source. */
	readonly end: number;
};

export type FrontmatterSlice = SourceRange & {
	readonly raw: string;
	readonly openingRaw: string;
	readonly yamlRaw: string;
	readonly closingRaw: string;
};

export type MarkdownBlockSlice = SourceRange & {
	/** The mdast top-level node type. Unknown node types are intentionally retained. */
	readonly kind: string;
	readonly raw: string;
};

export type RetainNoteDocument = {
	/** A byte-order mark, when present. No other content is treated as a preamble. */
	readonly preambleRaw: string;
	readonly frontmatter: FrontmatterSlice | null;
	readonly body: SourceRange & {
		readonly raw: string;
		readonly blocks: readonly MarkdownBlockSlice[];
	};
};

/** An article's properties, as the page header shows and edits them (its frontmatter). */
export type ArticleProperties = {
	title: string;
	description: string;
	pubDate: string;
	tags: string[];
	draft: boolean;
	/** The page's icon, an emoji (`icon:`); empty for none. Left out: not changed. */
	icon?: string;
	/** The cover picture as written (`heroImage: ./img/cover.jpg`); empty for none. Left out: not changed. */
	cover?: string;
	/**
	 * Which part of the cover shows, from its top (0) to its bottom (100), as it was dragged (调整位置):
	 * `heroImagePosition: 30`; 50, the middle, is not written. Left out: not changed.
	 */
	coverY?: number;
	/** Where the blog lists it. Left out: not changed. */
	kind?: 'post' | 'wiki';
	/** The page uses the full width. Left out: not changed. */
	wide?: boolean;
	/** Its headings numbered as shown (1, 1.1…; 标题编号). Left out: not changed. */
	numbered?: boolean;
	/** The folder name of the page it is under; empty for none. Left out: not changed. */
	parent?: string;
	/** Its values as a row of the database it is under (`props:`); none: {}. Left out: not changed. */
	props?: Record<string, unknown>;
	/** A database (`type: database`): the pages under it are its rows. Read only: written by the database's own. */
	type?: 'database';
};
