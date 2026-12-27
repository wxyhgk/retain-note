#!/usr/bin/env node
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { defaultUpdateDir, updateDirectory } from '../../src/retainnote/server/updates/config.mjs';
import { createUpdateStore, signUpdate } from '../../src/retainnote/server/updates/store.mjs';
import { isBackend } from '../../src/retainnote/updates/backend-catalog.mjs';
import { builtIn } from '../../src/retainnote/updates/catalog.mjs';
import { buildModule, entries, repository } from './build.mjs';

const help = `npm run hot -- list
npm run hot -- pack <server-kernel|backend-id...> --out <new-directory>
npm run hot -- status --key public.pem [--dir path]
npm run hot -- publish <id...> --key private.pem [--dir path] [--entry file] [--version n] [--out feed.json]
npm run hot -- publish --since <commit> --key private.pem [--dir path]
npm run hot -- rollback <id...> --key private.pem [--dir path]
npm run hot -- restore <id...> --key private.pem [--dir path]`;

// A shared dependency may affect many registered views as well as non-swappable
// code. Never silently ship only part of an incompatible change.
export function modulesForChanges(files, owners = new Map()) {
	const byPath = new Map(Object.entries(entries).filter(([, file]) => file).map(([id, file]) => [file, id]));
	const targets = new Set();
	for (const path of files) {
		if (!path || /^(?:docs|tests)\//.test(path) || /\.test\.[cm]?[jt]sx?$/.test(path)) continue;
		const id = byPath.get(path) ?? owners.get(path);
		if (!id) throw new Error('Review host or dependency change before publishing: ' + path);
		targets.add(id);
		// The independent AI process runs its own copy of the HTTP router.
		if (path === 'src/retainnote/server/router.mjs') targets.add('agent-host');
	}
	return [...targets];
}

async function changedSince(ref) {
	const git = (...args) => execFileSync('git', args, { cwd: repository, encoding: 'utf8', windowsHide: true });
	const commit = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim();
	if (git('status', '--porcelain', '--untracked-files=no')) throw new Error('--since requires a clean tracked tree');
	const files = git('diff', '--name-only', '-z', '--no-renames', commit, 'HEAD', '--').split('\0');
	if (!files.some(file => file.startsWith('src/retainnote/server/'))) return modulesForChanges(files);
	const { desktopPackages } = await import('./backend.mjs');
	return modulesForChanges(files, (await desktopPackages(repository)).owners);
}

// A rollback is a fresh signed release of the previous code. Versions are never
// reused, even when a candidate failed, or a remote client missed a release.
export async function publish(args) {
	const { values, positionals: [action, ...ids] } = parseArgs({ args, allowPositionals: true, options: {
		key: { type: 'string' }, dir: { type: 'string' }, entry: { type: 'string' },
		version: { type: 'string' }, out: { type: 'string' }, help: { type: 'boolean' },
		since: { type: 'string' },
	} });
	if (values.help || !action) return console.log(help);
	if (action === 'list') return console.table(entries);
	if (action === 'pack') {
		if (!values.out || !ids.length || !ids.every(isBackend) || new Set(ids).size !== ids.length ||
			Object.keys(values).some(key => key !== 'out')) throw new Error(help);
		const packages = await Promise.all(ids.map(id => buildModule(id)));
		// Unsigned build output is for inspection and reproducibility, never loaded by the host.
		await mkdir(values.out);
		for (const [index, id] of ids.entries()) {
			await writeFile(resolve(values.out, id + '.json'), packages[index], { flag: 'wx' });
		}
		return console.log('Built', ids.length, 'unsigned backend packages.');
	}
	if (!['publish', 'status', 'rollback', 'restore'].includes(action) || !values.key) throw new Error(help);
	if (values.since !== undefined) {
		if (action !== 'publish' || ids.length || values.entry) throw new Error(help);
		ids.push(...await changedSince(values.since));
		if (!ids.length) return console.log('No module changes.');
	}
	if (values.entry && (ids.length !== 1 || action !== 'publish')) throw new Error('--entry requires exactly one publish target');
	if (new Set(ids).size !== ids.length || ids.some((id) => !Object.hasOwn(entries, id))) throw new Error('Unknown or duplicate module');
	const pem = await readFile(values.key, 'utf8');
	const publicKey = createPublicKey(pem);
	const dir = updateDirectory(values.dir || process.env.RETAINNOTE_UPDATE_DIR || defaultUpdateDir(), publicKey);
	const store = createUpdateStore({ dir, publicKey });
	const current = await store.active();
	const pending = await store.pending();
	if (action === 'status') {
		const versions = {};
		for (const id of ids.length ? ids : Object.keys(entries)) {
			versions[id] = { active: current[id] ?? 0, previous: await store.previous(id), pending: pending[id] ?? 0, highest: await store.highest(id) };
		}
		return console.table(versions);
	}
	if (!ids.length) throw new Error(help);
	if (values.out && !values.version) throw new Error('Specify an increasing --version for an exported feed');
	const key = createPrivateKey(pem);
	const packages = [];
	for (const id of ids) {
		const version = values.version ? Number(values.version) : (await store.highest(id)) + 1;
		let code = builtIn;
		if (action === 'publish') code = await buildModule(id, { entry: values.entry });
		if (action === 'rollback') {
			if (!current[id]) throw new Error('No previous release for ' + id);
			const previous = await store.previous(id);
			if (previous) code = await store.source(id, previous);
		}
		packages.push(signUpdate({ id, version, api: 1, code }, key));
	}
	if (values.out) {
		const target = resolve(values.out);
		if (target.toLowerCase() === resolve(values.key).toLowerCase() || !target.endsWith('.json')) throw new Error('Use a separate .json feed file');
		const json = JSON.stringify(packages);
		if (Buffer.byteLength(json) > 16 * 1024 * 1024) throw new Error('Split this feed into smaller releases');
		const temporary = resolve(values.out + '.' + process.pid + '.tmp');
		await writeFile(temporary, json, { flag: 'wx' });
		await rename(temporary, resolve(values.out));
		console.log('Exported', packages.length, 'modules. No local activation.');
	} else {
		for (const update of packages) {
			await store.install(update);
			console.log('Staged', update.id, 'v' + update.version, 'for local activation');
		}
	}
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	publish(process.argv.slice(2)).catch((error) => {
		console.error(error.message);
		process.exitCode = 1;
	});
}
