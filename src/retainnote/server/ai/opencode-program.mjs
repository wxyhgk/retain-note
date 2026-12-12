import { execFile, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, createWriteStream, existsSync, readFileSync, statSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { arch as machineArch, homedir, platform as machinePlatform } from 'node:os';
import { delimiter, join } from 'node:path';

import { t } from '@blog/i18n/index.mjs';
import { portableProgram } from '@blog/process/tasks.mjs';
import { ownEnv } from '../own-names.mjs';
import { REGISTRIES } from './deepseek-account.mjs';

/**
 * OpenCode (opencode.ai) as one of the AI panel's AIs: free models of its own (OpenCode Zen's free tier), no account,
 * no key; tried here with no login at all (`opencode acp`, its config in an empty folder): seven free models offered,
 * one chosen, answered. What the free models are given may be used by their makers to improve them (OpenCode says so).
 *
 * RetainNote comes with it: on first use its own OpenCode is downloaded, as OpenCode's own installer does it
 * (opencode.ai/v2/install): the program of this machine's platform, the npm package `@opencode/cli-<platform>` (its
 * tarball, checked against the registry's sha512; not `npm install`), from npmmirror in China first, with npm's own as
 * fallback; only its program is kept (.retainnote-cache/opencode/bin). Its version is the one tried here; one the
 * author installed is used when RetainNote's own is not there yet.
 */
export const OPENCODE_SITE = 'https://opencode.ai';
/** The version RetainNote comes with: the one tried with no login (its free models, `opencode acp`). */
export const OPENCODE_VERSION = '2.0.16';
/** About what is downloaded (the darwin-arm64 tarball is 77 MB). */
export const OPENCODE_SIZE = '80 MB';
const SCOPE = '@opencode';

/** Run OpenCode's ACP: the launcher (bin/retainnote-opencode-acp.mjs) is given the program found, as JSON. */
export const OPENCODE_COMMAND_ENV = 'RETAINNOTE_OPENCODE_COMMAND';

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

const executable = (path) => {
	try {
		accessSync(path, constants.X_OK);
		return statSync(path).isFile();
	} catch {
		return false;
	}
};

/**
 * The platform OpenCode's packages are named by (opencode.ai/v2/install's `target`): `darwin-arm64`, `linux-x64-musl`…;
 * x64 with no AVX2 takes the `-baseline` build. Null: one it has no build for.
 * @param {{ platform?: string, arch?: string, avx2?: boolean, musl?: boolean }} [machine]
 */
export function opencodeTarget({ platform = machinePlatform(), arch = machineArch(), avx2 = hasAvx2(platform, arch), musl = isMusl(platform) } = {}) {
	const os = { darwin: 'darwin', linux: 'linux', win32: 'windows' }[platform];
	const cpu = { arm64: 'arm64', x64: 'x64' }[arch];
	if (!os || !cpu || (os === 'windows' && cpu !== 'x64')) return null;
	return `${os}-${cpu}${cpu === 'x64' && !avx2 ? '-baseline' : ''}${musl ? '-musl' : ''}`;
}

function hasAvx2(platform, arch) {
	if (arch !== 'x64') return true;
	try {
		if (platform === 'linux') return /\bavx2\b/u.test(readFileSync('/proc/cpuinfo', 'utf8'));
		if (platform === 'darwin') return execFileSyncQuiet('sysctl', ['-n', 'hw.optional.avx2_0']).trim() === '1';
	} catch {
		// Not known: the build that runs everywhere.
	}
	return platform === 'win32';
}

function isMusl(platform) {
	if (platform !== 'linux') return false;
	if (existsSync('/etc/alpine-release')) return true;
	try {
		return /musl/iu.test(execFileSyncQuiet('ldd', ['--version']));
	} catch (error) {
		return /musl/iu.test(String(error?.stderr ?? error?.stdout ?? ''));
	}
}

/** What a short question to the system says (sysctl, ldd), asked once when a download is asked for. */
function execFileSyncQuiet(file, args) {
	return String(execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000, windowsHide: true }));
}

/**
 * Where OpenCode's package for `target` comes from: of the registries asked at once, the first to have this version,
 * with its tarball and sha512. The domestic mirror is tried first; npm is a fallback if it is unavailable or behind.
 * @param {string} target
 * @param {{ registries?: Array<{ id: string, url: string }>, version?: string, fetchImpl?: typeof fetch, timeout?: number }} [options]
 */
async function* opencodePackages(target, { registries = REGISTRIES, version = OPENCODE_VERSION, fetchImpl = fetch, timeout = 8000 } = {}) {
	const name = `${SCOPE}/cli-${target}`;
	for (const registry of registries) {
		try {
			const response = await fetchImpl(`${registry.url.replace(/\/+$/u, '')}/${name.replace('/', '%2f')}/${version}`, { signal: AbortSignal.timeout(timeout) });
			if (!response.ok) continue;
			const found = await response.json();
			const integrity = String(found?.dist?.integrity ?? '');
			if (!found?.dist?.tarball || !integrity.startsWith('sha512-')) continue;
			yield { registry: registry.id, name, tarball: String(found.dist.tarball), integrity };
		} catch {
			// Keep the domestic registry first, then use npm if it is unavailable or has not synchronized this version.
		}
	}
	return null;
}

export async function opencodePackage(target, options = {}) {
	for await (const candidate of opencodePackages(target, options)) return candidate;
	return null;
}

export class OpenCodeProgram {
	/**
	 * @param {string | null} folder where RetainNote keeps its own OpenCode (.retainnote-cache/opencode); null: none kept
	 * @param {{ env?: NodeJS.ProcessEnv, home?: string, run?: typeof execFile, fetchImpl?: typeof fetch, target?: string | null, registries?: Array<{ id: string, url: string }> }} [options]
	 *   `RETAINNOTE_OPENCODE_PROGRAM`: the tests' stand-in (set and empty: none found, as on a machine without OpenCode)
	 */
	constructor(folder = null, { env = process.env, home = homedir(), run = execFile, fetchImpl = fetch, target, registries = REGISTRIES } = {}) {
		this.folder = folder;
		this.env = env;
		this.home = home;
		this.run = run;
		this.fetchImpl = fetchImpl;
		this.target = target === undefined ? null : target;
		this.targetGiven = target !== undefined;
		this.registries = registries;
		/** @type {Map<string, string | null>} the version of each program asked, once */
		this.versions = new Map();
		/** @type {{ phase: 'downloading' | 'failed', since: number, bytes: number, total: number | null, registry: string | null, error?: string } | null} */
		this.installing = null;
	}

	/** RetainNote's own OpenCode, once downloaded. */
	get own() {
		return this.folder ? join(this.folder, 'bin', process.platform === 'win32' ? 'opencode.exe' : 'opencode') : null;
	}

	/** This machine's platform, as OpenCode's packages are named (asked once). */
	platform() {
		if (!this.targetGiven) {
			this.target = opencodeTarget();
			this.targetGiven = true;
		}
		return this.target;
	}

	/**
	 * Where OpenCode is: the tests' stand-in; RetainNote's own (the version tried); its installer's (~/.opencode/bin);
	 * the PATH's. Null: not here.
	 * @returns {{ source: 'test' | 'retainnote' | 'installer' | 'path', program: string } | null}
	 */
	find() {
		if ('RETAINNOTE_OPENCODE_PROGRAM' in this.env) {
			const standIn = ownEnv('OPENCODE_PROGRAM', this.env);
			return standIn ? { source: 'test', program: standIn } : null;
		}
		if (this.own && executable(this.own)) return { source: 'retainnote', program: this.own };
		// Windows: the extensionless npm shim is a shell script, which cannot be spawned (`spawn EFTYPE`); only the .exe runs.
		const names = process.platform === 'win32' ? ['opencode.exe'] : ['opencode'];
		const installedFolder = join(this.home, '.opencode', 'bin');
		for (const name of names) {
			const installed = join(installedFolder, name);
			if (executable(installed)) return { source: 'installer', program: installed };
		}
		for (const folder of String(this.env.PATH ?? '').split(delimiter)) {
			for (const name of names) {
				if (folder && executable(join(folder, name))) return { source: 'path', program: join(folder, name) };
			}
		}
		return null;
	}

	/** Its version (`opencode --version`, e.g. `2.0.16`), asked once; null when it does not say. */
	version(program) {
		if (this.versions.has(program)) return Promise.resolve(this.versions.get(program));
		return new Promise((resolve) => {
			const translated = portableProgram(program, ['--version']);
			this.run(translated.file, translated.args, { timeout: 10_000, env: { ...this.env, ...translated.env }, windowsHide: true }, (error, stdout) => {
				const found = error ? null : (/\d+\.\d+\.\d+[\w.+-]*/u.exec(String(stdout ?? ''))?.[0] ?? null);
				this.versions.set(program, found);
				resolve(found);
			});
		});
	}

	/** What 设置 › AI and the AI panel show: whether OpenCode is here, which, its version; a download going on. */
	async status() {
		const found = this.find();
		return {
			installed: Boolean(found),
			source: found?.source ?? null,
			version: found ? await this.version(found.program) : null,
			site: OPENCODE_SITE,
			/** Whether RetainNote can download its own here (a platform OpenCode builds for, somewhere to keep it). */
			downloadable: Boolean(this.folder && this.platform()),
			size: OPENCODE_SIZE,
			installing: this.installing,
		};
	}

	/** What the panel's OpenCode is started with: the program found (the launcher runs it with `acp`). */
	acpEnv() {
		const found = this.find();
		return found ? { [OPENCODE_COMMAND_ENV]: JSON.stringify([found.program]) } : {};
	}

	/**
	 * Downloads RetainNote's own OpenCode, once; resolves at once, its progress in `status().installing`, the program
	 * there (bin/) once it is through and checked.
	 */
	async install() {
		if (this.installing?.phase === 'downloading' || this.find()) return this.status();
		const target = this.platform();
		if (!this.folder || !target) throw fail(t('这台电脑的系统 RetainNote 下载不了 OpenCode：到 opencode.ai 照说明装一个'), 409);
		const since = Date.now();
		this.installing = { phase: 'downloading', since, bytes: 0, total: null, registry: null };
		void this.#download(target, since).catch((error) => {
			if (this.installing?.since === since) this.installing = { phase: 'failed', since, bytes: 0, total: null, registry: this.installing.registry, error: String(error?.message ?? error).slice(0, 400) || t('下载没有完成') };
		});
		return this.status();
	}

	async #download(target, since) {
		let found = false;
		let lastError = null;
		for await (const candidate of opencodePackages(target, { registries: this.registries, fetchImpl: this.fetchImpl })) {
			found = true;
			this.installing = { ...this.installing, bytes: 0, total: null, registry: candidate.registry };
			try {
				await this.#downloadPackage(candidate, since);
				return;
			} catch (error) {
				lastError = error;
			}
		}
		if (lastError) throw lastError;
		if (!found) throw new Error(t('连不上下载 OpenCode 的地方（npm 和国内镜像都没有回应）'));
	}

	async #downloadPackage(found, since) {
		const folder = /** @type {string} */ (this.folder);
		await mkdir(folder, { recursive: true });
		const work = await mkdtemp(join(folder, 'download-'));
		try {
			const archive = join(work, 'package.tgz');
			const response = await this.fetchImpl(found.tarball);
			if (!response.ok || !response.body) throw new Error(t('下载 OpenCode 出错（{status}）', { status: response.status }));
			const total = Number(response.headers.get('content-length')) || null;
			this.installing = { ...this.installing, total };
			// Written as it comes, its sha512 taken on the way, how much there is told.
			const hash = createHash('sha512');
			const out = createWriteStream(archive);
			let bytes = 0;
			for await (const chunk of response.body) {
				hash.update(chunk);
				bytes += chunk.length;
				if (!out.write(chunk)) await new Promise((resolve) => out.once('drain', resolve));
				if (this.installing?.since === since) this.installing = { ...this.installing, bytes };
			}
			await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve(undefined))));
			if (`sha512-${hash.digest('base64')}` !== found.integrity) throw new Error(t('下载的 OpenCode 和公布的校验码对不上，没有用它'));
			await untar(archive, work);
			const binary = join(work, 'package', 'bin', process.platform === 'win32' ? 'opencode.exe' : 'opencode');
			if (!existsSync(binary)) throw new Error(t('下载的 OpenCode 里没有程序'));
			await chmod(binary, 0o755);
			await mkdir(join(folder, 'bin'), { recursive: true });
			await rename(binary, /** @type {string} */ (this.own));
			if (this.installing?.since === since) this.installing = null;
		} finally {
			await rm(work, { recursive: true, force: true });
		}
	}
}

/** `archive` (a .tgz) unpacked into `into`, by the system's tar. */
function untar(archive, into) {
	return new Promise((resolve, reject) => {
		const child = spawn('tar', ['-xzf', archive, '-C', into], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
		let said = '';
		child.stderr.setEncoding('utf8').on('data', (chunk) => {
			said = `${said}${chunk}`.slice(-400);
		});
		child.on('error', reject);
		child.on('close', (code) => (code === 0 ? resolve(undefined) : reject(new Error(said.trim() || t('解压 OpenCode 没有成功')))));
	});
}
