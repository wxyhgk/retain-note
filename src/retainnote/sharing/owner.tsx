import { createRoot } from 'react-dom/client';
import { t } from '@blog/i18n/index.mjs';
import { PageChannel, nameKey } from './channel';
import { LivePage } from './LivePage';

type Binding = { flush(): Promise<boolean>; destroy(): void };
let current: { close: () => Promise<boolean>; settings: () => void } | undefined;

export const isSharing = () => !!current;
export const closeSharing = () => current?.close() ?? Promise.resolve(true);
export const showSettings = () => current?.settings();

/** Own only the collaboration controls. The document, selection, title and shortcuts
 * remain in the regular Milkdown editor for the entire lifetime of this channel. */
export async function openSharing(slug: string, bind: (channel: PageChannel) => Binding, automatic = false) {
	if (current) { if (!automatic) showSettings(); return; }
	const share = document.querySelector<HTMLElement>('#share-page');
	const columns = document.querySelector<HTMLElement>('.article-columns');
	if (!share || !columns) return;
	const host = document.createElement('div');
	host.dataset.pageShare = slug;
	share.before(host);
	const channel = new PageChannel({ slug }, localStorage.getItem(nameKey) || t('所有者'));
	const root = createRoot(host);
	let finish!: () => void;
	const done = new Promise<void>(resolve => { finish = resolve; });
	let leaving: Promise<boolean> | undefined;
	let binding: Binding | undefined;
	let editor: ReturnType<PageChannel['editor']>;
	const unsubscribe = channel.subscribe(() => {
		const info = channel.state();
		const next = channel.editor();
		if (!next || info.ended || info.role !== 'owner' || next === editor) return;
		editor = next;
		binding?.destroy();
		binding = bind(channel);
	});

	const flush = () => binding?.flush() ?? channel.flush();
	async function leave() {
		const synced = await flush();
		const state = channel.state();
		if ((!synced || state.dirty) && !(state.ended && confirm(t('还有未同步的正文，离开将丢失这些内容。仍要离开？')))) {
			channel.patch({ error: state.writebackError || t('尚未保存，请检查连接后重试。') });
			return false;
		}
		current = undefined;
		unsubscribe();
		binding?.destroy();
		root.unmount();
		host.remove();
		finish();
		return true;
	}
	function close() {
		return leaving ??= leave().finally(() => { leaving = undefined; });
	}
	let requests = automatic ? 0 : 1;
	const render = () => root.render(<LivePage channel={channel} owner={{ columns, requests, close, flush }} />);
	current = { close, settings: () => { requests++; render(); } };
	render();
	await done;
}
