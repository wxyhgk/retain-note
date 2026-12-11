import { desktopBridge } from '../common/desktop-bridge';

/**
 * The window's bar drags the window (in RetainNote.app): a press anywhere on it that is not on a control —
 * a button, a link, a field — starts the window's native drag, and a double press zooms it, as the system's
 * title bar does. Tauri's own `data-tauri-drag-region` handling is not used for the page's bar: it only counts
 * presses the composed path resolves just so, which left much of the bar (its title, the gaps between its
 * groups) undraggable, and the bar's own buttons blocked the rest. Listening on the bar itself and asking
 * whether the press landed on a control is the whole rule. In a browser there is no window to drag: nothing.
 */
export function barDrag(bar: HTMLElement | null): void {
	if (!bar) return;
	const bridge = desktopBridge();
	if (bridge?.platform === 'electron') {
		// Dragging is the CSS app-region's (retainnote-page.css); a double press zooms the window, as the system's title bar does.
		const onControl = (event: MouseEvent): boolean =>
			(event.target as Element).closest?.('button, a, input, select, textarea, label, [role="button"], [contenteditable]') != null;
		bar.addEventListener('dblclick', (event) => {
			if (onControl(event)) return;
			void bridge.electron.window.toggleMaximize?.().catch(() => {});
		});
		return;
	}
	if (bridge?.platform !== 'tauri' || !bridge.invoke) return;
	const invoke = bridge.invoke;
	const onControl = (event: MouseEvent): boolean =>
		(event.target as Element).closest?.('button, a, input, select, textarea, label, [role="button"], [contenteditable]') != null;
	bar.addEventListener('mousedown', (event) => {
		if (event.button !== 0 || event.detail !== 1 || onControl(event)) return;
		event.preventDefault();
		event.stopPropagation();
		void invoke('plugin:window|start_dragging').catch(() => {});
	});
	bar.addEventListener('dblclick', (event) => {
		if (onControl(event)) return;
		event.preventDefault();
		event.stopPropagation();
		void invoke('plugin:window|internal_toggle_maximize').catch(() => {});
	});
}
