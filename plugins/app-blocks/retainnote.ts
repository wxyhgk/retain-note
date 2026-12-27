import { LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import type { EditorView } from '@milkdown/prose/view';

import { blockAround, selectAround, stageBlock, stageViews } from '@blog/editor-kit/blocks/block-stage.ts';
import { t } from '@blog/i18n/index.mjs';
import type { Context } from '@blog/kernel/index.mjs';
import type { AppBlockLink, RetainNoteBlock } from '@blog/kernel/retainnote.ts';

import { fenceOption, shownWidth, withFenceOption } from '@blog/markdown/widgets/fence-size.mjs';
import { APP_LANGUAGE, appShown, blockHeight, picturePath, picturePaths, stateHash } from './app-blocks.mjs';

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

/** The bar over an app's page (which app it is, 全屏…): the block's height has it in it. */
const barOf = (root: HTMLElement) => (root.querySelector<HTMLElement>(':scope > .app-block-bar')?.offsetHeight ?? 0) + root.offsetHeight - root.clientHeight;

/**
 * An app's frame in the article: worked in once let in, and dragged to its size (its fence's `height=` and `width=`);
 * `written` is told the fence's options as they will be, so that the frame is kept.
 */
function stageApp(root: HTMLElement, usual: number, written: (content: string, meta: string) => void): void {
	const metaNow = () => String(blockAround(root)?.node.attrs.meta ?? '');
	const show = (height: number, width: number | null) => {
		root.style.height = `${height}px`;
		root.style.width = width ? `${width}%` : '';
		root.style.marginInline = width ? 'auto' : '';
	};
	show(blockHeight(metaNow(), usual), shownWidth(fenceOption(metaNow(), 'width')) || null);
	stageBlock(root, {
		stage: () => root.querySelector<HTMLElement>(':scope > .app-block-frame'),
		live: () => true,
		select: () => selectAround(root),
		size: {
			least: 100,
			most: 1500,
			show: ({ height, width }) => show(height ? height + barOf(root) : usual, width),
			read: () => {
				const meta = metaNow();
				return { height: fenceOption(meta, 'height') ? blockHeight(meta, usual) - barOf(root) : null, width: shownWidth(fenceOption(meta, 'width')) || null };
			},
			write: ({ height, width }) => {
				const at = blockAround(root);
				if (!at?.view.editable) return;
				const was = String(at.node.attrs.meta ?? '');
				const meta = withFenceOption(withFenceOption(was, 'height', height ? String(height + barOf(root)) : ''), 'width', width ? `${width}%` : '');
				if (meta === was) return;
				written(at.node.textContent, meta);
				at.view.dispatch(at.view.state.tr.setNodeAttribute(at.pos, 'meta', meta));
			},
		},
	});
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

	registerAppPage(ctx, (content, meta) => changedByPage.add(keyOf(APP_LANGUAGE, meta, content)), (content, meta) => changedByPage.delete(keyOf(APP_LANGUAGE, meta, content)));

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
					milkdown: [stageViews()],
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
								stageApp(frame, block.height, (content, meta) => changedByPage.add(keyOf(fence, meta, content)));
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

/** How tall an app is put in, unless its app.json says; how tall at most, whatever it says. */
const APP_HEIGHT = 480;
const APP_TALLEST = 720;

/**
 * 小程序 in the slash menu: any of the author's apps in the page, whole, as its window shows it (```app, its folder's name
 * the body). Empty, the block is the list of them to choose from.
 */
function registerAppPage(ctx: Context, written: (content: string, meta: string) => void, kept: (content: string, meta: string) => boolean): void {
	const preview = (language: string, content: string): HTMLElement | null => {
		if (language.toLowerCase() !== APP_LANGUAGE) return null;
		// Neither empty nor an app's name: someone's own code, shown as code (the list would take its place).
		if (content.trim() && !appShown(content)) return null;
		const placeholder = document.createElement('figure');
		placeholder.className = 'app-block-placeholder';
		placeholder.dataset.appPage = appShown(content);
		placeholder.style.minHeight = '120px';
		return placeholder;
	};
	/** The apps to choose from, in the empty block's place. */
	const chooser = (): HTMLElement => {
		const root = document.createElement('div');
		root.className = 'app-block app-block-choose';
		const say = (text: string) => {
			const note = document.createElement('p');
			note.className = 'app-block-note';
			note.textContent = text;
			return note;
		};
		const fill = () => {
			root.replaceChildren(say(t('正在读小程序…')));
			void ctx.retainnote.apps.list().then(
				(apps) => {
					// One from someone else runs only in its own window, where what it may do is asked for.
					const usable = apps.filter((app) => !app.problem && app.kind !== 'package');
					if (!usable.length) return root.replaceChildren(say(t('还没有小程序：在左栏「小程序」里新建一个')));
					const list = document.createElement('div');
					list.className = 'app-block-list';
					list.setAttribute('role', 'group');
					list.setAttribute('aria-label', t('选一个小程序放进页面'));
					for (const app of usable) {
						const button = document.createElement('button');
						button.type = 'button';
						button.title = app.description ?? '';
						const icon = document.createElement('span');
						icon.setAttribute('aria-hidden', 'true');
						icon.textContent = app.icon;
						button.append(icon, app.name);
						button.addEventListener('click', () => {
							const at = blockAround(root);
							if (!at?.view.editable) return;
							const height = Math.min(APP_TALLEST, app.height ?? APP_HEIGHT);
							const { state } = at.view;
							const block = at.node.type.create({ ...at.node.attrs, meta: withFenceOption(String(at.node.attrs.meta ?? ''), 'height', String(height)) }, state.schema.text(app.id));
							at.view.dispatch(state.tr.replaceWith(at.pos, at.pos + at.node.nodeSize, block));
							at.view.focus();
						});
						list.append(button);
					}
					root.replaceChildren(say(t('选一个小程序放进页面')), list);
				},
				(error: unknown) => {
					const again = document.createElement('button');
					again.type = 'button';
					again.textContent = t('再试一次');
					again.addEventListener('click', fill);
					root.replaceChildren(say(error instanceof Error ? error.message : t('读不到小程序')), again);
				},
			);
		};
		fill();
		return root;
	};
	ctx.blocks.register({
		name: 'app-page',
		fence: APP_LANGUAGE,
		milkdown: [stageViews()],
		clipboard: { text: (node) => node.textContent.trim() || t('小程序') },
		codeBlock: { preview, keep: (language, content, meta) => language.toLowerCase() === APP_LANGUAGE && kept(content, meta) },
		observe(root) {
			const draw = () => {
				for (const placeholder of root.querySelectorAll<HTMLElement>('figure.app-block-placeholder[data-app-page]')) {
					const id = placeholder.dataset.appPage;
					const shown = id ? ctx.retainnote.apps.frame(id, '', APP_HEIGHT, null) : chooser();
					placeholder.replaceWith(shown);
					if (id) stageApp(shown, APP_HEIGHT, written);
				}
			};
			const observer = new MutationObserver(draw);
			observer.observe(root, { childList: true, subtree: true });
			draw();
			return () => observer.disconnect();
		},
		menu: {
			key: 'app-page',
			label: t('小程序'),
			description: t('把一个小程序放进页面里用'),
			hint: '```app',
			icon: ICON,
			keywords: ['app', 'mini', '小程序', '应用', 'xiaochengxu', 'xcx'], // i18n-ignore: matched against what is typed
			insert(view: EditorView) {
				const { state } = view;
				const type = state.schema.nodes.code_block;
				if (!type) return;
				const { $from } = state.selection;
				view.dispatch(state.tr.replaceWith($from.before(), $from.after(), type.create({ language: APP_LANGUAGE })).scrollIntoView());
				view.focus();
			},
		},
	} satisfies RetainNoteBlock);
}
