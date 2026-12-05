/**
 * Blocks of the open page dragged onto a page in the tree (pages/tree/PageTree.tsx): moved to the end of that page
 * (移到…, wiring/move-blocks.ts). Not a page of the tree dragged: that is moved itself, as before.
 *
 * From Ramet: packages/web/src/editor/page-drop.ts (`blockDragTarget`: the tree asks whether blocks are being dragged,
 * and whether that page can take them).
 */
export type BlockDrop = {
	/** Whether blocks of the open page are being dragged. */
	dragging(): boolean;
	/** Whether they can go to the page `slug` (not the page they are in, nor one of theirs or under it). */
	accepts(slug: string): boolean;
	/** They are moved to the page `slug`. */
	drop(slug: string): void;
};

let given: BlockDrop | null = null;

export function setBlockDrop(next: BlockDrop | null): void {
	given = next;
}

/** Blocks being dragged that the page `slug` can take: what moves them there; null otherwise. */
export function blockDropOn(slug: string): (() => void) | null {
	const drop = given;
	return drop?.dragging() && drop.accepts(slug) ? () => drop.drop(slug) : null;
}
