import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';

/** A second navigation on the same Electron WebContents can abort the first
 * and report that cancellation to the second caller too. Keep startup loads
 * in order while letting the server warm up independently of the window. */
export function startupNavigation() {
	let tail = Promise.resolve();
	return (load: () => Promise<void>): Promise<void> => {
		const done = tail.then(load);
		// Preserve the current failure for its caller, but allow retry and recovery.
		tail = done.catch(() => {});
		return done;
	};
}

export const READY_PREFIX = 'RetainNote: ';
type ShellSpawner = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

export function parseReadyUrl(line: string): URL | null {
	if (!line.startsWith(READY_PREFIX)) return null;
	try {
		const url = new URL(line.slice(READY_PREFIX.length).trim());
		if (!['http:', 'https:'].includes(url.protocol)) return null;
		if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname)) return null;
		return url;
	} catch {
		return null;
	}
}

/** Builds a fast startup environment without evaluating any shell configuration. */
export function fastEnvironment(env: NodeJS.ProcessEnv, cachedPath?: string | null): NodeJS.ProcessEnv {
	const home = env.HOME;
	const folders = [
		...(home ? [join(home, '.local/bin'), join(home, '.cargo/bin'), join(home, '.volta/bin'), join(home, '.asdf/shims'), join(home, '.nvm/current/bin')] : []),
		'/opt/homebrew/bin',
		'/usr/local/bin',
		...(cachedPath ? [cachedPath] : []),
		env.PATH ?? '',
	].filter(Boolean);
	return { ...env, PATH: [...new Set(folders.join(delimiter).split(delimiter).filter(Boolean))].join(delimiter) };
}

export function resolveNodeExecutable(environment: NodeJS.ProcessEnv): string | null {
	const home = environment.HOME;
	const candidates = [
		'/opt/homebrew/bin/node',
		'/usr/local/bin/node',
		...(home ? [
			join(home, '.volta/bin/node'),
			join(home, '.asdf/shims/node'),
			join(home, '.nvm/current/bin/node'),
		] : []),
		...(environment.PATH ?? '').split(delimiter).filter(Boolean).map((folder) => join(folder, 'node')),
	];
	return candidates.flatMap((file) => [file, file + '.exe']).find((file) => existsSync(file)) ?? null;
}

/** Resolves a login-shell PATH in the background and returns only PATH, never the shell's secrets. */
export function readLoginPath(
	shellPath: string,
	env: NodeJS.ProcessEnv,
	timeoutMs = 30_000,
	spawnShell: ShellSpawner = spawn as ShellSpawner,
): Promise<string | null> {
	return new Promise((resolve) => {
		const marker = `retainnote-login-path-${Date.now()}-${Math.random().toString(16).slice(2)}`;
		let child: ChildProcess;
		try {
			child = spawnShell(shellPath, ['-lic', `printf '\\0${marker}\\0'; printf '%s' "$PATH"`], {
				env,
				stdio: ['ignore', 'pipe', 'ignore'],
				windowsHide: true,
			});
		} catch {
			resolve(null);
			return;
		}
		let output = '';
		let settled = false;
		const finish = (value: string | null) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolve(value);
		};
		const timer = setTimeout(() => {
			child.kill();
			finish(null);
		}, timeoutMs);
		timer.unref?.();
		child.stdout?.setEncoding('utf8');
		child.stdout?.on('data', (chunk: string) => { output = (output + chunk).slice(-1024 * 1024); });
		child.once('error', () => finish(null));
		child.once('close', (code) => {
			if (code !== 0) return finish(null);
			const at = output.lastIndexOf(`\0${marker}\0`);
			if (at < 0) return finish(null);
			const path = output.slice(at + marker.length + 2).split('\0', 1)[0]?.trim();
			finish(path || null);
		});
	});
}

export function waitForReadyLine(child: ChildProcess, stdout: Readable, timeoutMs: number): Promise<URL> {
	return new Promise((resolve, reject) => {
		if (child.exitCode !== null || child.signalCode !== null) {
			reject(new Error(`RetainNote 服务器退出了，查看日志（${child.exitCode ?? child.signalCode ?? '未知原因'}）`));
			return;
		}
		let settled = false;
		let line: ReturnType<typeof createInterface> | null = null;
		const cleanup = () => {
			clearTimeout(timer);
			line?.close();
			child.off('exit', exited);
		};
		const finish = (error: Error | null, url?: URL) => {
			if (settled) return;
			settled = true;
			cleanup();
			if (error) reject(error);
			else resolve(url!);
		};
		const exited = (code: number | null, signal: NodeJS.Signals | null) => finish(new Error(`RetainNote 服务器退出了，查看日志（${code ?? signal ?? '未知原因'}）`));
		const timer = setTimeout(() => finish(new Error('RetainNote 服务器未能启动，查看日志')), timeoutMs);
		timer.unref?.();
		line = createInterface({ input: stdout });
		line.on('line', (value) => {
			const url = parseReadyUrl(value);
			if (url) finish(null, url);
		});
		child.once('exit', exited);
	});
}
