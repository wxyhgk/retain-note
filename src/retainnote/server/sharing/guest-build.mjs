import { join } from 'node:path';
import { createRequire } from 'node:module';

// The guest listener serves exactly this self-contained bundle. Never serve the
// workspace, Vite's module graph, project files or the authenticated device proxy.
export async function buildGuest(root, outDir) {
	const esbuild = createRequire(join(root, 'package.json'))('esbuild');
	const { default: milkdownSource } = await import('../../../plugins/milkdown-source.mjs');
	const source = milkdownSource({ root, build: true });
	await esbuild.build({
		plugins: [{
			name: 'guest-milkdown',
			setup(build) {
				// Match the workspace's Milkdown fork and use just one copy of ProseMirror.
				build.onResolve({ filter: /^@milkdown\// }, async ({ path }) => {
					const file = await source.resolveId(path);
					return file ? { path: file } : undefined;
				});
				build.onResolve({ filter: /^prosemirror-[\w-]+$/ }, ({ path, pluginData }) =>
					pluginData?.deduped ? undefined : build.resolve(path, {
						resolveDir: root, kind: 'import-statement', pluginData: { deduped: true },
					}));
			},
		}],
		entryPoints: [join(root, 'src/retainnote/sharing/guest.tsx')],
		outfile: join(outDir, 'guest.js'),
		define: { 'process.env.NODE_ENV': '"production"' },
		bundle: true, minify: true, jsx: 'automatic', target: 'es2022', legalComments: 'inline',
	});
}
