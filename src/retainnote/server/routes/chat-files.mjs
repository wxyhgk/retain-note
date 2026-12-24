import { createReadStream } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { chatsRootOf } from '../../../articles/bundle-paths.mjs';
import { chatFileView, isPackage } from '../ai/chat-file-view.mjs';
import { refuse, sendFile } from '../api.mjs';
import { openWithDefaultApp, revealInFileManager } from '../system/reveal.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * The files a conversation of the AI panel names, looked at in the panel (ai/panel/FileView.tsx): where the notes are
 * (to say paths from them), a file's text or a folder's entries, a picture or a PDF as itself, shown in Finder, opened
 * with its own app (one the panel cannot show: a PowerPoint, a Keynote; only from this machine: it opens on the Mac, not
 * on the phone that asked). What may be read: chat-file-view.mjs.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'notesRoot' | 'blogRoot' | 'conversations' | 'testing'>} retainnote
 */
export function chatFileRoutes(api, { notesRoot, blogRoot, conversations, testing }) {
	const files = chatFileView({ notesRoot, blogRoot, chatsRoot: chatsRootOf(blogRoot) });
	/** Through 其他设备访问 (remote-access.mjs says so): only the notes' files. */
	const remote = (request) => Boolean(request.headers['x-retainnote-remote']);
	api.get('/chat-files/roots', () => files.roots());
	api.get('/conversations/:id/file', async ({ params, query, request }) => files.look(await conversations.find(params.id), query.get('path') ?? '', { remote: remote(request), encoding: query.get('encoding') }));
	api.get('/conversations/:id/file/raw', async ({ params, query, request, response }) => {
		const found = await files.raw(await conversations.find(params.id), query.get('path') ?? '', { remote: remote(request) });
		response.setHeader('X-Content-Type-Options', 'nosniff');
		// A picture drawn by its own scripts (an SVG opened by itself) runs none.
		if (found.type === 'image/svg+xml') response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
		await sendFile(response, { body: createReadStream(found.path), contentType: found.type, size: found.size, range: null });
	}, { streams: true });
	api.post('/conversations/:id/file/reveal', async ({ params, json, request }) => {
		const { path } = await json();
		const { real } = await files.locate(await conversations.find(params.id), typeof path === 'string' ? path : '', { remote: remote(request) });
		// Browser tests must not open windows on the machine running them.
		// A package (a Keynote, an app) selected in its folder, not opened.
		if (!testing.blog) await revealInFileManager(real, { isDirectory: (await lstat(real)).isDirectory() && !isPackage(real) });
		return { path: real };
	});
	api.post('/conversations/:id/file/open', async ({ params, json, request }) => {
		if (remote(request)) throw refuse(403, t('只能在这台电脑上用默认应用打开'));
		const { path } = await json();
		const where = await files.openable(await conversations.find(params.id), typeof path === 'string' ? path : '', { remote: false });
		// Browser tests must not open programs on the machine running them.
		if (!testing.blog) await openWithDefaultApp(where);
		return { path: where };
	});
}
