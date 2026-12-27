import { t } from '@blog/i18n/index.mjs';
import { Columns2, SquarePen, X } from '@blog/icons/index.ts';
import type { AiPanelHost, createAiPanel } from '../ai/ai-panel';
import { showContextMenu, type MenuItem } from '../common/context-menu';
import { keepText, keptText } from '../common/kept';
import { shell } from '../shell/shell-state';
import { blocksReady, codeBlockPreview, drawsLanguage, observePluginBlocks, type ChatPreviews } from '../plugins';

type Panel = ReturnType<typeof createAiPanel>;
// The same-origin AI window has its own composer, stream, scroll owner and shortcuts. Only
// the frame we create gets these callbacks. It never joins the standalone window's channel.
export type SplitFrame = HTMLIFrameElement & {
	connectChat?: (mount: (host: AiPanelHost, previews: ChatPreviews) => Panel) => void;
};

const MIME = 'application/x-retainnote-chat';
const RATIO = 'retainnote.ai.splitRatio';
const MIN_WIDTH = 350;
const GAP = 7;

export function createChatSplit(view: HTMLElement, primary: Panel, host: AiPanelHost, callbacks: {
	reveal(): void;
	open(id: string): void;
	attach(panel: Panel, selection: boolean): void;
	context(): void;
}) {
	let frame: SplitFrame | null = null;
	let secondary: Panel | null = null;
	let target: string | null = null;
	let ratio = Number(keptText(RATIO)) || 0.5;
	let dragging = false;
	let visible = false;
	const visibility = new IntersectionObserver(entries => {
		const last = entries.at(-1);
		if (!last || last.target !== frame) return;
		visible = last.isIntersecting;
		shell.set({ chatSplit: visible ? secondary?.current() ?? null : null });
	});
	const tabs = document.createElement('div');
	tabs.className = 'chat-split-tabs';
	const tab = (label: string, right: boolean) => {
		const button = document.createElement('button');
		button.type = 'button';
		button.textContent = label;
		button.onclick = () => choose(right);
		tabs.append(button);
		return button;
	};
	const left = tab(t('主对话'), false);
	const right = tab(t('副对话'), true);
	function choose(other: boolean) {
		view.toggleAttribute('data-secondary', other);
		left.setAttribute('aria-pressed', String(!other));
		right.setAttribute('aria-pressed', String(other));
	}

	const edge = document.createElement('div');
	edge.className = 'chat-split-edge';
	edge.tabIndex = 0;
	edge.role = 'separator';
	edge.setAttribute('aria-orientation', 'vertical');
	edge.setAttribute('aria-label', t('调整对话分屏宽度'));
	edge.title = t('拖动调整宽度，双击平分');
	function layout(requested?: number) {
		const width = view.clientWidth - GAP;
		if (width <= 0) return;
		const narrow = width < MIN_WIDTH * 2;
		view.toggleAttribute('data-stacked', narrow);
		if (narrow) return;
		const min = MIN_WIDTH / width;
		const share = Math.max(min, Math.min(1 - min, requested ?? ratio));
		if (requested !== undefined) ratio = share;
		view.style.setProperty('--split-primary', Math.round(width * share) + 'px');
		edge.setAttribute('aria-valuemin', String(Math.round(min * 100)));
		edge.setAttribute('aria-valuemax', String(Math.round((1 - min) * 100)));
		edge.setAttribute('aria-valuenow', String(Math.round(share * 100)));
	}
	const resize = new ResizeObserver(() => { if (frame) layout(); });
	edge.onpointerdown = (event) => {
		if (event.button !== 0) return;
		edge.setPointerCapture(event.pointerId);
		view.classList.add('is-splitting');
	};
	edge.onpointermove = (event) => {
		if (edge.hasPointerCapture(event.pointerId)) layout((event.clientX - view.getBoundingClientRect().left - GAP / 2) / (view.clientWidth - GAP));
	};
	edge.onlostpointercapture = () => {
		view.classList.remove('is-splitting');
		keepText(RATIO, String(ratio));
	};
	edge.ondblclick = () => { layout(0.5); keepText(RATIO, String(ratio)); };
	edge.onkeydown = (event) => {
		const current = Number(edge.getAttribute('aria-valuenow')) / 100;
		if (event.key === 'ArrowLeft') layout(current - 0.05);
		else if (event.key === 'ArrowRight') layout(current + 0.05);
		else if (event.key === 'Home') layout(0);
		else if (event.key === 'End') layout(1);
		else if (event.key === 'Enter') layout(0.5);
		else return;
		event.preventDefault();
		keepText(RATIO, String(ratio));
	};

	function close() {
		if (!frame) return;
		resize.disconnect();
		visibility.disconnect();
		visible = false;
		shell.set({ chatSplit: null });
		const old = frame;
		frame = secondary = target = null;
		delete old.connectChat;
		old.remove();
		edge.remove();
		tabs.remove();
		view.classList.remove('is-splitting');
		for (const key of ['split', 'stacked', 'secondary']) delete view.dataset[key];
		view.style.removeProperty('--split-primary');
		host.turnOver?.();
	}

	function display() {
		if (!secondary) return;
		if (target) void secondary.open(target);
		else void secondary.newChat();
	}

	function open(id: string | null) {
		callbacks.reveal();
		if (id && id === primary.current()) {
			choose(false);
			primary.focus();
			return;
		}
		target = id;
		choose(true);
		if (frame) return display();
		const child: SplitFrame = document.createElement('iframe');
		frame = child;
		child.className = 'chat-split-frame';
		child.title = t('副对话');
		child.connectChat = (mount) => {
			if (frame !== child) return;
			secondary = mount({
				...host,
				layout: undefined, place: undefined, attention: undefined, closeWhole: undefined, openWhole: undefined,
				split: {
					expand() {
						const current = secondary?.current();
						if (!current) return;
						close();
						callbacks.open(current);
					},
					close,
				},
				attachCurrentContext: (selection) => { if (secondary) callbacks.attach(secondary, selection); },
				followed(next) {
					if (frame !== child) return;
					if (next === primary.current()) {
						queueMicrotask(close);
						return;
					}
					target = next;
					if (visible) shell.set({ chatSplit: next });
					if (!host.listed?.(next)) host.changed?.(next);
				},
			}, { ready: blocksReady(), draw: codeBlockPreview, supports: drawsLanguage, observe: observePluginBlocks });
			callbacks.context();
			display();
		};
		child.src = '/retainnote/window?ai=1&split=1';
		view.dataset.split = '';
		view.append(tabs, edge, child);
		visibility.observe(child);
		resize.observe(view);
		layout();
	}

	document.addEventListener('click', (event) => {
		const button = event.target instanceof Element && event.target.closest<HTMLElement>('#chat-split');
		if (!button) return;
		const items: MenuItem[] = [{ label: t('在分屏新建对话'), icon: SquarePen, action: () => open(null) }];
		if (frame) items.push({ label: t('关闭分屏'), icon: X, action: close });
		const recent = (shell.get().chats ?? []).filter(({ id }) => id !== primary.current() && id !== target).slice(0, 8);
		if (recent.length) items.push('separator', { heading: t('最近的对话') });
		for (const chat of recent) items.push({ label: chat.title || t('新对话'), icon: Columns2, action: () => open(chat.id) });
		showContextMenu(items, button);
	});
	document.addEventListener('retainnote:split-chat', (event) => {
		const id = (event as CustomEvent<{ id: string }>).detail?.id;
		if (id && host.listed?.(id)) open(id);
	});

	// Only chat rows participate. Never take a file, note, text selection or composer drop.
	const stopDrag = () => {
		dragging = false;
		delete view.dataset.splitDrop;
		view.classList.remove('is-dragging-chat');
	};
	document.addEventListener('dragstart', (event) => {
		if (!event.dataTransfer?.types.includes(MIME)) return;
		dragging = true;
		view.classList.add('is-dragging-chat');
	});
	document.addEventListener('dragover', (event) => {
		if (!dragging) return;
		const box = view.getBoundingClientRect();
		const over = !view.hidden && event.clientX > box.left + box.width / 2 && event.clientX < box.right && event.clientY >= box.top && event.clientY < box.bottom;
		if (!over || (event.target instanceof Element && event.target.closest('.ai-composer'))) {
			delete view.dataset.splitDrop;
			return;
		}
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
		view.dataset.splitDrop = t('在右侧分屏打开');
	}, true);
	document.addEventListener('drop', (event) => {
		if (!dragging) return;
		const id = event.dataTransfer?.getData(MIME);
		if (view.hasAttribute('data-split-drop') && id && host.listed?.(id)) {
			event.preventDefault();
			event.stopPropagation();
			open(id);
		}
		stopDrag();
	}, true);
	document.addEventListener('dragend', stopDrag, true);
	document.addEventListener('pointermove', (event) => {
		if (dragging && !event.buttons) stopDrag();
	});

	return {
		primaryChanged(id: string) {
			if (!frame) return;
			if (id === target) close();
			else choose(false);
		},
		removed(id: string) { if (id === target) close(); },
		panel: () => secondary,
	};
}
