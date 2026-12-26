import { createRoot } from 'react-dom/client';
import { t } from '@blog/i18n/index.mjs';
import { PageChannel, nameKey } from './channel';
import { LivePage } from './LivePage';

let current: { close: () => Promise<boolean>; settings: () => void } | undefined;

export const isSharing = () => !!current;
export const closeSharing = () => current?.close() ?? Promise.resolve(true);

export async function openSharing(slug: string) {
	if (current) { current.settings(); return; }
	const panel = document.querySelector<HTMLElement>('.article-columns > .editor-panel');
	if (!panel) return;
	const dialog = document.createElement('dialog');
	dialog.className = 'rn-dialog';
	dialog.setAttribute('aria-label', t('共享页面'));
	const host = document.createElement('div');
	host.dataset.pageShare = slug;
	const channel = new PageChannel({ slug }, localStorage.getItem(nameKey) || t('所有者'));
	const root = createRoot(host);
	dialog.append(host);
	document.body.append(dialog);
	let finish!: () => void;
	const done = new Promise<void>(resolve => { finish = resolve; });
	let leaving: Promise<boolean> | undefined;
	async function leave() {
		// The host can also request a page switch. Never silently discard unsent work.
		const synced = await channel.flush();
		const state = channel.state();
		if ((!synced || state.dirty) && !(state.ended && confirm(t('还有未同步的正文，离开将丢失这些内容。仍要离开？')))) {
			channel.patch({ error: state.writebackError || t('尚未保存，请检查连接后重试。') });
			return false;
		}
		current = undefined;
		root.unmount();
		host.remove();
		dialog.close();
		dialog.remove();
		finish();
		return true;
	}
	function close() {
		return leaving ??= leave().finally(() => { leaving = undefined; });
	}
	function switchMode(compact: boolean) {
		if (compact) {
			dialog.append(host);
			if (!dialog.open) dialog.showModal();
		} else {
			dialog.close();
			panel!.append(host);
			// The invitation is modal. Collaborative writing occupies the document column.
			requestAnimationFrame(() => host.querySelector<HTMLElement>('.rn-source [contenteditable]')?.focus({ preventScroll: true }));
		}
	}
	current = { close, settings: () => host.querySelector<HTMLButtonElement>('.rn-share-settings')?.click() };
	dialog.addEventListener('cancel', event => { event.preventDefault(); void close(); });
	host.addEventListener('keydown', event => {
		event.stopPropagation();
		if (event.key === 's' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			void channel.flush();
		}
	});
	dialog.addEventListener('click', event => {
		if (event.target === dialog || (event.target as HTMLElement).classList.contains('rn-center')) void close();
	});
	root.render(<LivePage channel={channel} exit={() => void close()} switchMode={switchMode} />);
	await done;
}
