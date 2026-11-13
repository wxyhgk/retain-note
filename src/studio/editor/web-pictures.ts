import type { EditorView } from '@milkdown/prose/view';
import { linkPath } from '../files/article-files';

/** A picture's address on the web (not one of the article's files, not drawn from data). */
const WEB = /^https?:\/\//iu;

/** Whether this node is a picture (a figure, an inline picture, Crepe's block) linked on the web. */
function webSource(node: { type: { name: string }; attrs: Record<string, unknown> }): string | null {
	const src = node.attrs.src;
	return /image/u.test(node.type.name) && typeof src === 'string' && WEB.test(src) ? src : null;
}

/** The addresses of the pictures in the article that are on the web, each once. */
export function webPictures(view: EditorView): string[] {
	const found = new Set<string>();
	view.state.doc.descendants((node) => {
		const src = webSource(node);
		if (src) found.add(src);
	});
	return [...found];
}

/**
 * 把网络图片存到本页 (SiYuan's 网络图片转换为本地图片): each picture linked on the web saved into the article's img/
 * (`save`, the address's file there), then pointed at there, in one step ⌘Z takes back. A picture that could not be
 * downloaded keeps its address. `progress` is told after each one.
 */
export async function saveWebPictures(
	view: EditorView,
	save: (address: string) => Promise<string>,
	progress: (done: number, all: number) => void = () => {},
): Promise<{ saved: number; failed: string[] }> {
	const addresses = webPictures(view);
	const placed = new Map<string, string>();
	const failed: string[] = [];
	let done = 0;
	// Three at a time: quicker than one by one, and no site asked for a page's worth at once.
	const queue = [...addresses];
	const worker = async () => {
		for (let address = queue.shift(); address !== undefined; address = queue.shift()) {
			try {
				placed.set(address, linkPath(await save(address)));
			} catch {
				failed.push(address);
			}
			progress(++done, addresses.length);
		}
	};
	await Promise.all([worker(), worker(), worker()]);
	if (view.isDestroyed || !placed.size) return { saved: 0, failed };
	// Where the pictures are now (the author may have written on meanwhile), found again.
	const tr = view.state.tr;
	let saved = 0;
	view.state.doc.descendants((node, pos) => {
		const src = webSource(node);
		const local = src && placed.get(src);
		if (!local) return;
		tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: local });
		saved++;
	});
	if (tr.docChanged) view.dispatch(tr);
	return { saved, failed };
}
