import { join } from 'node:path';
import { createRequire } from 'node:module';

// The guest listener serves exactly this self-contained bundle. Never serve the
// workspace, Vite's module graph, project files or the authenticated device proxy.
export async function buildGuest(root, outDir) {
	const esbuild = createRequire(join(root, 'package.json'))('esbuild');
	await esbuild.build({
		entryPoints: [join(root, 'src/retainnote/sharing/guest.tsx')],
		outfile: join(outDir, 'guest.js'),
		define: { 'process.env.NODE_ENV': '"production"' },
		bundle: true, minify: true, jsx: 'automatic', target: 'es2022', legalComments: 'inline',
	});
}
