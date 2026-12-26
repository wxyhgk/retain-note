/** Run with the packaged node against an installed (or extracted) application. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const root = join(dirname(process.execPath), 'retainnote');
const bin = join(root, 'bin');
const cli = join(bin, 'retainnote.mjs');
assert.ok(existsSync(cli), 'Run with resources/node from the desktop build');
const scratch = mkdtempSync(join(tmpdir(), 'retainnote-tools-'));
const notes = join(scratch, '笔记 库');
const blog = join(notes, 'blog');
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(RETAINNOTE_|NODE_|PATH$)/i.test(key)));
Object.assign(env, {
	PATH: process.platform === 'win32' ? join(process.env.SystemRoot, 'System32') : '/usr/bin:/bin',
	E2E_ISOLATED: '1', RETAINNOTE_NOTES_DIR: notes, RETAINNOTE_BLOG_DIR: blog,
	RETAINNOTE_DRIVE_DIR: join(scratch, 'drive'), RETAINNOTE_RUNTIME_ROOT: join(scratch, 'runtime'),
	RETAINNOTE_URL: 'http://127.0.0.1:49991', RETAINNOTE_MCP_PANEL_READ_ONLY: '1',
});

function run(args, input = '') {
	const r = spawnSync(process.execPath, args, {
		cwd: scratch, env, encoding: 'utf8', input, windowsHide: true, timeout: 45_000,
	});
	if (r.error) throw r.error;
	assert.equal(r.status, 0, r.stderr || r.stdout);
	// A failed plugin import can silently disable a preview while the CLI exits 0.
	assert.doesNotMatch(r.stderr, /\[plugins\]|ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING|ERR_MODULE_NOT_FOUND|Stripping types/iu);
	return r.stdout;
}

const command = (...args) => JSON.parse(run([cli, ...args]));
const slug = 'cli-acceptance';
try {
	mkdirSync(blog, { recursive: true });
	writeFileSync(join(scratch, 'body.md'), '初稿正文\n');
	writeFileSync(join(scratch, 'edits.json'), JSON.stringify([{ old: '初稿正文', new: '修订正文' }]));
	assert.equal(command('create-page', '--title', '安装验收', '--slug', slug, '--body', '@body.md').slug, slug);
	assert.match(command('read-page', '--slug', slug).source, /初稿正文/u);
	assert.equal(command('edit-page', '--slug', slug, '--edits', '@edits.json').changed, 1);
	assert.equal(command('check-page', '--slug', slug).ok, true);
	assert.match(JSON.stringify(command('preview-page', '--slug', slug).blocks), /修订正文/u);
	assert.ok(command('list-templates').templates.length);
	assert.equal(command('tell-author', '--title', '仅预览').dryRun, true);

	const requests = [
		{ id: 1, method: 'tools/list', params: {} },
		{ id: 2, method: 'tools/call', params: { name: 'read_page', arguments: { slug } } },
	];
	const input = requests.map(msg => JSON.stringify({ jsonrpc: '2.0', ...msg })).join('\n') + '\n';
	const replies = run([join(bin, 'retainnote-mcp.mjs')], input).trim().split(/\r?\n/u).map(line => JSON.parse(line));
	const names = replies.find(r => r.id === 1).result.tools.map(tool => tool.name);
	assert.ok(names.includes('read_page'));
	for (const name of ['create_page', 'edit_page', 'check_widgets', 'tell_author']) assert.ok(!names.includes(name));
	const read = replies.find(r => r.id === 2).result;
	assert.equal(read.isError, false, JSON.stringify(read));
	assert.match(read.structuredContent.source, /修订正文/u);

	// The package must carry the driver even on build machines without Chrome.
	run(['--input-type=module', '-e', "import {createRequire} from 'node:module'; if(!createRequire(process.argv[1])('playwright-core').chromium) process.exitCode=1", cli]);
	if (process.argv.includes('--browser')) {
		const fence = '\x60\x60\x60';
		writeFileSync(join(scratch, 'widget.md'), [fence + 'widget', '<p>组件验收</p>', fence, ''].join('\n'));
		command('update-page', '--slug', slug, '--body', '@widget.md');
		const [widget] = command('check-widgets', '--slug', slug).widgets;
		assert.deepEqual(widget.errors, []);
		assert.equal(widget.shows.text, '组件验收');
	}
	console.log('Installed CLI write, edit, preview, panel MCP read and browser driver passed');
} finally {
	rmSync(scratch, { recursive: true, force: true, maxRetries: 4 });
}
