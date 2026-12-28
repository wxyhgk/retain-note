import type { Plugin } from 'unified';

/** The comment that makes the first column of the table after it titles. */
export declare const TABLE_HEAD_COLUMN: string;
/** A table whose first column is titles (`<!-- tablehead: column -->` before it) read as a `table` with `headColumn: true`; `take`: the comment taken out, and written again. */
declare const remarkTableHeadColumn: Plugin<[{ take?: boolean }?]>;
export default remarkTableHeadColumn;
