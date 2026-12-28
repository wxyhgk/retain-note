import type { MilkdownPlugin } from '@milkdown/ctx';
import { Decoration, DecorationSet, type NodeViewConstructor } from '@milkdown/prose/view';
import { linkPreviewTooltip } from '@milkdown/kit/component/link-tooltip';
import { SchemaReady, nodeViewCtx, editorViewCtx, editorViewOptionsCtx, parserCtx } from '@milkdown/kit/core';
import { linkSchema } from '@milkdown/kit/preset/commonmark';
import { Plugin } from '@milkdown/prose/state';
import { $prose } from '@milkdown/utils';
import { showHeadingNumbers } from '@blog/editor-kit/blocks/heading-numbers.ts';
import { t } from '@blog/i18n/index.mjs';
import { createNoteCrepe, markdownOf, withHeadingIds } from '../editor/note-crepe';
import { syncFigureAccess } from '../editor/figure-block';
import { diagramEditor } from '../../../plugins/mermaid/diagram-blocks.ts';
import { nativePatch } from '../editor/native-patch';
import type { PageChannel } from './channel';
import { bindMarkdown } from './native-binding';
import { guestPreview, watchGuestPreviews } from './guest-preview';
import { guestImage } from './guest-image';
import { writable } from './types';

// The shared origin never navigates to an embedded URL. Keep its text and its Markdown.
const inertLink = linkSchema.extendSchema(schema => ctx => ({
	...schema(ctx), inclusive: false,
	toDOM: () => ['a', { 'aria-disabled': 'true' }, 0],
}));

// Crepe initializes its Vue image views from the raw address before the
// asynchronous proxy resolves. Start those views blank, then use their normal
// update path so even a transient image request cannot leave the shared origin.
const guestViews: MilkdownPlugin = ctx => async () => {
	await ctx.wait(SchemaReady);
	ctx.update(nodeViewCtx, views => views.map(([type, create]) => {
		if (type === 'code_block') {
			const code: NodeViewConstructor = (node, view, ...args) => {
				const block = (create as NodeViewConstructor)(node, view, ...args);
				const update = block.update?.bind(block);
				block.update = (next, ...rest) => {
					// The fork's CodeMirror change filter rejects all text changes
					// while read-only, including remote edits. Redraw just this block.
					if (!view.editable && !node.content.eq(next.content)) return false;
					node = next;
					return update?.(next, ...rest) ?? false;
				};
				return block;
			};
			return [type, code];
		}
		if (type !== 'image' && type !== 'image-block') return [type, create];
		const guarded: NodeViewConstructor = (node, view, getPos, decorations, inner) => {
			const initial = node.type.create({ ...node.attrs, src: '' }, node.content, node.marks);
			const image = (create as NodeViewConstructor)(initial, view, getPos, decorations, inner);
			image.update?.(node, decorations, inner);
			return image;
		};
		return [type, guarded];
	}));
};

export function mountGuest(element: HTMLElement, channel: PageChannel): () => void {
	const initial = channel.editor()!.state.doc.toString();
	let disposed = false;
	let applying = false;
	let dirty = false;
	let unsubscribe: (() => void) | undefined;
	let binding: ReturnType<typeof bindMarkdown> | undefined;
	const host = document.createElement('div');
	host.className = 'crepe-host';
	host.setAttribute('aria-busy', 'true');
	element.append(host);
	const stopPreviews = watchGuestPreviews(host);

	const canEdit = () => writable(channel.state().role) && !channel.state().ended;
	let readOnlyBlocks: DecorationSet;
	let decoratedDoc: import('@milkdown/prose/model').Node | undefined;
	const report = $prose(() => new Plugin({
		filterTransaction: tr => !tr.docChanged || applying || canEdit(),
		props: {
			// Refresh the native controls when permission changes without remounting the document.
			decorations({ doc }) {
				if (canEdit()) return null;
				if (decoratedDoc === doc) return readOnlyBlocks;
				const marks: Decoration[] = [];
				doc.descendants((node, pos) => {
					if (node.type.name === 'code_block' || node.type.name === 'list_item') {
						marks.push(Decoration.node(pos, pos + node.nodeSize, { 'data-readonly': 'true' }));
					}
				});
				decoratedDoc = doc;
				return readOnlyBlocks = DecorationSet.create(doc, marks);
			},
		},
		view: () => ({
			update(view, before) {
				if (!binding || applying || view.state.doc === before.doc) return;
				dirty = true;
				if (!view.composing) queueMicrotask(settle);
			},
		}),
	}));
	const crepe = createNoteCrepe({
		root: host,
		opening: initial,
		scroller: () => host.closest('.editor-scroll, .rn-paper'),
		images: { fileUrl: src => guestImage(channel, src) },
		renderPreview: (language, content, _apply, meta) => guestPreview(language, content, meta),
	});
	const editor = crepe.editor;
	crepe.setReadonly(!canEdit());
	editor.config(ctx => {
		// Keep link editing, without the navigable external preview.
		ctx.set(linkPreviewTooltip.key, {});
		ctx.update(editorViewOptionsCtx, previous => ({
			...previous,
			attributes: { 'aria-label': t('共享正文'), role: 'textbox', 'aria-multiline': 'true', tabindex: '0' },
			handleDOMEvents: {
				...previous.handleDOMEvents,
				paste(view, event) {
					// Never parse an untrusted clipboard as HTML or load its resources.
					event.preventDefault();
					const text = event.clipboardData?.getData('text/plain');
					if (view.editable && text) view.pasteText(text, event);
					return true;
				},
				drop(_view, event) { event.preventDefault(); return true; },
				compositionend() { queueMicrotask(settle); return false; },
			},
		}));
	}).use(inertLink).use(guestViews).use(report)
		.use(diagramEditor());

	const markdown = () => markdownOf(crepe);
	function settle() {
		if (disposed || !binding || !dirty) return;
		dirty = false;
		binding.changed(markdown());
	}

	void crepe.create().then(() => {
		if (disposed) { void crepe.destroy(); return; }
		const view = editor.action(ctx => ctx.get(editorViewCtx));
		let last: boolean | undefined;
		function reflectRole() {
			showHeadingNumbers(view, !!channel.state().appearance?.numbered);
			const editable = canEdit();
			if (last === editable) return;
			last = editable;
			crepe.setReadonly(!editable);
			view.dom.setAttribute('aria-readonly', String(!editable));
			syncFigureAccess(view);
		}
		reflectRole();
		unsubscribe = channel.subscribe(reflectRole);
		binding = bindMarkdown(channel, {
			view: () => disposed ? null : view,
			markdown, settle,
			async apply(body, { undoable }) {
				if (disposed) return body;
				const next = editor.action(ctx => withHeadingIds(ctx, ctx.get(parserCtx)(body)));
				const tr = nativePatch(view.state, next);
				if (tr) {
					if (!undoable) tr.setMeta('addToHistory', false);
					applying = true;
					try { view.dispatch(tr); }
					finally { applying = false; }
				}
				return markdown();
			},
		}, initial);
		host.removeAttribute('aria-busy');
	}).catch(() => {
		if (disposed) return;
		host.removeAttribute('aria-busy');
		unsubscribe?.();
		unsubscribe = undefined;
		stopPreviews();
		void crepe.destroy();
		host.setAttribute('role', 'alert');
		host.textContent = t('正文未能加载，请刷新后重试。');
	});
	return () => {
		settle();
		disposed = true;
		stopPreviews();
		unsubscribe?.();
		binding?.destroy();
		if (binding) void crepe.destroy();
		host.remove();
	};
}
