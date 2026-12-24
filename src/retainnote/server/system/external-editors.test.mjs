import assert from 'node:assert/strict';
import test from 'node:test';
import { articleFileRoutes } from '../routes/article-files.mjs';
import { installedEditors, openInEditor } from './external-editors.mjs';

test('only installed IDs are public and launching passes one literal absolute target', async () => {
	const launched = [];
	const options = {
		platform: 'win32',
		env: { ProgramFiles: 'C:\\Program Files' },
		available: async (path) => path.endsWith('\\Code.exe'),
		launch: async (program, args) => launched.push([program, args]),
	};
	const path = 'D:\\实验 & 文件\\数据 1.py';
	assert.deepEqual(await installedEditors(options), [{ id: 'vscode', name: 'Visual Studio Code' }]);
	await openInEditor('vscode', path, options);
	assert.deepEqual(launched, [['C:\\Program Files\\Microsoft VS Code\\Code.exe', [path]]]);
	await assert.rejects(openInEditor('C:\\fake.exe', path, options), { statusCode: 400 });
	await assert.rejects(openInEditor('vscode', path, { ...options, available: async () => false }), { statusCode: 404 });
	assert.equal(launched.length, 1);
	await openInEditor('textedit', '/tmp/test file.txt', { ...options, platform: 'darwin', available: async () => true });
	assert.deepEqual(launched[1], ['/usr/bin/open', ['-a', '/System/Applications/TextEdit.app', '/tmp/test file.txt']]);
});

test('remote clients cannot list or launch desktop editors', async () => {
	const routes = new Map();
	const add = (path, route) => routes.set(path, route);
	articleFileRoutes({ get: add, post: add }, { testing: { blog: true } });
	for (const path of ['/external-editors', '/articles/:slug/open']) {
		await assert.rejects(routes.get(path)({ request: { headers: { 'x-retainnote-remote': '1' } } }), { statusCode: 403 });
	}
});
