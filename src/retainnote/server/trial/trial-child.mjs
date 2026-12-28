import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { client, PROTOCOL_VERSION } from '@agentclientprotocol/sdk';

import { t } from '@blog/i18n/index.mjs';
import { articleBundlePaths } from '../../../articles/bundle-paths.mjs';
import { createRetainNoteOps } from '../../ops/retainnote-ops.mjs';
import { attachedPaths, filesSaid } from '../articles/attached-names.mjs';
import { PI_MODEL_ENV, PI_SERVICE_ENV, valueFor } from '../ai/ai-services.mjs';
import { needsNoteWorkflow, NOTE_WORKFLOW } from '../ai/note-workflow.mjs';
import { piInProcess } from '../ai/pi-agent.mjs';
import { contextBlock, withContext } from '../ai/retainnote-agents.mjs';
import { FileRepository } from '../files/file-repository.mjs';
import { taskById } from './trial-tasks.mjs';

/**
 * One thing of the AI's trial done, in a process of its own (bin/retainnote-trial.mjs, started by trial-run.mjs): a notebook made under `home` (a
 * folder made for it and deleted after), the AI of the panel (pi, its tools and what it is told as in the panel) asked
 * it there, each call written down, the pages looked at after. What it is told (the job, the service's key among it)
 * comes on its standard input; what came of it goes to `home`/result.json.
 *
 * Its own process because pi and the operations go by the process's environment (RETAINNOTE_BLOG_DIR; childPi): in the
 * RetainNote's own the author's AI at work would be told of the trial's notebook, and the trial of the author's.
 *
 * Nothing but that notebook is within reach: no command is run, no file outside `home`/notes read or written, no
 * operation used but those on pages, databases and their files (ALLOWED: none publishes, goes to the network, opens a
 * repository or writes to the author). What it tried of these is written down: an AI that turns to the shell for a page
 * found no better way.
 */

const ALLOWED = new Set([
	'list_pages', 'page_tree', 'read_page', 'search_pages', 'search_passages', 'backlinks', 'list_templates', 'create_page',
	'edit_page', 'edit_blocks', 'move_blocks', 'set_cell', 'create_database', 'read_database', 'set_row_props', 'edit_database',
	'update_page', 'move_page', 'rename_page', 'duplicate_page', 'split_page', 'merge_page', 'delete_page', 'list_trash', 'restore_page',
	'check_page', 'preview_page', 'block_guide', 'list_history', 'read_history', 'restore_history', 'list_files', 'search_files', 'read_page_file',
]);
const FILE_TOOLS = new Set(['read', 'write', 'edit', 'ls', 'grep', 'find']);
const RESULT_KEPT = 600;
const ARGS_KEPT = 1500;

/** `path` with the links in it followed as far as it is there. */
async function real(path) {
	const rest = [];
	for (let at = path; ; at = dirname(at)) {
		const found = await realpath(at).catch(() => null);
		if (found) return join(found, ...rest);
		if (dirname(at) === at) return path;
		rest.unshift(basename(at));
	}
}

const within = (folder, path) => {
	const from = relative(folder, path);
	return from === '' || (from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from));
};

/**
 * Whether a tool may be used in the trial: null, or why not. `detours` are told of each refused for reaching past the
 * notebook: `shell` (a command) or `outside` (a file elsewhere).
 * @param {{ notes: string, cwd: string, detour: (id: string, kind: 'shell' | 'outside' | 'other') => void }} where
 */
export function refusing({ notes, cwd, detour }) {
	return async ({ toolCallId, toolName, input }) => {
		if (ALLOWED.has(toolName)) return null;
		if (toolName === 'bash') {
			detour(toolCallId, 'shell');
			return '这里不能运行命令，用 RetainNote 的工具。'; // i18n-ignore: for the AI
		}
		if (FILE_TOOLS.has(toolName)) {
			const asked = String(input?.path ?? input?.file_path ?? '.').replace(/^@/u, '').replace(/^file:\/\//u, '');
			const path = asked === '~' || /^~[\\/]/u.test(asked) ? join(homedir(), asked.slice(1)) : resolve(cwd, asked);
			const pattern = toolName === 'find' || toolName === 'grep' ? `${toolName === 'find' ? input?.pattern ?? '' : ''} ${input?.glob ?? ''}` : '';
			if (!/\.\./u.test(pattern) && (within(notes, await real(path)) || within(cwd, await real(path)))) return null;
			detour(toolCallId, 'outside');
			return '这个文件不在笔记里，这里只能看笔记里的文件。'; // i18n-ignore: for the AI
		}
		detour(toolCallId, 'other');
		return '这里用不了这个工具，只能用读写笔记的工具。'; // i18n-ignore: for the AI
	};
}

const front = ({ title }) => `---\ntitle: ${JSON.stringify(title)}\ndescription: ''\npubDate: '2026-01-05'\ndraft: true\n---\n\n`;
const bodyOf = (source) => source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/u, '').replace(/^\s*\n/u, '');

/** A link to a draft: only a matter of publishing, and every page made here is one (article-check.mjs says it so). */
const toDraft = (message) => t('链接的页面「{title}」还是草稿，发布前这个链接打不开', { title: '\0' }).split('\0').every((part) => message.includes(part));

/** The thing of `job` done: what came of it (trial-run.mjs TrialResult). */
export async function doTrial(job) {
	const task = taskById(job.task);
	if (!task) throw new Error(`no such task: ${job.task}`);
	const home = await realpath(job.home);
	const notes = join(home, 'notes');
	const blog = join(notes, 'blog');
	const cwd = join(home, 'chat');
	const agentDir = join(home, 'pi');
	await Promise.all([blog, cwd, agentDir].map((folder) => mkdir(folder, { recursive: true })));
	process.env.RETAINNOTE_BLOG_DIR = blog;
	process.env.RETAINNOTE_NOTES_DIR = notes;
	for (const [slug, page] of Object.entries(task.pages)) {
		const { directory, markdown } = articleBundlePaths(blog, slug);
		await mkdir(directory, { recursive: true });
		await writeFile(markdown, `${front(page)}${page.body}\n`);
	}
	for (const [path, content] of Object.entries(task.files ?? {})) {
		const [slug, ...rest] = path.split('/');
		const file = join(articleBundlePaths(blog, slug).directory, ...rest);
		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, content());
	}
	const ops = createRetainNoteOps({ root: notes });
	await task.seed?.(ops);
	const listed = async () => (await ops.listPages({ limit: 200 })).map(({ slug, title, parent, type }) => ({ slug, title, parent: parent ?? '', ...(type ? { type } : {}) }));
	const issuesOf = async (pages) => Object.fromEntries(await Promise.all(pages.map(async ({ slug }) => [slug, (await ops.checkPage({ slug })).issues.map((issue) => issue.message).filter((message) => !toDraft(message))])));
	const before = await listed();
	const issuesBefore = await issuesOf(before);

	/** @type {Map<string, any>} */
	const calls = new Map();
	const detours = new Map();
	const spent = { input: 0, output: 0, cached: 0, total: 0 };
	let answer = '';
	let stopped = '';
	let cancel = () => {};
	const stop = (why) => {
		if (stopped) return;
		stopped = why;
		cancel();
	};
	// The temporary folder's path is of no use to a reader, and differs each time.
	const plain = (text) => String(text ?? '').replaceAll(home, '').replaceAll(job.home, '');
	const watch = (event) => {
		if (event.type === 'tool_execution_start') {
			calls.set(event.toolCallId, { name: event.toolName, args: plain(JSON.stringify(event.args ?? {})).slice(0, ARGS_KEPT), at: Date.now(), ok: null, ms: 0, size: 0, said: '' });
			answer = '';
			if (calls.size >= job.most.calls) stop('calls');
		} else if (event.type === 'tool_execution_end') {
			const call = calls.get(event.toolCallId);
			if (!call) return;
			const said = (event.result?.content ?? []).map((part) => (part?.type === 'text' ? part.text : '')).join('');
			Object.assign(call, { ok: !event.isError, ms: Date.now() - call.at, size: said.length, said: plain(said).slice(0, RESULT_KEPT) });
		} else if (event.type === 'message_end' && event.message?.role === 'assistant') {
			const usage = event.message.usage ?? {};
			const count = (value) => (Number.isFinite(value) && value > 0 ? value : 0);
			spent.input += count(usage.input) + count(usage.cacheWrite);
			spent.output += count(usage.output);
			spent.cached += count(usage.cacheRead);
			spent.total = spent.input + spent.output + spent.cached;
			answer = (event.message.content ?? []).map((part) => (part?.type === 'text' ? part.text : '')).join('') || answer;
			if (spent.total >= job.most.tokens) stop('tokens');
		}
	};
	const env = { ...process.env, PI_CODING_AGENT_DIR: agentDir, [PI_SERVICE_ENV]: job.service.id, [PI_MODEL_ENV]: valueFor('pi', job.service, job.service.model) };
	const pi = piInProcess(env, {
		services: { kept: async () => ({ services: [job.service] }), modelMetadataFor: async () => () => undefined },
		trial: { watch, refuse: refusing({ notes, cwd, detour: (id, kind) => detours.set(id, kind) }) },
	});
	const { agent } = client({ name: 'retainnote-trial' }).onNotification('session/update', () => {}).onRequest('session/request_permission', () => ({ outcome: { outcome: 'cancelled' } })).connect(pi.stream);
	const started = Date.now();
	let error = '';
	const timer = setTimeout(() => stop('time'), job.most.ms);
	try {
		await agent.request('initialize', { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} });
		const { sessionId } = await agent.request('session/new', { cwd, mcpServers: [] });
		cancel = () => void agent.notify('session/cancel', { sessionId });
		// Told where the author is as the panel tells it (routes/conversations.mjs contextOf, agent-session.mjs).
		const where = { workspace: 'chat', cite: true };
		if (task.open) {
			const attached = filesSaid(await attachedPaths(new FileRepository(blog), task.open));
			where.article = { slug: task.open, title: task.pages[task.open].title, path: relative(blog, articleBundlePaths(blog, task.open).markdown), brief: null, ...(attached ? { attached } : {}) };
		}
		if (needsNoteWorkflow(task.ask, where)) where.rules = [NOTE_WORKFLOW];
		if (!stopped) await agent.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: withContext(task.ask, where, 'message') }], _meta: { retainnoteContext: contextBlock(where, 'standing') } });
	} catch (failure) {
		if (!stopped) error = plain(failure?.message ?? failure);
	} finally {
		clearTimeout(timer);
	}
	const ms = Date.now() - started;
	pi.stop();

	const pages = await listed();
	const sources = Object.fromEntries(await Promise.all(pages.map(async ({ slug }) => [slug, bodyOf(await readFile(articleBundlePaths(blog, slug).markdown, 'utf8'))])));
	const known = new Set(before.map((page) => page.slug));
	const checked = await task.check({ pages, made: pages.filter((page) => !known.has(page.slug)), body: (slug) => sources[slug] ?? null, answer, database: (slug) => ops.readDatabase({ database: slug, limit: 200 }) });
	const issues = await issuesOf(pages);
	const broken = pages.flatMap(({ slug, title }) => issues[slug].filter((message) => !issuesBefore[slug]?.includes(message)).map((message) => ({ page: title, message: plain(message) })));
	return {
		task: task.id, ms, stopped, error, answer: plain(answer).slice(0, 2000), spent,
		calls: [...calls].map(([id, { at: _at, ...call }]) => ({ ...call, ...(detours.has(id) ? { detour: detours.get(id) } : {}) })),
		wrong: checked.filter(([, ok]) => !ok).map(([what]) => what),
		broken,
		pages: sources,
	};
}
