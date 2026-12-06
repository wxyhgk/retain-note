// From Ramet: packages/web/src/editor/link-mention.ts (a web page mentioned in a sentence: its icon and title, one piece),
// packages/web/src/editor/link-meta.ts (what a page says of itself asked once, kept for the visit), link-paste.ts (提及
// among what an address pasted alone may become)
import type { Ctx, MilkdownPlugin } from '@milkdown/ctx';
import { SchemaReady, nodeViewCtx } from '@milkdown/kit/core';
import type { Node as ProseNode } from '@milkdown/prose/model';
import type { EditorView, NodeView, NodeViewConstructor } from '@milkdown/prose/view';
import { $nodeSchema, $remark } from '@milkdown/utils';

import { MENTION_TITLE } from '@blog/markdown/plugins/remark-link-mentions.mjs';
import { hostOf, webAddress } from './bookmark.mjs';

/**
 * A link mention: a web page named in a sentence, drawn as a small piece with the site's icon and the page's title (as
 * Notion's mention of a page on the web). Written as a plain Markdown link, which every other program reads as one; the
 * link's title says it is a mention:
 *
 *     见 [Example Domain](https://example.com/ "mention") 的说明。
 *
 * The page's title is the link's words, read when the mention is made (pasted, or 转换成 提及); the icon is asked of the
 * dev server each time it is drawn (server.mjs: read from the page and kept, never of this machine or its network), and
 * kept here for the visit. Without either (offline, a site that turns programs away), the site's name and a plain
 * mark.
 */

export const LINK_MENTION_TYPE = 'link_mention';
export { MENTION_TITLE };

export type LinkMeta = { url: string; title: string; site: string; icon: string };

/** What the mentions need from the plugin: what a page says of itself. */
export type MentionHost = { meta(url: string): Promise<LinkMeta> };

let host: MentionHost | null = null;
export function setMentionHost(next: MentionHost | null): void {
	host = next;
}

/** Asked once a visit for each address (a failure too: shown without, not asked again and again). */
const metas = new Map<string, Promise<LinkMeta | null>>();
function metaOf(url: string): Promise<LinkMeta | null> {
	let known = metas.get(url);
	if (!known) {
		known = host ? host.meta(url).catch(() => null) : Promise.resolve(null);
		if (host) metas.set(url, known);
	}
	return known;
}

/** Addresses just made mentions (an address pasted, a link turned into one): their page's title written in once read. */
const toTitle = new Set<string>();

/** The Markdown of a mention of `url`: the site's name till the page's title is read. */
export function mentionMarkdown(url: string): string {
	const address = webAddress(url) || url;
	toTitle.add(address);
	const words = (hostOf(address) || address).replace(/[[\]\\]/gu, '\\$&');
	const target = /[\s()<>]/u.test(address) ? `<${address}>` : address;
	return `[${words}](${target} "${MENTION_TITLE}")`;
}

type MdastNode = { type: string; url?: string; title?: string | null; value?: string; text?: string; children?: MdastNode[] };
type RemarkPlugin = ReturnType<Parameters<typeof $remark>[1]>;

const words = (node: MdastNode): string => node.value ?? (node.children ?? []).map(words).join('');

/** The links titled `mention` to a web page made mentions, in every block. */
function mentionsIn(node: MdastNode): void {
	if (!node.children) return;
	node.children = node.children.map((child) =>
		child.type === 'link' && child.title === MENTION_TITLE && webAddress(child.url ?? '') ? { type: 'linkMention', url: child.url, text: words(child) } : child,
	);
	for (const child of node.children) mentionsIn(child);
}

export const mentionRemark = $remark('link-mentions', () => function () {
	return (tree: MdastNode) => mentionsIn(tree);
} as unknown as RemarkPlugin);

export const mentionSchema = $nodeSchema(LINK_MENTION_TYPE, () => ({
	group: 'inline',
	inline: true,
	atom: true,
	selectable: true,
	attrs: { href: { default: '' }, text: { default: '' } },
	parseDOM: [
		{
			tag: 'a.link-mention[href]',
			// Before the link mark's rule for <a>.
			priority: 60,
			getAttrs: (dom) => ({ href: (dom as HTMLElement).getAttribute('href') ?? '', text: (dom as HTMLElement).querySelector('.link-mention-title')?.textContent ?? dom.textContent ?? '' }),
		},
	],
	toDOM: (node) => [
		'a',
		{ class: 'link-mention', href: node.attrs.href, title: node.attrs.href, target: '_blank', rel: 'noopener noreferrer' },
		['span', { class: 'link-mention-title' }, String(node.attrs.text) || hostOf(String(node.attrs.href))],
	],
	parseMarkdown: {
		match: (node) => node.type === 'linkMention',
		runner: (state, node, type) => {
			const mention = node as MdastNode;
			state.addNode(type, { href: mention.url ?? '', text: mention.text ?? '' });
		},
	},
	toMarkdown: {
		match: (node) => node.type.name === LINK_MENTION_TYPE,
		runner: (state, node) => {
			const href = String(node.attrs.href);
			state.openNode('link', undefined, { url: href, title: MENTION_TITLE });
			state.addNode('text', undefined, String(node.attrs.text) || hostOf(href) || href);
			state.closeNode();
		},
	},
}));

/** Lucide's globe: a site whose icon is not at hand. */
const GLOBE =
	'<svg class="link-mention-glyph" xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>';

/** The piece: a link (a click opens it, article-links.ts), the site's icon, the page's title. */
class MentionView implements NodeView {
	readonly dom: HTMLAnchorElement;
	private node: ProseNode;
	private readonly view: EditorView;
	private readonly getPos: () => number | undefined;
	private readonly icon: HTMLElement;
	private readonly title: HTMLElement;
	private shownFor = '';

	constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
		this.node = node;
		this.view = view;
		this.getPos = getPos;
		this.dom = document.createElement('a');
		this.dom.className = 'link-mention';
		this.dom.contentEditable = 'false';
		this.dom.target = '_blank';
		this.dom.rel = 'noopener noreferrer';
		this.icon = document.createElement('span');
		this.icon.className = 'link-mention-icon';
		this.title = document.createElement('span');
		this.title.className = 'link-mention-title';
		this.dom.append(this.icon, this.title);
		this.draw();
	}

	update(node: ProseNode): boolean {
		if (node.type !== this.node.type) return false;
		this.node = node;
		this.draw();
		return true;
	}

	ignoreMutation(): boolean {
		return true;
	}

	selectNode(): void {
		this.dom.classList.add('is-selected');
	}

	deselectNode(): void {
		this.dom.classList.remove('is-selected');
	}

	private draw(): void {
		const href = String(this.node.attrs.href);
		const site = hostOf(href) || href;
		this.dom.href = href;
		this.dom.title = href;
		this.title.textContent = String(this.node.attrs.text) || site;
		if (this.shownFor === href) return;
		this.shownFor = href;
		this.icon.innerHTML = GLOBE;
		const address = webAddress(href);
		if (!address) return;
		void metaOf(address).then((meta) => {
			if (this.shownFor !== href) return;
			if (meta?.icon) {
				const image = document.createElement('img');
				image.alt = '';
				image.decoding = 'async';
				image.src = meta.icon;
				image.addEventListener('error', () => (this.icon.innerHTML = GLOBE), { once: true });
				this.icon.replaceChildren(image);
			}
			if (meta?.title && toTitle.has(address)) this.retitle(address, meta.title);
		});
	}

	/** A mention just made, still named by its site: its page's title in its place (not a step of its own to undo). */
	private retitle(address: string, title: string): void {
		toTitle.delete(address);
		const pos = this.getPos();
		if (pos === undefined || this.view.isDestroyed) return;
		const node = this.view.state.doc.nodeAt(pos);
		if (!node || node.type !== this.node.type || String(node.attrs.href) !== this.node.attrs.href) return;
		const text = String(node.attrs.text);
		if (text && text !== hostOf(address) && text !== address) return;
		this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, text: title.slice(0, 200) }).setMeta('addToHistory', false));
	}
}

function mentionView(): MilkdownPlugin {
	return (ctx: Ctx) => async () => {
		await ctx.wait(SchemaReady);
		const entry: [string, NodeViewConstructor] = [LINK_MENTION_TYPE, (node, view, getPos) => new MentionView(node, view, getPos)];
		ctx.update(nodeViewCtx, (all) => [...all.filter(([id]) => id !== LINK_MENTION_TYPE), entry]);
		return () => {
			ctx.update(nodeViewCtx, (all) => all.filter(([id]) => id !== LINK_MENTION_TYPE));
		};
	};
}

/** The mention's look in the editor: one piece of the line, the icon and the title, underlined as a link is. */
export const MENTION_CSS = `
.link-mention { display: inline-flex; align-items: baseline; gap: 4px; max-width: 100%; padding: 0 4px; border-radius: var(--retainnote-radius-sm); color: inherit; text-decoration: none; vertical-align: baseline; cursor: pointer; }
.link-mention:hover { background: var(--retainnote-hover); }
.link-mention.is-selected { background: var(--retainnote-select); }
.link-mention-icon { display: inline-flex; flex: none; align-self: center; width: 14px; height: 14px; color: rgb(var(--gray)); }
.link-mention-icon img, .link-mention-icon svg { width: 14px; height: 14px; border-radius: 2px; object-fit: contain; }
.link-mention-title { overflow: hidden; border-bottom: 1px solid rgba(var(--gray), 0.4); font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
`;

export function linkMentionPlugins(): MilkdownPlugin[] {
	return [mentionRemark, ...mentionSchema, mentionView()].flat();
}
