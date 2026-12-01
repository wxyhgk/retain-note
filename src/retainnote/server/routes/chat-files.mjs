import { createReadStream } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { chatsRootOf } from '../../../articles/bundle-paths.mjs';
import { chatFileView } from '../ai/chat-file-view.mjs';
import { sendFile } from '../api.mjs';
import { revealInFileManager } from '../system/reveal.mjs';

/**
 * The files a conversation of the AI panel names, looked at in the panel (ai/panel/FileView.tsx): where the notes are
 * (to say paths from them), a file's text or a folder's entries, a picture or a PDF as itself, shown in Finder. What may
 * be read: chat-file-view.mjs.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {import('./index.mjs').RetainNote} retainnote
 */
export function chatFileRoutes(api, { notesRoot, blogRoot, conversations, testing }) {
	const files = chatFileView({ notesRoot, blogRoot, chatsRoot: chatsRootOf(blogRoot) });
	/** Through 其他设备访问 (remote-access.mjs says so): only the notes' files. */
	const remote = (request) => Boolean(request.headers['x-retainnote-remote']);
	api.get('/chat-files/roots', () => files.roots());
	api.get('/conversations/:id/file', async ({ params, query, request }) => files.look(await conversations.find(params.id), query.get('path') ?? '', { remote: remote(request) }));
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
		if (!testing.blog) await revealInFileManager(real, { isDirectory: (await lstat(real)).isDirectory() });
		return { path: real };
	});
}
