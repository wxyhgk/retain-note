import type { Plugin } from 'unified';

/** The comment that makes the heading on the next line a toggle heading. */
export declare const TOGGLE_HEADING: string;
/** A toggle heading (`<!-- toggle -->` on the line before a heading) read as a `heading` with `toggle: true`, and written so. */
declare const remarkToggleHeadings: Plugin<[{ span?: boolean }?]>;
export default remarkToggleHeadings;
