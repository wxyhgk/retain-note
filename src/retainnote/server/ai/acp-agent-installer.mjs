import { createHash, randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { execFile as runFile } from 'node:child_process';
import { promisify } from 'node:util';
import JSZip from 'jszip';

const execFile = promisify(runFile);
const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
const INSTALL_MANIFEST = '.retainnote-install.json';
const installs = new Map();

async function withInstallLock(key, task) {
	const previous = installs.get(key) ?? Promise.resolve();
	let release;
	const current = new Promise((resolvePromise) => { release = resolvePromise; });
	installs.set(key, current);
	await previous;
	try {
		return await task();
	} finally {
		release();
		if (installs.get(key) === current) installs.delete(key);
	}
}

export function platformId(platform = process.platform, arch = process.arch) {
	const os = { darwin: 'darwin', linux: 'linux', win32: 'windows' }[platform];
	const cpu = { arm64: 'aarch64', x64: 'x86_64' }[arch];
	return os && cpu ? `${os}-${cpu}` : null;
}

function commandPath(value) {
	if (typeof value !== 'string' || value.length > 500 || !value.startsWith('./')) return null;
	const path = value.slice(2).replaceAll('\\', '/');
	if (!path || path.split('/').some((part) => !part || part === '.' || part === '..') || path.includes('\0')) return null;
	return path;
}

function archiveTool(url) {
	const path = new URL(url).pathname.toLowerCase();
	if (path.endsWith('.zip')) return ['zip', []];
	if (/\.(?:tar\.gz|tgz|tar\.bz2|tbz2|tar\.xz)$/u.test(path)) return ['tar', ['-tf']];
	return null;
}

function checkedMembers(output) {
	const members = output.split(/\r?\n/u).filter(Boolean);
	if (!members.length || members.length > 100_000) throw new Error('ACP archive contains an invalid file list');
	for (const member of members) {
		const normalized = member.replaceAll('\\', '/').replace(/^\.\//u, '').replace(/\/$/u, '');
		if (!normalized) continue;
		if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:/u.test(normalized)
			|| normalized.split('/').some((part) => part === '..' || part === '.')) {
			throw new Error('ACP archive contains an unsafe path');
		}
	}
	return members;
}

async function unpackZip(bytes, destination) {
	const zip = await JSZip.loadAsync(bytes, { checkCRC32: true, createFolders: false });
	let total = 0;
	for (const [name, file] of Object.entries(zip.files)) {
		const normalized = name.replaceAll('\\', '/').replace(/\/$/u, '');
		if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:/u.test(normalized)
			|| normalized.split('/').some((part) => part === '..' || part === '.')) throw new Error('ACP archive contains an unsafe path');
		const mode = typeof file.unixPermissions === 'number' ? file.unixPermissions : 0;
		if ((mode & 0o170000) === 0o120000) throw new Error('ACP archive contains a symbolic link');
		const target = join(destination, normalized);
		if (file.dir) {
			await mkdir(target, { recursive: true });
			continue;
		}
		const content = await file.async('nodebuffer');
		total += content.length;
		if (total > MAX_ARCHIVE_BYTES * 2) throw new Error('ACP archive expands beyond the allowed size');
		await mkdir(dirname(target), { recursive: true });
		await writeFile(target, content, { flag: 'wx', mode: 0o600 });
	}
}

async function archiveBytes(response) {
	const declared = Number(response.headers.get('content-length'));
	if (Number.isFinite(declared) && declared > MAX_ARCHIVE_BYTES) throw new Error('ACP archive is too large');
	const chunks = [];
	let size = 0;
	if (!response.body) throw new Error('ACP archive response is empty');
	const reader = response.body.getReader();
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_ARCHIVE_BYTES) {
				await reader.cancel();
				throw new Error('ACP archive is too large');
			}
			chunks.push(Buffer.from(value));
		}
	} finally {
		reader.releaseLock();
	}
	return Buffer.concat(chunks);
}

async function ensureInside(root, path) {
	const actualRoot = await realpath(root);
	const actualPath = await realpath(path);
	const rel = relative(actualRoot, actualPath);
	if (!rel || rel.startsWith(`..${sep}`) || rel === '..' || isAbsolute(rel)) throw new Error('ACP command escaped its installation directory');
	return actualPath;
}

/** Installs an official ACP binary archive after explicit approval and checksum validation. */
export class AcpAgentInstaller {
	constructor(cacheFolder, { fetchImpl = fetch, run = execFile } = {}) {
		this.cacheFolder = cacheFolder;
		this.fetch = fetchImpl;
		this.run = run;
	}

	async install(entry, platform, signal) {
		const key = join(resolve(this.cacheFolder), String(entry?.id ?? ''), String(entry?.version ?? ''));
		return withInstallLock(key, () => this.#install(entry, platform, signal));
	}

	async #install(entry, platform, signal) {
		if (!/^[a-z0-9][a-z0-9-]{0,63}$/u.test(entry.id) || !/^[0-9A-Za-z.+-]{1,40}$/u.test(entry.version)) {
			throw Object.assign(new Error('ACP agent identity is invalid'), { statusCode: 400 });
		}
		const selected = entry.distributions.binary?.[platform];
		if (!selected) throw Object.assign(new Error(`No ACP binary is available for ${platform}`), { statusCode: 400 });
		const tool = archiveTool(selected.archive);
		if (!tool) throw Object.assign(new Error('Unsupported ACP archive format'), { statusCode: 400 });
		const executable = commandPath(selected.command);
		if (!executable) throw Object.assign(new Error('ACP command path is invalid'), { statusCode: 400 });
		await mkdir(this.cacheFolder, { recursive: true });
		const final = join(this.cacheFolder, entry.id, entry.version);
		const finalCommand = join(final, executable);
		const manifest = {
			format: 1,
			id: entry.id,
			version: entry.version,
			platform,
			archive: selected.archive,
			sha256: selected.sha256?.toLowerCase() ?? null,
			archiveFormat: tool[0],
			command: executable,
			layout: 'archive-tree',
		};
		if (await usableInstall(final, executable, manifest)) return finalCommand;

		const stage = await mkdtemp(join(this.cacheFolder, `${entry.id}-`));
		const archive = join(stage, basename(new URL(selected.archive).pathname));
		const unpacked = join(stage, 'unpacked');
		try {
			const response = await this.fetch(selected.archive, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000) });
			if (!response.ok) throw new Error(`ACP archive download returned HTTP ${response.status}`);
			const bytes = await archiveBytes(response);
			if (selected.sha256) {
				const digest = createHash('sha256').update(bytes).digest('hex');
				if (digest !== selected.sha256) throw new Error('ACP archive checksum did not match the registry');
			}
			await writeFile(archive, bytes, { mode: 0o600, flag: 'wx' });
			await mkdir(unpacked);
			const [toolName] = tool;
			if (toolName === 'zip') {
				await unpackZip(bytes, unpacked);
			} else {
				const inspect = { windowsHide: true, timeout: 30_000, maxBuffer: 8 * 1024 * 1024 };
				const listing = await this.run('tar', ['-tf', archive], inspect);
				checkedMembers(listing.stdout);
				const details = await this.run('tar', ['-tvf', archive], inspect);
				if (details.stdout.split(/\r?\n/u).some((line) => /^[lh]/u.test(line))) throw new Error('ACP archive contains a link');
				await this.run('tar', ['-xf', archive, '-C', unpacked, '--no-same-owner', '--no-same-permissions'], { windowsHide: true, timeout: 60_000, maxBuffer: 1024 * 1024 });
			}
			const sourceCommand = await ensureInside(unpacked, join(unpacked, executable));
			const info = await lstat(sourceCommand);
			if (!info.isFile() || info.isSymbolicLink()) throw new Error('ACP command is not a regular file');
			await chmod(sourceCommand, 0o700);
			await writeFile(join(unpacked, INSTALL_MANIFEST), `${JSON.stringify(manifest)}\n`, { mode: 0o600, flag: 'wx' });
			await mkdir(dirname(final), { recursive: true });
			await publishInstall(unpacked, final);
			return finalCommand;
		} finally {
			await rm(stage, { recursive: true, force: true });
		}
	}
}

async function usableInstall(root, command, expectedManifest) {
	try {
		const rootInfo = await lstat(root);
		if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) return false;
		const manifestPath = join(root, INSTALL_MANIFEST);
		const manifestInfo = await lstat(manifestPath);
		if (!manifestInfo.isFile() || manifestInfo.isSymbolicLink() || manifestInfo.size > 16 * 1024) return false;
		const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
		if (JSON.stringify(manifest) !== JSON.stringify(expectedManifest)) return false;
		const commandPathname = join(root, command);
		const commandInfo = await lstat(commandPathname);
		if (!commandInfo.isFile() || commandInfo.isSymbolicLink()) return false;
		const actualRoot = await realpath(root);
		const actualCommand = await ensureInside(root, join(root, command));
		const relativeCommand = relative(actualRoot, actualCommand);
		const directoryParts = relativeCommand.split(sep).slice(0, -1);
		let directory = root;
		for (const part of directoryParts) {
			directory = join(directory, part);
			const info = await lstat(directory);
			if (!info.isDirectory() || info.isSymbolicLink()) return false;
		}
		return expectedManifest.platform.startsWith('windows-') || (commandInfo.mode & 0o111) !== 0;
	} catch {
		return false;
	}
}

async function publishInstall(unpacked, final) {
	const backup = `${final}.previous-${randomUUID()}`;
	let hadPrevious = false;
	try {
		await rename(final, backup);
		hadPrevious = true;
	} catch (error) {
		if (error?.code !== 'ENOENT') throw error;
	}
	try {
		await rename(unpacked, final);
	} catch (error) {
		if (hadPrevious) {
			try {
				await rename(backup, final);
			} catch (restoreError) {
				throw new AggregateError([error, restoreError], 'ACP install failed and the previous cache could not be restored');
			}
		}
		throw error;
	}
	if (hadPrevious) await rm(backup, { recursive: true, force: true }).catch(() => {});
}

export function binaryDistribution(value) {
	if (!value || typeof value !== 'object' || typeof value.archive !== 'string' || typeof value.command !== 'string'
		|| (value.sha256 !== undefined && value.sha256 !== null && (typeof value.sha256 !== 'string' || !/^[a-f0-9]{64}$/iu.test(value.sha256)))) return null;
	try {
		const url = new URL(value.archive);
		if (url.protocol !== 'https:' || !archiveTool(value.archive) || !commandPath(value.command)) return null;
	} catch {
		return null;
	}
	if (value.args !== undefined && (!Array.isArray(value.args) || value.args.length > 32
		|| value.args.some((arg) => typeof arg !== 'string' || arg.length > 500))) return null;
	return { archive: value.archive, command: value.command, sha256: value.sha256?.toLowerCase() ?? null, args: value.args ?? [] };
}
