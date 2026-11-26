// @ts-check
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { atomicWriteText } from './atomic-write.mjs';
import { parseConversationRecordRead, validateConversationRecord } from './conversation-validation.ts';
import { saidWhole } from './telling.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * The AI panel's conversations kept, each a folder of `chats/` (beside blog/, never published, kept out of git):
 *
 * - `index.md`: what was said, to read as a page, written as the host's page format says (`page`: its YAML
 *   frontmatter, how what the author said is shown; `plainPage` if none: the author's words quoted, the AI's answers'
 *   Markdown as it came). Each turn is added at its end once it is over;
 * - `ai/conversation.json`: all of it (its thinking, the tools it called, leave asked), the agent it was, which
 *   session of the agent's (to go on with it), and the last item put on the page (`pageThrough`).
 *
 * A conversation is a folder named for when it began (`chat-20261025-153012`); that name is its id.
 */
export class ChatStore {
	/**
	 * @param {string} root the `chats/` folder
	 * @param {{ page?: ChatPage }} [options] `page`: how a conversation is written as a page (none: `plainPage`)
	 */
	constructor(root, { page = plainPage } = {}) {
		this.root = root;
		/** How a conversation is written as a page. */
		this.format = page;
		/** Ids given and not yet written, so that two begun in the same second are not one. */
		this.given = new Set();
	}

	/** An id for a conversation begun at `date`, not one there is.
	 * @param {Date} [date]
	 */
	newId(date = new Date()) {
		/** @param {number} value */
		const pad = (value) => String(value).padStart(2, '0');
		const base = `chat-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
		let taken = new Set();
		try {
			taken = new Set(readdirSync(this.root));
		} catch {
			// No chats/ yet.
		}
		let id = base;
		for (let n = 2; taken.has(id) || this.given.has(id); n += 1) id = `${base}-${n}`;
		this.given.add(id);
		return id;
	}

	/** The conversations kept, as `ai/conversation.json` has them; the latest first. One that cannot be read is left out. */
	/** @returns {Promise<import('@blog/agent-protocol/conversation.ts').ConversationRecordRead[]>} */
	async list() {
		let names = [];
		try {
			names = (await readdir(this.root, { withFileTypes: true })).filter((entry) => entry.isDirectory() && isId(entry.name)).map((entry) => entry.name);
		} catch {
			return [];
		}
		const read = await Promise.all(names.map((id) => this.read(id).catch(() => null)));
		return read.filter((record) => record !== null).sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
	}

	/**
	 * @param {string} id
	 * @returns {Promise<import('@blog/agent-protocol/conversation.ts').ConversationRecordRead>}
	 */
	async read(id) {
		if (!isId(id)) throw Object.assign(new Error(t('没有这个对话')), { statusCode: 404 });
		let content;
		try {
			content = await readFile(this.#record(id), 'utf8');
		} catch (error) {
			if (/** @type {NodeJS.ErrnoException} */ (error)?.code === 'ENOENT') throw Object.assign(new Error(t('没有这个对话')), { statusCode: 404 });
			throw error;
		}
		try {
			return parseConversationRecordRead(JSON.parse(content), id);
		} catch (error) {
			throw Object.assign(new Error(t('对话「{id}」的记录格式不正确', { id })), { statusCode: 500, cause: error });
		}
	}

	/** Writes `record` (ai/conversation.json); `sync`, as the server stops. */
	/**
	 * @param {import('@blog/agent-protocol/conversation.ts').ConversationRecord} record
	 * @param {{ sync?: boolean }} [options]
	 */
	async save(record, { sync = false } = {}) {
		const { id } = record;
		if (!isId(id)) throw new Error(t('对话的名字不对：{id}', { id }));
		let json;
		try {
			json = `${JSON.stringify(record, null, '\t')}\n`;
			validateConversationRecord(JSON.parse(json));
		} catch (cause) {
			throw new Error(t('对话「{id}」的记录格式不正确', { id }), { cause });
		}
		if (sync) {
			mkdirSync(join(this.root, id, 'ai'), { recursive: true });
			writeAtOnce(this.#record(id), json);
		} else {
			await mkdir(join(this.root, id, 'ai'), { recursive: true });
			await atomicWriteText(this.#record(id), json);
		}
		this.given.delete(id);
	}

	/**
	 * What was said in a turn (`items`: the author's words, the AI's answers) added at the end of the page, as it is
	 * now (edited in the editor, perhaps); the page begun if there is none (`record`: its title and date).
	 */
	/**
	 * @param {Pick<import('@blog/agent-protocol/conversation.ts').ConversationRecord, 'id' | 'title' | 'created'>} record
	 * @param {import('@blog/agent-protocol/conversation.ts').ConversationItem[]} items
	 * @param {{ sync?: boolean }} [options]
	 */
	async append(record, items, { sync = false } = {}) {
		if (!isId(record.id)) throw new Error(t('对话的名字不对：{id}', { id: record.id }));
		const blocks = this.format.said(items);
		const page = this.page(record.id);
		const read = () => (existsSync(page) ? readFileSync(page, 'utf8') : this.format.front(record));
		// A page begun before anything was said is titled 新对话 until the conversation has a title (the author's, if retitled).
		/** @param {string} before */
		const titled = (before) => (record.title ? before.replace(/^(---\n(?:[^\n]*\n)*?)title: "新对话"\n/u, `$1title: ${JSON.stringify(record.title)}\n`) : before);
		/** @param {string} before */
		const next = (before) => titled(blocks ? `${before.replace(/\s*$/u, '')}\n\n${blocks}\n` : before);
		if (sync) {
			mkdirSync(join(this.root, record.id, 'ai'), { recursive: true });
			writeAtOnce(page, next(read()));
			return;
		}
		await mkdir(join(this.root, record.id, 'ai'), { recursive: true });
		await atomicWriteText(page, next(read()));
	}

	/**
	 * The page written anew with what was said in `items` (a conversation gone back to: what was taken out of it no
	 * longer on it); its properties kept as they are.
	 */
	/**
	 * @param {Pick<import('@blog/agent-protocol/conversation.ts').ConversationRecord, 'id' | 'title' | 'created'>} record
	 * @param {import('@blog/agent-protocol/conversation.ts').ConversationItem[]} items
	 * @param {{ onlyIfMissing?: boolean }} [options] Keep an existing page when retrying an import.
	 */
	async rewrite(record, items, { onlyIfMissing = false } = {}) {
		if (!isId(record.id)) throw new Error(t('对话的名字不对：{id}', { id: record.id }));
		const page = this.page(record.id);
		if (onlyIfMissing && await this.hasPage(record.id)) return false;
		const before = !onlyIfMissing && existsSync(page) ? await readFile(page, 'utf8') : '';
		const front = /^---\n[\s\S]*?\n---\n/u.exec(before)?.[0] ?? this.format.front(record);
		const blocks = this.format.said(items);
		if (!onlyIfMissing) await mkdir(join(this.root, record.id, 'ai'), { recursive: true });
		try {
			await atomicWriteText(page, blocks ? `${front.replace(/\s*$/u, '')}\n\n${blocks}\n` : front, { replace: !onlyIfMissing });
			return true;
		} catch (error) {
			// The page can appear after the first check, including through an editor save.
			if (onlyIfMissing && /** @type {NodeJS.ErrnoException} */ (error)?.code === 'EEXIST' && await this.hasPage(record.id)) return false;
			throw error;
		}
	}

	/** @param {string} id */
	async hasPage(id) {
		try {
			return (await stat(this.page(id))).isFile();
		} catch (error) {
			if (/** @type {NodeJS.ErrnoException} */ (error)?.code === 'ENOENT') return false;
			throw error;
		}
	}

	/** The order the author dragged the conversations into (`order.json`): their ids; none when never dragged. */
	async order() {
		try {
			const ids = JSON.parse(await readFile(join(this.root, 'order.json'), 'utf8'));
			return Array.isArray(ids) ? ids.filter(isId) : [];
		} catch {
			return [];
		}
	}

	/** @param {string[]} ids */
	async setOrder(ids) {
		await mkdir(this.root, { recursive: true });
		await atomicWriteText(join(this.root, 'order.json'), `${JSON.stringify(ids.filter(isId), null, '\t')}\n`);
	}

	/** The page of a conversation titled anew (the author named it): its `title:`. */
	/**
	 * @param {string} id
	 * @param {string} title
	 */
	async retitle(id, title) {
		if (!isId(id)) throw Object.assign(new Error(t('没有这个对话')), { statusCode: 404 });
		const page = this.page(id);
		if (!existsSync(page)) return;
		const before = await readFile(page, 'utf8');
		const next = before.replace(/^(---\n(?:[^\n]*\n)*?)title: [^\n]*\n/u, `$1title: ${JSON.stringify(title)}\n`);
		if (next !== before) await atomicWriteText(page, next);
	}

	/** @param {string} id */
	async remove(id) {
		if (!isId(id)) throw Object.assign(new Error(t('没有这个对话')), { statusCode: 404 });
		await rm(join(this.root, id), { recursive: true, force: true });
	}

	/** Where a conversation is written as a page. */
	/** @param {string} id */
	page(id) {
		return join(this.root, id, 'index.md');
	}

	/** @param {string} id */
	#record(id) {
		return join(this.root, id, 'ai', 'conversation.json');
	}
}

/** @param {string} id */
const isId = (id) => typeof id === 'string' && /^chat-\d{8}-\d{6}(-\d+)?$/u.test(id);

/**
 * @param {string} path
 * @param {string} content
 */
function writeAtOnce(path, content) {
	const temporary = `${path}.tmp`;
	writeFileSync(temporary, content, 'utf8');
	renameSync(temporary, path);
}

/**
 * How a conversation is written as a page (`index.md`), the host's to say: how one is begun, how what was said is put
 * on it. The page is the author's to edit; the store keeps its frontmatter as it is and adds each turn at its end.
 * @typedef {object} ChatPage
 * @property {(record: Pick<import('@blog/agent-protocol/conversation.ts').ConversationRecord, 'title' | 'created'>) => string} front a page begun: its YAML frontmatter, with a
 *   `title:` line (written `"新对话"` till the conversation has a title, then put over), no text yet
 * @property {(items: import('@blog/agent-protocol/conversation.ts').ConversationItem[]) => string} said what was said in `items` (a turn, or all of them):
 *   the author's words and the AI's answers as Markdown blocks; empty for nothing to show
 */

/** @type {ChatPage} the page with no host's conventions: a title and when it began; the author's words quoted. */
export const plainPage = {
	front: ({ title, created }) => ['---', `title: ${JSON.stringify(title || '新对话')}`, `created: ${String(created).slice(0, 10)}`, '---', ''].join('\n'), // i18n-ignore: written into the file
	said(items) {
		const blocks = [];
		for (const item of items) {
			if (item.kind === 'user') {
				blocks.push(saidWhole(item).split('\n').map((line) => `> ${line}`.trimEnd()).join('\n'));
				for (const path of item.pictures ?? []) blocks.push(`![](ai/pictures/${basename(path)})`);
			} else if (item.kind === 'message' && item.text.trim()) {
				blocks.push(item.text.trim());
			}
		}
		return blocks.join('\n\n');
	},
};
