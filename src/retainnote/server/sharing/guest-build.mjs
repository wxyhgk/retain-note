import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

// The guest listener serves exactly this self-contained bundle, and Mermaid beside it, which the page asks for when it
// has a diagram to draw. Never serve the workspace, Vite's module graph, project files or the authenticated device proxy.
export const GUEST_FILES = { 'guest.js': 'text/javascript', 'guest.css': 'text/css', 'guest-mermaid.js': 'text/javascript' };

export async function buildGuest(root, outDir) {
	const { default: milkdownSource } = await import('../../../plugins/milkdown-source.mjs');
	const require = createRequire(join(root, 'package.json'));
	const source = milkdownSource({ root, build: true });
	const mermaid = require('esbuild').build({
		stdin: { contents: "export { default } from 'mermaid';", resolveDir: root },
		outfile: join(outDir, 'guest-mermaid.js'),
		define: { 'process.env.NODE_ENV': '"production"' },
		bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'inline', logLevel: 'error',
	});
	const guest = require('esbuild').build({
		conditions: ['module', 'style'],
		plugins: [{
			name: 'guest-milkdown',
			setup(build) {
				build.onResolve({ filter: /^mermaid$/ }, () => ({ path: '/guest-mermaid.js', external: true }));
				// The guest targets modern browsers. Keep the same KaTeX fonts, once in WOFF2.
				build.onLoad({ filter: /[\\/]katex[\\/]dist[\\/]katex\.min\.css$/ }, async ({ path }) => {
					const css = await readFile(path, 'utf8');
					return { contents: css.replace(/,url\(fonts\/[^)]*\.(?:woff|ttf)\) format\("[^"]+"\)/gu, ''), loader: 'css' };
				});
				// The fork uses Vue JSX inside its node views. Keep React JSX for the surrounding UI.
				build.onLoad({ filter: /[\\/]milkdown[\\/].*\.tsx$/ }, async ({ path }) => {
					const result = await source.transform(await readFile(path, 'utf8'), path);
					return result ? { contents: result.code, loader: 'js' } : undefined;
				});
				// Match the workspace's Milkdown fork and use just one copy of ProseMirror.
				build.onResolve({ filter: /^@milkdown\// }, async ({ path }) => {
					if (path.startsWith('@milkdown/prose/') && path.endsWith('.css')) return { path: require.resolve(path) };
					const file = await source.resolveId(path);
					return file ? { path: file } : undefined;
				});
				build.onResolve({ filter: /^(?:prosemirror-[\w-]+|@codemirror\/[\w-]+|codemirror|katex|vue)$/ }, ({ path, pluginData }) =>
					pluginData?.deduped ? undefined : build.resolve(path, {
						resolveDir: root, kind: 'import-statement', pluginData: { deduped: true },
					}));
			},
		}],
		loader: { '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' },
		entryPoints: [join(root, 'src/retainnote/sharing/guest.tsx')],
		outfile: join(outDir, 'guest.js'),
		define: { 'process.env.NODE_ENV': '"production"', __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' },
		bundle: true, minify: true, jsx: 'automatic', target: 'es2022', legalComments: 'inline',
	});
	await Promise.all([mermaid, guest]);
}
