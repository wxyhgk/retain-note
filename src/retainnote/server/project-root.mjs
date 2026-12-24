import { fileURLToPath } from 'node:url';

// esbuild may place this module in either desktop entry or a shared part.
// bin/, plugins/ and src/ are shipped in their original layout beside it.
export function projectRootFor(url) {
	if (new URL('.', url).pathname.endsWith('/server-parts/')) return fileURLToPath(new URL('../', url));
	return fileURLToPath(new URL(url.endsWith('/server.mjs') || url.endsWith('/agent-host.mjs') ? './' : '../../../', url));
}

export const projectRoot = projectRootFor(import.meta.url);
