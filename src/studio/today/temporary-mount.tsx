// temporary until studio/layout: this whole file goes at the merge (the layout's TodayView and StatusLine show these).
import { createRoot, type Root } from 'react-dom/client';

import { t } from '@blog/i18n/index.mjs';
import type { TodayHost } from './today-host.ts';
import { StatusBar } from './StatusBar.tsx';
import { TodayDashboard } from './TodayDashboard.tsx';

/**
 * 今天 and the status line on main's layout, to see and test them before the new layout has a place for them: 今天 in
 * the middle in place of the editor (⌘K 「今天」, or `?today` in the address), gone again when anything else is shown;
 * the status line at the foot of the middle column, always.
 */
export function mountTodayForNow(shell: HTMLElement, { showEditor, current }: { showEditor(): void; current: { subscribe(listener: () => void): () => void; get(): { view: string; title: string } } }) {
	const column = shell.querySelector<HTMLElement>('.workspace-main')!;
	const editorPanel = shell.querySelector<HTMLElement>('.editor-panel')!;
	const page = document.createElement('section');
	page.id = 'today-view';
	page.setAttribute('aria-label', t('今天'));
	page.hidden = true;
	page.style.cssText = 'flex: 1; min-height: 0; overflow-y: auto; background: var(--surface);';
	editorPanel.after(page);
	const line = document.createElement('footer');
	line.style.cssText = 'flex: none; border-top: 1px solid var(--studio-hairline); background: var(--surface);';
	column.append(line);
	createRoot(line).render(<StatusBar />);

	let root: Root | null = null;
	let seen = current.get();
	const hide = () => {
		if (!root) return;
		root.unmount();
		root = null;
		page.hidden = true;
		editorPanel.style.display = '';
	};
	const show = () => {
		showEditor();
		seen = current.get();
		editorPanel.style.display = 'none';
		page.hidden = false;
		page.scrollTop = 0;
		if (!root) {
			root = createRoot(page);
			root.render(<TodayDashboard />);
		}
	};
	// Anything else shown (another view, another page): 今天 gone.
	current.subscribe(() => {
		const now = current.get();
		if (now.view !== seen.view || now.title !== seen.title) hide();
		seen = now;
	});
	return {
		show,
		hide,
		/** What 今天 opens in its place, 今天 gone first (even when it is the page already open); a dialog over it, not. */
		wrap: (host: TodayHost): TodayHost =>
			Object.fromEntries(Object.entries(host).map(([name, run]) => [name, name === 'openMemory' ? run : (...args: unknown[]) => (hide(), (run as (...args: unknown[]) => void)(...args))])) as TodayHost,
	};
}
