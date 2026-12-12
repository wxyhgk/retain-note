import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/**
 * The last version of the RetainNote's own code that started (docs/apps-design.md, 最小启动): when an edit breaks the
 * RetainNote itself, RetainNote.app opens that version instead (a checkout of it in .retainnote-cache/rescue, the articles and the
 * rest linked to the real ones). Kept each time the RetainNote finishes starting, when its code is as committed: then the
 * commit is what started.
 */

/** The RetainNote's own code: an edit outside these (an article, a picture) does not change what starts. */
const CODE = ['src', 'packages', 'plugins', 'bin', 'astro.config.mjs', 'package.json', 'package-lock.json', 'tsconfig.json'];

/** Where it is kept: `.retainnote-cache/last-good.json` of the project. */
export const lastGoodFile = (root) => join(root, '.retainnote-cache', 'last-good.json');

/**
 * The RetainNote at `root` has started: its commit kept as the last good one, when its code is as committed (and it is in a
 * repository). What was kept (or null, and why not).
 * @returns {Promise<{ commit: string, at: string } | { commit: null, why: string }>}
 */
export async function keepLastGood(root) {
	try {
		const { stdout: commit } = await run('git', ['-C', root, 'rev-parse', 'HEAD'], { windowsHide: true });
		const { stdout: changed } = await run('git', ['-C', root, 'status', '--porcelain', '--', ...CODE], { windowsHide: true });
		if (changed.trim()) return { commit: null, why: 'uncommitted' };
		const kept = { commit: commit.trim(), at: new Date().toISOString() };
		await mkdir(dirname(lastGoodFile(root)), { recursive: true });
		await writeFile(lastGoodFile(root), `${JSON.stringify(kept)}\n`);
		return kept;
	} catch {
		return { commit: null, why: 'no-git' };
	}
}

/** The last good version kept, or null. */
export async function lastGood(root) {
	return readFile(lastGoodFile(root), 'utf8').then((text) => JSON.parse(text), () => null);
}
