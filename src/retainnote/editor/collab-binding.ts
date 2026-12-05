// 实时协同（试验）: the editor's body bound to a page's shared document (collab/live-page.ts) by y-prosemirror, as Milkdown's
// plugin-collab (third_party/milkdown packages/plugins/plugin-collab: CollabService connect / disconnect / applyTemplate)
// binds it, here without its keys (⌘Z is undo.ts's): the plugins added to the view's state and taken off again, the
// editor being kept from one article to the next (retainnote-editor.ts showDocument).
import { editorStateCtx, editorViewCtx, prosePluginsCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import type { Plugin } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { prosemirrorToYXmlFragment, yCursorPlugin, yCursorPluginKey, ySyncPlugin, ySyncPluginKey, yUndoPlugin, yUndoPluginKey } from 'y-prosemirror';
import type { Awareness } from 'y-protocols/awareness';
import type { XmlFragment } from 'yjs';
import './collab.css';

/** What a page's body is bound to: its shared body, the others' cursors, and how one is drawn. */
export type CollabBind = {
	fragment: XmlFragment;
	awareness: Awareness;
	/** This page fills the shared body from the file, as the editor shows it (the server asked it to: `seed`). */
	seed: boolean;
	/** Another page's caret, with who it is (the cursor's `user` in its awareness). */
	cursor(user: Record<string, unknown>): HTMLElement;
	/** The colour of another page's selection. */
	selection(user: Record<string, unknown>): { style: string; class: string };
	/** Bound (and, seeding, filled): the server may be told it is. */
	bound?(): void;
};

const COLLAB_KEYS = [ySyncPluginKey, yCursorPluginKey, yUndoPluginKey];
/** ProseMirror's own undo (prosemirror-history's key): taken off while the body is shared, Yjs's undo in its place. */
const isHistory = (plugin: Plugin) => (plugin.spec.key as unknown as { key?: string } | undefined)?.key?.startsWith('history$') ?? false;
const isCollab = (plugin: Plugin) => COLLAB_KEYS.some((key) => plugin.spec.key === (key as unknown));

/** What is put back once a view's body is not shared any more: ProseMirror's undo where it was. */
const putBack = new WeakMap<EditorView, { plugin: Plugin; at: number }>();

function reconfigure(ctx: Ctx, view: EditorView, plugins: readonly Plugin[]): void {
	const state = view.state.reconfigure({ plugins: [...plugins] });
	ctx.set(prosePluginsCtx, [...plugins]);
	view.updateState(state);
	ctx.set(editorStateCtx, view.state);
}

/** Whether the view's body is bound to a shared document. */
export function isBound(view: EditorView): boolean {
	return ySyncPluginKey.getState(view.state) != null;
}

/**
 * Binds the body shown to `bind`'s shared document: filled from it first when `seed` (Ramet collab.ts's seeding: the
 * server keeps it at once), then the document drawn in place of what was shown (y-prosemirror's first render), the
 * others' cursors, and Yjs's undo (only this page's own edits).
 */
export function bindCollab(ctx: Ctx, bind: CollabBind): void {
	const view = ctx.get(editorViewCtx);
	if (isBound(view)) unbindCollab(ctx);
	if (bind.seed) {
		const { doc } = view.state;
		bind.fragment.doc?.transact(() => {
			if (bind.fragment.length) bind.fragment.delete(0, bind.fragment.length);
			prosemirrorToYXmlFragment(doc, bind.fragment);
		});
	}
	const plugins = view.state.plugins;
	const at = plugins.findIndex(isHistory);
	if (at >= 0) putBack.set(view, { plugin: plugins[at]!, at });
	reconfigure(ctx, view, [
		...plugins.filter((plugin) => !isHistory(plugin)),
		ySyncPlugin(bind.fragment),
		yCursorPlugin(bind.awareness, { cursorBuilder: bind.cursor, selectionBuilder: bind.selection }),
		yUndoPlugin(),
	]);
	bind.bound?.();
}

/** The body not shared any more: the collaboration's plugins off (their bindings let go), ProseMirror's undo back. */
export function unbindCollab(ctx: Ctx): void {
	let view: EditorView;
	try {
		view = ctx.get(editorViewCtx);
	} catch {
		// Not made, or destroyed with its bindings.
		return;
	}
	if (!isBound(view)) return;
	const plugins = view.state.plugins.filter((plugin) => !isCollab(plugin));
	const history = putBack.get(view);
	if (history && !plugins.includes(history.plugin)) plugins.splice(Math.min(history.at, plugins.length), 0, history.plugin);
	putBack.delete(view);
	reconfigure(ctx, view, plugins);
}
