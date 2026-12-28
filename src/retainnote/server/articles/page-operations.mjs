import { randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { t } from '@blog/i18n/index.mjs';
import { atomicWriteText, contentRevision, syncFolder } from '../files/atomic-write.mjs';
import { ProgramLockBusyError, withProgramLock } from '../files/program-lock.mjs';

/**
 * A change to several pages carried through though the program is cut off in the middle (docs/plans/article-operations.md,
 * 第七节). What is to be done is written down first, on the disk, in the notes' `.retainnote-ops/`: every page's text as
 * it was and as it will be, every folder to be moved. Then it is done, step by step; then the paper is thrown away. One
 * found lying there was left by a program that ended: whichever program sees it first does the rest (`recover`).
 *
 * This knows papers, not pages: how a step is done is the repository's (`carry`, article-repository.mjs), which also
 * holds the pages' locks meanwhile. Each paper has a lock of its own, held by the program working from it: one still
 * running is never taken over, and two never redo the same one.
 */

/** In the notes' folder, not in their cache: what is in it cannot be worked out again from the pages. */
export const OPERATIONS_FOLDER = '.retainnote-ops';

const VERSION = 1;
const PAPER = '.jsonl';
const LEFT = '.left.json';
/** By when it was written, so that they are redone in the order they were begun. */
const ID = /^(\d{13}-[\da-f]{8})\.(?:jsonl(?:\..+\.tmp)?|lock)$/u;

/** The papers this process works from, shared by every copy of this module in it (a hot update loads another). */
const ours = globalThis[Symbol.for('retainnote.page-operations')] ??= new Set();

/**
 * @typedef {object} Step one page's part, as written down
 * @property {'text' | 'make' | 'move' | 'renamed'} do
 * @property {string} slug
 * @property {string[]} [needs] pages whose own part must have been done: what is taken out of one page is taken out
 *   only once the other has it
 * @property {string | null} [was] its text before
 * @property {string} [next] its text after
 * @property {boolean} [keep] the text before kept in its history
 * @property {string} [to] where its folder goes
 */

/** What became of a step: done (or found done), the page changed by someone else since (`changed`), or no longer there (`gone`). */
/** @typedef {'done' | 'changed' | 'gone'} Outcome */

export class PageOperations {
	/**
	 * @param {string} blogRoot
	 * @param {{
	 *   carry: (step: any, how: { live: boolean, again: (step: any) => Promise<void> }) => Promise<Outcome>,
	 *   takeBack: (step: any) => Promise<void>,
	 *   stash: (step: any) => Promise<unknown>,
	 *   titleOf: (slug: string) => Promise<string>,
	 *   hold: (slugs: string[], task: () => Promise<any>) => Promise<any>,
	 *   settle: (owed: any) => Promise<unknown>,
	 * }} how `carry`: does one step (`live`: by the program that thought of it; `again`: writes down a step worked out
	 * anew; a 409 it throws: the page was changed meanwhile); `takeBack`: a page just made, taken away again; `stash`:
	 * keeps the text a page was to have where its author finds it; `titleOf`: what the author calls a page; `hold`: runs
	 * a task holding these pages' locks; `settle`: does something owed (`owe`)
	 */
	constructor(blogRoot, { carry, takeBack, stash, titleOf, hold, settle }) {
		this.folder = join(dirname(resolve(blogRoot)), OPERATIONS_FOLDER, basename(resolve(blogRoot)));
		this.carry = carry;
		this.takeBack = takeBack;
		this.stash = stash;
		this.titleOf = titleOf;
		this.hold = hold;
		this.settle = settle;
	}

	/**
	 * Does `steps`, in their order; the caller holds the locks of all their pages. Nothing done yet when it fails: as if
	 * never asked. Failing later (a full disk), the paper stays and the rest is done once a program looks. The pages left
	 * as they are because something that takes no lock wrote them meanwhile, and those that needed one of these.
	 * @param {Step[]} steps
	 * @returns {Promise<string[]>}
	 */
	async commit(steps) {
		if (!steps.length) return [];
		// One write is whole or not at all by itself.
		if (steps.length === 1) return this.#work(null, steps, { live: true });
		return this.#own(newId(), async (id) => {
			await this.#write(id, { steps });
			return this.#work(id, steps, { live: true });
		});
	}

	/**
	 * Writes down something to be done later (the links that follow a title still being typed), which another program does
	 * (`settle`) if this one ends before. `paid`: it is done, or no longer wanted; `leave`: it could not be done now.
	 * @param {any} owed
	 * @returns {Promise<{ paid: () => Promise<void>, leave: () => Promise<void> }>}
	 */
	owe(owed) {
		return new Promise((given, failed) => {
			const run = this.#own(newId(), async (id) => {
				await this.#write(id, { owed });
				const paid = await new Promise((ended) => {
					const end = (value) => () => {
						ended(value);
						return run.then(() => {});
					};
					given({ paid: end(true), leave: end(false) });
				});
				if (paid) await this.#discard(id);
			});
			run.catch(failed);
		});
	}

	/**
	 * Does the rest of what programs that ended left undone. Never throws: what cannot be done now (a page busy, a full
	 * disk) stays for the next time. Not to be asked while holding a page.
	 */
	async recover() {
		let names;
		try {
			names = await readdir(this.folder);
		} catch (error) {
			if (error?.code !== 'ENOENT') console.warn(`[retainnote] ${error?.message ?? error}`);
			return;
		}
		for (const id of [...new Set(names.map((name) => ID.exec(name)?.[1]).filter(Boolean))].sort()) {
			// This process is at it (another program's is told by its lock).
			if (ours.has(this.#path(id))) continue;
			try {
				await this.#own(id, () => this.#redo(id), { wait: 0 });
			} catch (error) {
				if (error instanceof ProgramLockBusyError || error?.code === 'PAGE_BUSY') continue;
				console.warn(`[retainnote] 没做完的改动 ${id} 这次还是没能做完：${error?.message ?? error}`); // i18n-ignore: developer log
			}
		}
	}

	/**
	 * What the author is to know of what was redone, given to `tell` once each: any program may have redone it, only the
	 * RetainNote running can tell them.
	 * @param {(notice: { title: string, body: string, page: string | null }) => unknown} tell
	 */
	async tellLeft(tell) {
		const names = await readdir(this.folder).catch(() => []);
		for (const name of names.filter((each) => each.endsWith(LEFT)).sort()) {
			const path = join(this.folder, name);
			let left = null;
			try {
				left = JSON.parse(await readFile(path, 'utf8'));
			} catch (error) {
				if (!(error instanceof SyntaxError)) continue;
			}
			if (left) await tell(noticeOf(left));
			await rm(path, { force: true });
		}
	}

	#path(id, extension = PAPER) {
		return join(this.folder, `${id}${extension}`);
	}

	#own(id, task, options) {
		return withProgramLock(this.#path(id, '.lock'), async () => {
			ours.add(this.#path(id));
			try {
				return await task(id);
			} finally {
				ours.delete(this.#path(id));
			}
		}, options);
	}

	/** Puts the paper there, whole, on the disk. Its first line; what is done since is added below it. */
	async #write(id, operation) {
		// Never in git, whatever the .gitignore above it says; there before anything else is.
		const root = dirname(this.folder);
		await mkdir(this.folder, { recursive: true });
		await writeFile(join(root, '.gitignore'), '*\n', { flag: 'wx' }).catch((error) => {
			if (error?.code !== 'EEXIST') throw error;
		});
		const text = JSON.stringify(operation);
		await atomicWriteText(this.#path(id), `${JSON.stringify({ version: VERSION, sum: contentRevision(text), operation: text })}\n`, { durable: true });
		await syncFolder(root);
		await syncFolder(dirname(root));
	}

	async #discard(id) {
		await rm(this.#path(id), { force: true, maxRetries: 5, retryDelay: 20 });
		// Come back after a power cut, it would be held against what was written since.
		await syncFolder(this.folder);
	}

	async #redo(id) {
		let text = null;
		try {
			text = await readFile(this.#path(id), 'utf8');
		} catch (error) {
			if (error?.code !== 'ENOENT') throw error;
		}
		// One cut off while it was being written: under its temporary name still, so nothing of it was begun.
		for (const name of await readdir(this.folder)) {
			if (name.startsWith(`${id}${PAPER}.`) && name.endsWith('.tmp')) await rm(join(this.folder, name), { force: true });
		}
		if (text === null) return;
		const paper = readPaper(text);
		// A newer RetainNote's: its to finish.
		if (paper?.version > VERSION) return;
		if (!paper) {
			// Written whole before anything was begun, so the disk spoiled it since. Not guessed at: put aside, the pages as they are.
			await rename(this.#path(id), this.#path(id, '.broken'));
			await this.#tellLater(id, { broken: `${OPERATIONS_FOLDER}/${basename(this.folder)}/${id}.broken` });
			return;
		}
		if (paper.owed) {
			await this.settle(paper.owed);
			await this.#discard(id);
			return;
		}
		const slugs = paper.steps.flatMap((step) => [step.slug, ...(step.do === 'renamed' ? [step.to] : [])]);
		await this.hold(slugs, () => this.#work(id, paper.steps, { live: false, done: paper.done, torn: !text.endsWith('\n') }));
	}

	/** The steps not done yet, each noted as it is done; then the paper thrown away. The pages left as they are. */
	async #work(id, steps, { live, done = new Set(), torn = false }) {
		/** @type {Map<string, Outcome | 'waits'>} */
		const left = new Map();
		const made = [];
		/** Pages neither done nor waiting for one: their folder could not be moved. */
		const unmoved = new Set();
		let begun = false;
		const notes = id ? await open(this.#path(id), 'a') : null;
		try {
			// A note cut off in the middle of its line would take the next one with it.
			if (torn) await notes?.appendFile('\n');
			for (const [at, step] of steps.entries()) {
				if (done.has(at)) continue;
				if (step.needs?.some((slug) => left.has(slug))) {
					left.set(step.slug, 'waits');
					continue;
				}
				let outcome;
				try {
					outcome = await this.carry(step, {
						live,
						// On the disk before the page is: else a page as neither text says would be found.
						again: async ({ was, next }) => {
							await notes?.appendFile(`${JSON.stringify({ at, was, next })}\n`);
							await notes?.sync().catch(() => {});
						},
					});
				} catch (error) {
					if (!live) throw error;
					// Nothing but pages made for it so far: taken away again, and it was never asked.
					if (!begun || made.length === at) {
						await notes?.close();
						for (const page of made) await this.takeBack(page);
						if (id) await this.#discard(id);
						throw error;
					}
					if (error?.statusCode !== 409) throw error;
					outcome = 'changed';
				}
				if (outcome !== 'done') {
					left.set(step.slug, outcome);
					if (outcome === 'changed') {
						if (typeof step.next === 'string') await this.stash(step);
						else unmoved.add(step.slug);
					}
					continue;
				}
				begun = true;
				if (step.do === 'make') made.push(step);
				// Not waited for on the disk: lost, the page itself says it was done, unless changed since.
				await notes?.appendFile(`${JSON.stringify({ at })}\n`);
			}
		} finally {
			await notes?.close().catch(() => {});
		}
		// A page gone since has nothing to say; one changed, and one waiting for it, the author is to know of.
		const pages = [...left].filter(([, why]) => why !== 'gone');
		if (!live && pages.length) {
			const named = (those) => Promise.all(pages.filter(([slug, why]) => (why === 'changed' && !unmoved.has(slug)) === those).map(async ([slug]) => ({ slug, title: await this.titleOf(slug) })));
			await this.#tellLater(id, { changed: await named(true), untouched: await named(false) });
		}
		if (id) await this.#discard(id);
		return pages.map(([slug]) => slug);
	}

	async #tellLater(id, left) {
		console.warn(`[retainnote] ${noticeOf(left).title}：${noticeOf(left).body}`);
		await atomicWriteText(this.#path(id, LEFT), `${JSON.stringify(left)}\n`, { durable: true });
	}
}

const newId = () => `${String(Date.now()).padStart(13, '0')}-${randomUUID().slice(0, 8)}`;

/** The paper `text` is: its steps as last worked out, which are done; null when it is not whole. */
function readPaper(text) {
	const [first, ...notes] = text.split('\n');
	let paper;
	try {
		const { version, sum, operation } = JSON.parse(first);
		if (version > VERSION) return { version };
		if (version !== VERSION || contentRevision(operation) !== sum) return null;
		paper = { version, ...JSON.parse(operation) };
	} catch {
		return null;
	}
	const done = new Set();
	// The last piece is empty, or a note cut off: what it says was not begun, or can be seen from the page.
	for (const line of notes.slice(0, -1)) {
		let note;
		try {
			note = JSON.parse(line);
		} catch {
			continue;
		}
		const step = paper.steps?.[note?.at];
		if (!step) continue;
		if (typeof note.next === 'string') Object.assign(step, { was: note.was, next: note.next });
		else done.add(note.at);
	}
	return { ...paper, done };
}

/** @typedef {{ slug: string, title: string }} Named */
/** @param {{ broken?: string, changed?: Named[], untouched?: Named[] }} left */
function noticeOf({ broken, changed = [], untouched = [] }) {
	const named = (pages) => pages.map(({ title }) => `「${title}」`).join('');
	if (broken) {
		return {
			title: t('有一次改动没做完，记录也坏了'),
			body: t('拆页、并入、改名或移动时程序中断了，留下的记录读不出来，所以没有再动任何页面。记录留在 {file}，最近改过的页面请看一眼。', { file: broken }),
			page: null,
		};
	}
	return {
		title: t('有一次中断的改动，{count} 页没有改', { count: changed.length + untouched.length }),
		body: [
			...(changed.length ? [t('{pages}中断以后又改过，保留了现在的内容；本来要写的那份在它的历史版本里。', { pages: named(changed) })] : []),
			...(untouched.length ? [t('{pages}没有动：它中断以后又改过，或者要等别的页面先改好。', { pages: named(untouched) })] : []),
		].join('\n'),
		page: (changed[0] ?? untouched[0])?.slug ?? null,
	};
}
