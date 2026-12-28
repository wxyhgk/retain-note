export type CalloutKind = 'note' | 'tip' | 'important' | 'warning' | 'caution' | 'abstract' | 'info' | 'todo' | 'success' | 'question' | 'failure' | 'danger' | 'bug' | 'example' | 'quote';
export type CalloutFold = '' | '+' | '-';
export type CalloutColor = 'gray' | 'brown' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'pink' | 'red';
type MdNode = { type: string; value?: string; children?: MdNode[]; position?: { start: { line: number; offset?: number }; end: { line: number; offset?: number } } };
export declare const CALLOUT_KINDS: Readonly<Record<CalloutKind, { icon: string; label: string; color: CalloutColor }>>;
export declare const CALLOUT_ALIASES: Readonly<Record<string, CalloutKind>>;
export declare const CALLOUT_ORDER: readonly CalloutKind[];
export declare function calloutType(word: unknown): CalloutKind | null;
export declare function calloutMarker(text: string): { kind: string; written: string; fold: CalloutFold; title: string; rest: string } | null;
export declare function calloutMarkerLine(callout: { kind?: string; written?: string; fold?: string; title?: string }): string;
/** A callout's own look, where it is not its kind's: an emoji or `none`, one of the nine colours. */
export type CalloutLook = { icon?: string; color?: string };
export declare function isCalloutIcon(value: unknown): value is string;
export declare function calloutLookComment(look: CalloutLook): string;
export declare function readCalloutLook(html: unknown): CalloutLook | null;
export declare function takeCallout(
	blockquote: { children: MdNode[] },
	source?: string,
): { kind: string; written: string; fold: CalloutFold; title: string; titleNodes: MdNode[]; gap: boolean; icon?: string; color?: string } | null;
export declare function takeCalloutMarker(blockquote: { children: Array<{ type: string; children?: Array<{ type: string; value?: string }> }> }): CalloutKind | null;
export declare function groupCallouts(tree: MdNode, source?: string): void;
export declare function writeCallout(node: unknown, parent: unknown, state: unknown, info: unknown): string;
