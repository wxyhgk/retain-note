// Inspired by Kettu src/main/editors.ts. Clients choose an ID only. No shell,
// PATH lookup, command string, or arbitrary executable supplied by the browser.
import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, win32 } from 'node:path';
import { t } from '@blog/i18n/index.mjs';

const supported = [
	{ id: 'vscode', name: 'Visual Studio Code', win: 'Microsoft VS Code/Code.exe', linux: 'code' },
	{ id: 'vscode-insiders', name: 'Visual Studio Code - Insiders', win: 'Microsoft VS Code Insiders/Code - Insiders.exe', linux: 'code-insiders' },
	{ id: 'cursor', name: 'Cursor', win: 'Cursor/Cursor.exe', linux: 'cursor' },
	{ id: 'sublime', name: 'Sublime Text', win: 'Sublime Text/sublime_text.exe', linux: 'subl' },
	{ id: 'notepad-plus', name: 'Notepad++', win: 'Notepad++/notepad++.exe' },
	{ id: 'notepad', name: 'Notepad' },
	{ id: 'textedit', name: 'TextEdit' },
	{ id: 'zed', name: 'Zed', win: 'Zed/Zed.exe', linux: 'zed' },
	{ id: 'gedit', name: 'gedit', linux: 'gedit' },
];

function candidates(editor, platform, env, home) {
	if (platform === 'win32') {
		if (editor.id === 'notepad' && env.SystemRoot) return [win32.join(env.SystemRoot, 'System32', 'notepad.exe')];
		if (!editor.win) return [];
		const roots = [env.LOCALAPPDATA && win32.join(env.LOCALAPPDATA, 'Programs'), env.ProgramFiles, env['ProgramFiles(x86)']];
		return roots.filter((root) => root && win32.isAbsolute(root)).map((root) => win32.join(root, editor.win));
	}
	if (platform === 'darwin') {
		if (editor.id === 'textedit') return ['/System/Applications/TextEdit.app'];
		if (!editor.linux || editor.id === 'gedit') return [];
		return ['/Applications', join(home, 'Applications')].map((dir) => join(dir, editor.name + '.app'));
	}
	return platform === 'linux' && editor.linux ? ['/usr/bin', '/usr/local/bin', '/snap/bin'].map((dir) => join(dir, editor.linux)) : [];
}

async function usable(path, platform) {
	try {
		const info = await stat(path);
		if (platform === 'darwin') return info.isDirectory();
		await access(path, constants.X_OK);
		return info.isFile();
	} catch {
		return false;
	}
}

async function locate(editor, { platform = process.platform, env = process.env, home = homedir(), available = usable } = {}) {
	for (const path of candidates(editor, platform, env, home)) {
		if (await available(path, platform)) return path;
	}
	return null;
}

export async function installedEditors(options) {
	const found = await Promise.all(supported.map((editor) => locate(editor, options)));
	return supported.flatMap(({ id, name }, i) => found[i] ? [{ id, name }] : []);
}

function start(program, args) {
	return new Promise((resolve, reject) => {
		const child = spawn(program, args, { detached: true, stdio: 'ignore', shell: false, windowsHide: true });
		child.once('error', reject);
		child.once('spawn', () => {
			child.unref();
			resolve();
		});
	});
}

export async function openInEditor(id, path, options = {}) {
	const editor = supported.find((candidate) => candidate.id === id);
	if (!editor) throw Object.assign(new Error(t('不支持这个编辑器')), { statusCode: 400 });
	const app = await locate(editor, options);
	if (!app) throw Object.assign(new Error(t('找不到 {name}，请重新选择编辑器', { name: editor.name })), { statusCode: 404 });
	const launch = options.launch ?? start;
	const mac = (options.platform ?? process.platform) === 'darwin';
	try {
		await launch(mac ? '/usr/bin/open' : app, mac ? ['-a', app, path] : [path]);
	} catch {
		throw Object.assign(new Error(t('无法启动 {name}，请重新选择编辑器', { name: editor.name })), { statusCode: 503 });
	}
}
