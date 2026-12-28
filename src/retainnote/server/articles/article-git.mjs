import { execFile } from 'node:child_process';
import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { assertArticleSlug } from '../../../articles/bundle-paths.mjs';
import { t } from '@blog/i18n/index.mjs';
import { findArticleReferences } from '@blog/markdown/articles/article-references.mjs';

const run = promisify(execFile);

/**
 * The articles as git sees them: which have changes not committed yet, and
 * committing one. Pushing stays the author's, outside the RetainNote.
 *
 * Committing an article takes its folder, and with it the folders of
 * articles that are gone from disk (renamed or deleted in the RetainNote): left
 * behind, a renamed article would be published twice, under both names.
 * Nothing else that is changed or staged is touched.
 *
 * When `blog/` is in no git repository, there is nothing to show (`available: false`).
 */
export class ArticleGit {
	#root;
	/** blog/ as git names it: through no symbolic link (macOS's /var is /private/var). */
	#blog = '';

	constructor(blogRoot, { git = 'git' } = {}) {
		this.blogRoot = resolve(blogRoot);
		this.git = git;
	}

	/**
	 * `changed`: per article folder, `new` (never committed) or `modified`;
	 * `vanished`: folders committed once and gone from disk.
	 */
	async status() {
		const root = await this.#repository();
		if (!root) return { available: false, changed: {}, vanished: [] };
		const output = await this.#git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', this.#blog, this.#private(root)]);
		const changed = {};
		const touched = new Set();
		const uncut = new Map();
		const entries = output.split('\0');
		for (let index = 0; index < entries.length; index += 1) {
			const entry = entries[index];
			if (entry.length < 4) continue;
			const code = entry.slice(0, 2);
			// A rename lists where it went, then where it came from.
			const paths = [entry.slice(3)];
			if (code.includes('R') || code.includes('C')) paths.push(entries[(index += 1)]);
			for (const path of paths) {
				const slug = this.#slugOf(root, path);
				if (!slug) continue;
				touched.add(slug);
				if (!uncut.has(slug)) uncut.set(slug, new Set((await uncutPictures(resolve(this.#blog, slug))).map((file) => resolve(this.#blog, slug, file))));
				if (uncut.get(slug).has(resolve(root, path))) continue;
				changed[slug] = code === '??' && changed[slug] !== 'modified' ? 'new' : 'modified';
			}
		}
		const vanished = [];
		for (const slug of touched) {
			if (!(await exists(resolve(this.#blog, slug)))) {
				vanished.push(slug);
				delete changed[slug];
			}
		}
		return { available: true, changed, vanished: vanished.sort() };
	}

	/**
	 * What is never committed, whatever .gitignore says: an article's ai/ (its brief, the AIs' work and log,
	 * earlier versions), as a pathspec. The repository is public.
	 */
	#private(root) {
		const blog = relative(root, this.#blog).split(sep).join('/');
		// blog/ may be the repository itself.
		return `:(glob,exclude)${blog ? `${blog}/` : ''}*/ai/**`;
	}

	/** Commits the article's folder, and the folders of articles gone from disk, with `message`. */
	async commit(slug, message) {
		assertArticleSlug(slug);
		if (typeof message !== 'string' || !message.trim()) throw new GitError(t('提交说明不能为空'), 400);
		const root = await this.#repository();
		if (!root) throw new GitError(t('blog/ 不在 git 仓库里'), 409);
		const { changed, vanished } = await this.status();
		if (!changed[slug] && !vanished.length) throw new GitError(t('这一页没有要提交的改动'), 409);
		const folders = [slug, ...vanished].map((name) => resolve(this.#blog, name));
		// A folder gone whose removal is staged already is neither on disk nor in the index: `add` would not find it.
		const indexed = [];
		for (const folder of folders.slice(1)) if ((await this.#git(root, ['ls-files', '--', folder])).trim()) indexed.push(folder);
		const kept = (await uncutPictures(folders[0])).map((file) => `:(top,exclude,literal)${relative(root, resolve(folders[0], file)).split(sep).join('/')}`);
		await this.#git(root, ['add', '-A', '--', folders[0], ...indexed, this.#private(root), ...kept]);
		// With paths, only they are committed: whatever else was staged stays staged.
		await this.#git(root, ['commit', '--quiet', '-m', message.trim(), '--', ...folders, this.#private(root), ...kept]);
		const commit = (await this.#git(root, ['rev-parse', '--short', 'HEAD'])).trim();
		return { commit, vanished };
	}

	/** The repository blog/ is in, or null; asked again until there is one (a `git init` later). */
	async #repository() {
		if (this.#root) return this.#root;
		try {
			this.#blog = await realpath(this.blogRoot);
			this.#root = resolve((await this.#git(this.#blog, ['rev-parse', '--show-toplevel'])).trim());
		} catch {
			return null;
		}
		return this.#root;
	}

	/** The article folder a path of the repository is in, if any. */
	#slugOf(root, path) {
		const inBlog = relative(this.#blog, resolve(root, path));
		if (!inBlog || inBlog.startsWith('..')) return null;
		const [slug, rest] = inBlog.split(sep, 2);
		// A file right in blog/ is no article's.
		return rest === undefined ? null : slug;
	}

	async #git(cwd, args) {
		try {
			const { stdout } = await run(this.git, args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
			return stdout;
		} catch (error) {
			const said = String(error?.stderr ?? '').trim().split('\n').filter(Boolean).pop();
			throw new GitError(said ? `git：${said}` : t('git 命令失败'), 500);
		}
	}
}

/**
 * The pictures of an article kept here only: what a cropped one was cut from, and its earlier crops, none of them shown
 * in the page. What the author cut away is not to be read in a public repository.
 */
async function uncutPictures(folder) {
	const source = await readFile(resolve(folder, 'index.md'), 'utf8').catch(() => '');
	if (!source.includes('original=')) return [];
	const references = findArticleReferences(source);
	const shown = new Set(references.filter(({ kind }) => kind !== 'original').map(({ path }) => path));
	const originals = [...new Set(references.filter(({ kind }) => kind === 'original').map(({ path }) => path))];
	const files = new Set(originals);
	for (const original of originals) {
		const at = original.lastIndexOf('/') + 1;
		const earlier = `${original.slice(at).replace(/\.[^.]+$/u, '')}-crop`;
		for (const name of await readdir(resolve(folder, original.slice(0, at))).catch(() => [])) if (name.startsWith(earlier)) files.add(original.slice(0, at) + name);
	}
	return [...files].filter((file) => !shown.has(file));
}

async function exists(path) {
	try {
		await lstat(path);
		return true;
	} catch {
		return false;
	}
}

export class GitError extends Error {
	constructor(message, statusCode) {
		super(message);
		this.name = 'GitError';
		this.statusCode = statusCode;
	}
}
