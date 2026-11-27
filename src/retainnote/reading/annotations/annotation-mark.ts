import type { MarkType, Node as ProseNode } from '@milkdown/prose/model';
import type { EditorState, Transaction } from '@milkdown/prose/state';
import { $markSchema, $remark } from '@milkdown/utils';
import { DEFAULT_TONE, LOOK_NAMES, TONE_NAMES } from './looks.ts';
import remarkAnnotations from './remark-annotations.ts';

/**
 * 手绘标注 as a mark of the editor: its look and tone, read from and written as the span remark-annotations.ts reads
 * and writes, pasted in as the same span. Drawn by annotation-layer.ts.
 */

export const ANNOTATION = 'annotation';

export const annotationSchema = $markSchema(ANNOTATION, () => ({
	attrs: { look: { default: 'underline' }, tone: { default: DEFAULT_TONE } },
	// What is typed right after it is not in it.
	inclusive: false,
	parseDOM: [
		{
			tag: 'span[data-mark]',
			getAttrs: (dom: HTMLElement | string) => {
				if (typeof dom === 'string') return false;
				const look = dom.getAttribute('data-mark') ?? '';
				if (!LOOK_NAMES.includes(look)) return false;
				const tone = dom.getAttribute('data-mark-color') ?? '';
				return { look, tone: TONE_NAMES.includes(tone) ? tone : DEFAULT_TONE };
			},
		},
	],
	toDOM: (mark) => ['span', { class: 'retainnote-annotation', 'data-mark': mark.attrs.look, 'data-mark-color': mark.attrs.tone }, 0],
	parseMarkdown: {
		match: (node) => node.type === 'annotationMark',
		runner: (state, node, markType) => {
			state.openMark(markType, { look: node.look, tone: node.tone });
			state.next(node.children as never);
			state.closeMark(markType);
		},
	},
	toMarkdown: {
		match: (mark) => mark.type.name === ANNOTATION,
		runner: (state, mark) => {
			state.withMark(mark, 'annotationMark', undefined, { look: mark.attrs.look, tone: mark.attrs.tone });
		},
	},
}));

export const annotationRemark = $remark('annotations', () => remarkAnnotations as unknown as ReturnType<Parameters<typeof $remark>[1]>);

export const annotationType = (state: EditorState): MarkType | undefined => state.schema.marks[ANNOTATION];

/** The mark on what is selected, if all of it has the one (its look and tone); null for none, or several. */
export function selectedAnnotation(state: EditorState): { look: string; tone: string } | null {
	const type = annotationType(state);
	if (!type) return null;
	const { from, to, empty, $from } = state.selection;
	if (empty) {
		const mark = type.isInSet($from.marks());
		return mark ? { look: mark.attrs.look, tone: mark.attrs.tone } : null;
	}
	let found: { look: string; tone: string } | null | undefined;
	state.doc.nodesBetween(from, to, (node) => {
		if (!node.isInline || found === null) return found !== null;
		const mark = type.isInSet(node.marks);
		if (!mark) found = null;
		else if (found === undefined) found = { look: mark.attrs.look, tone: mark.attrs.tone };
		else if (found.look !== mark.attrs.look || found.tone !== mark.attrs.tone) found = null;
		return false;
	});
	return found ?? null;
}

/** What is selected marked with `look` in `tone`; with `look` null, its marks taken off. */
export function annotate(state: EditorState, look: string | null, tone: string): Transaction | null {
	const type = annotationType(state);
	const { from, to, empty } = state.selection;
	if (!type || empty) return null;
	const tr = state.tr.removeMark(from, to, type);
	if (look) tr.addMark(from, to, type.create({ look, tone }));
	return tr.docChanged ? tr.setMeta(ANNOTATION, look ? { from, to } : null) : null;
}

/** Whether a change brought a mark in (marked, pasted): there is something for the layer to draw. */
export function bringsAnnotations(tr: Transaction, type: MarkType): boolean {
	// By their JSON and fields, not instanceof: the editor's own copy of prosemirror-transform may not be this module's.
	return tr.steps.some((step) => {
		const json = step.toJSON() as { stepType?: string; mark?: { type?: string } };
		if (json.stepType === 'addMark') return json.mark?.type === type.name;
		const slice = (step as unknown as { slice?: { content: ProseNode['content'] } }).slice;
		if (!slice) return false;
		let found = false;
		slice.content.descendants((node) => {
			if (found) return false;
			if (node.marks.some((mark) => mark.type.name === type.name)) found = true;
			return !found;
		});
		return found;
	});
}

/** Whether the article has a mark at all. */
export function hasAnnotations(doc: ProseNode, type: MarkType): boolean {
	let found = false;
	doc.descendants((node) => {
		if (found) return false;
		if (node.isInline && type.isInSet(node.marks)) found = true;
		return !found;
	});
	return found;
}
