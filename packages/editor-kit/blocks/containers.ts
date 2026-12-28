import type { Node as ProseNode } from '@milkdown/prose/model';
import type { Transaction } from '@milkdown/prose/state';

/**
 * The blocks that hold other blocks, beyond Markdown's own (a quote, a list): a callout, a toggle, columns and each
 * column. Each registers itself here when its module is loaded (callout-block.ts, toggle-block.ts, columns-block.ts),
 * as a plugin's block may too; the selecting by dragging (block-range-drag.ts), the keys at the edges of blocks
 * (block-edges.ts) and the block menu's 转换成 (block-actions.ts) ask this rather than know their names.
 */
export type ContainerBlock = {
	/** The node's name in the schema. */
	name: string;
	/**
	 * How it holds its blocks. `stack`: one after another (a callout, a toggle, a column), which a drag inside it
	 * selects on their own. `side-by-side`: blocks that hold blocks, across the page (columns): what is under the
	 * pointer in it is the one across from it; itself it is a layout, not text being written (⌫ after it selects
	 * nothing of it, the caret goes into it rather than it being selected whole).
	 */
	holds: 'stack' | 'side-by-side';
	/** As a quote: ⌫ at the start of its first line takes that line out in front of it, not into the line above. */
	liftsAtStart?: boolean;
	/** As a quote: ↩ on an empty line in its middle is a new line there, not the block split in two. */
	keepsEmptyLines?: boolean;
	/** The node its title is, the first of what it holds (a toggle's): a line of words, not one of its blocks. */
	title?: string;
	/** Its title takes the caret from the lines beside it, by keys of its own (a toggle's): they are left to it. */
	titleTakesCaret?: boolean;
	/**
	 * In the block menu's 转换成, under `label`: blocks turned into it are wrapped in a new one (with `attrs`) as they
	 * are; turned from it into another kind, what it held. In the order the containers are registered, after
	 * Markdown's own kinds.
	 */
	wraps?: { label: string; attrs: Record<string, unknown> };
	/**
	 * In the block menu's 转换成 too, under `label`: the blocks turned into it are parted among what it holds (columns:
	 * each in one of its own), not all put in one. `around` makes it, and says where in it the caret goes.
	 */
	spreads?: { label: string; around(blocks: readonly ProseNode[]): { node: ProseNode; caret: number } | null };
	/** Takes blocks (`from`–`to`, side by side in it) away, when it goes with the last of them (a column); without it they are only deleted. */
	takeOut?(tr: Transaction, from: number, to: number): Transaction;
};

const containers = new Map<string, ContainerBlock>();

/** Registers a block that holds blocks (again under the same name: the later one, in the first one's place). */
export function registerContainer(block: ContainerBlock): void {
	containers.set(block.name, block);
}

/** The container registered under `name`, if any. */
export function containerBlock(name: string): ContainerBlock | undefined {
	return containers.get(name);
}

/** The containers registered, in the order they were. */
export function containerBlocks(): ContainerBlock[] {
	return [...containers.values()];
}

/** Whether the node is a container's title (`title`): it goes where its container goes, and turns into nothing by itself. */
export function isContainerTitle(node: { type: { name: string } } | null | undefined): boolean {
	return node != null && containerBlocks().some((block) => block.title === node.type.name);
}
