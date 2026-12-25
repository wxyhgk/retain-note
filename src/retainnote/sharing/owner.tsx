import { createRoot } from 'react-dom/client';
import { t } from '@blog/i18n/index.mjs';
import { PageChannel, nameKey } from './channel';
import { LivePage } from './LivePage';

export async function openSharing(slug: string) {
	if (document.querySelector('dialog.rn-dialog')) return;
	const dialog = document.createElement('dialog');
	dialog.className = 'rn-dialog';
	dialog.setAttribute('aria-label', t('共享页面'));
	const channel = new PageChannel({ slug }, localStorage.getItem(nameKey) || t('所有者'));
	const root = createRoot(dialog);
	document.body.append(dialog);
	const finished = new Promise<void>(resolve => dialog.addEventListener('close', () => {
		root.unmount();
		dialog.remove();
		resolve();
	}, { once: true }));
	function exit() {
		if (channel.state().dirty && !confirm(t('还有未同步的正文，离开将丢失这些内容。仍要离开？'))) return;
		dialog.close();
	}
	dialog.addEventListener('cancel', event => { event.preventDefault(); exit(); });
	dialog.addEventListener('keydown', event => event.stopPropagation());
	dialog.addEventListener('click', event => {
		if (event.target === dialog || (event.target as HTMLElement).classList.contains('rn-center')) exit();
	});
	root.render(<LivePage channel={channel} exit={exit} />);
	dialog.showModal();
	await finished;
}
