import { flashBlocks } from '../pages/block-flash';
import type { RetainNote } from './retainnote';

/**
 * An AI's citation of an article's lines clicked (`[slug#L12-L18]`, @blog/document/note-citations.ts): the article opened, the
 * blocks showing those lines of its file brought into view and marked. Its file as last read or saved is what the AI
 * read (its line numbers); the editor's blocks are lined up with its blocks (RetainNoteEditor.blocksAtLines). Lines it
 * cannot place so (its properties, a block much changed): the first block whose words hold the line's.
 */
export async function goToLines(retainnote: RetainNote, slug: string, from: number, to: number, { beside = false }: { beside?: boolean } = {}): Promise<void> {
	// `beside`: opened beside the conversation (AI 问答, wiring/note-beside-chat.ts), not as the page.
	if (!beside) retainnote.showView('editor');
	if (retainnote.session.slug !== slug) await retainnote.session.open(slug);
	if (retainnote.session.slug !== slug) return;
	const source = retainnote.session.current.article?.source ?? retainnote.session.current.source;
	// After what opening it does to its scroll (the place it was read to): a frame later.
	await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
	let blocks = await retainnote.editor.blocksAtLines(source, from, to);
	if (!blocks.length) blocks = byWords(retainnote.editorScroll, source, from, to);
	await flashBlocks(retainnote.editorScroll, blocks);
}

/** The first block whose words hold those of one of the lines (its Markdown marks taken off). */
function byWords(scroller: HTMLElement, source: string, from: number, to: number): HTMLElement[] {
	const lines = source.split('\n').slice(from - 1, to);
	const wanted = lines
		.map((line) => line.replace(/^\s{0,3}(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|>\s*)/u, '').replace(/[*_`~]|\[([^\]]*)\]\([^)]*\)/gu, '$1').trim())
		.filter((line) => line.length >= 2 && !/^(?:---|```|~~~|\$\$)/u.test(line))
		.map((line) => line.slice(0, 24));
	if (!wanted.length) return [];
	const blocks = [...scroller.querySelectorAll<HTMLElement>('.ProseMirror > *')];
	for (const words of wanted) {
		const found = blocks.find((block) => block.textContent?.includes(words));
		if (found) return [found];
	}
	return [];
}
