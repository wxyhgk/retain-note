export type HeadingAnchor = { level: number; text: string; id: string; top: boolean };
export type GlanceWord = string | { math: string };
export declare const GLANCE_LENGTH: number;
export declare function headingAnchors(source: string): HeadingAnchor[];
export declare function articleGlance(source: string, id?: string, length?: number): { heading: HeadingAnchor | null; words: GlanceWord[] };
