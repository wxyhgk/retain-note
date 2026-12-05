/**
 * `<mark>`, `<u>`, `<sup>`, `<sub>`, `<kbd>` read as one `inlineMark` node each, and written back so.
 * Typed loosely on purpose: Astro and Milkdown each bring their own copy of unified's types.
 */
declare function remarkInlineMarks(this: any): void;
export default remarkInlineMarks;
export declare const INLINE_MARK_TAGS: string[];
/** The mark an opening tag stands for (`<sub>`, `<mark data-color="blue">`, `<span data-color="red">`), or null. */
export declare function readOpening(html: string): { tag: string; color: string } | null;
