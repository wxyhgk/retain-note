import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { nodeBundleOptions } from '../desktop-build/stage-bundled.mjs';
import { isBackend } from '../../src/retainnote/updates/backend-catalog.mjs';
import { views, services } from '../../src/retainnote/updates/catalog.mjs';

export const repository = fileURLToPath(new URL('../../', import.meta.url));
export const entries = Object.fromEntries([
	...Object.entries(views).map(([id, file]) => [id, 'src/retainnote/' + file]),
	...Object.entries(services),
]);

// Resolve shared objects through the running host. Bundling a second copy of
// React, a context or the locale registry breaks hooks and loses user state.
function sharedImports(id) {
	return {
		name: 'retainnote-host',
		setup(builder) {
			builder.onResolve({ filter: /^(react|react-dom|react\/jsx-runtime|@blog\/i18n\/index\.mjs)$/ }, ({ path }) =>
				({ path: path + '.cjs', namespace: 'shared' }));
			builder.onResolve({ filter: /^\.\/[^/]+\.host$/ }, () => ({ path: id, namespace: 'imports' }));
			builder.onLoad({ filter: /.*/, namespace: 'shared' }, ({ path }) => ({
				contents: 'module.exports = globalThis[Symbol.for("retainnote.view.shared")][' + JSON.stringify(path.slice(0, -4)) + '];',
			}));
			builder.onLoad({ filter: /.*/, namespace: 'imports' }, () => ({
				contents: 'module.exports = globalThis[Symbol.for("retainnote.view.imports")][' + JSON.stringify(id) + '];',
			}));
		},
	};
}

/** Build exactly one entry. CSS imported by the entry travels inside the
 * signature and is attached only while this particular view is selected. */
export async function buildModule(id, { root = repository, entry } = {}) {
	if (!Object.hasOwn(entries, id)) throw new Error('Unknown update target: ' + id);
	if (!entry && !entries[id]) throw new Error('Missing --entry for ' + id);
	if (isBackend(id)) {
		const { buildBackend } = await import('./backend.mjs');
		const { format, setup, source } = await buildBackend(id, root, { entry });
		return JSON.stringify({ format, id, setup, source });
	}
	const view = Object.hasOwn(views, id);
	const options = view
		? { platform: 'browser', jsx: 'automatic', target: 'es2022', plugins: [sharedImports(id)] }
		: id === 'agent-host' ? nodeBundleOptions() : { platform: 'node', target: 'node22' };
	const result = await build({
		...options, absWorkingDir: resolve(root), entryPoints: [resolve(root, entry ?? entries[id])],
		bundle: true, format: 'esm', write: false, outfile: 'module.mjs', metafile: true,
		minify: true, legalComments: 'inline', logLevel: 'silent',
		define: { 'process.env.NODE_ENV': '"production"' },
	});
	const js = result.outputFiles.find((file) => file.path.endsWith('.mjs'));
	const css = result.outputFiles.find((file) => file.path.endsWith('.css'));
	if (!js || !js.text.trim() || result.outputFiles.length !== (css && view ? 2 : 1)) throw new Error('Expected one module');
	if (view && Object.values(result.metafile.outputs).some((output) => output.imports.length > 0)) throw new Error('Unbundled browser dependency');
	if (!view && id !== 'agent-host' && Object.values(result.metafile.outputs).some((output) =>
		output.imports.some((dep) => !dep.path.startsWith('node:')))) throw new Error('Bundle server dependencies or use node: builtins');
	return js.text + (css ? '\nexport const moduleStyle=' + JSON.stringify(css.text) + ';' : '');
}
