import { LanguageDescription, LanguageSupport, StreamLanguage } from '@codemirror/language';

import { t } from '@blog/i18n/index.mjs';
import type { Context } from '@blog/kernel/index.mjs';
import type { RetainNoteBlock } from '@blog/kernel/retainnote.ts';

import { diagramEditor, diagramPreview, insertDiagram, observeDiagrams } from './diagram-blocks.ts';
import { MERMAID_LANGUAGE, diagramTitle } from './mermaid.mjs';
import mermaidCss from './mermaid.css?raw';

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" class="lucide lucide-network" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M8 2L16 2L16 8.5L8 8.5zM1.5 15.5L9.5 15.5L9.5 22L1.5 22zM14.5 15.5L22.5 15.5L22.5 22L14.5 22z" fill="currentColor" stroke="none" fill-rule="evenodd"/><path fill="none" stroke-linecap="butt" stroke-linejoin="miter" d="M12 8v4M5.5 16v-4h13v4"/></svg>';

/** The code's colours: its comments, quoted words, numbers, arrows, and the word a line starts with when it is Mermaid's. */
const WORDS = /^(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|gantt|pie|mindmap|timeline|gitGraph|journey|quadrantChart|subgraph|end|direction|participant|actor|note|loop|alt|else|opt|par|and|activate|deactivate|class|classDef|style|linkStyle|click|state|section|title|dateFormat|axisFormat|commit|branch|checkout|merge)\b/u;
const language = LanguageDescription.of({
	name: MERMAID_LANGUAGE,
	support: new LanguageSupport(StreamLanguage.define({
		token(stream) {
			const starts = stream.sol() || !stream.string.slice(0, stream.pos).trim();
			if (stream.eatSpace()) return null;
			if (stream.match('%%')) {
				stream.skipToEnd();
				return 'comment';
			}
			if (starts && stream.match(WORDS)) return 'keyword';
			if (stream.match(/^"[^"]*"?/u)) return 'string';
			if (stream.match(/^[<ox*]?(?:--+|==+|-\.+-?)(?:>>?|[ox)](?=\s|$))?|^->>?/u)) return 'operator';
			if (!stream.match(/^[\p{L}\p{N}_]+/u)) stream.next();
			return null;
		},
	})),
});

/**
 * The RetainNote: ```mermaid blocks are code blocks shown as their diagram, their code, or both (diagram-blocks.ts);
 * in the slash menu as Mermaid 图. The AI's answers draw theirs themselves (src/retainnote/ai/drawings/).
 */
export const name = 'block-mermaid';
export const description = t('Mermaid 图（```mermaid）：用文字写流程图、时序图、甘特图这类图，边写边画。');
export const inject = ['retainnote', 'blocks', 'styles'];

export function apply(ctx: Context): void {
	ctx.styles.add(mermaidCss);
	ctx.blocks.register({
		name,
		fence: MERMAID_LANGUAGE,
		codeBlock: { languages: [language], preview: diagramPreview, answers: false },
		milkdown: diagramEditor(),
		observe: (root) => observeDiagrams(root, (at) => ctx.retainnote.shownAt?.(at) ?? ctx.retainnote.shown() ?? ''),
		clipboard: {
			html: (node, drawn) => diagramImage(drawn, diagramTitle(node.textContent) || t('Mermaid 图')),
			text: (node) => diagramTitle(node.textContent) || t('Mermaid 图'),
		},
		menu: {
			key: 'mermaid',
			label: t('Mermaid 图'),
			description: t('用文字写流程图、时序图'),
			hint: '```mermaid',
			icon: ICON,
			keywords: ['mermaid', 'diagram', 'flowchart', 'sequence', 'gantt', 'mindmap', '流程图', '时序图', '甘特图', '思维导图', '图表', 'liuchengtu', 'lct', 'shixutu'], // i18n-ignore: matched against what is typed
			insert: insertDiagram,
		},
	} satisfies RetainNoteBlock);
}

/** The diagram for another program: its picture, as drawn; null when it is not (its code goes then). */
function diagramImage(drawn: HTMLElement | null, caption: string): HTMLElement | null {
	const picture = drawn?.querySelector<HTMLImageElement>('.note-mermaid-picture');
	if (!picture?.src) return null;
	const figure = document.createElement('figure');
	const image = document.createElement('img');
	image.src = picture.src;
	image.alt = caption;
	image.width = picture.width;
	const words = document.createElement('figcaption');
	words.textContent = caption;
	figure.append(image, words);
	return figure;
}
