import type { FilePlace, FileRequest } from '../ai/panel/file-view-state.ts';

export type ToolTab =
	| { kind: 'note'; slug: string }
	| { kind: 'file'; stack: FileRequest[]; place: FilePlace }
	| { kind: 'terminal' };

export type Tools = {
	tabs: ToolTab[];
	selected: number;
	/** What can be opened is shown (ToolsStart.tsx), in place of the tab selected or with no tab yet. Not kept over a reload. */
	start: boolean;
	folded: boolean;
	maximized: boolean;
	width: number | null;
};

export function emptyTools(width: number | null = null): Tools {
	return { tabs: [], selected: -1, start: false, folded: false, maximized: false, width };
}

export function toolKey(tab: ToolTab): string {
	if (tab.kind === 'terminal') return tab.kind;
	if (tab.kind === 'note') return `note:${tab.slug}`;
	// A child's relative path is relative to the child, not the chat showing its result.
	const root = tab.stack[0]!;
	return `file:${root.conversation}:${root.path}`;
}

export function openTool(state: Tools, tab: ToolTab): Tools {
	const key = toolKey(tab);
	const tabs = state.tabs.slice();
	const existing = tabs.findIndex(each => toolKey(each) === key);
	const selected = existing < 0 ? tabs.length : existing;
	tabs[selected] = tab;
	return { ...state, tabs, selected, start: false, folded: false };
}

export function closeTool(state: Tools, index: number): Tools {
	if (!state.tabs[index]) return state;
	const tabs = state.tabs.filter((_, at) => at !== index);
	if (!tabs.length) return emptyTools(state.width);
	// Left of the active tab: keep the same tab. On it: prefer the next one, then the previous one.
	const selected = Math.min(tabs.length - 1, index < state.selected ? state.selected - 1 : state.selected);
	return { ...state, tabs, selected };
}

/** The panel's one button: shut when it shows anything, else open as it was left, or on what can be opened. */
export function toggleTools(state: Tools): Tools {
	const shown = !state.folded && (state.start || state.tabs.length > 0);
	if (shown) return { ...state, start: false, folded: state.tabs.length > 0 };
	return { ...state, start: state.tabs.length === 0, folded: false };
}

export const MIN_TOOLS = 320;
export const MIN_CHAT = 360;

export function toolWidth(room: number, requested: number | null): number {
	return room < MIN_CHAT + MIN_TOOLS ? room : Math.round(Math.max(MIN_TOOLS, Math.min(requested ?? room / 2, room - MIN_CHAT)));
}

/** Only references and reading positions go to storage. In particular never persist a tool's before/after texts. */
export function saveTools(state: Tools): Tools {
	return { ...state, start: false, tabs: state.tabs.map(tab => {
		if (tab.kind !== 'file') return tab;
		const stack = tab.stack.map(({ diff, cwd, ...ref }) => ({ ...ref, cwd: '' }));
		const place = tab.place.mode === 'diff' && !stack.at(-1)?.changes ? {} : tab.place;
		return { kind: 'file', stack, place };
	}) };
}

function validTab(tab: ToolTab, id: string): boolean {
	if (!tab) return false;
	if (tab.kind === 'terminal') return true;
	if (tab.kind === 'note') return typeof tab.slug === 'string' && Boolean(tab.slug);
	if (tab.kind !== 'file' || !Array.isArray(tab.stack) || !tab.stack.length || !tab.place || typeof tab.place !== 'object') return false;
	return tab.stack.every(file => file && typeof file.path === 'string' && typeof file.conversation === 'string' &&
		(file.askedIn ?? file.conversation) === id && typeof file.cwd === 'string' && !file.diff &&
		(!file.lines || Number.isInteger(file.lines.from) && Number.isInteger(file.lines.to)));
}

/** Ignore stale, cross-conversation or malformed storage. Empty tabs can still carry a width. */
export function readTools(raw: unknown, id: string, fallback: number | null = null): Tools {
	const value = raw as Tools | null;
	if (!value || !Array.isArray(value.tabs) || !value.tabs.every(tab => validTab(tab, id))) return emptyTools(fallback);
	const width = Number.isFinite(value.width) && value.width! >= MIN_TOOLS ? value.width : null;
	if (!value.tabs.length) return emptyTools(width);
	const selected = Number.isInteger(value.selected) && value.tabs[value.selected] ? value.selected : 0;
	return { tabs: value.tabs, width, selected, start: false, folded: value.folded === true, maximized: value.maximized === true };
}
