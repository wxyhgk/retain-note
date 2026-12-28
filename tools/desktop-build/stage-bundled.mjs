/**
 * Stages the bundled server into a packaged Electron app (the port of the `if [ "$bundled" = "1" ]`
 * block in tools/retainnote-app/build.sh, in cross-platform Node): the repo's server files, a pruned
 * node_modules closure, the built pages, the production server and AI host, the terminal binary and
 * a node beside them — so the app runs on a machine with neither the repository nor a system node.
 *
 * stageBundled({ repo, resourcesDir }):
 *   repo          the RetainNote folder (its src/, packages/, plugins/, node_modules/)
 *   resourcesDir  the app's resources folder the RetainNote goes into (macOS: Contents/Resources,
 *                 Windows/Linux unpacked: resources/)
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readlinkSync, readdirSync, rmSync, writeFileSync, statSync, symlinkSync, unlinkSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiCodeVersion } from '../../src/retainnote/server/agent-host-file.mjs';

function run(command, args, options = {}) {
	console.log(`[stage] ${command} ${args.join(' ')}`);
	const result = spawnSync(command, args, { stdio: 'inherit', windowsHide: true, ...options });
	if (result.error) throw result.error;
	if (result.status !== 0) throw new Error(`${command} exited ${result.status}`);
}

/** Recursive copy that keeps symlinks exactly as they are (relative targets stay relative).
 *  fs.cpSync rewrites framework/workspace symlinks to absolute source paths, which would leave
 *  the app pointing back at the build machine. */
export function copyTree(src, dest) {
	mkdirSync(dest, { recursive: true });
	for (const entry of readdirSync(src, { withFileTypes: true })) {
		const from = join(src, entry.name);
		const to = join(dest, entry.name);
		if (entry.isSymbolicLink()) {
			// Windows won't follow a file symlink whose destination is a directory.
			const directory = process.platform === 'win32' && existsSync(from) && statSync(from).isDirectory();
			symlinkSync(readlinkSync(from), to, directory ? 'dir' : 'file');
		}
		else if (entry.isDirectory()) copyTree(from, to);
		else cpSync(from, to);
	}
}

// npm creates absolute workspace junctions on Windows. Leaving them as-is
// would make the installed server load the checkout, or fail on another PC.
export function linkBundledWorkspaces(stage) {
	const scope = join(stage, 'node_modules', '@blog');
	for (const entry of readdirSync(scope, { withFileTypes: true })) {
		if (!entry.isSymbolicLink()) continue;
		const link = join(scope, entry.name);
		if (!isAbsolute(readlinkSync(link))) continue;
		const local = join(stage, 'packages', entry.name);
		const manifest = JSON.parse(readFileSync(join(local, 'package.json'), 'utf8'));
		if (manifest.name !== `@blog/${entry.name}`) throw new Error(`Unexpected workspace at ${local}`);
		unlinkSync(link);
		symlinkSync(relative(scope, local), link, 'dir');
	}
}

function walk(dir, visit) {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) walk(path, visit);
		else visit(path, entry);
	}
}

const ROOT_PACKAGES = [
	'sharp', '@earendil-works', '@agentclientprotocol', '@anthropic-ai/sdk', '@anthropic-ai/claude-agent-sdk', '@modelcontextprotocol/sdk',
	'@anthropic-ai/sandbox-runtime', '@google/genai', 'mermaid', 'jsdom', 'cytoscape', 'cytoscape-fcose',
	'elkjs', '@rdkit/rdkit', 'katex', 'fsevents', 'astro', 'zod', '@astrojs/markdown-remark', '@astrojs/compiler',
	'@astrojs/compiler-binding', '@astrojs/compiler-binding-darwin-arm64', 'framer-motion', 'playwright-core',
	'react', 'react-dom',
];
const SKIP_DEPS = new Set(['astro']); // only astro/zod is loaded (via @astrojs/markdown-remark); astro's own tree (vite...) is not

/** The pruned closure (the python heredoc in build.sh, ported): keep only the external roots and their deps. */
function pruneClosure(stage) {
	const root = join(stage, 'node_modules');
	const roots = [...ROOT_PACKAGES];
	// Modules the bundled server loads from disk at runtime (the plugin kernel, the workspace packages' own
	// server files, plugins' server.mjs) import bare specifiers too: their packages, and the plugin framework
	// (@deepseek-ai/cordis) they build on, are roots for the same reason. And every bare package the
	// from-disk modules import (including scripts launched as separate programs).
	for (const pj of readdirSync(join(stage, 'packages'), { withFileTypes: true })) {
		if (!pj.isDirectory()) continue;
		try {
			roots.push(JSON.parse(readFileSync(join(stage, 'packages', pj.name, 'package.json'), 'utf8')).name);
		} catch {
			// A folder without a package.json contributes nothing.
		}
	}
	roots.push('@deepseek-ai/cordis');
	for (const folder of ['src', 'packages', 'plugins']) {
		walk(join(stage, folder), (path) => {
			if (!/\.(mjs|js)$/u.test(path)) return;
			const text = readFileSync(path, 'utf8');
			for (const match of text.matchAll(/(?:from\s+|import\s*\(?\s*|require\()\s*['"]([^'"./\s][^'"]*)['"]/gu)) {
				const spec = match[1];
				if (spec.startsWith('node:')) continue;
				roots.push(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);
			}
		});
	}
	// Agent platform binaries (the Claude SDK's, Codex's) never ship: the bundled server boots without them
	// and those agents use the CLI on the reader's PATH instead.
	const excluded = (name) => /(?:claude-agent-sdk|codex|lightningcss)-(?:darwin|win32|linux)-/u.test(name);
	const pdir = (name) => join(root, ...name.split('/'));
	const depsOf = (name) => {
		try {
			const data = JSON.parse(readFileSync(join(pdir(name), 'package.json'), 'utf8'));
			return [...Object.keys(data.dependencies ?? {}), ...Object.keys(data.peerDependencies ?? {}), ...Object.keys(data.optionalDependencies ?? {})];
		} catch {
			return [];
		}
	};
	const seen = new Set();
	const queue = [...roots];
	for (let at = 0; at < queue.length; at += 1) {
		const name = queue[at];
		if (seen.has(name) || excluded(name)) continue;
		let isDir = false;
		try {
			isDir = statSync(pdir(name)).isDirectory();
		} catch {
			continue;
		}
		if (!isDir) continue;
		if (!existsSync(join(pdir(name), 'package.json'))) {
			for (const sub of readdirSync(pdir(name))) queue.push(`${name}/${sub}`);
			continue;
		}
		seen.add(name);
		if (!SKIP_DEPS.has(name)) queue.push(...depsOf(name));
	}
	for (const entry of readdirSync(root, { withFileTypes: true })) {
		const path = join(root, entry.name);
		if (entry.name.startsWith('@')) {
			if (!entry.isDirectory()) continue;
			for (const sub of readdirSync(path)) {
				if (!seen.has(`${entry.name}/${sub}`)) rmSync(join(path, sub), { recursive: true, force: true });
			}
			if (!readdirSync(path).length) rmSync(path, { recursive: true, force: true });
		} else if (!seen.has(entry.name)) {
			rmSync(path, { recursive: true, force: true });
		}
	}
	console.log(`[stage] closure: ${seen.size} packages kept`);
}

export async function stageBundled({ repo, resourcesDir }) {
	const stage = join(resourcesDir, 'retainnote');
	const exeName = process.platform === 'win32' ? 'node.exe' : 'node';
	rmSync(stage, { recursive: true, force: true });
	mkdirSync(join(stage, 'tools', 'retainnote-terminal', 'target', 'release'), { recursive: true });
	for (const dir of ['src', 'packages', 'plugins', 'bin']) copyTree(join(repo, dir), join(stage, dir));
	for (const dir of ['apps', 'public']) {
		if (existsSync(join(repo, dir))) copyTree(join(repo, dir), join(stage, dir));
	}
	for (const file of ['package.json', 'package-lock.json', 'tsconfig.json']) cpSync(join(repo, file), join(stage, file));
	mkdirSync(join(stage, 'node_modules'), { recursive: true });
	copyTree(join(repo, 'node_modules'), join(stage, 'node_modules'));
	linkBundledWorkspaces(stage);
	// What the running server never reads: sourcemaps, type declarations, and packages' own tests and
	// fixtures (together about half of node_modules). The dangling-link sweep below takes the orphans.
	// check-widgets loads playwright-core dynamically and uses an installed browser.
	for (const name of ['@playwright', 'playwright', 'typescript', '@typescript', '@openai', 'echarts', '@emoji-mart']) {
		rmSync(join(stage, 'node_modules', ...name.split('/')), { recursive: true, force: true });
	}
	for (const scope of ['@anthropic-ai']) {
		const dir = join(stage, 'node_modules', ...scope.split('/'));
		if (!existsSync(dir)) continue;
		for (const entry of readdirSync(dir)) {
			if (/(?:claude-agent-sdk)-(?:darwin|win32|linux)-/u.test(entry)) rmSync(join(dir, entry), { recursive: true, force: true });
		}
	}
	walk(join(stage, 'node_modules'), (path, entry) => {
		if (entry.isDirectory()) {
			if (['test', 'tests', '__tests__', 'fixtures'].includes(entry.name)) rmSync(path, { recursive: true, force: true });
			return;
		}
		if (path.endsWith('.map') || path.endsWith('.d.ts') || /\.test\./u.test(entry.name)) rmSync(path, { force: true });
	});
	// The terminal binary the server spawns.
	const termName = process.platform === 'win32' ? 'retainnote-terminal.exe' : 'retainnote-terminal';
	const term = join(repo, 'tools', 'retainnote-terminal', 'target', 'release', termName);
	// Cargo checks freshness. A previous package may have left a pre-ack host here.
	run('cargo', ['build', '--release', '--locked', '--manifest-path', join(repo, 'tools', 'retainnote-terminal', 'Cargo.toml')]);
	cpSync(term, join(stage, 'tools', 'retainnote-terminal', 'target', 'release', termName));
	// The built pages (SSR bundle for the production server).
	run(process.execPath, [join(repo, 'src', 'retainnote', 'client-build.mjs'), '--ssr', '--out', join(stage, 'client')], { cwd: repo });
	await bundleServer(repo, stage);
	pruneClosure(stage);
	// A node beside the server, so the app runs with neither the repository nor a system node.
	cpSync(process.execPath, join(resourcesDir, exeName));
	if (process.platform !== 'win32') {
		const { chmodSync } = await import('node:fs');
		chmodSync(join(resourcesDir, exeName), 0o755);
		chmodSync(join(stage, 'tools', 'retainnote-terminal', 'target', 'release', termName), 0o755);
	}
	// Dangling symlinks (from the deletions above) go: a missing target would fail the signing pass.
	walk(stage, (path, entry) => {
		if (entry.isSymbolicLink() && !existsSync(path)) unlinkSync(path);
	});
	if (process.platform === 'darwin') {
		run('codesign', ['--force', '--sign', '-', join(resourcesDir, exeName), join(stage, 'tools', 'retainnote-terminal', 'target', 'release', termName)]);
	}
	return stage;
}

export async function bundleServer(repo, stage) {
	// A single output file hoists even a dynamic import's external dependencies (including
	// the entire Pi SDK) into startup. Keep the AI process and on-demand code separate.
	const esbuild = await import('esbuild');
	// The plugin loader resolves these files by path at runtime, so esbuild
	// cannot discover them by traversing the server or CLI module graph.
	const { desktopPackages } = await import('../hot-update/backend.mjs');
	const backend = await desktopPackages(repo);
	const plugins = {};
	for (const plugin of readdirSync(join(repo, 'plugins'), { withFileTypes: true })) {
		if (!plugin.isDirectory()) continue;
		for (const name of ['build', 'server']) {
			const path = join(repo, 'plugins', plugin.name, name + '.mjs');
			if (existsSync(path)) plugins['plugins/' + plugin.name + '/' + name] = path;
		}
	}
	await esbuild.build({
		entryPoints: {
			server: join(repo, 'src', 'retainnote', 'production-serve.mjs'),
			'agent-host': join(repo, 'src', 'retainnote', 'agent-host.mjs'),
			// Windows setup expands workspace links into node_modules. Bundle the
			// tools too, so Node never has to strip types from those copies.
			'bin/retainnote': join(repo, 'bin', 'retainnote.mjs'),
			'bin/retainnote-mcp': join(repo, 'bin', 'retainnote-mcp.mjs'),
			'bin/retainnote-trial': join(repo, 'bin', 'retainnote-trial.mjs'),
			...plugins,
			...backend.entries,
		},
		plugins: [backend.plugin],
		outdir: stage,
		outExtension: { '.js': '.mjs' },
		splitting: true,
		chunkNames: 'server-parts/[name]-[hash]',
		// The staged AI code is fixed for this release. Hash it once here, not on every launch.
		define: { 'import.meta.retainnoteAiVersion': JSON.stringify(aiCodeVersion(stage)) },
		...nodeBundleOptions(),
	});
	for (const { id, setup, source } of backend.packages) {
		writeFileSync(join(stage, 'server-parts', id + '.mjs'), 'const __backendModuleURL = import.meta.url;\n' + source + '\nexport const setupHash = ' + JSON.stringify(setup) + ';\n');
	}
	// These modules read their assets relative to import.meta.url in shared parts.
	cpSync(join(repo, 'packages', 'ui', 'global.css'), join(stage, 'server-parts', 'global.css'));
	cpSync(join(repo, 'src', 'retainnote', 'server', 'articles', 'builtin-templates'), join(stage, 'server-parts', 'builtin-templates'), { recursive: true });
}

/** The AI-only publisher must use the same native/external modules as the installed service. */
export function nodeBundleOptions() {
	return {
		alias: {
			// The only export we use is re-exported verbatim from this helper. Importing
			// markdown-remark itself also boots the full markdown and highlighting pipeline.
			'@astrojs/markdown-remark': fileURLToPath(import.meta.resolve('@astrojs/internal-helpers/frontmatter')),
			'astro/zod': fileURLToPath(import.meta.resolve('astro/zod')),
		},
		bundle: true,
		platform: 'node',
		format: 'esm',
		target: 'node22',
		banner: { js: "import { createRequire as __bundleCreateRequire } from 'node:module'; const require = __bundleCreateRequire(import.meta.url);" },
		external: [
			'sharp', '@img/*', '@earendil-works/*',
			'@anthropic-ai/*', '@google/*', 'mermaid', 'jsdom', 'cytoscape',
			'cytoscape-fcose', 'elkjs', '@rdkit/*', 'katex', 'fsevents',
			'astro', 'astro/*', '@astrojs/*', 'vite', '@vitejs/*',
			'tailwindcss', '@tailwindcss/*', 'lightningcss', 'lightningcss-darwin-arm64',
			'lightningcss-win32-x64-msvc', 'lightningcss-linux-x64-gnu', 'rolldown', '@rolldown/*', 'framer-motion',
			'playwright', 'playwright-core', 'chromium-bidi', 'puppeteer-core',
		],
	};
}
