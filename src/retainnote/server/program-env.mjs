import { delimiter, resolve } from 'node:path';

import { articleBundlePaths } from '../../articles/bundle-paths.mjs';
import { TEXT_FOLDER } from './drive/drive-text.mjs';
import { retainnoteEnv } from './own-names.mjs';

/**
 * The environment of a program the RetainNote runs for an AI (a terminal's shell, an agent of the AI panel): the
 * retainnote command on PATH, plus RETAINNOTE_ variables for the notes, this server (`url()`: the main side's, where
 * tell_author and app_status go), the open article and the drive. The same on the main side and in the AI's process.
 * @param {{ projectRoot: string, notes: string, blogRoot: string, url: () => string | null }} where
 * @returns {(slug: string | null, driveRoot: string | null) => Record<string, string>}
 */
export function programEnvOf({ projectRoot, notes, blogRoot, url }) {
	return (slug, driveRoot) => ({
		PATH: `${resolve(projectRoot, 'bin')}${delimiter}${process.env.PATH ?? ''}`,
		...retainnoteEnv({
			NOTES_DIR: notes,
			// This server, for what only a running RetainNote does (tell_author, app_status): not another's server.json
			// found by the code's folder (a test server's programs would find the author's).
			...(url() ? { URL: url() } : {}),
			...(slug ? { ARTICLE: slug, ARTICLE_DIR: articleBundlePaths(blogRoot, slug).directory, ARTICLE_FILE: articleBundlePaths(blogRoot, slug).markdown } : {}),
			...(driveRoot ? { DRIVE_DIR: driveRoot, DRIVE_TEXT: resolve(driveRoot, TEXT_FOLDER) } : {}),
		}),
	});
}
