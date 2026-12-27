/** Whether `source` has a page block of `slug`: a paragraph (in a list or a quote too) that is only its link. */
export declare function hasPageBlock(source: string, slug: string): boolean;
/** The page a paragraph is the block of (only its link in it); null for any other node. */
export declare function pageBlockOf(node: { type: string; children?: any[] }, definitions: ReadonlyMap<string, string>): string | null;
