import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { parseSync } from 'vite';
import { backendEntries, kernelId, serverPackages } from '../../src/retainnote/updates/backend-catalog.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const server = 'src/retainnote/server/';
const slash = path => path.replaceAll('\\', '/');

// Private implementation files travel with their owner. Shared classes, error
// types, async contexts, native dependencies and the separate agent stay in the
// host. A new host import is only usable if the installed build supplies it.
const owned = {
	[kernelId]: /^(?:router|core\/(?:handoff|dependencies))\.mjs$/,
	workspace: /^(?:notion\/|system\/(?:page-errors|storage-use)\.)/,
	settings: /^(?:author-prefs|devices-here)\./,
	articles: /^articles\/(?!article-conflict|markdown-pipeline|page-version|last-writers|to-review|databases|ai-columns|article-files|code-file-previews|notes-index)/,
	drive: /^drive\//,
	repositories: /^repos\//,
	terminal: /^system\/terminal-host\./,
	tasks: /^tasks\//,
	capabilities: /^capabilities\/(?!registry|runtime-status|browser|electron-browser|pages|remote-package|settings|files)/,
	ai: /^(?:agent-process\/|ai\/ai-vision\.)/,
	monitor: /^loop-(?:delay|profile|request)\./,
	search: /^(?:semantic\/(?!embedding-settings)|articles\/(?:notes-index|article-files-text)\.)/,
	browser: /^capabilities\/(?:browser|electron-browser|pages)\./,
	updates: /^updates\/(?:backend|apply\.live)\./,
	mods: /^mods\//,
	apps: /^apps\//,
	files: /^(?:files\/(?:file-manager|file-repository)|articles\/(?:article-files|code-file-previews))\./,
	remote: /^remote\/(?!certificate)/,
	collaboration: /^collab\//,
	sharing: /^sharing\//,
	databases: /^articles\/(?:databases|ai-columns|database-tools)\./,
};

// A retained object still executes the code that constructed it. Fingerprint
// the one-time factories separately, including their bundled imports. A change
// to a handler, migration or synchronous installer can still go live.
function resourceFingerprint(main, root, graph) {
	const text = readFileSync(main, 'utf8');
	const { program } = parseSync(main, text);
	const factories = [], names = new Set(), files = new Set();
	function walk(node, retained = false) {
		if (!node || typeof node !== 'object') return;
		const call = node.type === 'CallExpression' && node.callee.object?.name === 'life'
			&& ['resource', 'onStart'].includes(node.callee.property?.name);
		const acquire = node.type === 'Property' && node.key.name === 'acquire';
		if (!retained && (call || acquire)) {
			factories.push(text.slice(node.start, node.end));
			retained = true;
		}
		if (retained && node.type === 'Identifier') names.add(node.name);
		for (const child of Object.values(node)) walk(child, retained);
	}
	walk(program);
	// Named acquire functions and other module-level helpers called by a
	// factory are part of that factory even when declared below the installer.
	const helpers = program.body.filter(node => node.type === 'FunctionDeclaration');
	for (const name of names) {
		const helper = helpers.find(node => node.id.name === name);
		if (!helper) continue;
		factories.push(text.slice(helper.start, helper.end));
		walk(helper, true);
	}
	function include(path) {
		// Retained hubs expose live handlers as defaults for standalone use.
		// The installed module supplies the current implementation on each call.
		if (files.has(path) || !graph[path] || path.endsWith('.live.mjs')) return;
		files.add(path);
		for (const dependency of graph[path].imports) if (!dependency.external) include(dependency.path);
	}
	for (const statement of program.body) {
		if (statement.type !== 'ImportDeclaration' || !statement.specifiers.some(item => names.has(item.local.name))) continue;
		include(slash(relative(root, resolve(main, '..', statement.source.value))));
	}
	const imports = [...files].sort().map(path => [path, hash(readFileSync(resolve(root, path)))]);
	return hash(JSON.stringify([factories, imports]));
}

// A bridge per host import lets signed packages reuse the exact installed
// dependency (including a single copy of i18n and the API reply symbols).
export async function buildBackend(id, root, { entry, bridges = new Map() } = {}) {
	root = realpathSync(root); // esbuild resolves imports from the physical directory.
	const name = id === kernelId ? id : id.slice('backend-'.length);
	const main = resolve(root, entry ?? serverPackages[id]);
	const imports = new Map();
	const links = {
		name: 'backend-package',
		setup(builder) {
			builder.onResolve({ filter: /.*/ }, args => {
				if (args.kind === 'entry-point' || args.path.startsWith('node:')) return;
				const local = args.path.startsWith('.');
				const target = local ? resolve(args.resolveDir, args.path) : args.path;
				const key = local ? slash(relative(root, target)) : target;
				const file = key.startsWith(server) ? key.slice(server.length) : '';
				if (file && (owned[name]?.test(file) || (file.startsWith('routes/') && args.importer === main && file !== 'routes/ai-index.mjs'))) return;
				const link = './host-' + hash(key).slice(0, 24) + '.mjs';
				if (!bridges.has(link)) bridges.set(link, { target, names: new Set() });
				imports.set(link, bridges.get(link));
				return { path: link, external: true };
			});
		},
	};
	const result = await build({
		absWorkingDir: root, entryPoints: [main], platform: 'node', target: 'node22', format: 'esm',
		bundle: true, write: false, metafile: true, minify: true, plugins: [links], logLevel: 'silent',
		define: { 'import.meta.url': '__backendModuleURL' },
	});
	const fingerprint = resourceFingerprint(main, root, result.metafile.inputs);
	const source = result.outputFiles[0].text + 'export const resourceHash = ' + JSON.stringify(fingerprint) + ';\n';
	const parsed = parseSync('backend.mjs', source).module;
	for (const item of parsed.staticImports) {
		const bridge = imports.get(item.moduleRequest.value);
		if (!bridge) continue;
		for (const { importName } of item.entries) {
			if (importName.kind === 'Name') bridge.names.add(importName.name);
			else if (importName.kind === 'Default') bridge.names.add('default');
			else bridge.all = true;
		}
	}
	for (const { moduleRequest: { start, end } } of parsed.dynamicImports) {
		const bridge = imports.get(source.slice(start + 1, end - 1));
		if (bridge) bridge.all = true;
	}
	// Only files reached through a replaceable handler can change without
	// rebuilding long-lived resources. New private files default to restart.
	const inputs = Object.keys(result.metafile.inputs).sort();
	const retained = inputs.filter(path => {
		if (!path.startsWith(server)) return true;
		const file = path.slice(server.length);
		if (file.startsWith('routes/') || file.endsWith('.live.mjs')) return false;
		if (name === 'browser' && owned.browser.test(file)) return false;
		return file !== 'remote/pairing-page.mjs' && file !== 'apps/app-proxy.mjs';
	});
	const setup = hash(JSON.stringify(retained.map(file => [file, hash(readFileSync(resolve(root, file)))])));
	return { format: 1, id, setup, source, inputs };
}

// Build the same kernel and 22 independent packages for first install as for publication.
// esbuild links the bridge entries and the host together, so shared state has
// one owner. The package itself never imports implementation chunks by hash.
export async function desktopPackages(root) {
	root = realpathSync(root);
	const bridges = new Map();
	const packages = await Promise.all(Object.keys(serverPackages).map(id => buildBackend(id, root, { bridges })));
	// The same file used through a bridge is also part of the installed host.
	// Keep it out of automatic --since releases even if one package bundles it.
	const shared = new Set([...bridges.values()].map(bridge => slash(relative(root, bridge.target))));
	const owners = new Map();
	for (const { inputs, id } of packages) {
		for (const file of inputs) {
			if (shared.has(file)) continue;
			if (owners.has(file)) throw new Error('Ambiguous backend package owner: ' + file);
			owners.set(file, id);
		}
	}
	const entries = {};
	const wrappers = new Map();
	for (const [link, bridge] of bridges) {
		const request = JSON.stringify(bridge.target);
		const names = [...bridge.names].sort();
		let contents = names.length ? 'export { ' + names.join(', ') + ' } from ' + request + ';' : '';
		if (bridge.all) {
			contents += 'export * from ' + request + ';';
			if (!bridge.names.has('default')) contents += 'import * as ns from ' + request + '; export default Reflect.get(ns, "default");';
		}
		const key = link.slice(2, -4);
		entries['server-parts/' + key] = 'bridge:' + key;
		wrappers.set(key, contents || 'import ' + request + ';');
	}
	const plugin = {
		name: 'backend-bridges',
		setup(builder) {
			builder.onResolve({ filter: /^bridge:/ }, ({ path }) => ({ path: path.slice(7), namespace: 'bridge' }));
			builder.onLoad({ filter: /.*/, namespace: 'bridge' }, ({ path }) => ({ contents: wrappers.get(path), resolveDir: root }));
			builder.onResolve({ filter: /^\.\/[a-z]+\.mjs$/ }, ({ path, importer }) => {
				const from = slash(relative(root, importer));
				if (from === server + 'core/modules.mjs' && path === './kernel.mjs') {
					return { path: './server-parts/' + kernelId + '.mjs', external: true };
				}
				if (from !== server + 'modules/index.mjs') return;
				const id = 'backend-' + path.slice(2, -4);
				if (Object.hasOwn(backendEntries, id)) return { path: './server-parts/' + id + '.mjs', external: true };
			});
		},
	};
	return { packages, entries, plugin, owners };
}
