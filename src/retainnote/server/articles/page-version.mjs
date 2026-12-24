import { createHash } from 'node:crypto';
import { lstat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';
import { articleBundlePaths } from '../../../articles/bundle-paths.mjs';
import { notesRoot } from '../notes-root.mjs';
import { ownEnv } from '../own-names.mjs';

/** Files looked at in one article's folder; past this, only how many there are. */
const MAX_FILES = 5000;

/** Where the RetainNote's articles are: the notes' `blog/` (notes-root.mjs), or the browser tests' copy of their fixtures. */
export function retainnoteBlogRoot(projectRoot) {
	return ownEnv('BLOG_DIR') ? resolve(ownEnv('BLOG_DIR')) : resolve(notesRoot(projectRoot), 'blog');
}

/**
 * A short mark of what the RetainNote shows with `slug` open: every article's
 * `index.md` (the sidebar lists their titles) and every file in that
 * article's folder, by size and time of change. The page keeps a picture of
 * itself under this mark (page-snapshot.ts) and shows it on the next visit
 * only while the mark is the same, so it never shows what is no longer on disk.
 */
export async function pageVersion(blogRoot, slug) {
	return (await pageVersions(blogRoot, [slug]))[slug];
}

/** Only the first article's mark for callers that already have the sorted list. */
export async function initialPageVersion(blogRoot, slugs, options) {
	const first = slugs[0] ?? null;
	return {
		first,
		versions: first ? await pageVersions(blogRoot, [first], options) : {},
	};
}

/** The page's snapshot marks for many articles, sharing the sidebar-index scan between them. */
export async function pageVersions(blogRoot, slugs, { listNames = names, markFile = mark } = {}) {
	const indexHash = createHash('sha256');
	const index = (await listNames(blogRoot)).filter((name) => SLUG_PATTERN.test(name));
	for (let start = 0; start < index.length; start += 64) {
		const batch = index.slice(start, start + 64);
		const marks = await Promise.all(batch.map((name) => markFile(join(blogRoot, name, 'index.md'))));
		// The stored version is order-sensitive. Hash only after the whole batch resolves.
		batch.forEach((name, i) => indexHash.update(`${name}\0${marks[i]}\n`));
	}
	const indexMark = indexHash.digest('base64url');
	const entries = await Promise.all([...new Set(slugs)].map(async (slug) => {
		const hash = createHash('sha256');
		hash.update(indexMark);
		hash.update('\0\0');
		const seen = await addFolder(hash, articleBundlePaths(blogRoot, slug).directory, '', 0, listNames, markFile);
		hash.update(`\0${seen}`);
		return [slug, hash.digest('base64url').slice(0, 22)];
	}));
	return Object.fromEntries(entries);
}

async function names(folder) {
	try {
		return (await readdir(folder)).sort();
	} catch (error) {
		if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return [];
		throw error;
	}
}

async function mark(file) {
	try {
		const stats = await lstat(file);
		return `${stats.isDirectory() ? 'd' : stats.isSymbolicLink() ? 'l' : 'f'}${stats.size}:${stats.mtimeMs}`;
	} catch (error) {
		if (error?.code === 'ENOENT') return '-';
		throw error;
	}
}

/** Adds what is in `folder` (`path` within the article) to `hash`; how many entries it saw. */
async function addFolder(hash, folder, path, seen, listNames = names, markFile = mark) {
	for (const name of await listNames(folder)) {
		if (seen >= MAX_FILES) return seen + 1;
		const entryPath = path ? `${path}/${name}` : name;
		const entryMark = await markFile(join(folder, name));
		hash.update(`${entryPath}\0${entryMark}\n`);
		seen += 1;
		if (entryMark.startsWith('d')) seen = await addFolder(hash, join(folder, name), entryPath, seen, listNames, markFile);
	}
	return seen;
}
