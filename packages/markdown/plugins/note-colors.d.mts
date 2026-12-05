/** The colours words may be written in, or on (note-colors.mjs). */
export declare const COLOR_NAMES: string[];
export declare function isColorName(value: unknown): value is string;
export declare const TEXT_HEX: Record<string, string>;
export declare const BG_HEX: Record<string, string>;
export declare function colorIn(attributes: string): string;
export declare function colorStyle(tag: string, color: string): string;
export declare function openingTag(tag: string, color?: string): string;
