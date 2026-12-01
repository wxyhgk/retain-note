import { Fragment, Slice, type Node as ProseMirrorNode } from '@milkdown/prose/model';

/**
 * What a plugin's block is on the clipboard (`RetainNoteBlock.clipboard`, packages/kernel/retainnote.ts): for other
 * programs, in a line, its files, and itself made its own when pasted. Each part may be left out: the block is then
 * its fence's source as code (HTML), its source's first line as code (in a line), its `@file` lines' files, and the
 * same block pasted.
 */
export type BlockClipboard = {
	/**
	 * The block for other programs (Word, a page, a mail): HTML, a picture of it with its source beside it. `drawn` is the
	 * block as the editor shows it (its picture, a chart's SVG, to be taken from), null when it is not drawn. Null: its
	 * source as code.
	 */
	html?(node: ProseMirrorNode, drawn: HTMLElement | null): HTMLElement | string | null;
	/** The block in one line (pasted into a table's cell): its words. Null: its source's first line, as code. */
	text?(node: ProseMirrorNode): string | null;
	/** The page's files it shows besides its `@file` lines (`./assets/ts.log`), to go with it to another page. */
	files?(node: ProseMirrorNode): string[];
	/**
	 * Pasted into the page `doc`: the block made its own, or null to keep it as it came (a calculation another id, not
	 * sharing the runs of the one copied).
	 */
	adopt?(node: ProseMirrorNode, doc: ProseMirrorNode): ProseMirrorNode | null;
};

/** A block's clipboard, for the fences it is (```smiles, ```energy). */
export type BlockClipboardEntry = { fences: readonly string[]; clipboard: BlockClipboard };

let entries: BlockClipboardEntry[] = [];

/** The plugins' blocks' clipboards (set as the editors are made, from the blocks registered). */
export function setBlockClipboards(next: BlockClipboardEntry[]): void {
	entries = next.map((entry) => ({ ...entry, fences: entry.fences.map((fence) => fence.toLowerCase()) }));
}

/** The clipboard of the plugin's block `node` is (by its fence's language), if it is one and has one. */
export function blockClipboardOf(node: ProseMirrorNode): BlockClipboard | null {
	const language = typeof node.attrs.language === 'string' ? node.attrs.language.trim().toLowerCase() : '';
	if (!language || !node.type.spec.code) return null;
	return entries.find((entry) => entry.fences.includes(language))?.clipboard ?? null;
}

/** The first line of a block's source that says something (a SMILES); for `@file ./assets/w.xyz`, the file's name. */
export function sourceLine(node: ProseMirrorNode): string {
	const line = node.textContent.split('\n').map((part) => part.trim()).find(Boolean) ?? '';
	const file = /^@file\s+(\S.*)$/u.exec(line);
	return file ? (file[1]!.split('/').pop() ?? file[1]!) : line;
}

/**
 * What a block drawn as a picture is to another program: that picture (its SVG, or its canvas as PNG), captioned;
 * null when it is not drawn (yet), or not so. `selector` finds the picture in what is drawn.
 */
export function pictureOf(drawn: HTMLElement | null, caption: string, selector = 'svg, canvas'): HTMLElement | null {
	const picture = drawn?.querySelector<SVGSVGElement | HTMLCanvasElement>(selector);
	if (!picture) return null;
	let src = '';
	if (picture instanceof HTMLCanvasElement) {
		try {
			src = picture.toDataURL('image/png');
		} catch {
			src = '';
		}
	} else {
		const xml = new XMLSerializer().serializeToString(picture);
		const bytes = new TextEncoder().encode(xml);
		let binary = '';
		for (const byte of bytes) binary += String.fromCharCode(byte);
		src = `data:image/svg+xml;base64,${btoa(binary)}`;
	}
	if (!src || src === 'data:,') return null;
	const figure = document.createElement('figure');
	const image = document.createElement('img');
	image.src = src;
	image.alt = caption;
	const { width, height } = picture.getBoundingClientRect();
	if (width && height) {
		image.width = Math.round(width);
		image.height = Math.round(height);
	}
	const words = document.createElement('figcaption');
	words.textContent = caption;
	figure.append(image, words);
	return figure;
}

/** The plugins' blocks pasted into `doc` made their own (`RetainNoteBlock.clipboard.adopt`: a calculation another id). */
export function adopted(slice: Slice, doc: ProseMirrorNode): Slice {
	let changed = false;
	const own = (fragment: Fragment): Fragment => {
		const nodes: ProseMirrorNode[] = [];
		fragment.forEach((node) => {
			const made = blockClipboardOf(node)?.adopt?.(node, doc);
			if (made) {
				changed = true;
				nodes.push(made);
			} else nodes.push(node.childCount ? node.copy(own(node.content)) : node);
		});
		return Fragment.from(nodes);
	};
	const content = own(slice.content);
	return changed ? new Slice(content, slice.openStart, slice.openEnd) : slice;
}
