// AI 问答 uses the existing editor, file viewer and terminal. Tabs own references to them, never a second editor or shell.
import { t } from '@blog/i18n/index.mjs';
import { fileView, type FileDock } from '../ai/panel/file-view-state';
import { forget, keep, kept } from '../common/kept';
import { shell as shellState } from '../shell/shell-state';
import type { ToolsStartProps } from './ToolsStart';
import { mountToolBar } from './WorkbenchTools';
import { closeTool, emptyTools, MIN_CHAT, MIN_TOOLS, openTool, readTools, saveTools, toggleTools, toolWidth, type Tools } from './workbench-tools-state';

export type NoteBesideParts = {
	shell: HTMLElement;
	open(slug: string): Promise<boolean>;
	pickNote(): Promise<string | null>;
	title(slug: string): string;
	showPage(): void;
	lendTerminal(lent: boolean): void;
	/** The conversation shown (its changed files, its folder). */
	store: ToolsStartProps['store'];
	showSidePanel(): void;
};

const START = { kind: 'start' } as const;

const key = (id: string) => `retainnote.workbench-tools.${id}`;

export function createNoteBeside({ shell, open, showPage, pickNote, title, lendTerminal, store, showSidePanel }: NoteBesideParts) {
	const main = shell.querySelector<HTMLElement>('.workspace-main')!;
	const columns = shell.querySelector<HTMLElement>('.article-columns')!;
	const bar = document.createElement('div');
	bar.className = 'note-beside-bar';
	const preview = document.createElement('div');
	preview.className = 'workbench-file';
	const start = document.createElement('div');
	start.className = 'workbench-start';
	// In the file view's own host: a file's row in it is heard as one in the conversation is.
	preview.append(start);
	const edge = document.createElement('div');
	edge.className = 'note-beside-edge';
	edge.tabIndex = 0;
	edge.setAttribute('role', 'separator');
	edge.setAttribute('aria-orientation', 'vertical');
	edge.setAttribute('aria-label', t('调整辅助面板宽度'));
	edge.title = t('拖动调整宽度，双击恢复');
	columns.prepend(edge, bar, preview);

	const terminal = shell.querySelector<HTMLElement>('#side-terminal')!;
	const home = terminal.parentElement!;
	const next = terminal.nextSibling;
	const resume = document.createElement('button');
	resume.type = 'button';
	resume.className = 'workbench-terminal-resume';
	resume.textContent = t('启动终端');
	resume.addEventListener('click', showTerminal);
	columns.append(resume);

	let state = emptyTools();
	let chat: string | null = null;
	let enabled = false;
	let narrow = false;
	let pending: Promise<boolean> | null = null;
	const recent = new Map<string, Tools>();
	const active = () => !enabled || state.folded ? undefined : state.start ? START : state.tabs[state.selected];

	function remember() {
		if (!chat) return;
		if (!state.tabs.length && state.width === null) {
			recent.delete(chat);
			forget(key(chat));
			return;
		}
		// In-memory tabs also keep the step's diff for a few recent conversations.
		recent.delete(chat);
		recent.set(chat, state);
		if (recent.size > 12) recent.delete(recent.keys().next().value!);
		keep(key(chat), saveTools(state));
	}
	window.addEventListener('pagehide', remember);

	const dock: FileDock = {
		target: preview,
		open(stack) {
			const request = stack.at(-1)!;
			if ((request.askedIn ?? request.conversation) !== chat) return;
			void change(openTool(state, { kind: 'file', stack, place: {} }));
		},
		close: () => { if (active()?.kind === 'file') remove(state.selected); },
	};

	const render = mountToolBar(bar, start, store, {
		title,
		async pick() {
			const before = chat;
			const slug = await pickNote();
			if (slug && enabled && before === chat) void show(slug);
		},
		terminal: showTerminal,
		select: index => {
			if (state.tabs[index]?.kind === 'terminal') showTerminal();
			else if (index !== state.selected || state.start) void change({ ...state, selected: index, start: false });
		},
		close: remove,
		start: showStart,
		sidePanel() {
			toggle();
			showSidePanel();
		},
		maximize() {
			state = { ...state, maximized: !state.maximized };
			place();
			draw();
			remember();
		},
		expand,
	});

	function draw() {
		render(state, narrow);
		const toolsOpen = Boolean(active());
		if (shellState.get().toolsOpen !== toolsOpen) shellState.set({ toolsOpen });
	}

	function place() {
		if (!active()) {
			delete shell.dataset.workbenchFull;
			main.style.gridTemplateColumns = '';
			return;
		}
		const room = main.clientWidth;
		const small = room < MIN_CHAT + MIN_TOOLS;
		const full = small || state.maximized;
		const width = toolWidth(room, state.width);
		shell.toggleAttribute('data-workbench-full', full);
		main.style.gridTemplateColumns = full ? 'minmax(0, 1fr)' : `minmax(0, 1fr) ${width}px`;
		edge.setAttribute('aria-valuemin', String(MIN_TOOLS));
		edge.setAttribute('aria-valuemax', String(Math.max(MIN_TOOLS, room - MIN_CHAT)));
		edge.setAttribute('aria-valuenow', String(width));
		if (narrow !== small) {
			narrow = small;
			draw();
		}
	}
	new ResizeObserver(place).observe(main);

	function resize(width: number | null) {
		state = { ...state, width: width === null ? null : toolWidth(main.clientWidth, width) };
		place();
	}
	edge.addEventListener('pointerdown', event => {
		if (event.button !== 0) return;
		event.preventDefault();
		edge.setPointerCapture(event.pointerId);
		columns.classList.add('is-resizing');
		const right = main.getBoundingClientRect().right;
		const move = (moved: PointerEvent) => resize(right - moved.clientX);
		edge.addEventListener('pointermove', move);
		edge.addEventListener('lostpointercapture', () => {
			columns.classList.remove('is-resizing');
			edge.removeEventListener('pointermove', move);
			remember();
		}, { once: true });
	});
	edge.addEventListener('dblclick', () => {
		resize(null);
		remember();
	});
	edge.addEventListener('keydown', event => {
		if (event.key === 'Home') resize(null);
		else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') resize(columns.offsetWidth + (event.key === 'ArrowLeft' ? 24 : -24) * (event.shiftKey ? 4 : 1));
		else return;
		event.preventDefault();
		remember();
	});

	function address(slug: string | null) {
		const url = new URL(window.location.href);
		if (url.searchParams.get('note') === slug) return;
		if (slug) url.searchParams.set('note', slug);
		else url.searchParams.delete('note');
		history.replaceState(history.state, '', url);
	}

	// ResizeObserver in terminal.ts starts a shell the first time it has a size. A restored tab after reload
	// must wait for an explicit click. Moving the same element preserves the existing xterm and its connection.
	function placeTerminal(on: boolean, start: boolean) {
		const lent = terminal.parentElement === columns;
		const show = on && (start || lent || Boolean(terminal.querySelector('#terminal-screen')?.hasAttribute('data-state')));
		resume.hidden = !on || show;
		if (show === lent) return;
		if (show) {
			columns.append(terminal);
			terminal.setAttribute('aria-label', t('终端（与页面共用）'));
			terminal.removeAttribute('aria-labelledby');
		} else {
			home.insertBefore(terminal, next);
			terminal.removeAttribute('aria-label');
			terminal.setAttribute('aria-labelledby', 'side-tab-terminal');
		}
		lendTerminal(show);
	}

	function showTerminal() {
		void change(openTool(state, { kind: 'terminal' }), true);
		terminal.querySelector<HTMLElement>('.xterm-helper-textarea')?.focus();
	}

	function focusStart() {
		requestAnimationFrame(() => start.querySelector<HTMLElement>('button:enabled')?.focus({ preventScroll: true }));
	}

	function showStart() {
		void change({ ...state, start: true, folded: false });
		focusStart();
	}

	/** Its button at the window's corner (TopBar.tsx), and the one in its own bar. */
	function toggle() {
		void change(toggleTools(state));
		if (state.start) focusStart();
	}

	function remove(index: number) {
		void change(closeTool(state, index));
	}

	function show(slug: string) {
		const tab = active();
		if (tab?.kind === 'note' && tab.slug === slug) return pending ?? Promise.resolve(true);
		return change(openTool(state, { kind: 'note', slug }));
	}

	function expand() {
		if (active()?.kind === 'note' && !pending) showPage();
	}

	function showing() {
		return shell.dataset.view === 'chat' && active()?.kind === 'note';
	}

	async function change(to: Tools, startTerminal = false): Promise<boolean> {
		const before = active();
		state = to;
		const tab = active();
		if (tab) shell.dataset.workbenchTool = tab.kind;
		else delete shell.dataset.workbenchTool;
		shell.toggleAttribute('data-note-beside', tab?.kind === 'note');
		address(tab?.kind === 'note' ? tab.slug : null);
		place();
		draw();
		placeTerminal(tab?.kind === 'terminal', startTerminal);
		fileView.set({ dock: enabled ? dock : undefined, stack: tab?.kind === 'file' ? tab.stack : [], place: tab?.kind === 'file' ? tab.place : undefined });
		remember();
		if (before === tab) return pending ?? true;
		pending = null;
		if (tab?.kind !== 'note') return true;
		// ArticleSession handles unsaved changes, review, stale fetches and block-based reading positions.
		// Do not label an old editor as the new note if the save or the open was refused.
		const request = pending = open(tab.slug);
		const opened = await request;
		if (pending !== request) return false;
		pending = null;
		if (!opened) {
			// Revert to the previous tab. Never try opening every remaining note after a failed save.
			const left = closeTool(state, state.selected);
			const selected = before && before.kind !== 'start' ? left.tabs.indexOf(before) : -1;
			void change(before?.kind === 'start' ? { ...left, start: true } : selected >= 0 ? { ...left, selected } : { ...left, folded: left.tabs.length > 0 });
			return false;
		}
		draw();
		return true;
	}

	/** A chat change, or the whole page lent back to the editor. Leave the tab set intact for next time. */
	function follow(on: boolean, id: string | null) {
		if (on === enabled && (!on || id === chat)) return;
		remember();
		const starting = enabled && !chat ? active() : null;
		const existing = !enabled ? fileView.get().stack : [];
		const first = existing[0];
		enabled = on;
		if (!on) pending = null;
		chat = on ? id : null;
		const oldWidth = kept<number | null>('retainnote.note-beside', null, Number.isFinite);
		let tools = chat ? recent.get(chat) ?? readTools(kept(key(chat), null), chat, oldWidth) : emptyTools(oldWidth);
		// An address with ?note= can arrive before its conversation has loaded (main.ts).
		if (on && starting?.kind === 'note') tools = openTool(tools, starting);
		// Opened in a conversation not begun: still open once what is said first gives it its name.
		else if (on && starting?.kind === 'start') tools = { ...tools, start: true, folded: false };
		else if (on && first && (first.askedIn ?? first.conversation) === chat) tools = openTool(tools, { kind: 'file', stack: existing, place: {} });
		void change(tools);
	}

	return { show, expand, showing, follow, draw, showTerminal, toggle };
}
