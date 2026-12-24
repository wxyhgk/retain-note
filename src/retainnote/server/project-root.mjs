import { fileURLToPath } from 'node:url';

// esbuild folds this module into <project>/server.mjs. Only the server moves:
// bin/, plugins/ and src/ are shipped in their original layout beside it.
export function projectRootFor(url) {
	return fileURLToPath(new URL(url.endsWith('/server.mjs') ? './' : '../../../', url));
}

export const projectRoot = projectRootFor(import.meta.url);
