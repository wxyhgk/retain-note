import { Editor, defaultValueCtx, editorViewCtx, editorViewOptionsCtx, parserCtx, rootCtx, serializerCtx } from '@milkdown/kit/core';
import { commonmark, hardbreakFilterNodes, imageSchema, linkSchema } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { history } from '@milkdown/kit/plugin/history';
import { DOMSerializer } from '@milkdown/prose/model';
import { Plugin } from '@milkdown/prose/state';
import katex from 'katex';
import { $prose } from '@milkdown/utils';

import { mathInlineSchema } from '../../../third_party/milkdown/packages/crepe/src/feature/latex/inline-latex.ts';
import { remarkMathBlockPlugin, remarkMathPlugin } from '../../../third_party/milkdown/packages/crepe/src/feature/latex/remark.ts';
import { nativePatch } from '../editor/native-patch';
import { setArticleSyntax, syntaxPlugins, tableBreaksRemark } from '@blog/editor-kit/syntax.ts';
import { t } from '@blog/i18n/index.mjs';
import type { PageChannel } from './channel';
import { bindMarkdown } from './native-binding';
import { writable } from './types';
import './guest.css';

// Same Markdown schema and ProseMirror engine as the workspace. No workspace
// API, attachments, AI, executable previews or navigation from the guest origin.
const inertImage = imageSchema.extendSchema(schema => ctx => ({
	...schema(ctx),
	toDOM: node => ['span', { class: 'rn-attachment', title: t('图片仅在原笔记中预览') },
		['http://www.w3.org/2000/svg svg', { viewBox: '0 0 24 24', width: '16', height: '16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
			['http://www.w3.org/2000/svg rect', { x: 3, y: 3, width: 18, height: 18, rx: 3 }],
			['http://www.w3.org/2000/svg circle', { cx: 8.5, cy: 8.5, r: 1.5 }],
			['http://www.w3.org/2000/svg path', { d: 'M4 19l6-6 3.5 3.5L17 13l4 4' }],
		], node.attrs.alt || t('图片')],
}));
const inertLink = linkSchema.extendSchema(schema => ctx => ({
	...schema(ctx), inclusive: false,
	toDOM: () => ['span', { class: 'rn-link-text' }, 0],
}));

// Use the browser's MathML output so the guest needs no external fonts.
const guestMath = mathInlineSchema.extendSchema(schema => ctx => ({
	...schema(ctx),
	toDOM: node => {
		const dom = document.createElement('span');
		dom.dataset.type = node.type.name;
		dom.dataset.value = node.attrs.value;
		katex.render(node.attrs.value, dom, { output: 'mathml', throwOnError: false, trust: false, maxSize: 20 });
		return dom;
	},
}));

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

	const canEdit = () => writable(channel.state().role) && !channel.state().ended;
	const report = $prose(() => new Plugin({
		view: () => ({
			update(view, before) {
				if (!binding || applying || view.state.doc === before.doc) return;
				dirty = true;
				if (!view.composing) queueMicrotask(settle);
			},
		}),
	}));
	const editor = Editor.make()
		.config(ctx => {
			ctx.set(rootCtx, host);
			ctx.set(defaultValueCtx, initial);
			setArticleSyntax(ctx);
			ctx.set(hardbreakFilterNodes.key, ['code_block']);
			ctx.update(editorViewOptionsCtx, previous => ({
				...previous,
				editable: canEdit,
				nodeViews: {
					code_block(node) {
						const { dom, contentDOM } = DOMSerializer.renderSpec(document, node.type.spec.toDOM!(node));
						if (!/^(app|widget)(?:\s|$)/iu.test(node.attrs.language ?? '')) return { dom, contentDOM };
						// A guest can inspect the code, but must never instantiate the embedded application.
						const fold = document.createElement('details');
						fold.className = 'rn-embed';
						const summary = document.createElement('summary');
						summary.contentEditable = 'false';
						summary.textContent = t('小程序');
						const hint = document.createElement('span');
						hint.textContent = t('查看代码');
						summary.append(hint);
						fold.append(summary, dom);
						return {
							dom: fold, contentDOM,
							stopEvent: event => summary.contains(event.target as Node),
							ignoreMutation: change => change.type === 'attributes' && change.target === fold && change.attributeName === 'open',
						};
					},
					list_item(node, view, getPos) {
						const spec = node.type.spec.toDOM!(node);
						const { dom, contentDOM } = DOMSerializer.renderSpec(document, spec);
						if (!contentDOM || typeof node.attrs.checked !== 'boolean') return { dom, contentDOM };
						const toggle = document.createElement('input');
						toggle.type = 'checkbox';
						toggle.checked = node.attrs.checked;
						toggle.disabled = !canEdit();
						toggle.contentEditable = 'false';
						const content = document.createElement('div');
						content.id = 'task-' + crypto.randomUUID();
						toggle.setAttribute('aria-labelledby', content.id);
						contentDOM.append(toggle, content);
						toggle.onchange = () => {
							const pos = getPos();
							if (pos == null || !canEdit()) return;
							const item = view.state.doc.nodeAt(pos);
							if (item?.type !== node.type) return;
							view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...item.attrs, checked: toggle.checked }));
						};
						return {
							dom, contentDOM: content,
							stopEvent: event => event.target === toggle,
							ignoreMutation: mutation => mutation.target === toggle,
						};
					},
				},
				attributes: { 'aria-label': t('共享正文'), role: 'textbox', 'aria-multiline': 'true', tabindex: '0' },
				handleDOMEvents: {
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
		})
		.use(commonmark).use(gfm).use(history)
		.use(remarkMathPlugin).use(remarkMathBlockPlugin).use(guestMath)
		.use(syntaxPlugins).use(tableBreaksRemark)
		.use(inertLink).use(inertImage).use(report);

	function markdown() {
		return editor.action(ctx => ctx.get(serializerCtx)(ctx.get(editorViewCtx).state.doc));
	}
	function settle() {
		if (disposed || !binding || !dirty) return;
		dirty = false;
		binding.changed(markdown());
	}

	void editor.create().then(() => {
		if (disposed) { void editor.destroy(); return; }
		const view = editor.action(ctx => ctx.get(editorViewCtx));
		let last: boolean | undefined;
		function reflectRole() {
			const editable = canEdit();
			if (last === editable) return;
			last = editable;
			view.setProps({ editable: () => editable });
			view.dom.setAttribute('aria-readonly', String(!editable));
			view.dom.setAttribute('aria-placeholder', editable ? t('输入内容…') : t('暂无内容'));
			for (const box of host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) box.disabled = !editable;
		}
		reflectRole();
		unsubscribe = channel.subscribe(reflectRole);
		binding = bindMarkdown(channel, {
			view: () => disposed ? null : view,
			markdown, settle,
			async apply(body, { undoable }) {
				if (disposed) return body;
				const next = editor.action(ctx => ctx.get(parserCtx)(body));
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
		void editor.destroy();
		host.setAttribute('role', 'alert');
		host.textContent = t('正文未能加载，请刷新后重试。');
	});
	return () => {
		settle();
		disposed = true;
		unsubscribe?.();
		binding?.destroy();
		if (binding) void editor.destroy();
		host.remove();
	};
}
