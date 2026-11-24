import { lstat, readdir, readFile, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';

import { findArticleReferences } from '@blog/markdown/articles/article-references.mjs';
import { PUBLISHED_FOLDERS, SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';
import { BIBLIOGRAPHY_PATH } from '@blog/markdown/references/bibtex.mjs';
import { articleBundlePaths } from '../../../articles/bundle-paths.mjs';
import { articleSummary } from '../../../articles/schemas.mjs';

/**
 * 文件检查 (设置 › 维护): across all the notes, the files of a page's img/ and assets/ that nothing points at, and what
 * a page points at that is not there. Only looks: what to do with them is the author's (moved to the trash one by one,
 * from 设置; a missing one shown where the page points at it).
 *
 * A file is used when the page's index.md points at it, or at its folder (as the 文件 panel counts: article-references),
 * or when its name is written anywhere in the page or in its own text files (a widget's page reading `data.csv`, a
 * script naming its input): better a file kept that is not used than one put in the trash that is.
 */

/** Text files of a page's that may name its other files: read for their names (up to {@link TEXT_LIMIT} each). */
const TEXT = new Set(['.md', '.html', '.htm', '.js', '.mjs', '.ts', '.tsx', '.jsx', '.css', '.json', '.py', '.ipynb', '.txt', '.yaml', '.yml', '.toml', '.sh', '.r', '.jl', '.m', '.tex', '.inp', '.gjf', '.com']);
const TEXT_LIMIT = 1024 * 1024;

/**
 * @typedef {{ slug: string, title: string, path: string, size: number, modified: number }} UnusedFile
 * @typedef {{ slug: string, title: string, path: string, kind: string, count: number }} MissingFile
 * @typedef {{ pages: number, files: number, unused: UnusedFile[], missing: MissingFile[] }} FilesCheck
 */

/** Every file under `folder` (dot files and folders left out), as paths from `base`, with their size and when changed. */
async function filesUnder(base, folder) {
	const found = [];
	let entries;
	try {
		entries = await readdir(join(base, folder), { withFileTypes: true });
	} catch {
		return found;
	}
	for (const entry of entries) {
		if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
		const path = `${folder}/${entry.name}`;
		if (entry.isDirectory()) found.push(...(await filesUnder(base, path)));
		else if (entry.isFile()) {
			const info = await stat(join(base, path)).catch(() => null);
			if (info) found.push({ path, size: info.size, modified: info.mtimeMs });
		}
	}
	return found;
}

async function exists(path) {
	try {
		await lstat(path);
		return true;
	} catch {
		return false;
	}
}

/**
 * Whether a reference names one of the page's files for sure: a picture, an @file, the cover; a link or HTML only when
 * it goes into img/ or assets/ or names a file (`report.pdf`), not a page (`other-page`, `../other/`).
 */
function namesAFile(reference) {
	if (reference.kind === 'image' || reference.kind === 'file' || reference.kind === 'frontmatter') return true;
	return PUBLISHED_FOLDERS.includes(reference.path.split('/', 1)[0]) || Boolean(extname(reference.path));
}

/**
 * The files of every page checked.
 * @param {string} blogRoot
 * @returns {Promise<FilesCheck>}
 */
export async function checkNoteFiles(blogRoot) {
	/** @type {FilesCheck} */
	const result = { pages: 0, files: 0, unused: [], missing: [] };
	let entries;
	try {
		entries = await readdir(blogRoot, { withFileTypes: true });
	} catch {
		return result;
	}
	for (const entry of entries) {
		if (!entry.isDirectory() || entry.isSymbolicLink() || !SLUG_PATTERN.test(entry.name)) continue;
		const slug = entry.name;
		const paths = articleBundlePaths(blogRoot, slug);
		let source;
		try {
			source = await readFile(paths.markdown, 'utf8');
		} catch {
			continue;
		}
		result.pages += 1;
		const title = articleSummary(source, slug).title || slug;
		const references = findArticleReferences(source);
		const referenced = new Set(references.map((reference) => reference.path));
		const files = (await Promise.all(PUBLISHED_FOLDERS.map((folder) => filesUnder(paths.directory, folder)))).flat();
		result.files += files.length;

		// The page's words and its own text files', for the names written in them.
		const texts = [{ path: 'index.md', text: source }];
		for (const file of files) {
			if (!TEXT.has(extname(file.path).toLowerCase()) || file.size > TEXT_LIMIT) continue;
			texts.push({ path: file.path, text: await readFile(join(paths.directory, file.path), 'utf8').catch(() => '') });
		}
		const pointedAt = (path) => {
			if (referenced.has(path)) return true;
			const parts = path.split('/');
			for (let length = 1; length < parts.length; length += 1) if (referenced.has(parts.slice(0, length).join('/'))) return true;
			return false;
		};
		for (const file of files) {
			if (file.path === BIBLIOGRAPHY_PATH || pointedAt(file.path)) continue;
			// Named in the page's words or by another of its files (as a widget's code does): used.
			const name = basename(file.path);
			if (texts.some((text) => text.path !== file.path && text.text.includes(name))) continue;
			result.unused.push({ slug, title, path: file.path, size: file.size, modified: file.modified });
		}

		const missing = new Map();
		for (const reference of references) {
			if (!namesAFile(reference)) continue;
			const known = missing.get(reference.path);
			if (known) {
				known.count += 1;
				continue;
			}
			if (await exists(join(paths.directory, ...reference.path.split('/')))) continue;
			missing.set(reference.path, { slug, title, path: reference.path, kind: reference.kind, count: 1 });
		}
		result.missing.push(...missing.values());
	}
	const byPage = (left, right) => left.title.localeCompare(right.title, 'zh-CN', { numeric: true }) || left.path.localeCompare(right.path);
	result.unused.sort(byPage);
	result.missing.sort(byPage);
	return result;
}
