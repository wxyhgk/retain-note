import { articleBundlePaths } from '../../../articles/bundle-paths.mjs';
import { programEnvOf } from '../program-env.mjs';

/**
 * MainSide (assemble.mjs) as the AI's process has it (docs/plans/agent-process.md): the main side's, asked across
 * processes (`main`: rpc.mjs's client of it; agent-process/main-side-rpc.mjs answers). What is only files on disk is
 * read here (a page's folder, the drive: `drive`, made here of the same settings).
 * @param {ReturnType<typeof import('../rpc.mjs').rpcClient>} main
 * @param {{
 *   capabilities: ReturnType<typeof import('./remote-registry.mjs').remoteRegistry>,
 *   projectRoot: string, notes: string, blogRoot: string,
 *   mainUrl: () => string | null,
 *   drive: import('../drive/drive.mjs').Drive,
 * }} where
 * @returns {import('./assemble.mjs').MainSide}
 */
export function mainSideClient(main, { capabilities, projectRoot, notes, blogRoot, mainUrl, drive }) {
	return {
		capabilities: /** @type {any} */ (capabilities),
		programEnv: programEnvOf({ projectRoot, notes, blogRoot, url: mainUrl }),
		articles: {
			list: () => main.call('articles.list'),
			read: (slug) => main.call('articles.read', slug),
			readMacros: (slug) => main.call('articles.readMacros', slug),
		},
		articleFolder: (slug) => articleBundlePaths(blogRoot, slug).directory,
		repositories: { list: () => main.call('repositories.list') },
		toReview: {
			touched: (slug, change) => main.call('toReview.touched', slug, change),
			undone: (slug, paths) => main.call('toReview.undone', slug, paths),
		},
		drive,
	};
}
