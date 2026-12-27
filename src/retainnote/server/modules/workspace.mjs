import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { articleBundlePaths } from '../../../articles/bundle-paths.mjs';
import { retainnoteBlogRoot } from '../articles/page-version.mjs';
import { retainnoteSettingsFile } from '../locale-settings.mjs';
import { notesRoot } from '../notes-root.mjs';
import { programEnvOf } from '../program-env.mjs';
import { ownEnv } from '../own-names.mjs';
import { notionRoutes } from '../routes/notion.mjs';
import { upkeepRoutes } from '../routes/upkeep.mjs';
import { webRoutes } from '../routes/web.mjs';

export const workspaceModule = {
	name: 'workspace',
	handoff: { version: 1, methods: {}, functions: ['articleFolder', 'ownUrl', 'programEnv'] },
	requires: ['projectRoot', 'httpServer'],
	provides: [
		'notesRoot', 'blogRoot', 'settingsFile', 'privateRoot', 'testBlogRoot', 'testDriveRoot', 'testing',
		'articleFolder', 'ownUrl', 'programEnv',
	],
	install: installWorkspace,
	routes: [
		{ register: upkeepRoutes, requires: ['blogRoot', 'notesRoot', 'projectRoot', 'testing', 'manager', 'drive'] },
		{ register: webRoutes, requires: ['articles'] },
		{ register: notionRoutes, requires: ['projectRoot', 'blogRoot', 'articles', 'manager', 'databases'] },
	],
};

function installWorkspace({ projectRoot, httpServer }, life) {
	const { notes, blogRoot, settingsFile, privateRoot, testBlogRoot, testDriveRoot, testing } = life.resource('roots', (_, previous) => {
		// Browser tests point the RetainNote at a copy of their fixtures instead of blog/.
		const testBlogRoot = ownEnv('BLOG_DIR') ? resolve(ownEnv('BLOG_DIR')) : null;
		// The author's notes (blog/, apps/, chats/, templates/, settings…), the code being here (notes-root.mjs).
		const notes = notesRoot(projectRoot);
		const blogRoot = retainnoteBlogRoot(projectRoot);
		// A fresh notes folder (a bundled app's first run) has no blog/ yet: make it, or the watcher and the
		// repositories below fail on a folder that is not there.
		if (!previous) mkdirSync(blogRoot, { recursive: true });
		// The author's own folder of files (资料库), chosen once and kept outside git; the browser tests bring their own.
		const testDriveRoot = ownEnv('DRIVE_DIR') ? resolve(ownEnv('DRIVE_DIR')) : null;
		const settingsFile = retainnoteSettingsFile(projectRoot);
		const privateRoot = testBlogRoot ?? notes;
		const testing = previous?.testing ?? { blog: Boolean(testBlogRoot), drive: Boolean(testDriveRoot) };
		return { notes, blogRoot, settingsFile, privateRoot, testBlogRoot, testDriveRoot, testing };
	});
	/** Where this server is, once it listens. */
	const ownUrl = () => {
		const address = httpServer?.address();
		if (!address || typeof address !== 'object') return null;
		const host = address.family === 'IPv6' ? `[${address.address === '::' ? '::1' : address.address}]` : address.address === '0.0.0.0' ? '127.0.0.1' : address.address;
		return `http://${host}:${address.port}/`;
	};
	// The environment of a program the RetainNote runs for an AI (program-env.mjs).
	const programEnv = programEnvOf({ projectRoot, notes, blogRoot, url: ownUrl });
	const articleFolder = slug => articleBundlePaths(blogRoot, slug).directory;
	return { notesRoot: notes, blogRoot, settingsFile, privateRoot, testBlogRoot, testDriveRoot, testing, articleFolder, ownUrl, programEnv };
}
