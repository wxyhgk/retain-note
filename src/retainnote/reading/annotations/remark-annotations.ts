import { DEFAULT_TONE, fallbackStyle, LOOK_NAMES, TONE_NAMES } from './looks.ts';

/**
 * 手绘标注 in the Markdown: a span with the mark's name and tone, and inline CSS for whatever does not draw it (GitHub,
 * the blog, another editor), as ArcMD writes it (internal/editor/mdstyle.go `spanTagAndAttrs`; MIT, Copyright (c) 2026
 * ArcMD contributors):
 *
 *     <span style="text-decoration:underline wavy #8F959E" data-mark="wavy" data-mark-color="gray">重点</span>
 *
 * Read, the span and its closing tag among the words of one paragraph become one `annotationMark` node round what is
 * between them (as remark-inline-marks.mjs reads `<mark>`); written, the node is the span again, its CSS written anew
 * from its mark. A span without a known `data-mark`, or left open, stays HTML as it was.
 */

export type AnnotationNode = { type: 'annotationMark'; look: string; tone: string; children: unknown[]; data?: unknown };

const OPEN = /^<span\b([^>]*)>$/iu;
const CLOSE = /^<\/span\s*>$/iu;
const attribute = (attributes: string, name: string): string | null => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'iu').exec(attributes)?.slice(1).find((value) => value !== undefined) ?? null;

/** The mark an opening span stands for, or null. */
export function readOpening(html: string): { look: string; tone: string } | null {
	const open = OPEN.exec(html.trim());
	if (!open) return null;
	const look = attribute(open[1]!, 'data-mark');
	if (!look || !LOOK_NAMES.includes(look)) return null;
	const tone = attribute(open[1]!, 'data-mark-color');
	return { look, tone: tone && TONE_NAMES.includes(tone) ? tone : DEFAULT_TONE };
}

/** The opening span written for a mark. */
export const writeOpening = (look: string, tone: string): string => `<span style="${fallbackStyle(look, tone)}" data-mark="${look}" data-mark-color="${tone}">`;

type Child = { type: string; value?: string; children?: Child[] } & Record<string, unknown>;

function marked(children: Child[]): Child[] {
	const out: Child[] = [];
	for (let index = 0; index < children.length; index++) {
		const child = children[index]!;
		const mark = child.type === 'html' ? readOpening(child.value ?? '') : null;
		if (!mark) {
			out.push(child);
			continue;
		}
		let depth = 0;
		let end = -1;
		for (let next = index + 1; next < children.length; next++) {
			const node = children[next]!;
			if (node.type !== 'html') continue;
			const value = (node.value ?? '').trim();
			if (OPEN.test(value)) depth++;
			else if (CLOSE.test(value)) {
				if (depth === 0) {
					end = next;
					break;
				}
				depth--;
			}
		}
		if (end < 0) {
			out.push(child);
			continue;
		}
		const inside = marked(children.slice(index + 1, end));
		out.push({ type: 'annotationMark', ...mark, data: { hName: 'span', hProperties: { style: fallbackStyle(mark.look, mark.tone), dataMark: mark.look, dataMarkColor: mark.tone } }, children: inside });
		index = end;
	}
	return out;
}

function readMarks(node: Child): void {
	if (!Array.isArray(node.children)) return;
	if (node.children.some((child) => child.type === 'html')) node.children = marked(node.children);
	for (const child of node.children) readMarks(child);
}

type State = {
	createTracker(info: unknown): { move(text: string): string; current(): Record<string, unknown> };
	enter(name: string): () => void;
	containerPhrasing(node: unknown, info: Record<string, unknown>): string;
};

function writeMark(node: AnnotationNode, _parent: unknown, state: State, info: unknown): string {
	const tracker = state.createTracker(info);
	const exit = state.enter('phrasing');
	let value = tracker.move(writeOpening(node.look, node.tone));
	value += tracker.move(state.containerPhrasing(node, { ...tracker.current(), before: value, after: '<' }));
	value += tracker.move('</span>');
	exit();
	return value;
}

export default function remarkAnnotations(this: { data(): Record<string, unknown[] | undefined> }) {
	const data = this.data();
	// A transform of the reading, not a plugin after it: the editor's own clean-ups run first otherwise and take HTML apart.
	(data.fromMarkdownExtensions ??= []).push({ transforms: [readMarks] });
	(data.toMarkdownExtensions ??= []).push({ handlers: { annotationMark: writeMark } });
}
