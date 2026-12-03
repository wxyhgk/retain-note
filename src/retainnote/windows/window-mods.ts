import { t } from '@blog/i18n/index.mjs';
import { Context } from '@blog/kernel/index.mjs';
import { provideRetainNote, type RetainNoteHost } from '@blog/kernel/retainnote.ts';
import { retainnoteFileUrl } from '@blog/document/file-url.mjs';

import { pluginApi } from '../api/plugins';
import { showToast } from '../common/toast';
import { startMods } from '../mods';

/**
 * 改装 in the AI's window of its own (/retainnote/window): the plugins do not start here, so the mods have a context of
 * their own, with the RetainNote's services as far as this window has them (its slots, its look, a toast, the article
 * open in the RetainNote, what is put in it sent there); what needs the editor here says it is not here. Not with
 * `?safe`.
 */
export async function startWindowMods({ article, open, insert, ask }: { article(): { slug: string; title: string } | null; open(slug: string): void; insert(markdown: string): void; ask(text: string): void }): Promise<void> {
	const notHere = (what: string) => () => {
		throw new Error(t('独立的 AI 窗口里没有{what}', { what }));
	};
	const host: RetainNoteHost = {
		slug: () => article()?.slug ?? null,
		fileUrl: retainnoteFileUrl,
		save: () => {},
		article,
		source: () => null,
		shown: () => article()?.slug ?? null,
		views: { get: () => ({}), save: async () => {} },
		editor: { view: () => null, insert, insertText: insert },
		upload: () => Promise.reject(new Error(t('独立的 AI 窗口里不能上传文件'))),
		trash: () => Promise.reject(new Error(t('独立的 AI 窗口里不能删文件'))),
		toast: (message, options = false) => showToast(message, options),
		notice: () => {},
		pages: { title: () => null, open: async (slug) => open(slug) },
		showPanel: notHere(t('右栏')),
		askAI: ask,
		apps: { frame: notHere(t('小程序')), list: async () => [] },
		api: pluginApi,
	};
	const context = new Context();
	await provideRetainNote(context, host);
	startMods({ safe: new URL(window.location.href).searchParams.has('safe'), into: context });
}
