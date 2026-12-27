import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TerminalHost, TerminalUnavailableError } from './terminal-host.mjs';

const crate = fileURLToPath(new URL('../../../../tools/retainnote-terminal', import.meta.url));
const built = existsSync(join(crate, 'target', 'release', 'retainnote-terminal'));
// `true` stands in for cargo: these tests use the program as built and never build it.
const skip = process.platform === 'win32' ? 'uses Unix sh' : built ? false : 'tools/retainnote-terminal is not built (cargo build --release)';

function connect(url) {
	return new Promise((resolve, reject) => {
		const socket = new WebSocket(url, { headers: { origin: 'http://localhost:4321' } });
		socket.binaryType = 'arraybuffer';
		socket.onopen = () => resolve(socket);
		socket.onerror = () => reject(new Error('refused'));
	});
}

test('a ticket opens one shell in the folder it names', { skip, timeout: 15000 }, async (t) => {
	// sh for the shell, not the author's: a zsh with its setup took seconds to start, past the time given on a busy machine.
	const spawnImpl = (command, args, options) => spawn(command, args, { ...options, env: { ...process.env, SHELL: '/bin/sh' } });
	const host = new TerminalHost(crate, { cargo: 'true', spawnImpl });
	t.after(() => host.close());
	const { url } = await host.open(tmpdir(), { RETAINNOTE_ARTICLE: 'note' });
	assert.match(url, /^ws:\/\/127\.0\.0\.1:\d+\/pty\?ticket=[0-9a-f]{64}$/u);

	const socket = await connect(url);
	const decoder = new TextDecoder();
	let output = '';
	const exited = new Promise((resolve) => {
		socket.onmessage = (event) => {
			if (typeof event.data === 'string') resolve(JSON.parse(event.data));
			else output += decoder.decode(event.data, { stream: true });
		};
	});
	socket.send(new TextEncoder().encode('echo "in=$(basename "$PWD") article=$RETAINNOTE_ARTICLE"; exit 0\r'));
	assert.deepEqual(await exited, { type: 'exit', code: 0 });
	assert.match(output, /in=\S+ article=note/u);
	await assert.rejects(connect(url), /refused/u, 'a ticket works once');
});

const executable = process.platform === 'win32' ? 'retainnote-terminal.exe' : 'retainnote-terminal';
const release = join(crate, 'target', 'release', executable);

test('a staged terminal works without Rust, pauses pending output and accepts input while paused', {
	skip: !existsSync(release) && 'build the terminal first', timeout: 60000,
}, async (t) => {
	const stage = await mkdtemp(join(tmpdir(), 'retainnote-pty-'));
	const bin = join(stage, 'target', 'release');
	await mkdir(bin, { recursive: true });
	await copyFile(release, join(bin, executable));
	const windows = process.platform === 'win32';
	const env = { ...process.env, SHELL: windows ? '' : '/bin/sh' };
	const host = new TerminalHost(stage, {
		cargo: join(stage, 'missing-cargo'),
		spawnImpl: (command, args, options) => spawn(command, args, { ...options, env }),
	});
	t.after(async () => {
		host.close();
		await rm(stage, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
	});
	const { url } = await host.open(stage, { RETAINNOTE_TEST_ANSWER: '42', PROMPT: 'RTNREADY$G' });
	const socket = await connect(url);
	const input = text => socket.send(new TextEncoder().encode(text));
	const control = message => socket.send(JSON.stringify(message));
	let bytes = 0;
	let tail = '';
	let resume = false;
	let shellReady;
	const ready = new Promise(resolve => { shellReady = resolve; });
	let paused;
	const full = new Promise(resolve => { paused = resolve; });
	const done = new Promise(resolve => {
		socket.onmessage = ({ data }) => {
			if (typeof data === 'string') return;
			const text = new TextDecoder().decode(data);
			if (text.includes('\x1b[6n')) input('\x1b[1;1R');
			tail = (tail + text).slice(-1500);
			bytes += data.byteLength;
			if (resume) control({ type: 'ack', bytes: data.byteLength });
			if (tail.includes('RTNREADY')) shellReady();
			if (bytes >= 128 * 1024) paused();
			if (tail.includes('finished-42')) resolve();
		};
	});
	control({ type: 'flow' });
	control({ type: 'resize', cols: 110, rows: 35 });
	// ConPTY's initial cursor query must be answered before the first line of input.
	if (windows) await ready;
	const log = 'x'.repeat(92);
	input(windows ? '@for /L %i in (1,1,2400) do @echo %i' + log + '\r'
		: 'i=0; while [ $i -lt 2400 ]; do echo "${i}' + log + '"; i=$((i+1)); done\r');
	await full;
	await new Promise(resolve => setTimeout(resolve, 200));
	const held = bytes;
	assert.ok(held < (128 + 16) * 1024);
	control({ type: 'resize', cols: 120, rows: 30 });
	input(windows ? 'echo finished-%RETAINNOTE_TEST_ANSWER%\r' : 'echo finished-$RETAINNOTE_TEST_ANSWER\r');
	await new Promise(resolve => setTimeout(resolve, 150));
	assert.equal(bytes, held);
	resume = true;
	control({ type: 'ack', bytes: held });
	await done;
	assert.ok(bytes > 200000);
	input('exit\r');
	socket.close();
});

test('without Rust the terminal says how to get it', async () => {
	const host = new TerminalHost(crate, { cargo: join(tmpdir(), 'no-cargo-here') });
	await assert.rejects(host.open(tmpdir()), (error) => error instanceof TerminalUnavailableError && /rustup\.rs/u.test(error.message));
});

test('a terminal program that says something else first, or exits at once, is an error, not the server’s end', async (t) => {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-terminal-'));
	// Never failing (something of the test's may still be writing there; node:test skips the cleanups after one
	// that throws, and what they close would keep the file's process going).
	t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((error) => console.warn(`[test] ${error.message}`)));
	// Stand in for the bundled binary on Windows as well as Unix.
	const fixture = (script) => new TerminalHost(folder, {
		binary: process.execPath,
		spawnImpl: (command, args, options) => spawn(command, ['-e', script], options),
	});
	const host = fixture('console.log("warning: something"); setTimeout(() => {}, 5000);');
	t.after(() => host.close());
	await assert.rejects(host.open(tmpdir()), /没有报告端口/u);
	await assert.rejects(fixture('process.exit(0)').open(tmpdir()), TerminalUnavailableError);
});
