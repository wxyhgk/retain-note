import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import test from 'node:test';
import { parseSync } from 'vite';
import { backendContext, backendModules } from '../modules/index.mjs';
import { planModules } from './dependencies.mjs';

const context = backendContext();

test('the complete backend resolves even with reversed registration and has no unused services', () => {
	const { order, providers } = planModules([...backendModules].reverse(), context);
	const available = new Set(Object.keys(context));
	const used = new Set(['updateBackend']); // Public desktop integration.
	for (const mod of order) {
		for (const key of mod.requires) {
			assert.ok(available.has(key), `${mod.name} needs ${key} at installation`);
			used.add(key);
		}
		for (const route of mod.routes ?? []) for (const key of route.requires) used.add(key);
		for (const key of mod.provides) available.add(key);
	}
	assert.deepEqual([...providers.keys()].filter(key => !used.has(key)), []);
});

// Validate against the actual parameter lists. Runtime bundles never parse code
// or rely on function names to discover dependencies.
test('installers and route handlers declare exactly the keys they destructure', () => {
	function parameters(fn, position) {
		const { program } = parseSync('contract.mjs', fn.toString());
		const parameter = program.body[0].params[position];
		assert.equal(parameter.type, 'ObjectPattern', fn.name);
		return parameter.properties.map(p => p.key.name);
	}
	for (const mod of backendModules) {
		const inputs = [mod.install, mod.handoff?.acquire].filter(Boolean).flatMap(fn => parameters(fn, 0));
		assert.deepEqual([...new Set(inputs)].sort(), [...mod.requires].sort(), mod.name);
		for (const { register, requires } of mod.routes ?? []) {
			assert.deepEqual(parameters(register, 1).sort(), [...requires].sort(), register.name);
			assert.equal(new Set(requires).size, requires.length, register.name);
		}
	}
});

const root = new URL('../', import.meta.url);
const files = new Set(readdirSync(root, { recursive: true })
	.filter(name => name.endsWith('.mjs') && !name.endsWith('.test.mjs'))
	.map(name => name.replaceAll('\\', '/')));

function localImports(file) {
	const text = readFileSync(new URL(file, root), 'utf8');
	const { program, module } = parseSync(file, text);
	const paths = program.body.map(node => node.source?.value);
	for (const { moduleRequest: { start, end } } of module.dynamicImports) {
		const literal = text.slice(start, end);
		if (/^['"][^'"]+['"]$/u.test(literal)) paths.push(literal.slice(1, -1));
	}
	return paths.filter(path => path?.startsWith('.'))
		.map(path => posix.join(posix.dirname(file), path)).filter(target => files.has(target));
}

const imports = new Map([...files].map(file => [file, localImports(file)]));

test('server imports stay acyclic across files and domains, without reaching back into assembly or routes', () => {
	const edges = imports;
	const domains = new Map();
	const domain = file => file.split('/')[0];
	for (const file of files) {
		const from = domain(file);
		if (!domains.has(from)) domains.set(from, new Set());
		const targets = edges.get(file);
		for (const target of targets) {
			const to = domain(target);
			const reason = `${file} imports ${target}`;
			if (to === 'modules') assert.equal(file, 'modules/index.mjs', reason);
			if (to === 'routes') assert.ok(['modules', 'routes'].includes(from), reason);
			if (from === 'core') assert.ok(['core', 'router.mjs'].includes(to), reason);
			if (from !== to) domains.get(from).add(to);
		}
	}
	assert.deepEqual([...files].filter(file => domain(file) === 'modules').sort(),
		['modules/index.mjs', ...backendModules.map(mod => `modules/${mod.name}.mjs`)].sort());
	assert.ok(edges.get('modules/ai.mjs').includes('ai/assemble.mjs'));
	assert.ok(edges.get('modules/index.mjs').includes('core/modules.mjs'));
	for (const graph of [edges, domains]) {
		const done = new Set();
		function visit(name, stack) {
			if (done.has(name)) return;
			assert.ok(!stack.includes(name), [...stack, name].join(' -> '));
			for (const next of graph.get(name)) visit(next, [...stack, name]);
			done.add(name);
		}
		for (const name of graph.keys()) visit(name, []);
	}
});

// Direct imports between business folders are limited to these shared building
// blocks. Add live services through the module contracts instead. Root helpers,
// assembly, HTTP adapters and core utilities are checked separately above.
test('business domains import only their documented cross-domain dependencies', () => {
	const allowed = {
		'agent-process': ['capabilities/remote-package'],
		ai: ['articles/attached-names', 'articles/page-lock', 'articles/to-review', 'capabilities/files', 'capabilities/remote-package', 'capabilities/settings',
			'files/atomic-write', 'files/file-repository', 'mods/mods-capability', 'system/shell-audit', 'web/web-clip'],
		apps: ['capabilities/csv-rules', 'files/atomic-write'],
		articles: ['drive/drive-text', 'files/atomic-write', 'files/file-manager', 'files/file-repository',
			'files/history-stamp', 'files/program-lock', 'files/safe-fs', 'files/write-origin', 'system/headless-browser'],
		capabilities: ['files/atomic-write', 'files/file-repository', 'web/web-fetch', 'web/web-render'],
		collab: ['articles/last-writers'],
		drive: ['files/file-manager', 'files/file-repository', 'files/safe-fs'],
		notify: ['ai/ai-services', 'ai/cheap-model', 'ai/memory-compare', 'ai/trial/trial-report', 'ai/trial/trial-run', 'ai/trial/trial-tasks', 'articles/to-review', 'files/atomic-write', 'web/web-search'],
		repos: ['files/file-repository'],
		sharing: ['remote/certificate'],
		system: ['files/atomic-write'],
		tasks: ['files/atomic-write'],
		updates: ['capabilities/runtime-status'],
		web: ['system/headless-browser'],
	};
	const actual = {};
	for (const [file, targets] of imports) {
		const [from] = file.split('/');
		if (!file.includes('/') || ['core', 'modules', 'routes'].includes(from)) continue;
		for (const target of targets) {
			const [to] = target.split('/');
			if (!target.includes('/') || to === 'core' || from === to) continue;
			(actual[from] ??= new Set()).add(target.slice(0, -4));
		}
	}
	assert.deepEqual(Object.fromEntries(Object.entries(actual).map(([name, paths]) => [name, [...paths].sort()])), allowed);
});
