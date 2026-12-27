import { LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import type { EditorView } from '@milkdown/prose/view';

import { t } from '@blog/i18n/index.mjs';
import type { Context } from '@blog/kernel/index.mjs';
import type { AppBlockLink, RetainNoteBlock } from '@blog/kernel/retainnote.ts';

import { blockHeight, picturePath, picturePaths, stateHash } from './app-blocks.mjs';

/**
 * The RetainNote: the blocks the author's apps give the articles (app-blocks.mjs), each a fence of its own whose body (its
 * state, JSON for most) is edited as code, and shown by the app's page in a frame (`ctx.retainnote.apps.frame`) that reads
 * it and writes it back (`retainnote.block`), keeping its picture for the blog. In the slash menu by the block's title.
 *
 * The apps are asked for as the RetainNote starts (one request on this machine): the editor knows its blocks before it
 * draws an article. An app given a block later is taken in when the RetainNote is opened again.
 */

export const name = 'app-blocks';
export const description = t('小程序的块：apps/ 里的小程序在 app.json 里写了 blocks，页面里就能用它的块（比如 ```structura），由小程序的页面画、改；博客上显示它存下的图。');
export const inject = ['retainnote', 'blocks'];

const json = languages.find((language) => language.name === 'JSON');

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" class="lucide lucide-app-blocks" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M2.5 2.5L10.75 2.5L10.75 10.75L2.5 10.75zM13.25 2.5L21.5 2.5L21.5 10.75L13.25 10.75zM2.5 13.25L10.75 13.25L10.75 21.5L2.5 21.5zM16.15 12.9L18.65 12.9L18.65 16.15L21.9 16.15L21.9 18.65L18.65 18.65L18.65 21.9L16.15 21.9L16.15 18.65L12.9 18.65L12.9 16.15L16.15 16.15z" fill="currentColor" stroke="none" fill-rule="evenodd"/></svg>';

/** The code block `element` is in (a frame the editor's preview shows), found by its DOM. */
function blockOf(view: EditorView, element: Element) {
	let found: { node: import('@milkdown/prose/model').Node; pos: number } | null = null;
	view.state.doc.descendants((node, pos) => {
		if (found) return false;
		if (node.type.name !== 'code_block') return true;
		const dom = view.nodeDOM(pos);
		if (dom instanceof Element && dom.contains(element)) found = { node, pos };
		return false;
	});
	return found as { node: import('@milkdown/prose/model').Node; pos: number } | null;
}

/** Whether a block of the article (```fence) holds `state`. */
function holds(view: EditorView, fence: string, state: string): boolean {
	let found = false;
	view.state.doc.descendants((node) => {
		if (found) return false;
		if (node.type.name === 'code_block' && String(node.attrs.language ?? '').toLowerCase() === fence && stateHash(node.textContent) === stateHash(state)) found = true;
		return !found && node.type.name !== 'code_block';
	});
	return found;
}

/** A picture given as SVG text or a `data:` address, as a file. */
function pictureFile(data: string, type: string, name: string): File {
	if (type === 'image/png' && data.startsWith('data:')) {
		const bytes = Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), (char) => char.charCodeAt(0));
		return new File([bytes], name, { type });
	}
	return new File([data], name, { type: 'image/svg+xml' });
}

export async function apply(ctx: Context): Promise<void> {
	// Blocks changed by their own page (fence, options, state): their preview kept as it is, the frame not loaded again.
	const changedByPage = new Set<string>();
	const keyOf = (fence: string, meta: string, state: string) => `${fence}\n${meta}\n${state}`;

	type Listed = Awaited<ReturnType<Context['retainnote']['apps']['list']>>;
	const register = (listed: Listed) => {
			for (const app of listed) {
			if (app.problem) continue;
			for (const block of app.blocks ?? []) {
				const { fence } = block;
				const description = LanguageDescription.of({ name: fence, load: () => (json ? json.load() : Promise.reject(new Error('no JSON language'))) });
				const preview = (language: string, _content: string, meta: string): HTMLElement | null => {
					if (language.toLowerCase() !== fence) return null;
					const placeholder = document.createElement('figure');
					placeholder.className = 'app-block-placeholder';
					placeholder.dataset.appBlock = fence;
					placeholder.dataset.height = String(blockHeight(meta, block.height));
					placeholder.style.minHeight = `${placeholder.dataset.height}px`;
					return placeholder;
				};
				/** What the app's page is given of the block the element `holder()` (its frame) is in. */
				const linkTo = (holder: () => Element): AppBlockLink => {
					const found = () => {
						const view = ctx.retainnote.editor.view();
						const at = view ? blockOf(view, holder()) : null;
						return view && at ? { view, ...at } : null;
					};
					// The state its picture shows, until the next one is kept: that picture let go then.
					let pictured: string | null = null;
					const link: AppBlockLink = {
						state: () => found()?.node.textContent ?? '',
						meta: () => String(found()?.node.attrs.meta ?? ''),
						set(state) {
							const at = found();
							if (!at || at.node.textContent === state) return;
							const { view, node, pos } = at;
							pictured ??= node.textContent;
							changedByPage.add(keyOf(fence, String(node.attrs.meta ?? ''), state));
							const from = pos + 1;
							const to = pos + node.nodeSize - 1;
							view.dispatch(state ? view.state.tr.replaceWith(from, to, view.state.schema.text(state)) : view.state.tr.delete(from, to));
						},
						async picture(data, type) {
							const slug = ctx.retainnote.shown();
							if (!slug) throw new Error(t('还没有打开页面'));
							const state = link.state();
							const path = picturePath(fence, state, type);
							await ctx.retainnote.upload(slug, 'assets', pictureFile(data, type, path.slice('assets/'.length)), { replace: true });
							// The picture of what it held before goes to the trash, unless another block holds that still.
							const before = pictured;
							pictured = null;
							const view = ctx.retainnote.editor.view();
							if (before !== null && stateHash(before) !== stateHash(state) && view && !holds(view, fence, before)) {
								for (const old of picturePaths(fence, before)) await ctx.retainnote.trash(slug, old).catch(() => {});
							}
							return path;
						},
					};
					return link;
				};
				ctx.blocks.register({
					name: `app-block-${fence}`,
					fence,
					codeBlock: {
						languages: [description],
						preview,
						keep: (language, content, meta) => language.toLowerCase() === fence && changedByPage.delete(keyOf(fence, meta, content)),
					},
					observe(root) {
						const draw = () => {
							for (const placeholder of root.querySelectorAll<HTMLElement>(`figure.app-block-placeholder[data-app-block="${CSS.escape(fence)}"]`)) {
								// The link finds its block by the element in it: the frame, once it takes the placeholder's place.
								let holder: Element = placeholder;
								const frame = ctx.retainnote.apps.frame(app.id, block.entry, Number(placeholder.dataset.height) || block.height, linkTo(() => holder));
								placeholder.replaceWith(frame);
								holder = frame;
							}
						};
						const observer = new MutationObserver(draw);
						observer.observe(root, { childList: true, subtree: true });
						draw();
						return () => observer.disconnect();
					},
					menu: {
						key: `app-block-${fence}`,
						label: block.title,
						description: t('小程序「{name}」的块', { name: app.name }),
						hint: `\`\`\`${fence}`,
						icon: ICON,
						keywords: [fence, app.id, app.name],
						insert(view: EditorView) {
							const { state } = view;
							const type = state.schema.nodes.code_block;
							if (!type) return;
							const { $from } = state.selection;
							view.dispatch(state.tr.replaceWith($from.before(), $from.after(), type.create({ language: fence })).scrollIntoView());
							view.focus();
						},
					},
				} satisfies RetainNoteBlock);
			}
		}
	};
	// The list asked for at once, but not waited for past a few seconds: the server may still be starting (its
	// app list waits for its own startup), and a plugin that takes over 10s to start is left out altogether.
	// Late is better than never: the blocks register when the list lands.
	const asking = ctx.retainnote.apps.list().catch(() => [] as Listed);
	const SLOW = Symbol('apps list slow');
	let timer: ReturnType<typeof setTimeout> | undefined;
	const listed = await Promise.race([asking, new Promise<typeof SLOW>((resolve) => { timer = setTimeout(() => resolve(SLOW), 3000); })]);
	clearTimeout(timer);
	if (listed === SLOW) {
		void asking.then(register);
		return;
	}
	register(listed);
}
