import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { PUBLISHED_FOLDERS, SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';
import { tableSource } from '@blog/office/kinds.mjs';
import { DriveText } from '../drive/drive-text.mjs';
import { cacheFolder } from '../own-names.mjs';

/** Words as they are compared: full-width as half-width, a Mac's decomposed letters as whole ones, case aside. */
export const normalized = (text) => String(text ?? '').normalize('NFKC').toLocaleLowerCase('zh-CN');

/** How much of a long line is given, round the first word found in it. */
const LINE_PART = 240;

/** A file's words without the data written in them (a picture in a page's base64): nothing one looks for, and lines of any length. */
const withoutData = (text) => text.replace(/[A-Za-z0-9+/]{256,}={0,2}/gu, (run) => (/[a-z]/u.test(run) && /[A-Z]/u.test(run) && /\d/u.test(run) ? '…' : run));

/**
 * The lines of `text` that hold all of `words`, or, where no line does, any of them; a workbook's (`sheets`) by the
 * sheet they are in, as its blank rows are not kept and a line's number is not a row's.
 */
function matchingLines(text, words, sheets) {
	const all = [];
	const some = [];
	let sheet;
	for (const [index, line] of text.split('\n').entries()) {
		if (sheets && line.startsWith('## 工作表 ')) sheet = line.slice('## 工作表 '.length).trim(); // i18n-ignore: as drive-text.mjs writes it
		const plain = normalized(line);
		const held = words.filter((word) => plain.includes(word));
		if (!held.length) continue;
		const from = Math.max(0, line.length > LINE_PART ? plain.indexOf(held[0]) - LINE_PART / 4 : 0);
		const part = line.slice(from, from + LINE_PART).trim();
		const said = `${from > 0 ? '…' : ''}${part}${from + LINE_PART < line.length ? '…' : ''}`;
		(held.length === words.length ? all : some).push({ ...(sheets ? { sheet } : { line: index + 1 }), text: said });
	}
	return all.length ? all : some;
}

/** Where the words are kept: in the notes' (the browser tests': beside their blog/) .retainnote-cache/. */
export const articleFilesTextFolder = (privateRoot) => cacheFolder(privateRoot, 'file-text');

/**
 * The words of the files attached to the pages (a PDF, a Word file, a log in a page's img/ or assets/), for ⌘K (after
 * SiYuan's search of assets' contents; the idea only): read as the drive's are (drive/drive-text.mjs: Office files,
 * PDFs through `pdftotext`, plain text), only what changed read again, kept in the notes' cache (`textFolder`, out of
 * git: `.retainnote-cache/file-text/`), not beside the files. Nothing is read until something is searched for, and then
 * a moment's wait at most: what is not read yet is found the next time.
 */
export class ArticleFilesText {
	/**
	 * @param {string} blogRoot the pages' folders
	 * @param {string} textFolder where their files' words are kept
	 * @param {{ pdftotext?: string | null, staleAfter?: number }} [options]
	 */
	constructor(blogRoot, textFolder, options = {}) {
		this.textFolder = textFolder;
		this.text = new DriveText(
			{ root: async () => blogRoot },
			{
				// Only the pages' img/ and assets/ looked through: soon again (a file just put in a page is found).
				staleAfter: 5000,
				...options,
				textFolder: () => textFolder,
				// A page's folder, its img/ and assets/, what is in them: not its index.md, nor other folders.
				include: (path, folder) => {
					const names = path.split('/');
					if (names.length === 1) return folder && SLUG_PATTERN.test(names[0]);
					if (names.length === 2) return folder && PUBLISHED_FOLDERS.includes(names[1]);
					return true;
				},
			},
		);
	}

	/**
	 * The attached files whose words hold `query` (case aside): each its page, its path in the page's folder
	 * (`assets/a.pdf`), the words round the first place it is in.
	 * @returns {Promise<{ results: Array<{ slug: string, path: string, snippet: string }>, indexing: boolean }>}
	 */
	async search(query, { limit = 20, wait = 800 } = {}) {
		await this.#ignored();
		const found = await this.text.search(query, { limit: 400, wait });
		const results = found.results
			.filter((result) => result.snippet)
			.map((result) => {
				const slash = result.path.indexOf('/');
				return { slug: result.path.slice(0, slash), path: result.path.slice(slash + 1), snippet: result.snippet };
			})
			.slice(0, limit);
		return { results, indexing: found.indexing };
	}

	/**
	 * The attached files whose words hold every word of `query`, each with the lines they are on, for an AI
	 * (search_files). What changed is read again first, however short ago that was done: a file just put in a page is
	 * found. `indexing`: still at it after `wait` ms, so a file missing here may be one not read yet; `unread`: those
	 * whose words cannot be had. `slug`: only that page's.
	 * @param {string} query
	 * @param {{ slug?: string, wait?: number, linesOf?: number }} [options]
	 */
	async lines(query, { slug, wait = 10_000, linesOf = 5 } = {}) {
		await this.#ignored();
		let done = false;
		const read = (async () => {
			// One under way may have looked in the page before the file was there.
			if (this.text.index.refreshing) await this.text.index.refreshing.catch(() => {});
			await this.refresh();
			done = true;
		})();
		let timer;
		await Promise.race([read, new Promise((resolve) => (timer = setTimeout(resolve, wait)))]).finally(() => clearTimeout(timer));
		read.catch(() => {}); // Failing after the wait: the next search says so.
		// As it was before the words are looked in: finished meanwhile, they may still be the old ones.
		const indexing = !done;

		const words = normalized(query).split(/\s+/u).filter(Boolean);
		const inPage = ({ path }) => !slug || path.startsWith(`${slug}/`);
		const split = (path) => ({ slug: path.slice(0, path.indexOf('/')), path: path.slice(path.indexOf('/') + 1) });
		const { root, files } = await this.text.texts();
		const results = [];
		for (const { path } of files.filter(inPage).sort((left, right) => left.path.localeCompare(right.path, 'zh-CN', { numeric: true }))) {
			const text = withoutData(await this.text.text(root, path));
			const whole = normalized(text);
			if (!words.length || !words.every((word) => whole.includes(word))) continue;
			const found = matchingLines(text, words, Boolean(tableSource(path)?.sheet));
			results.push({ ...split(path), matches: found.length, lines: found.slice(0, linesOf) });
		}
		return { results, indexing, unread: (await this.text.unread()).filter(inPage).map((entry) => ({ ...entry, ...split(entry.path) })) };
	}

	/** Read again what changed (a file written into a page). */
	refresh() {
		return this.text.refresh();
	}

	#marked = false;
	/** The cache folder out of git even where the notes' .gitignore does not say so (as the pages' text index). */
	async #ignored() {
		if (this.#marked) return;
		this.#marked = true;
		const ignore = join(dirname(this.textFolder), '.gitignore');
		await mkdir(dirname(ignore), { recursive: true }).catch(() => {});
		await writeFile(ignore, '*\n', { flag: 'wx' }).catch(() => {});
	}
}
