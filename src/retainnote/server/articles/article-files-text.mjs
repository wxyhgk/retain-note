import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { PUBLISHED_FOLDERS, SLUG_PATTERN } from '@blog/markdown/articles/rules.mjs';
import { DriveText } from '../drive/drive-text.mjs';
import { cacheFolderNow } from '../own-names.mjs';

/** Where the words are kept: in the notes' (the browser tests': beside their blog/) .retainnote-cache/. */
export const articleFilesTextFolder = (privateRoot) => cacheFolderNow(privateRoot, 'file-text');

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
