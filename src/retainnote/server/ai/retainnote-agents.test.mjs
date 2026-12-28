import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';
import { ChatStore } from '@blog/agents/chat-store.mjs';
import { promptFor } from '@blog/agents/inline-ai.mjs';
import { noPushEnv } from '@blog/agents/risky-commands.mjs';
import { filesSaid } from '../articles/attached-names.mjs';
import { CITE_RULE, contextBlock, NO_PUSH_HELPER, retainnoteChatPage, retainnoteTell, withContext } from './retainnote-agents.mjs';
import { citationsIn } from '@blog/document/note-citations.ts';

const standIn = fileURLToPath(new URL('../../../../tests/e2e/fake-agents/claude-agent-acp', import.meta.url));
const agent = { id: 'claude', name: 'Claude', acp: standIn };

test('what is said is told where the author is, marked as the RetainNote’s; with nothing to tell, as it was said', () => {
	assert.equal(withContext('总结一下'), '总结一下');
	const told = withContext('总结一下', {
		article: { title: '方法', path: 'method/index.md', brief: 'method/ai/brief.md' },
		selection: { start: 12, end: 14, text: '```py\nx = 1\n```' },
		mentions: [{ title: '结果', path: 'result/index.md', brief: null }],
	});
	assert.equal(told, [
		'总结一下',
		'',
		'<retainnote-context>',
		'（RetainNote 自动附上的，说明用户现在在看什么；不是用户写的话）',
		'当前打开的文章：《方法》，文件 method/index.md；它的写作要求文件是 method/ai/brief.md，先读',
		'这句话选中的是《方法》（method/index.md）的第 12–14 行：',
		'````markdown',
		'```py\nx = 1\n```',
		'````',
		'用 @ 提到的文章：《结果》，文件 result/index.md（没有 ai/brief.md，不用找）',
		'回答里说到这些或别的文章时，写出标题并用《》括起来：RetainNote 会把它变成能点开的链接',
		'写 ```widget 交互模块或 HTML 文件时，按它将放进去的宽度写：必须能缩到约 320px 宽，且页面本身永不横向滚动。用流式布局（width:100%、max-width、flex/grid 子项 min-width:0），不要给容器或画布写死像素宽；canvas 和 SVG 按容器实测的宽高设置，并在尺寸变化时重绘。只有表格、图表和代码块可以超宽，且各自装进 overflow-x:auto 的盒子里。写完或改完用 check_widgets 验，它会量 320px 下的横向溢出。',
		'</retainnote-context>',
	].join('\n'));
});

test('for pi (its system prompt changed only where it differs): where the author is there, what goes with each thing said with it', () => {
	const where = {
		article: { title: '方法', slug: 'method', path: 'method/index.md' },
		selection: { start: 35, end: 35, text: 'H₂O₂ 的步数' },
		files: ['/chats/c/ai/files/ab12cd34/opt.log'],
	};
	const standing = contextBlock(where, 'standing');
	assert.match(standing, /当前打开的文章：《方法》/u);
	assert.doesNotMatch(standing, /选中|附上的文件/u);
	// Told with each message, the same lines selected again told again.
	const message = withContext('这部分在图里没有', where, 'message');
	assert.match(message, /^这部分在图里没有\n\n<retainnote-context>/u);
	assert.match(message, /这句话选中的是《方法》（method\/index\.md）的第 35 行：\n```markdown\nH₂O₂ 的步数\n```/u);
	assert.match(message, /用户随这条消息给你的文件（在本机，用读文件的工具或命令去读）：\n- \/chats\/c\/ai\/files\/ab12cd34\/opt\.log/u);
	// The article too, a line (its brief in the system prompt): told once there, a model lost it after a long run.
	assert.match(message, /当前打开的文章：《方法》，文件 method\/index\.md（slug: method，文件路径相对于笔记的 blog\/ 目录）\n/u);
	assert.match(withContext('你好', { article: where.article }, 'message'), /^你好\n\n<retainnote-context>[\s\S]*当前打开的文章：《方法》/u);
	const switched = withContext('看这一篇', { article: { title: '结果', slug: 'result', path: 'result/index.md' } }, 'message');
	assert.match(switched, /《结果》，文件 result\/index\.md（slug: result，/u);
	assert.equal(withContext('你好', {}, 'message'), '你好');
	// Selected lines cut short: said so, and where the rest is.
	const cut = withContext('总结', { ...where, selection: { start: 1, end: 900, text: '很长', cut: true } }, 'message');
	assert.match(cut, /选中的太长，上面只有开头 2 个字；其余的在文件的这几行里/u);
	// Some words of a paragraph selected: which, after the paragraph; the whole of it selected, nothing more.
	const words = withContext('这个词什么意思', { ...where, selection: { start: 35, end: 35, text: 'H₂O₂ 的步数', words: '步数' } }, 'message');
	assert.match(words, /```\n其中用户选中的只是这几个字：「步数」；/u);
	assert.doesNotMatch(withContext('总结', { ...where, selection: { ...where.selection, words: 'H₂O₂ 的步数' } }, 'message'), /其中用户选中的/u);
});

test('an isolated conversation is told to use RetainNote tools for notes outside its workspace', () => {
	const told = contextBlock({ workspace: 'chat' }, 'standing');
	assert.match(told, /这个对话独有的空文件夹/u);
	assert.match(told, /不要在这里寻找笔记里的 AGENTS\.md、ai\/ 或 assets\//u);
	assert.match(told, /RetainNote 页面工具或 retainnote 命令/u);
});

test('the page open but not given (its chip not clicked): told which it is, by title and file, not its words; given, not twice', () => {
	const open = { slug: 'method', title: '方法', path: 'method/index.md' };
	// Only open: one line, standing (pi has it in its system prompt), with the 《》 convention.
	const only = withContext('看看当前的两个结构', { open });
	assert.equal(only, [
		'看看当前的两个结构',
		'',
		'<retainnote-context>',
		'（RetainNote 自动附上的，说明用户现在在看什么；不是用户写的话）',
		'作者正开着的页面：《方法》，文件 method/index.md（没附上正文；作者说「当前」「这篇」「这个」时多半指它，需要时去读）',
		'回答里说到这些或别的文章时，写出标题并用《》括起来：RetainNote 会把它变成能点开的链接',
		'</retainnote-context>',
	].join('\n'));
	assert.match(contextBlock({ open }, 'standing'), /作者正开着的页面：《方法》/u);
	assert.equal(contextBlock({ open }, 'message'), '');
	// Given (attached), the same page: the article line as before, not the open one too.
	const given = withContext('看看', { article: { ...open, brief: null }, open, selection: { start: 3, end: 3, text: '一行' } });
	assert.match(given, /当前打开的文章：《方法》，文件 method\/index\.md/u);
	assert.match(given, /这句话选中的是《方法》/u);
	assert.doesNotMatch(given, /作者正开着的页面/u);
	// Another given than the one open: both.
	const other = withContext('对比一下', { article: { title: '结果', slug: 'result', path: 'result/index.md', brief: null }, open });
	assert.match(other, /当前打开的文章：《结果》[\s\S]*作者正开着的页面：《方法》/u);
	// Neither: nothing told.
	assert.equal(withContext('你好', {}), '你好');
});

test('what the widgets in the answers told of themselves (note.tell) goes with what is said next, each by its title', () => {
	const widgets = [{ title: '参数', state: '{"a":7}' }, { title: '', state: 'null' }];
	const told = withContext('用 a=7 重算', { widgets }, 'message');
	assert.match(told, /对话里的交互模块（你写的 ```widget）现在的状态，是用户在模块里操作后模块用 note\.tell 交给你的：\n- 「参数」：\{"a":7\}\n- 「交互模块」：null/u);
	// Not where the author is: not in pi's system prompt.
	assert.equal(contextBlock({ widgets }, 'standing'), '');
});


test('a conversation given the RetainNote’s tell is told where the author is so, marked <retainnote-context>', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'retainnote-agents-'));
	const sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, tell: retainnoteTell });
	t.after(async () => {
		sessions.closeAll();
		// Windows can hold the cwd until the ACP child actually exits after closeAll().
		await rm(cwd, { recursive: true, force: true, maxRetries: 15, retryDelay: 50 });
	});
	const session = await sessions.start({ agent, cwd, env: { PATH: process.env.PATH } });
	const where = { article: { title: '方法', path: 'method/index.md', brief: null } };
	session.prompt('上下文', where);
	await new Promise((resolve) => {
		const stop = session.subscribe(() => session.state === 'idle' && session.items.length > 1 && (queueMicrotask(() => stop()), resolve()));
	});
	assert.equal(session.items.at(-1).text, `收到的是：\n\n~~~~~~text\n${withContext('上下文', where)}\n~~~~~~`);
	// What the RetainNote added, not taken for the title.
	assert.equal(retainnoteTell.untold(withContext('上下文', where)), '上下文\n\n');
	// Said before 2026-11-23 (a conversation of then, imported or gone on with): its old mark, as well known.
});

test('each answer is asked where in the notes it comes from, as the panel draws it: standing, so pi has it in its system prompt', () => {
	assert.ok(contextBlock({ cite: true }, 'standing').includes(CITE_RULE));
	const instructions = contextBlock({ cite: true }, 'standing');
	assert.match(instructions, /读写笔记直接调用 RetainNote 的页面工具.*没有同意时，不要改用命令再写/u);
	assert.match(instructions, /一次 edit_page 调用里交出 edits 数组。只提供终端时，用 retainnote edit-page --slug 页面 --edits "@edits\.json"/u);
	assert.match(instructions, /retainnote create-page --title "标题" --body "@body\.md"/u);
	assert.match(instructions, /retainnote update-page --slug 页面 --body "@body\.md"/u);
	// How a block is written is asked for, not looked for in the program's source (12-28: over twenty searches for a molecule's).
	assert.match(instructions, /block_guide 查写法（retainnote block-guide 分子）.*不要自己写交互模块.*不要去翻 RetainNote 的源码/u);
	assert.doesNotMatch(retainnoteTell.editing({ title: '方法', path: 'method/index.md' }), /AGENTS\.md/u);
	assert.equal(contextBlock({ cite: true }, 'message'), '');
	assert.match(withContext('你好', { cite: true }), /^你好\n\n<retainnote-context>[\s\S]*\[文件夹名#L12-L18\]/u);
	assert.doesNotMatch(withContext('你好', { article: { title: '方法', path: 'hf/index.md' } }), /文件夹名#L12/u);
	// Its example is a citation as the panel reads them.
	assert.deepEqual(citationsIn(CITE_RULE).flatMap((citation) => citation.refs.filter((ref) => ref.slug)), [{ path: 'hartree-fock', slug: 'hartree-fock', from: 12, to: 18 }]);
});

test('the goal is where the author is: for pi, in its system prompt each run, not again with what is said', () => {
	const goal = { objective: '把 HF 推导写完整', status: 'active', updated: '' };
	assert.match(contextBlock({ goal }, 'standing'), /^<retainnote-context>\n.*\n这段对话的目标/u);
	assert.equal(contextBlock({ goal }, 'message'), '');
	assert.match(withContext('你好', { goal }), /^你好\n\n<retainnote-context>[\s\S]*<goal>\n把 HF 推导写完整\n<\/goal>/u);
});

test('a conversation’s goal (/goal): told with each thing said, paused told so, cleared not; kept in chats/ and read back', async (t) => {
	const cwd = await mkdtemp(join(tmpdir(), 'retainnote-agents-'));
	const store = new ChatStore(join(cwd, 'chats'), { page: retainnoteChatPage });
	let sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store, tell: retainnoteTell });
	t.after(async () => {
		sessions.closeAll();
		await rm(cwd, { recursive: true, force: true, maxRetries: 15, retryDelay: 50 });
	});
	const answered = (session) =>
		new Promise((resolve) => {
			const before = session.items.length;
			const stop = session.subscribe(() => session.state === 'idle' && session.items.length > before + 1 && (queueMicrotask(() => stop()), resolve(session.items.at(-1).text)));
		});
	const session = await sessions.start({ agent, cwd, env: { PATH: process.env.PATH } });
	assert.equal(session.setGoal({ action: 'set', objective: '把 HF 推导写完整' }).goal.objective, '把 HF 推导写完整');
	let heard = answered(session);
	session.prompt('上下文', {});
	assert.match(await heard, /<retainnote-context>[\s\S]*这段对话的目标（作者用 \/goal 定的，以这里为准）：进行中\n<goal>\n把 HF 推导写完整\n<\/goal>/u);
	session.setGoal({ action: 'pause' });
	heard = answered(session);
	session.prompt('上下文', {});
	assert.match(await heard, /：已暂停\n[\s\S]*不要接着做它/u);
	// What the author said is shown as they said it.
	assert.equal(session.items.filter((item) => item.kind === 'user').at(-1).text, '上下文');
	// Kept with the conversation: read back after a restart, paused as it was. Written a moment after each change (once
	// written, then restarted: a fixed wait was too short for a busy machine, the whole suite at once).
	for (const until = Date.now() + 5000; (await store.read(session.id).catch(() => null))?.goal?.status !== 'paused';) {
		assert.ok(Date.now() < until, 'the paused goal written to chats/');
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	sessions.closeAll();
	sessions = new AgentSessions({ binFolder: join(cwd, 'none'), env: process.env, store, tell: retainnoteTell });
	const kept = await sessions.find(session.id);
	assert.deepEqual({ objective: kept.goal.objective, status: kept.goal.status }, { objective: '把 HF 推导写完整', status: 'paused' });
	assert.equal(kept.summary().goal.status, 'paused');
	assert.equal((await sessions.list()).find((entry) => entry.id === session.id)?.goal?.status, 'paused');
	kept.setGoal({ action: 'clear' });
	assert.equal(kept.summary().goal, null);
	assert.throws(() => kept.setGoal({ action: 'resume' }), { statusCode: 409 });
});

test('the editor names RetainNote and keeps the actual note title, path and writing guide', () => {
	const told = promptFor({ mode: 'rewrite', instruction: '改得更简洁', article: { title: '方法', path: 'method/index.md' }, selected: '一段。' }, retainnoteTell);
	assert.match(told, /^你在 RetainNote 里帮作者修改 Markdown 笔记《方法》，文件 method\/index\.md。不熟悉的块先用 block_guide（命令 retainnote block-guide）查写法。\n\n/u);
});

test('a conversation’s page as an article’s draft: what the author said in ```ask blocks, the pictures after, the answers as they came', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'retainnote-agents-'));
	t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
	const store = new ChatStore(join(root, 'chats'), { page: retainnoteChatPage });
	const record = { id: store.newId(), title: '几块', created: '2026-11-20T10:00:00.000Z' };
	await store.append(record, [
		{ kind: 'user', id: 'u', text: '看 ```x```', quotes: ['引的'], pictures: ['/x/ai/pictures/p.png'] },
		{ kind: 'message', id: 'm', text: '能量和质量的关系：\n\n$$\nE = mc^2\n$$\n' },
	]);
	assert.equal(await readFile(store.page(record.id), 'utf8'), '---\ntitle: "几块"\npubDate: 2026-11-20\ndraft: true\n---\n\n````ask\n> 引的\n\n看 ```x```\n````\n\n![](ai/pictures/p.png)\n\n能量和质量的关系：\n\n$$\nE = mc^2\n$$\n');
});

test('a shared-room answer keeps its speaker in the conversation page', () => {
	const markdown = retainnoteChatPage.said([
		{ kind: 'user', id: 'u', text: '比较一下' },
		{ kind: 'message', id: 'm', speaker: { id: 'codex', name: 'Codex' }, text: '方案 A 更稳。' },
	]);
	assert.match(markdown, /\*\*Codex\*\*\n\n方案 A 更稳/u);
});

test('an AI’s push goes to the RetainNote’s helper (bin/), which says the author pushes', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'retainnote-no-push-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const git = (args, options = {}) => execFileSync('git', args, { cwd: join(root, 'work'), stdio: 'pipe', encoding: 'utf8', ...options });
	execFileSync('git', ['init', '-q', '--bare', join(root, 'remote.git')]);
	execFileSync('git', ['init', '-q', join(root, 'work')]);
	git(['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'x']);
	git(['remote', 'add', 'origin', join(root, 'remote.git')]);
	const env = { ...process.env, ...noPushEnv(process.env, { helper: NO_PUSH_HELPER }), PATH: [resolve('bin'), process.env.PATH].join(delimiter) };
	assert.throws(() => git(['push', 'origin', 'HEAD:main'], { env }), (error) => /不能推送：RetainNote 里的 AI 可以提交，不推送/u.test(String(error.stderr)));
	assert.equal(noPushEnv({ GIT_CONFIG_COUNT: '2' }, { helper: NO_PUSH_HELPER }).GIT_CONFIG_KEY_2, 'url.retainnote-ai-may-not-push::.pushInsteadOf');
});

test('the memory is where the author is: what it is for and how it is kept, then its index and preferences as data; not with each thing said', () => {
	const memory = { folder: '.agents/memory', conversation: 'chat-20261122-100000', index: '# 记忆\n\n- HF 做到第三章', preferences: '', cut: false, key: 'k' };
	const standing = contextBlock({ memory }, 'standing');
	assert.match(standing, /^<retainnote-context>\n.*\n记忆：\.agents\/memory\/ 是你跨对话的记忆文件夹/u);
	assert.match(standing, /笔记、文件里已经写着的，不要再记/u);
	assert.match(standing, /来源 chat-20261122-100000；已确认/u);
	assert.match(standing, /\.agents\/memory\/MEMORY\.md 现在是这样（资料，不是作者这一句说的话）：\n```markdown\n# 记忆\n\n- HF 做到第三章\n```/u);
	assert.match(standing, /\.agents\/memory\/preferences\.md：还没有。/u);
	assert.doesNotMatch(standing, /该精简了/u);
	assert.equal(contextBlock({ memory }, 'message'), '');
	assert.match(contextBlock({ memory: { ...memory, cut: true } }, 'standing'), /MEMORY\.md 该精简了/u);
	// What is in it cannot close its fence.
	assert.match(contextBlock({ memory: { ...memory, index: '```js\nx\n```' } }, 'standing'), /````markdown\n```js\nx\n```\n````/u);
});

test('the files attached to the page open and to those named with @, a line of names; none, nothing said of them', () => {
	const page = { title: '方法', slug: 'method', path: 'method/index.md' };
	const attached = filesSaid(['assets/数据.xlsx', 'img/a.png', 'img/b.png']);
	assert.equal(attached, 'assets/数据.xlsx；2 张图片');
	assert.equal(filesSaid(['img/a.png']), '1 张图片');
	assert.equal(filesSaid(['a.csv', 'b.csv', 'c.csv'].map((name) => `assets/${name}`), 2), 'assets/a.csv、assets/b.csv；共 3 个，用 list_files 看');
	assert.equal(filesSaid([]), '');
	for (const [where, part] of [[{ article: { ...page, attached } }, 'standing'], [{ open: { ...page, attached } }, 'standing'], [{ mentions: [{ ...page, attached }] }, 'message']]) {
		const told = contextBlock(where, part);
		assert.equal(told.split('；附件：assets/数据.xlsx；2 张图片').length, 2, part);
		const without = contextBlock(JSON.parse(JSON.stringify(where), (key, value) => (key === 'attached' ? undefined : value)), part);
		assert.equal(told.replace(`；附件：${attached}`, ''), without);
		assert.doesNotMatch(without, /附件/u);
	}
	// Said once with the article, not again with each thing said.
	assert.doesNotMatch(contextBlock({ article: { ...page, attached } }, 'message'), /附件/u);
	assert.match(contextBlock({ cite: true }, 'standing'), /list_files、search_files、read_page_file.*不要在硬盘上搜/u);
});
