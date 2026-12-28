import { Component, useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

type Module = Record<string, unknown>;
type Failure = (id: string, module: Module, error: unknown) => void;
type Release = { module: Module; key: number };
type Slot = {
	id: string;
	name: string;
	host: Module;
	active: Release | null;
	previous: Release | null;
	listeners: Set<() => void>;
	style?: HTMLStyleElement;
};

const slots = new Map<string, Slot>();
const failures = new Set<Failure>();
const imports: Record<string, Module> = Object.create(null);
let key = 0;

/** No global bridge until a verified module is actually about to be imported. */
export function prepareView(id: string): void {
	const slot = slots.get(id);
	if (!slot) throw new Error('Unknown view: ' + id);
	imports[id] = slot.host;
	Reflect.set(globalThis, Symbol.for('retainnote.view.imports'), imports);
}

export function onViewFailure(listener: Failure): () => void {
	failures.add(listener);
	return () => { failures.delete(listener); };
}

class Boundary extends Component<{ children: ReactNode; failed(error: unknown): void }, { failed: boolean }> {
	state = { failed: false };
	static getDerivedStateFromError() { return { failed: true }; }
	componentDidCatch(error: unknown) { this.props.failed(error); }
	render() { return this.state.failed ? null : this.props.children; }
}

function publish(slot: Slot, release: Release | null) {
	const css = release?.module.moduleStyle;
	if (typeof css === 'string' && css) {
		if (!slot.style) {
			slot.style = document.createElement('style');
			slot.style.dataset.retainnoteUpdate = slot.id;
			document.head.append(slot.style);
		}
		slot.style.textContent = css;
	} else {
		slot.style?.remove();
		slot.style = undefined;
	}
	slot.active = release;
	for (const notify of slot.listeners) notify();
}

/** One release can be rendered in many roots. Roll it back once, including if
 * the first bad render only happens later on a different note or conversation. */
const mounting = new Map<Release, (error: unknown) => void>();
function failed(slot: Slot, release: Release, error: unknown) {
	if (slot.active !== release) return;
	const previous = slot.previous;
	slot.previous = null;
	publish(slot, previous);
	const reject = mounting.get(release);
	if (reject) reject(error);
	else for (const listener of failures) listener(slot.id, release.module, error);
}

/**
 * Keep controllers and React contexts in the host. Only replace the leaf
 * component, never a root with other imperative mounts inside it. A changed
 * implementation gets fresh hooks, even if the order of hooks changed.
 */
export function hotView<P extends object>(id: string, name: string, builtIn: ComponentType<P>, host: Module = {}) {
	const slot: Slot = { id, name, host, listeners: new Set(), active: null, previous: null };
	slots.set(id, slot);
	const read = () => slot.active;
	const subscribe = (notify: () => void) => {
		slot.listeners.add(notify);
		return () => { slot.listeners.delete(notify); };
	};
	return function InstalledView(props: P) {
		const release = useSyncExternalStore(subscribe, read, () => null);
		const View = release ? release.module[name] as ComponentType<P> : builtIn;
		if (!release) return <View {...props} />;
		return <Boundary key={release.key} failed={(error) => failed(slot, release, error)}><View {...props} /></Boundary>;
	};
}

// Don't tear down an open settings form, a title being renamed or a database
// cell being edited. The stable transcript and composer are outside these views.
function busy(id: string) {
	const focus = document.activeElement;
	switch (id) {
		case 'settings-dialog': return Boolean(document.querySelector('#settings-dialog'));
		case 'page-tree': return Boolean(document.querySelector('#article-list .page-rename, #article-list.is-dragging-page'));
		case 'editor':
		case 'editor-board':
		case 'editor-table':
		case 'editor-calendar':
		case 'editor-timeline':
		case 'editor-list':
		case 'editor-chart': return Boolean(focus?.closest('.db input, .db textarea, .db [contenteditable=true], .db-dropdown, .db-menu') || (id === 'editor-timeline' && document.querySelector('.db-timeline.is-dragging')));
		case 'ai-toolbar': return Boolean(document.querySelector('.ai-toolbar-menu[data-state=open]'));
		case 'ai-answer': {
			const selection = document.getSelection();
			const selected = selection && !selection.isCollapsed && [selection.anchorNode, selection.focusNode].some((node) =>
				(node instanceof Element ? node : node?.parentElement)?.closest('.ai-transcript'));
			return Boolean(selected || focus?.closest('.ai-transcript input, .ai-transcript textarea, .ai-transcript [contenteditable=true]') ||
				document.querySelector('.ai-transcript .ai-block-handle[aria-expanded=true]'));
		}
		default: return false;
	}
}

function rememberPlace(id: string): () => void {
	const scrollHosts = id === 'page-tree' ? ['#article-list']
		: id.startsWith('ai-') ? ['.ai-transcript']
		: id === 'editor-table' || id === 'editor-board' || id === 'editor' ? ['.db-scroll', '.db-board', '.db-gallery'] : [];
	const focus = document.activeElement;
	const row = focus?.closest<HTMLElement>('#article-list .page-item')?.dataset.slug;
	const rowPart = focus?.matches('.page-toggle') ? '.page-toggle' : '.page-row';
	const scope = focus?.closest('#settings-dialog, #chat-bar-actions, #side-panel, .database-block, .ai-transcript');
	const label = focus?.getAttribute('aria-label');
	const scroll = scrollHosts.flatMap((selector) => Array.from(document.querySelectorAll<HTMLElement>(selector), (node, i) => ({
		node, selector, i, left: node.scrollLeft, top: node.scrollTop,
		atEnd: selector === '.ai-transcript' && node.scrollHeight - node.scrollTop - node.clientHeight < 2,
	})));
	return () => {
		if (focus instanceof HTMLElement && document.activeElement !== focus && focus !== document.body) {
			const next = focus.isConnected ? focus
				: focus.id ? document.getElementById(focus.id)
				: row ? document.querySelector<HTMLElement>('#article-list [data-slug="' + CSS.escape(row) + '"] ' + rowPart)
				: label ? scope?.querySelector<HTMLElement>('[aria-label="' + CSS.escape(label) + '"]') : null;
			next?.focus({ preventScroll: true });
		}
		for (const { node, selector, i, left, top, atEnd } of scroll) {
			const target = node.isConnected ? node : document.querySelectorAll<HTMLElement>(selector)[i];
			if (!target) continue;
			target.scrollLeft = left;
			target.scrollTop = atEnd ? target.scrollHeight : top;
		}
	};
}

function switchTo(slot: Slot, release: Release | null): void {
	// The client retries without acknowledging this revision or blocking unrelated modules.
	if (slot.listeners.size && busy(slot.id)) {
		throw Object.assign(new Error('View is busy: ' + slot.id), { code: 'UPDATE_BUSY' });
	}
	const restore = slot.listeners.size ? rememberPlace(slot.id) : null;
	slot.previous = release ? slot.active : null;
	try {
		flushSync(() => publish(slot, release));
	} finally {
		restore?.();
	}
}

/** Reject immediate render errors to the caller. A release not drawn until
 * later is still protected by Boundary, and reports through onViewFailure. */
export async function applyView(id: string, module: Module | null): Promise<void> {
	const slot = slots.get(id);
	if (!slot) throw new Error('Unknown view: ' + id);
	if (module?.moduleStyle !== undefined && typeof module.moduleStyle !== 'string') throw new TypeError('Expected a stylesheet');
	if (module && typeof module[slot.name] !== 'function') throw new TypeError('Expected a view export: ' + slot.name);
	if ((slot.active?.module ?? null) === module) return;
	const release = module && { module, key: ++key };
	const renderErrors: unknown[] = [];
	if (release) mounting.set(release, (error) => renderErrors.push(error));
	try {
		switchTo(slot, release);
	} finally {
		if (release) mounting.delete(release);
	}
	if (renderErrors.length) throw renderErrors[0];
}
