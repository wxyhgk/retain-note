/**
 * Rows of a database (editor/database/) dragged out of it: into another database shown, onto a page of the tree
 * (pages/tree/PageTree.tsx) or among the lines of the page open (editor/file-drop.ts). What is dragged is told here, as
 * a drag's data can be read only once it is let go. Their pages are moved by who sets `setRowMove` (wiring/databases.ts).
 */
export const ROW_DRAG = 'text/x-retainnote-row';

type RowMove = {
	/** Whether these rows can go under the page `parent` (not where they are, nor under themselves). */
	accepts(rows: string[], parent: string): boolean;
	/** Their pages put under it. */
	move(rows: string[], parent: string, place?: { drawn?: boolean }): Promise<void>;
	/** The page open, whose lines they may go among; null: none, or a database (it has no lines). */
	page(): string | null;
};

let carried: string[] = [];
let given: RowMove | null = null;

export function setRowMove(next: RowMove | null): void {
	given = next;
}

/** A row dragged: those that go with it (itself among them). */
export function carryRows(transfer: DataTransfer, row: string, rows: string[] = [row]): void {
	carried = rows;
	transfer.setData(ROW_DRAG, row);
	transfer.effectAllowed = 'move';
}

/** The rows a drag carries; none when it is not of rows. */
export function carriedRows(transfer: DataTransfer | null): string[] {
	return transfer?.types.includes(ROW_DRAG) ? carried : [];
}

/** Rows dragged that the page `parent` can take: what moves them there; null otherwise. */
export function rowDropOn(transfer: DataTransfer | null, parent: string): (() => Promise<void>) | null {
	const rows = carriedRows(transfer);
	const drop = given;
	return rows.length && drop?.accepts(rows, parent) ? () => drop.move(rows, parent) : null;
}

/** Rows dragged that may go among the lines of the page open: which, and what moves them; null otherwise. */
export function rowDropHere(transfer: DataTransfer | null): { rows: string[]; move(): Promise<void> } | null {
	const drop = given;
	const page = drop?.page();
	const rows = carried;
	return drop && page && rowDropOn(transfer, page) ? { rows, move: () => drop.move(rows, page, { drawn: true }) } : null;
}
