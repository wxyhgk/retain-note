import assert from 'node:assert/strict';
import test from 'node:test';

import type { AsideRecord, Conversation, ConversationEvent, ConversationItem } from '@blog/agent-protocol/conversation.ts';
import { goalAfter } from '@blog/agents/goal.mjs';
import type { ConversationApi } from '../src/retainnote/ai/panel/conversation-api.ts';
import { annotations, saveAnnotations, stageAnnotations } from '../src/retainnote/ai/panel/annotations.ts';
import { answerWords, formAnswer, ownWordsField } from '../src/retainnote/ai/panel/asked-list.ts';
import { RetainNoteApiError } from '../src/retainnote/api/http.ts';
import { createPanelState, organizeAsk, pageAbout, transcriptOf, turnAnswer, type AiPanelHost, type ModelChoice, type OrganizeStyle, type PageInfo, type PanelServices } from '../src/retainnote/ai/panel/panel-state.ts';

// The AI panel's state (ai/panel/panel-state.ts) in node: the server, the RetainNote around it, its dialogs and the browser
// all stand-ins, so that what each action asks of them, and what the panel then shows, can be looked at.

const conversation = (state: Conversation['state'] = 'idle', more: Partial<Conversation> = {}): Conversation => ({
	id: 'c1',
	agent: { id: 'pi', name: 'pi' },
	slug: null,
	cwd: '/notes',
	title: '',
	state,
	error: '',
	created: '2026-11-20T00:00:00Z',
	updated: '2026-11-20T00:00:00Z',
	configOptions: [],
	commands: [],
	usage: null,
	service: null,
	pageThrough: null,
	onPage: false,
	...more,
});
const said = (id: string, text: string): ConversationItem => ({ kind: 'user', id, text });
const answered = (id: string, text: string): ConversationItem => ({ kind: 'message', id, text });
const aside = (id: string, item: string): AsideRecord => ({ id, item, selected: '质量', created: '2026-11-20T00:00:00Z', turns: [{ question: '解释一下', answer: '……' }] });

/** Each call made of a stand-in: its name and what it was given. */
type Call = [string, ...unknown[]];

/** The panel made with stand-ins, the conversation `c1` (kept from before) followed once it is on screen. */
async function shownPanel({ items = [] as ConversationItem[], answers = {} as Partial<ConversationApi>, rewind = 'files' as 'files' | 'talk' | null, organize = null as { style: OrganizeStyle; parent: string } | null, followed = true, kept = new Map<string, string>([['retainnote.ai.conversation', 'c1']]) } = {}) {
	const calls: Call[] = [];
	const toasts: string[] = [];
	/** The buttons in the toasts (打开), by the toast's words. */
	const toastActions = new Map<string, () => void>();
	let listener: ((event: ConversationEvent) => void) | null = null;
	const frames: Array<() => void> = [];
	const timers = new Set<() => void>();
	const goals = new Map<string, Conversation['goal']>();
	const pages: PageInfo[] = [
		{ slug: 'a', title: '甲' },
		{ slug: 'b', title: '乙' },
	];
	const record = <T>(name: string, answer: (...args: never[]) => T) => (...args: unknown[]): T => {
		calls.push([name, ...args]);
		return (answer as (...given: unknown[]) => T)(...args);
	};
	const api = {
		listConversations: record('listConversations', async () => ({
			agents: [
				{ id: 'pi', name: 'pi', kind: 'pi' as const },
				{ id: 'claude', name: 'Claude Code', kind: 'claude' as const },
			],
			default: 'pi',
			conversations: [conversation()],
		})),
		followConversation: record('followConversation', (_id: string, heard: (event: ConversationEvent) => void) => {
			listener = heard;
			return () => {
				if (listener === heard) listener = null;
			};
		}),
		tellConversation: record('tellConversation', async () => {}),
		againConversation: record('againConversation', async () => {}),
		rewindConversation: record('rewindConversation', async () => ({ text: '原来那句', quotes: ['引的'], restored: ['blog/a/index.md'], failed: [] })),
		switchConversation: record('switchConversation', async (id: string, to: { agent?: string }) => conversation('idle', { id, agent: { id: to.agent ?? 'pi', name: to.agent ?? 'pi' } })),
		stopConversation: record('stopConversation', async () => {}),
		answerQuestion: record('answerQuestion', async () => {}),
		startConversation: record('startConversation', async () => conversation('idle', { id: 'new' })),
		closeConversation: record('closeConversation', async () => {}),
		setConversationGoal: record('setConversationGoal', async (id: string, command: Parameters<ConversationApi['setConversationGoal']>[1]) => {
			const goal = goalAfter(goals.get(id) ?? null, command, 't');
			goals.set(id, goal);
			return conversation('idle', { id, goal });
		}),
		listArticles: record('listArticles', async () => pages),
		...answers,
	} as unknown as ConversationApi;
	const host: AiPanelHost = {
		article: () => ({ slug: 'a', title: '甲' }),
		articles: () => pages,
		toast: (message, action) => {
			toasts.push(message);
			if (action) toastActions.set(message, action.run);
		},
		openArticle: record('openArticle', () => {}),
		runInTerminal: () => {},
		insert: () => false,
	};
	const services: PanelServices = {
		askRewind: record('askRewind', async () => rewind),
		askOrganize: record('askOrganize', async () => organize),
		searchChats: record('searchChats', () => {}),
		scheduledTasks: record('scheduledTasks', () => {}),
		importChats: record('importChats', () => {}),
		openModels: record('openModels', () => {}),
		openMemory: record('openMemory', () => {}),
		showMenu: record('showMenu', () => {}),
		confirm: () => true,
		storage: { keys: () => [...kept.keys()], get: (key) => kept.get(key) ?? null, set: (key, value) => void (value === null ? kept.delete(key) : kept.set(key, value)) },
		nextFrame: (run) => void frames.push(run),
		every(run) {
			timers.add(run);
			return () => timers.delete(run);
		},
	};
	const pane = { classList: { toggle() {} } } as unknown as HTMLElement;
	const made = createPanelState(pane, host, api, services);
	made.panel.shown();
	await settled();
	const tell = (event: ConversationEvent) => {
		assert.ok(listener, 'the conversation is followed');
		listener(event);
	};
	if (followed) tell({ type: 'all', session: conversation(), items });
	return { ...made, host, calls, toasts, toastActions, kept, frames, timers, tell, state: made.store.get, named: (name: string) => calls.filter((call) => call[0] === name) };
}

/** What was begun (promises, their thens) gone through. */
async function settled(): Promise<void> {
	for (let round = 0; round < 5; round++) await new Promise((done) => setImmediate(done));
}

function sendId(panel: Awaited<ReturnType<typeof shownPanel>>, at = 0): string {
	const options = panel.named('tellConversation')[at]?.[4] as { requestId: string };
	assert.ok(options.requestId);
	return options.requestId;
}

test('a restored draft retries the same upload and request even after switching conversations', async () => {
	const attempts: Parameters<ConversationApi['tellConversation']>[] = [];
	let uploads = 0;
	const p = await shownPanel({ answers: {
		keepConversationFile: async () => 'attachment-' + ++uploads,
		tellConversation: async (...args) => {
			attempts.push(args);
			if (attempts.length === 1) throw new Error('lost response');
		},
	} });
	await p.actions.addFiles([new File(['a'], 'a.txt')]);
	p.actions.type('问一下');
	p.actions.submit();
	await settled();
	assert.equal(p.state().draft, '问一下');
	const b = conversation('idle', { id: 'b' });
	await p.panel.open(b.id, { entry: b });
	p.tell({ type: 'all', session: b, items: [] });
	await p.panel.open('c1', { entry: conversation() });
	p.tell({ type: 'all', session: conversation('running', { canSteer: true }), items: [] });
	p.actions.submit();
	await settled();
	assert.equal(uploads, 1);
	assert.ok(attempts[0]?.[3]?.requestId);
	assert.deepEqual(attempts[1], attempts[0]);
	p.tell({ type: 'session', session: conversation() });
	p.actions.type('问一下');
	p.actions.submit();
	await settled();
	assert.ok(attempts[2]?.[3]?.requestId);
	assert.notEqual(attempts[2]?.[3]?.requestId, attempts[0]?.[3]?.requestId);
});

test('a failed merged question preserves its annotations, the same request clears only its snapshot', async () => {
	const ids: string[] = [];
	const panel = await shownPanel({ answers: {
		async tellConversation(_chat, _text, _context, options) {
			ids.push(options!.requestId!);
			if (ids.length === 1) throw new Error('lost response');
		},
	} });
	const source = { slug: 'paper', path: 'assets/calc.py', from: 4, to: 4, dirty: false, text: 't = 0' };
	await panel.panel.annotateFile(source);
	const list = () => annotations('c1').get().list;
	const merged = stageAnnotations(list().map(entry => ({ ...entry, question: '单位是什么？' })), '检查脚本');
	saveAnnotations('c1', merged.list);
	panel.actions.type(merged.draft);
	panel.actions.submit();
	await settled();
	assert.equal(panel.state().draft, merged.draft);
	assert.equal(list()[0]?.question, '单位是什么？');
	await panel.panel.annotateFile({ ...source, slug: 'other' });
	panel.actions.submit();
	await settled();
	assert.equal(ids.length, 2);
	assert.equal(ids[0], ids[1]);
	assert.equal(list().length, 1);
	assert.deepEqual(list()[0]?.source, { ...source, kind: 'file', slug: 'other' });
	saveAnnotations('c1', []);
});

test('editing a failed send starts a new request', async () => {
	const ids: string[] = [];
	const p = await shownPanel({ answers: {
		tellConversation: async (_id, _text, _context, options) => {
			ids.push(options!.requestId!);
			if (ids.length === 1) throw new Error('offline');
		},
	} });
	for (const text of ['old', 'edited']) {
		p.actions.type(text);
		p.actions.submit();
		await settled();
	}
	assert.equal(new Set(ids).size, 2);
});

const claude: ModelChoice = { agent: 'claude', provider: null, value: '', name: 'Claude Code' };

test('the OS shell sandbox choice is remembered and attached to the next conversation', async () => {
	const panel = await shownPanel();
	panel.actions.setShellSandbox(true);
	panel.actions.newConversation();
	await settled();
	assert.deepEqual(panel.named('startConversation').at(-1)?.slice(1), ['pi', { shellSandbox: true }]);
	assert.equal(panel.kept.get('retainnote.ai.pi-shell-sandbox'), 'true');
});

test('the conversation kept from before is followed once the panel is on screen', async () => {
	const panel = await shownPanel({ items: [said('u1', '你好')] });
	assert.deepEqual(panel.named('followConversation').map((call) => call[1]), ['c1']);
	assert.equal(panel.named('startConversation').length, 0);
	assert.equal(panel.state().conversation?.id, 'c1');
	assert.deepEqual(panel.state().items, [said('u1', '你好')]);
});

test('ordinary messages omit the editor article; an explicit note and @ references go with one message', async () => {
	const panel = await shownPanel();
	panel.actions.type('你好');
	panel.actions.submit();
	await settled();
	assert.deepEqual(panel.named('tellConversation')[0]?.[3], {});

	panel.panel.attachArticle({ slug: 'a', title: '甲' });
	panel.actions.type('比较一下 [乙](/blog/b/) ');
	panel.actions.submit();
	await settled();
	assert.deepEqual(panel.named('tellConversation')[1], ['tellConversation', 'c1', '比较一下 [乙](/blog/b/)', { article: 'a', mentions: ['b'] }, { requestId: sendId(panel, 1), pictures: [], files: [], quotes: [], pastes: [] }]);
	assert.equal(panel.state().draft, '');
	assert.equal(panel.state().note, null);
});

test('one-turn excerpts survive a slash command and stay in the original conversation', async () => {
	const panel = await shownPanel();
	const excerpt = '【笔记摘录】甲\n来源页：a\n摘录内容';
	panel.panel.attach(excerpt);
	panel.actions.type('/compact');
	panel.actions.submit();
	await settled();
	assert.deepEqual(panel.named('tellConversation')[0]?.[4], { requestId: sendId(panel, 0), pictures: [], files: [], quotes: [], pastes: [] });
	assert.deepEqual(panel.state().pastes, [excerpt]);
	await panel.panel.open('other', { entry: conversation('idle', { id: 'other' }) });
	assert.deepEqual(panel.state().pastes, []);
	await panel.panel.open('c1', { entry: conversation() });
	assert.deepEqual(panel.state().pastes, [excerpt]);
});

test('an excerpt and the original words are restored and reused exactly once after send failure', async () => {
	const attempts: unknown[][] = [];
	const tellConversation = async (...args: unknown[]) => {
		attempts.push(args);
		if (attempts.length === 1) throw new RetainNoteApiError('请重试', 502, 'ai-no-answer');
	};
	const panel = await shownPanel({ answers: { tellConversation } as Partial<ConversationApi> });
	const excerpt = '【数据库快照】甲\n来源页：a\n数据';
	panel.actions.type('原稿');
	panel.panel.attach(excerpt);
	panel.actions.submit();
	await settled();
	assert.equal(panel.state().draft, '原稿');
	assert.deepEqual(panel.state().pastes, [excerpt]);
	panel.actions.submit();
	await settled();
	assert.equal(attempts.length, 2);
	assert.deepEqual(attempts[0], attempts[1]);
	assert.deepEqual((attempts[1]?.[3] as { pastes: string[] }).pastes, [excerpt]);
	assert.deepEqual(panel.state().pastes, []);
});

test('questions and approvals never receive the pending excerpt, queued prompts keep the original copy', async () => {
	const panel = await shownPanel({ items: [said('u1', '运行'), leaveAsked] });
	const excerpt = '【选区摘录】甲\n来源页：a\n选中内容';
	panel.tell({ type: 'session', session: conversation('running', { canSteer: true }) });
	panel.panel.attach(excerpt);
	panel.actions.type('下一条');
	panel.actions.submit();
	await settled();
	assert.deepEqual(panel.state().pastes, [excerpt]);
	assert.equal(panel.state().draft, '下一条');
	assert.equal(panel.named('tellConversation').length, 0);
	assert.equal(panel.named('answerQuestion').length, 0);
	panel.tell({ type: 'item', item: { ...leaveAsked, chosen: 'yes' } as ConversationItem });
	panel.tell({ type: 'item', item: basisAsked('q1') });
	panel.actions.type('def2-SVP');
	panel.actions.submit();
	await settled();
	assert.deepEqual(panel.named('answerQuestion'), [['answerQuestion', 'c1', 'q1', { action: 'accept', content: { question_0_custom: 'def2-SVP' } }]]);
	assert.deepEqual(panel.state().pastes, [excerpt]);
	panel.tell({ type: 'all', session: conversation('running', { canSteer: true }), items: [said('u1', '运行')] });
	panel.actions.type('请分析');
	panel.actions.submit();
	await settled();
	assert.deepEqual(panel.state().queued[0]?.pastes, [excerpt]);
	assert.deepEqual(panel.state().pastes, []);
	panel.panel.currentContext({ slug: 'b', title: '乙' }, '新选区');
	panel.tell({ type: 'session', session: conversation('idle', { canSteer: true }) });
	await settled();
	assert.deepEqual((panel.named('tellConversation')[0]?.[4] as { pastes: string[] }).pastes, [excerpt]);
});

test('reference pins persist per conversation and deduplicate explicit mentions and attachments', async () => {
	const kept = new Map([['retainnote.ai.conversation', 'c1']]);
	const panel = await shownPanel({ kept });
	panel.actions.toggleReference('c1', 'b');
	panel.actions.toggleReference('c1', 'a');
	panel.actions.toggleReference('other', 'a');
	panel.panel.attachArticle({ slug: 'a', title: '甲' });
	panel.actions.type('[乙](/blog/b/)');
	panel.actions.submit();
	await settled();
	assert.deepEqual(panel.named('tellConversation')[0]?.[3], { article: 'a', mentions: ['b'] });
	const restored = await shownPanel({ kept });
	assert.deepEqual(restored.state().referenceSlugs, ['b', 'a']);
	restored.actions.type('再看一遍');
	restored.actions.submit();
	await settled();
	assert.deepEqual(restored.named('tellConversation')[0]?.[3], { mentions: ['b', 'a'] });
	await restored.panel.open('other', { entry: conversation('idle', { id: 'other' }) });
	assert.deepEqual(restored.state().referenceSlugs, []);
});

test('queue snapshots references and cannot silently drop a stale pin', async () => {
	const panel = await shownPanel();
	panel.tell({ type: 'session', session: conversation('running', { canSteer: true }) });
	panel.actions.toggleReference('c1', 'b');
	panel.actions.type('读这篇');
	panel.actions.submit();
	await settled();
	panel.actions.toggleReference('c1', 'b');
	assert.deepEqual(panel.state().queued[0]!.mentions, [{ slug: 'b', title: '乙' }]);
	assert.equal(panel.named('tellConversation').length, 0);
	panel.tell({ type: 'session', session: conversation('idle', { canSteer: true }) });
	await settled();
	assert.deepEqual(panel.named('tellConversation')[0]?.[3], { mentions: ['b'] });
	panel.actions.toggleReference('c1', 'a');
	panel.host.articles = () => [];
	panel.actions.type('这次不能丢引用');
	panel.actions.submit();
	await settled();
	assert.equal(panel.state().draft, '这次不能丢引用');
	assert.equal(panel.named('tellConversation').length, 1);
});

test('an attached page must be saved before sending, and a failed save keeps the request and attachment', async () => {
	const panel = await shownPanel();
	const saved = Promise.withResolvers<boolean>();
	panel.host.flushArticle = () => saved.promise;
	panel.panel.attachArticle({ slug: 'a', title: '甲' });
	panel.actions.type('继续写这篇');
	panel.actions.submit();
	await settled();
	assert.equal(panel.named('tellConversation').length, 0);
	saved.resolve(false);
	await settled();
	assert.equal(panel.named('tellConversation').length, 0);
	assert.equal(panel.state().draft, '继续写这篇');
	assert.equal(panel.state().note?.article.slug, 'a');
	panel.host.flushArticle = async () => true;
	panel.actions.submit();
	await settled();
	assert.equal(panel.named('tellConversation').length, 1);
});

test('removing an attached note also removes its selection', async () => {
	const panel = await shownPanel();
	panel.panel.attachArticle({ slug: 'a', title: '甲' }, { start: 2, end: 2, text: '要点' });
	panel.actions.leaveOutArticle();
	panel.actions.type('你好');
	panel.actions.submit();
	await settled();
	assert.deepEqual(panel.named('tellConversation')[0]?.[3], {});
});

test('while it works: Enter is words in between (steer), ⌘Enter is queued and said once its turn is over', async () => {
	const panel = await shownPanel({ items: [said('u1', '开始')] });
	panel.tell({ type: 'session', session: conversation('running', { canSteer: true }) });
	assert.equal(panel.timers.size, 1, 'how long it has worked, ticked');

	panel.actions.type('先改第二节');
	panel.actions.submit();
	await settled();
	assert.deepEqual(panel.named('tellConversation'), [['tellConversation', 'c1', '先改第二节', {}, { steer: true, requestId: sendId(panel) }]]);
	assert.equal(panel.state().draft, '');

	panel.actions.type('然后加个图');
	panel.actions.submit(true);
	await settled();
	assert.equal(panel.named('tellConversation').length, 1, 'queued, not said yet');
	assert.deepEqual(panel.state().queued.map((entry) => entry.text), ['然后加个图']);
	assert.equal(panel.state().draft, '');

	panel.tell({ type: 'session', session: conversation('idle', { canSteer: true }) });
	await settled();
	assert.equal(panel.timers.size, 0, 'the ticking stopped');
	assert.deepEqual(panel.state().queued, []);
	const [, id, text, context] = panel.named('tellConversation')[1]!;
	assert.deepEqual([id, text, context], ['c1', '然后加个图', {}]);
});

test('panel outbox: two windows recover text in order, wait for consent and submit the same request only once', async () => {
	const a = await shownPanel();
	a.tell({ type: 'session', session: conversation('running') });
	for (const text of ['one', 'two']) {
		a.actions.type(text);
		a.actions.submit(true);
	}
	const original = a.state().queued.map((row) => row.id);
	const b = await shownPanel({ kept: a.kept });
	const c = await shownPanel({ kept: a.kept });
	assert.deepEqual(b.state().queued.map((row) => row.id), original);
	assert.equal(c.state().queueHeld, true);
	assert.equal(c.named('tellConversation').length, 0);
	b.actions.releaseQueue();
	c.actions.releaseQueue();
	await settled();
	assert.equal(sendId(b), original[0]);
	assert.equal(c.named('tellConversation').length, 0);
	b.tell({ type: 'session', session: conversation('running') });
	b.tell({ type: 'session', session: conversation('idle') });
	await settled();
	assert.equal(sendId(b, 1), original[1]);
	assert.deepEqual((await shownPanel({ kept: a.kept })).state().queued, []);
});

test('unknown delivery never drains automatically and an explicitly confirmed retry reuses its request ID', async () => {
	const p = await shownPanel({ answers: { tellConversation: async () => { throw new Error('no receipt'); } } });
	p.tell({ type: 'session', session: conversation('running') });
	p.actions.type('preserve me');
	p.actions.submit(true);
	const id = p.state().queued[0]!.id;
	p.tell({ type: 'session', session: conversation('idle') });
	await settled();
	assert.equal(p.state().queued[0]?.claim?.action, 'prompt');
	assert.equal(p.state().draft, '');
	const next = await shownPanel({ kept: p.kept });
	next.tell({ type: 'session', session: conversation('running') });
	next.tell({ type: 'session', session: conversation('idle') });
	await settled();
	assert.equal(next.named('tellConversation').length, 0);
	next.actions.releaseQueue();
	await settled();
	assert.equal(sendId(next), id);
	assert.equal(next.state().queued.length, 0);
});

test('queued words and an undo belong to the conversation that queued them', async () => {
	const p = await shownPanel();
	const a = conversation('running', { canSteer: true });
	const b = conversation('idle', { id: 'b' });
	p.tell({ type: 'session', session: a });
	for (const text of ['first A', 'second A']) {
		p.actions.type(text);
		p.actions.submit(true);
	}
	p.actions.removeQueued(p.state().queued[1]!.id);
	await p.panel.open(b.id, { entry: b });
	p.tell({ type: 'all', session: b, items: [] });
	assert.ok(p.actions.undoRemoveQueued());
	assert.deepEqual(p.state().queued, []);
	p.tell({ type: 'session', session: { ...b, state: 'running' } });
	p.tell({ type: 'session', session: b });
	await settled();
	assert.deepEqual(p.named('tellConversation'), []);
	await p.panel.open(a.id, { entry: a });
	p.tell({ type: 'all', session: a, items: [] });
	assert.deepEqual(p.state().queued.map((item) => item.text), ['first A', 'second A']);
	p.tell({ type: 'session', session: conversation() });
	await settled();
	assert.deepEqual(p.named('tellConversation')[0]?.slice(1, 3), [a.id, 'first A']);
});

test('a failed steer from the queue returns only to the original chat and respects a stop', async () => {
	let fail!: (error: Error) => void;
	const p = await shownPanel({ answers: { tellConversation: () => new Promise<void>((_, reject) => { fail = reject; }) } });
	const a = conversation('running', { canSteer: true });
	const b = conversation('idle', { id: 'b' });
	p.tell({ type: 'session', session: a });
	p.actions.type('pending A');
	p.actions.submit(true);
	const pending = p.actions.steerQueued(p.state().queued[0]!.id);
	p.actions.stop();
	await p.panel.open(b.id, { entry: b });
	fail(new Error('steer failed'));
	await pending;
	assert.deepEqual(p.state().queued, []);
	assert.equal(p.state().status.error, false);
	await p.panel.open(a.id, { entry: a });
	p.tell({ type: 'all', session: conversation(), items: [] });
	assert.deepEqual(p.state().queued.map((item) => item.text), ['pending A']);
	assert.equal(p.state().queueHeld, true);
});

for (const steer of [false, true]) {
	test(`a failed ${steer ? 'steer' : 'send'} restores the original draft, leaving the new chat untouched`, async () => {
		let fail!: (error: Error) => void;
		const p = await shownPanel({ answers: { tellConversation: () => new Promise<void>((_, reject) => { fail = reject; }) } });
		const a = conversation(steer ? 'running' : 'idle', { canSteer: steer });
		const b = conversation('idle', { id: 'b' });
		p.tell({ type: 'session', session: a });
		p.actions.type('first A');
		p.actions.submit();
		await settled();
		p.actions.type('second A');
		await p.panel.open(b.id, { entry: b });
		p.actions.type('draft B');
		fail(new Error('network error'));
		await settled();
		assert.equal(p.state().draft, 'draft B');
		assert.equal(p.state().status.error, false);
		await p.panel.open(a.id, { entry: a });
		assert.equal(p.state().draft, 'first A\n\nsecond A');
		p.actions.type('');
		await p.panel.open(b.id, { entry: b });
		p.actions.type('');
	});
}

test('opening an existing chat supersedes a pending new chat, including its send target', async () => {
	let finish!: (made: Conversation) => void;
	const p = await shownPanel({ answers: { startConversation: () => new Promise<Conversation>((resolve) => { finish = resolve; }) } });
	const pending = p.panel.newChat();
	await settled();
	const b = conversation('idle', { id: 'b' });
	await p.panel.open(b.id, { entry: b });
	p.tell({ type: 'all', session: b, items: [] });
	p.actions.type('only B');
	p.actions.submit();
	await settled();
	finish(conversation('idle', { id: 'late' }));
	await pending;
	await settled();
	assert.equal(p.state().conversation?.id, b.id);
	assert.equal(p.state().starting, false);
	assert.deepEqual(p.named('tellConversation').map((call) => call.slice(1, 3)), [[b.id, 'only B']]);
});

test('a send waiting for a summary never goes to a different chat selected meanwhile', async () => {
	let finish!: (summary: Conversation) => void;
	const p = await shownPanel({ answers: { conversationSummary: () => new Promise<Conversation>((resolve) => { finish = resolve; }) } });
	const a = conversation('idle', { id: 'waiting' });
	const b = conversation('idle', { id: 'b' });
	const pending = p.panel.open(a.id);
	p.actions.type('only A');
	p.actions.submit();
	await p.panel.open(b.id, { entry: b });
	finish(a);
	await pending;
	await settled();
	assert.deepEqual(p.named('tellConversation'), []);
	assert.equal(p.state().draft, '');
	await p.panel.open(a.id, { entry: a });
	assert.equal(p.state().draft, 'only A');
	p.actions.type('');
});

test('a queued message keeps its own article and selection when another note is attached', async () => {
	const panel = await shownPanel({ items: [said('u1', '开始')] });
	panel.tell({ type: 'session', session: conversation('running', { canSteer: true }) });
	const article = { slug: 'a', title: '甲' };
	const selection = { start: 2, end: 2, text: '要点：有两个', words: '两个' };
	panel.panel.attachArticle(article, selection);
	panel.actions.type('解释这一段');
	panel.actions.submit();
	await settled();
	assert.equal(panel.named('tellConversation').length, 0);
	assert.equal(panel.state().note, null);

	const next = { slug: 'b', title: '乙' };
	panel.panel.attachArticle(next);
	panel.tell({ type: 'session', session: conversation('idle', { canSteer: true }) });
	await settled();
	assert.deepEqual(panel.named('tellConversation')[0]?.slice(1, 4), ['c1', '解释这一段', { article: 'a', selection }]);
	assert.deepEqual(panel.state().note, { article: next });
});

test('while it works, one that cannot take words in between has them queued', async () => {
	const panel = await shownPanel({ items: [said('u1', '开始')] });
	panel.tell({ type: 'session', session: conversation('running', { canSteer: false }) });
	panel.actions.type('再想想');
	panel.actions.submit();
	await settled();
	assert.equal(panel.named('tellConversation').length, 0);
	assert.deepEqual(panel.state().queued.map((entry) => entry.text), ['再想想']);
});

const turnWithChanges: ConversationItem[] = [
	said('u1', '改一下'),
	answered('m1', '改好了'),
	{ kind: 'changes', id: 'ch1', from: 'x', to: 'y', files: [{ path: 'blog/a/index.md', status: 'changed', copied: true }] },
	said('u2', '再改'),
];

test('回到这里: asked with the files changed since; conversation and files gone back, what was said back in the input', async () => {
	const panel = await shownPanel({ items: turnWithChanges });
	panel.actions.rewind('u1');
	await settled();
	assert.deepEqual(panel.named('askRewind'), [['askRewind', 2, ['blog/a/index.md']]]);
	assert.deepEqual(panel.named('rewindConversation'), [['rewindConversation', 'c1', 'u1', true]]);
	assert.equal(panel.state().draft, '原来那句');
	assert.deepEqual(panel.state().quotes, ['引的']);
	assert.equal(panel.state().focusAsked, 1);
	assert.deepEqual(panel.toasts, ['已退回 1 个文件']);
});

test('回到这里 and 撤销 with files of the conversation’s own folder: asked about under 对话文件夹, counted with the notes’', async () => {
	const items: ConversationItem[] = [
		said('u1', '改一下'),
		answered('m1', '改好了'),
		{ kind: 'changes', id: 'ch1', from: 'x', to: 'y', files: [{ path: 'a/index.md', status: 'changed', copied: true }], workspace: { from: 'p', to: 'q', files: [{ path: 'out/r.txt', status: 'added', copied: true }, { path: 'gone.txt', status: 'changed', copied: true }], undone: ['gone.txt'] } },
	];
	const panel = await shownPanel({
		items,
		answers: {
			rewindConversation: async () => ({ text: '改一下', quotes: [], restored: ['a/index.md'], failed: [], workspace: { restored: ['out/r.txt'] } }),
			undoConversationChanges: async (_id: string, _item: string, _picked: unknown, force?: boolean) =>
				force ? { changedSince: [], restored: [], failed: [{ path: 'out/r.txt', why: '不行', where: 'workspace' as const }], workspace: { changedSince: [], restored: [] } } : { changedSince: ['a/index.md'], restored: [], failed: [], workspace: { changedSince: ['out/r.txt'], restored: [] } },
		} as Partial<ConversationApi>,
	});
	panel.actions.rewind('u1');
	await settled();
	assert.deepEqual(panel.named('askRewind'), [['askRewind', 1, ['a/index.md', '对话文件夹/out/r.txt']]]);
	assert.deepEqual(panel.toasts, ['已退回 2 个文件']);

	panel.actions.undoChanges('ch1', { paths: [], workspace: ['out/r.txt'] });
	await settled();
	assert.deepEqual(panel.toasts.at(-1), '有 1 个文件放不回去：对话文件夹/out/r.txt');
});

test('回到这里, only what was said: previews are reversible, the original draft survives acceptance', async () => {
	const panel = await shownPanel({ items: turnWithChanges, rewind: 'talk' });
	panel.actions.type('unsent draft');
	panel.actions.rewind('u2');
	await settled();
	assert.deepEqual(panel.named('rewindConversation'), []);
	assert.equal(panel.state().draft, '再改');
	assert.equal(panel.state().items.length, turnWithChanges.length);
	panel.actions.cancelRewind();
	assert.equal(panel.state().draft, 'unsent draft');
	panel.tell({ type: 'session', session: conversation('idle', { historyVersion: 'v1' }) });
	panel.actions.rewind('u1');
	await settled();
	panel.actions.type('edited');
	panel.actions.submit();
	await settled();
	assert.deepEqual((panel.named('tellConversation')[0]![4] as any).rewind, { item: 'u1', version: 'v1', tail: 'u2' });
	assert.equal(panel.state().rewinding, null);
	assert.equal(panel.state().draft, 'unsent draft');
});

test('a rejected edit leaves the preview intact and cancellation restores the original draft', async () => {
	const panel = await shownPanel({ items: turnWithChanges, rewind: 'talk', answers: {
		tellConversation: async () => { throw new Error('conflict'); },
	} });
	panel.actions.type('original draft');
	panel.actions.rewind('u1');
	await settled();
	panel.actions.type('my edit');
	panel.actions.submit();
	await settled();
	assert.equal(panel.state().draft, 'my edit');
	assert.ok(panel.state().rewinding);
	panel.actions.cancelRewind();
	assert.equal(panel.state().draft, 'original draft');
});

test('leaving an unsubmitted rewind restores the ordinary draft without touching the transcript', async () => {
	const p = await shownPanel({ items: turnWithChanges, rewind: 'talk' });
	p.actions.type('ordinary');
	p.actions.rewind('u2');
	await settled();
	p.actions.type('replacement');
	const other = conversation('idle', { id: 'b' });
	await p.panel.open(other.id, { entry: other });
	p.tell({ type: 'all', session: other, items: [] });
	await p.panel.open('c1', { entry: conversation() });
	p.tell({ type: 'all', session: conversation(), items: turnWithChanges });
	assert.equal(p.state().draft, 'ordinary');
	assert.equal(p.state().rewinding, null);
	assert.equal(p.named('rewindConversation').length, 0);
	assert.equal(p.named('tellConversation').length, 0);
});

test('a cancellation in a second window also pauses delivery in the originating panel', async () => {
	const p = await shownPanel({ items: [said('u1', 'first')] });
	p.tell({ type: 'session', session: conversation('running') });
	p.actions.type('after');
	p.actions.submit(true);
	p.tell({ type: 'item', item: { kind: 'user', id: 'u1', text: 'first', turn: { startedAt: 1, ended: 'stopped' } } });
	p.tell({ type: 'session', session: conversation('idle') });
	await settled();
	assert.equal(p.state().queueHeld, true);
	assert.equal(p.named('tellConversation').length, 0);
});

test('a model role stays with the same request when the primary send is retried', async () => {
	const messages: string[] = [];
	const children: Parameters<ConversationApi['delegateTo']>[] = [];
	const p = await shownPanel({ answers: {
		async tellConversation(_chat, _text, _context, options) {
			messages.push(options!.requestId!);
			if (messages.length === 1) throw new Error('lost reply');
		},
		async delegateTo(...args) { children.push(args); return { delegations: [] }; },
	} });
	p.actions.toggleAlso({ agent: 'claude', name: 'Claude' });
	p.actions.alsoRole(0, 'units only');
	p.actions.alsoModel({ agent: 'claude', name: 'Claude', model: 'small' });
	p.actions.type('question');
	p.actions.submit();
	await settled();
	assert.equal(p.state().alsoAsk[0]?.role, 'units only');
	p.actions.submit();
	await settled();
	assert.equal(messages.length, 2);
	assert.equal(messages[0], messages[1]);
	assert.equal(children[0]?.[1][0]?.role, 'units only');
	assert.equal(children[0]?.[3]?.readOnly, true);
});

test('回到这里, cancelled: nothing gone back', async () => {
	const panel = await shownPanel({ items: turnWithChanges, rewind: null });
	panel.actions.type('正在写的');
	panel.actions.rewind('u1');
	await settled();
	assert.equal(panel.named('askRewind').length, 1);
	assert.equal(panel.named('rewindConversation').length, 0);
	assert.equal(panel.state().draft, '正在写的');
});

test('回到这里 while it works: not asked, said to wait', async () => {
	const panel = await shownPanel({ items: turnWithChanges });
	panel.tell({ type: 'session', session: conversation('running') });
	panel.actions.rewind('u1');
	await settled();
	assert.equal(panel.named('askRewind').length, 0);
	assert.deepEqual(panel.toasts, ['它还在做事：等它做完，或者先停下']);
});

test('another AI: the conversation gone on with by it, the choice kept', async () => {
	const panel = await shownPanel({ items: [said('u1', '你好')] });
	panel.actions.retryWith(claude);
	await settled();
	assert.deepEqual(panel.named('switchConversation'), [['switchConversation', 'c1', { agent: 'claude' }]]);
	assert.equal(panel.state().agent, 'claude');
	assert.equal(panel.state().conversation?.agent.id, 'claude');
	assert.equal(panel.state().switching, false);
	assert.equal(panel.kept.get('retainnote.ai.agent'), 'claude');
	// Switched: the last turn tried again by it.
	assert.deepEqual(panel.named('againConversation'), [['againConversation', 'c1']]);
});

test('another AI that cannot be switched to: said in the status line, not switched (nothing tried again)', async () => {
	const panel = await shownPanel({
		items: [said('u1', '你好')],
		answers: {
			switchConversation: async () => {
				throw new Error('没有这个 AI');
			},
		},
	});
	panel.actions.retryWith(claude);
	await settled();
	assert.deepEqual(panel.state().status, { text: '没有这个 AI', error: true });
	assert.equal(panel.state().switching, false);
	assert.equal(panel.state().agent, 'pi');
	assert.equal(panel.kept.get('retainnote.ai.agent'), undefined);
	assert.equal(panel.named('againConversation').length, 0);
});

test('a same-service reservation keeps the local queue behind the new model, holding it on failure', async () => {
	const pendingModel = { value: 'large', name: 'Large' };
	const running = conversation('running', { configOptions: [{ id: 'model', category: 'model', type: 'select', name: 'Model', currentValue: 'small' }] });
	for (const failed of [true, false]) {
		const requests: unknown[][] = [];
		const panel = await shownPanel({ items: [said('u1', '你好')], answers: { setConversationOption: async (...args) => { requests.push(args); return { ...running, pendingModel }; } } });
		panel.tell({ type: 'session', session: running });
		panel.actions.switchTo({ agent: running.agent.id, provider: null, value: 'large', name: 'Large' });
		await settled();
		assert.deepEqual(requests, [[running.id, 'model', 'large']]);
		assert.deepEqual(panel.state().conversation?.pendingModel, pendingModel);
		panel.actions.type('下一条');
		panel.actions.submit(true);
		panel.tell({ type: 'session', session: conversation('idle', { pendingModel }) });
		panel.tell({ type: 'session', session: conversation('idle', { pendingModel: { ...pendingModel, applying: true } }) });
		await settled();
		assert.equal(panel.named('tellConversation').length, 0);
		panel.tell({ type: 'session', session: conversation('idle', { modelSwitchFailed: failed }) });
		await settled();
		assert.equal(panel.named('tellConversation').length, failed ? 0 : 1);
		assert.equal(panel.state().queueHeld, failed);
	}
});

/** A change of an option held back until `done` or `fail`; the conversation it answers with is on the option chosen. */
function heldOptions() {
	const waiting: Array<{ done(): void; fail(why: string): void }> = [];
	const options = [
		{ id: 'model', category: 'model', type: 'select' as const, name: 'Model', currentValue: 'small', options: [{ value: 'small', name: 'Small' }, { value: 'large', name: 'Large' }] },
		{ id: 'effort', category: 'thought_level', type: 'select' as const, name: 'Thinking', currentValue: 'low', options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }] },
	];
	const setConversationOption = (id: string, option: string, value: string | boolean) =>
		new Promise<Conversation>((resolve, reject) => {
			waiting.push({
				done: () => resolve(conversation('idle', { id, configOptions: options.map((entry) => (entry.id === option ? { ...entry, currentValue: String(value) } : entry)) })),
				fail: (why) => reject(new Error(why)),
			});
		});
	return { waiting, idle: conversation('idle', { configOptions: options }), setConversationOption };
}

for (const [what, change] of [
	['another model of the same service', (panel) => panel.actions.switchTo({ agent: 'pi', provider: null, value: 'large', name: 'Large' })],
	['how hard it thinks', (panel) => panel.actions.cycleEffort()],
	['the permissions', (panel) => panel.actions.setOption('mode', 'plan')],
] as Array<[string, (panel: Awaited<ReturnType<typeof shownPanel>>) => void]>) {
	test(`${what}, chosen just before: what is said waits for it, and is sent once it is done`, async () => {
		const held = heldOptions();
		const panel = await shownPanel({ items: [said('u1', '你好')], answers: { setConversationOption: held.setConversationOption } });
		panel.tell({ type: 'session', session: held.idle });
		change(panel);
		panel.actions.type('下一条');
		panel.actions.submit();
		await settled();
		assert.equal(panel.named('tellConversation').length, 0);
		assert.equal(panel.state().status.text, '正在改设置，改好就发出…');
		held.waiting[0]!.done();
		await settled();
		assert.equal(panel.named('tellConversation').length, 1);
		assert.equal(panel.state().status.text, '');
	});

	test(`${what} that cannot be had: what was said meanwhile is not sent, back in the input; sent again, it goes`, async () => {
		const held = heldOptions();
		const panel = await shownPanel({ items: [said('u1', '你好')], answers: { setConversationOption: held.setConversationOption } });
		panel.tell({ type: 'session', session: held.idle });
		change(panel);
		panel.actions.type('下一条');
		panel.actions.submit();
		await settled();
		held.waiting[0]!.fail('没换成');
		await settled();
		assert.equal(panel.named('tellConversation').length, 0);
		assert.equal(panel.state().draft, '下一条');
		assert.deepEqual(panel.toasts, ['没换成']);
		assert.deepEqual(panel.state().status, { text: '没有发出：没换成', error: true, retry: 'send' });
		panel.actions.retryStatus();
		await settled();
		assert.equal(panel.named('tellConversation').length, 1);
	});
}

test('two options changed at once: both waited for', async () => {
	const held = heldOptions();
	const panel = await shownPanel({ items: [said('u1', '你好')], answers: { setConversationOption: held.setConversationOption } });
	panel.tell({ type: 'session', session: held.idle });
	panel.actions.switchTo({ agent: 'pi', provider: null, value: 'large', name: 'Large' });
	panel.actions.setOption('effort', 'high');
	panel.actions.type('下一条');
	panel.actions.submit();
	await settled();
	held.waiting[1]!.done();
	await settled();
	assert.equal(panel.named('tellConversation').length, 0);
	held.waiting[0]!.done();
	await settled();
	assert.equal(panel.named('tellConversation').length, 1);
});

test('the turn over while an option is still being changed: the queue waits for it; not changed, it is held', async () => {
	for (const failed of [false, true]) {
		const held = heldOptions();
		const panel = await shownPanel({ items: [said('u1', '你好')], answers: { setConversationOption: held.setConversationOption } });
		panel.tell({ type: 'session', session: { ...held.idle, state: 'running' } });
		panel.actions.type('下一条');
		panel.actions.submit(true);
		panel.actions.setOption('effort', 'high');
		panel.tell({ type: 'session', session: held.idle });
		await settled();
		assert.equal(panel.named('tellConversation').length, 0);
		if (failed) held.waiting[0]!.fail('没改成');
		else held.waiting[0]!.done();
		await settled();
		assert.equal(panel.named('tellConversation').length, failed ? 0 : 1);
		assert.deepEqual(panel.state().queued.map((entry) => [entry.text, entry.claim]), failed ? [['下一条', undefined]] : []);
		assert.equal(panel.state().queueHeld, failed);
	}
});

for (const when of ['once the queue is free', 'while it waits', 'while it waits, asked before the turn was over'])
test(`an option changed while another window holds the queue, refused ${when}: the word queued is held, not claimed`, async () => {
	let free = () => {};
	const locked = new Promise<void>((resolve) => (free = resolve));
	const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
	Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request: async (_: string, run: () => Promise<void>) => (await locked, run()) } } });
	try {
		const held = heldOptions();
		const panel = await shownPanel({ items: [said('u1', '你好')], answers: { setConversationOption: held.setConversationOption } });
		panel.tell({ type: 'session', session: { ...held.idle, state: 'running' } });
		panel.actions.type('下一条');
		panel.actions.submit(true);
		if (when.endsWith('over')) panel.actions.setOption('effort', 'high');
		panel.tell({ type: 'session', session: held.idle });
		await settled();
		if (!when.endsWith('over')) panel.actions.setOption('effort', 'high');
		const refused = () => held.waiting[0]!.fail('没改成');
		for (const step of when.startsWith('once') ? [free, refused] : [refused, free]) {
			step();
			await settled();
		}
		assert.equal(panel.named('tellConversation').length, 0);
		assert.deepEqual(panel.state().queued.map((entry) => [entry.text, entry.claim]), [['下一条', undefined]]);
		assert.equal(panel.state().queueHeld, true);
	} finally {
		if (before) Object.defineProperty(globalThis, 'navigator', before);
		else Reflect.deleteProperty(globalThis, 'navigator');
	}
});

test('another AI that cannot be switched to: what was said meanwhile is not sent to the one before', async () => {
	let fail = (_: Error) => {};
	const panel = await shownPanel({ items: [said('u1', '你好')], answers: { switchConversation: () => new Promise((_, reject) => (fail = reject)) } });
	panel.actions.switchTo(claude);
	panel.actions.type('下一条');
	panel.actions.submit();
	await settled();
	fail(new Error('没有这个 AI'));
	await settled();
	assert.equal(panel.named('tellConversation').length, 0);
	assert.equal(panel.state().draft, '下一条');
	assert.deepEqual(panel.state().status, { text: '没有发出：没有这个 AI', error: true, retry: 'send' });
});

test('another AI while it works: not switched', async () => {
	const panel = await shownPanel({ items: [said('u1', '你好')] });
	panel.tell({ type: 'session', session: conversation('running') });
	panel.actions.switchTo(claude);
	await settled();
	assert.deepEqual(panel.toasts, ['它还在做事：等它做完再换']);
	assert.equal(panel.named('switchConversation').length, 0);
});

test('重试 goes on with the last turn; not while it works', async () => {
	const panel = await shownPanel({ items: [said('u1', '你好'), { kind: 'error', id: 'e1', message: '断了' }] });
	panel.actions.retry();
	await settled();
	assert.deepEqual(panel.named('againConversation'), [['againConversation', 'c1']]);
	panel.tell({ type: 'session', session: conversation('running') });
	panel.actions.retry();
	await settled();
	assert.equal(panel.named('againConversation').length, 1);
});

test('items taken out (gone) go from what is shown, with the 问问 asked of them', async () => {
	const panel = await shownPanel({ items: [said('u1', '你好'), answered('m1', '你好！'), { kind: 'error', id: 'e1', message: '断了' }] });
	panel.tell({ type: 'aside', aside: aside('a1', 'm1') });
	panel.tell({ type: 'gone', ids: ['m1', 'e1'] });
	assert.deepEqual(panel.state().items.map((item) => item.id), ['u1']);
	assert.deepEqual(panel.state().asides, []);
});

test('问问: its card opened and closed; those kept follow the conversation', async () => {
	const panel = await shownPanel({ items: [said('u1', '你好'), answered('m1', '你好！'), answered('m2', '还有')] });
	const ask = { item: 'm1', selected: '你好', rect: { top: 10, bottom: 20, left: 30 } };
	panel.actions.openAside(ask);
	assert.deepEqual(panel.state().aside, ask);
	panel.actions.closeAside();
	assert.equal(panel.state().aside, null);

	panel.tell({ type: 'aside', aside: aside('a1', 'm1') });
	panel.tell({ type: 'aside', aside: aside('a2', 'm2') });
	const again = { ...aside('a1', 'm1'), turns: [] };
	panel.tell({ type: 'aside', aside: again });
	assert.deepEqual(panel.state().asides, [again, aside('a2', 'm2')]);
	panel.tell({ type: 'gone', ids: ['m2'] });
	assert.deepEqual(panel.state().asides, [again]);

	// One kept, opened again; the conversation shown anew (all of it): the card closed, the 问问 its own.
	panel.actions.openAside({ ...ask, kept: again });
	panel.tell({ type: 'all', session: conversation(), items: [said('u1', '你好')], asides: [aside('a9', 'u1')] });
	assert.deepEqual(panel.state().asides, [aside('a9', 'u1')]);
});

test('words streaming in are drawn once a frame', async () => {
	const panel = await shownPanel({ items: [answered('m1', '你')] });
	panel.tell({ type: 'append', id: 'm1', text: '好' });
	panel.tell({ type: 'append', id: 'm1', text: '！' });
	assert.equal(panel.frames.length, 1);
	assert.equal((panel.state().items[0] as { text: string }).text, '你');
	panel.frames.shift()!();
	assert.equal((panel.state().items[0] as { text: string }).text, '你好！');
	// Any other event draws them at once.
	panel.tell({ type: 'append', id: 'm1', text: '？' });
	panel.tell({ type: 'session', session: conversation() });
	assert.equal((panel.state().items[0] as { text: string }).text, '你好！？');
});

test('the AI’s part of the server away a moment (being started): said gently, the list read again by itself, then its conversation followed', async () => {
	let tries = 0;
	const listConversations = async () => {
		tries += 1;
		if (tries === 1) throw new RetainNoteApiError('RetainNote 的 AI 部分还在启动，过一会儿再试', 503, 'ai-starting');
		return { agents: [{ id: 'pi', name: 'pi', kind: 'pi' as const }], default: 'pi', conversations: [conversation()] };
	};
	const panel = await shownPanel({ answers: { listConversations } as Partial<ConversationApi>, followed: false });
	assert.deepEqual(panel.state().status, { text: 'RetainNote 的 AI 部分还在启动，过一会儿再试', error: false });
	assert.equal(panel.named('followConversation').length, 0);
	assert.equal(panel.timers.size, 1);
	for (const run of [...panel.timers]) run();
	await settled();
	assert.equal(tries, 2);
	assert.equal(panel.timers.size, 0);
	assert.deepEqual(panel.named('followConversation').map((call) => call[1]), ['c1']);
});

test('what is said while the AI’s part is being replaced: put back, said gently, 重试 offered', async () => {
	const tellConversation = async () => {
		throw new RetainNoteApiError('RetainNote 的 AI 部分正在重启，过一会儿再试', 502, 'ai-no-answer');
	};
	const panel = await shownPanel({ items: [said('u1', '你好')], answers: { tellConversation } as Partial<ConversationApi> });
	panel.actions.type('再说一句');
	panel.actions.submit();
	await settled();
	assert.equal(panel.state().draft, '再说一句');
	assert.deepEqual(panel.state().status, { text: 'RetainNote 的 AI 部分正在重启，过一会儿再试', error: false, retry: 'send', plain: true });
	assert.deepEqual(panel.state().items, [said('u1', '你好')]);
});

test('the connection lost is said until it is back', async () => {
	const panel = await shownPanel({ items: [said('u1', '你好')] });
	panel.tell({ type: 'lost' });
	assert.deepEqual(panel.state().status, { text: '和 RetainNote 服务器断开了，正在重新连上…', error: false, plain: true });
	panel.tell({ type: 'all', session: conversation(), items: [said('u1', '你好')] });
	assert.deepEqual(panel.state().status, { text: '', error: false });
});

test('⚙, 搜索对话, 定时任务 and 对话记录 open through the shell given; 导入其他 AI 的对话 too, the first imported shown', async () => {
	const panel = await shownPanel({ items: [said('u1', '你好')] });
	panel.actions.openModels();
	panel.actions.search();
	panel.actions.history({} as HTMLElement);
	await settled();
	assert.equal(panel.named('openModels').length, 1);
	assert.equal(panel.named('searchChats').length, 1);
	const [[, items]] = panel.named('showMenu') as Array<[string, Array<{ label: string; action(): void } | 'separator'>]>;
	assert.deepEqual(items.map((item) => (item === 'separator' ? item : item.label)), ['搜索对话…', '定时任务…', '导入其他 AI 的对话…', 'separator', '还没有别的对话', '删除这个对话']);
	// 定时任务: a new task's AI the panel's, the AIs it can talk to.
	(items[1] as { action(): void }).action();
	const [[, asked]] = panel.named('scheduledTasks') as Array<[string, { chosen: unknown; agents: unknown; models: unknown }]>;
	assert.deepEqual(asked.chosen, { agent: 'pi', options: {} });
	assert.deepEqual(asked.agents, [{ id: 'pi', name: 'pi' }, { id: 'claude', name: 'Claude Code' }]);
	(items[2] as { action(): void }).action();
	const [[, done]] = panel.named('importChats') as Array<[string, (ids: string[], failed: string[]) => void]>;
	done(['c1', 'c2'], ['坏了']);
	await settled();
	assert.deepEqual(panel.toasts, ['导入了 2 个对话，1 个没能导入：坏了']);
	assert.equal(panel.state().conversation?.id, 'c1');
});

test('a service saved in 设置 for the AI chosen: a conversation begun afresh with it', async () => {
	const panel = await shownPanel();
	panel.models.saved('pi', 'DeepSeek');
	await settled();
	assert.equal(panel.named('startConversation').length, 1);
	assert.deepEqual(panel.named('closeConversation'), [['closeConversation', 'c1']]);
	assert.deepEqual(panel.toasts, ['AI 面板的 pi 新对话改用「DeepSeek」']);
	assert.equal(panel.state().conversation?.id, 'new');
});

test('a new ACP model recommendation is applied when there is no saved model choice', async () => {
	const option = {
		id: 'model', name: 'Model', type: 'select' as const, category: 'model', currentValue: 'gpt-5.4',
		options: [
			{ value: 'gpt-5.4', name: 'GPT-5.4' },
			{ value: 'gpt-6.2-sol', name: 'GPT-6.2-Sol' },
		],
		_meta: { jetbrains: { air: { recommendedValue: 'gpt-6.2-sol' } } },
	};
	const applied: string[] = [];
	const panel = await shownPanel({ answers: {
		listConversations: (async () => ({ agents: [{ id: 'pi', name: 'pi', kind: 'pi' as const }, { id: 'codex', name: 'Codex', kind: 'other' as const }], default: 'codex', conversations: [] })) as never,
		startConversation: (async () => conversation('idle', { id: 'new', agent: { id: 'codex', name: 'Codex' }, configOptions: [option] })) as never,
		setConversationOption: (async (id: string, optionId: string, value: string) => {
			applied.push(`${id}:${optionId}:${value}`);
			return conversation('idle', { id, agent: { id: 'codex', name: 'Codex' }, configOptions: [{ ...option, currentValue: value }] });
		}) as never,
	} });
	await settled();
	assert.deepEqual(applied, ['new:model:gpt-6.2-sol']);
});

test('复制 under an answer: the whole of its turn, its pieces between the steps too; not the turns around it', () => {
	const items = [
		{ kind: 'user', id: 'u1', text: '先算' },
		{ kind: 'message', id: 'm1', text: '第一轮的回答。' },
		{ kind: 'user', id: 'u2', text: '再算' },
		{ kind: 'message', id: 'm2', text: '我先看看文件。' },
		{ kind: 'tool', id: 't1' },
		{ kind: 'user', id: 's1', text: '快点', steer: true },
		{ kind: 'message', id: 'm3', text: '结果是 $E=1$。' },
		{ kind: 'user', id: 'u3', text: '好' },
		{ kind: 'message', id: 'm4', text: '第三轮。' },
	] as unknown as ConversationItem[];
	assert.equal(turnAnswer(items, 'm2'), '我先看看文件。\n\n结果是 $E=1$。');
	assert.equal(turnAnswer(items, 'm3'), '我先看看文件。\n\n结果是 $E=1$。');
	assert.equal(turnAnswer(items, 'm1'), '第一轮的回答。');
	assert.equal(turnAnswer(items, 'm4'), '第三轮。');
	assert.equal(turnAnswer(items, 'none'), '');
});

test('/goal keeps long pasted instructions together and accepts the same casing as the picker', async () => {
	const p = await shownPanel();
	p.actions.type('');
	const lines = Array.from({ length: 12 }, (_, i) => 'line ' + i).join('\n');
	p.actions.typeAtEnd('/GOAL ' + lines, true);
	assert.equal(p.state().draft, '/GOAL ' + lines);
	assert.deepEqual(p.state().pastes, []);
	p.actions.submit();
	await settled();
	assert.equal(p.state().conversation?.goal?.objective, lines);
	assert.equal(p.named('tellConversation').length, 0);
	const text = '文'.repeat(1600);
	p.actions.type('/goal ');
	p.actions.typeAtEnd(text, true);
	p.actions.submit();
	await settled();
	assert.equal(p.state().conversation?.goal?.objective, text);
	p.actions.type('review this output');
	p.actions.typeAtEnd(lines, true);
	assert.deepEqual(p.state().pastes, [lines]);
});

test('a goal alone keeps the same conversation when choosing another agent or sending its first prompt after close', async () => {
	const p = await shownPanel();
	p.actions.type('/goal write');
	p.actions.submit();
	await settled();
	const goal = p.state().conversation!.goal;
	p.actions.chooseAgent('claude');
	await settled();
	assert.deepEqual(p.named('switchConversation'), [['switchConversation', 'c1', { agent: 'claude' }]]);
	p.tell({ type: 'session', session: conversation('closed', { goal }) });
	p.actions.type('start');
	p.actions.submit();
	await settled();
	assert.equal(p.named('startConversation').length, 0);
	assert.equal(p.named('closeConversation').length, 0);
	assert.equal(p.named('tellConversation')[0]?.[1], 'c1');
});

test('/goal with no goal to pause or resume does not open or write to another conversation', async () => {
	const p = await shownPanel({ followed: false, kept: new Map(), answers: {
		listConversations: async () => ({ agents: [], conversations: [], default: '' }),
	} });
	for (const draft of ['/goal pause', '/goal RESUME']) {
		p.actions.type(draft);
		p.actions.submit();
		await settled();
		assert.match(p.toasts.at(-1)!, /还没有目标/u);
		assert.equal(p.state().draft, draft);
	}
	assert.equal(p.named('startConversation').length, 0);
	assert.equal(p.named('setConversationGoal').length, 0);
});

test('/goal survives a failed start or rejected update, including any note attached for the next turn', async () => {
	const failed = await shownPanel({ followed: false, kept: new Map(), answers: {
		startConversation: async () => { throw new Error('agent offline'); },
	} });
	failed.actions.type('/goal write');
	failed.actions.submit();
	await settled();
	assert.equal(failed.state().draft, '/goal write');
	assert.equal(failed.named('setConversationGoal').length, 0);
	const p = await shownPanel();
	const article = { slug: 'a', title: '甲' };
	p.panel.attachArticle(article);
	const tooLong = '/goal ' + '字'.repeat(2001);
	p.actions.type(tooLong);
	p.actions.submit();
	await settled();
	assert.equal(p.state().draft, tooLong);
	assert.match(p.toasts.at(-1)!, /目标太长/u);
	assert.deepEqual(p.state().note, { article });
	p.actions.type('/goal revise');
	p.actions.submit();
	await settled();
	assert.equal(p.state().draft, '');
	assert.deepEqual(p.state().note, { article });
});

test('/goal replies affect only the submitted draft and goal, even after new input, session events or a switch', async () => {
	const pending = Promise.withResolvers<Conversation>();
	const p = await shownPanel({ answers: { setConversationGoal: async () => pending.promise } });
	p.actions.type('/goal write');
	p.actions.submit();
	await settled();
	p.actions.type('new words');
	p.tell({ type: 'session', session: conversation('running') });
	const goal = { objective: 'write', status: 'active' as const, updated: 't' };
	pending.resolve(conversation('idle', { goal }));
	await settled();
	assert.equal(p.state().conversation?.goal?.objective, 'write');
	assert.equal(p.state().conversation?.state, 'running');
	assert.equal(p.state().draft, 'new words');

	const deferred = Promise.withResolvers<Conversation>();
	const other = await shownPanel({ answers: { setConversationGoal: async () => deferred.promise } });
	other.actions.type('/goal write');
	other.actions.submit();
	await settled();
	const b = conversation('idle', { id: 'b' });
	await other.panel.open('b', { entry: b });
	other.tell({ type: 'all', session: b, items: [] });
	other.actions.type('/goal write');
	deferred.resolve(conversation('idle', { goal }));
	await settled();
	assert.equal(other.state().conversation?.id, 'b');
	assert.equal(other.state().draft, '/goal write');
	assert.equal(other.state().conversation?.goal, undefined);
});

test('/goal sets the conversation’s goal (not said to the AI); /goal alone shows it; pause, resume, clear only as the whole', async () => {
	const goal = { objective: '把 HF 推导写完整', status: 'active' as const, updated: 't' };
	const panel = await shownPanel();
	panel.actions.type('/goal 把 HF 推导写完整');
	panel.actions.submit();
	await settled();
	assert.deepEqual(panel.named('setConversationGoal'), [['setConversationGoal', 'c1', { action: 'set', objective: '把 HF 推导写完整' }]]);
	assert.equal(panel.named('tellConversation').length, 0);
	assert.equal(panel.state().draft, '');
	assert.deepEqual(panel.state().conversation?.goal, goal);
	panel.actions.type('/goal');
	panel.actions.submit();
	await settled();
	assert.equal(panel.toasts.at(-1), '目标：把 HF 推导写完整');
	for (const [typed, command] of [
		['/goal pause', { action: 'pause' }],
		['/goal RESUME', { action: 'resume' }],
		['/goal clear', { action: 'clear' }],
		['/goal clear the build cache', { action: 'set', objective: 'clear the build cache' }],
	] as const) {
		panel.actions.type(typed);
		panel.actions.submit();
		await settled();
		assert.deepEqual(panel.named('setConversationGoal').at(-1)?.[2], command);
	}
	// Not /goal: said to the AI as it is.
	panel.actions.type('/goals');
	panel.actions.submit();
	await settled();
	assert.equal(panel.named('tellConversation').length, 1);
	// The chip's buttons.
	panel.actions.goal('pause');
	await settled();
	assert.deepEqual(panel.named('setConversationGoal').at(-1)?.[2], { action: 'pause' });
});

test('整理成笔记: asked how and where (the page last open first); a new conversation asked, the conversation pasted; the page it made offered', async () => {
	const items = [
		{ kind: 'user', id: 'u1', text: '推一下 HF', context: { article: '甲', selection: null, mentions: [], articleSlug: 'a' } },
		{ kind: 'message', id: 'm1', text: '$F = h + J - K$' },
	] as ConversationItem[];
	let listed = 0;
	let expected = '';
	const panel = await shownPanel({
		items,
		organize: { style: 'qna', parent: 'a' },
		answers: { listArticles: async () => (listed++ ? [{ slug: 'a', title: '甲' }, { slug: 'another', title: '同时新建的页面', parent: 'a' }, { slug: expected, title: 'HF 笔记', parent: 'a' }] : [{ slug: 'a', title: '甲' }]) } as unknown as Partial<ConversationApi>,
	});
	panel.panel.attachArticle({ slug: 'b', title: '乙' });
	panel.actions.organize();
	await settled();
	assert.deepEqual(panel.named('askOrganize')[0]?.[1], { title: '新对话', pages: [{ slug: 'a', title: '甲' }, { slug: 'b', title: '乙' }], parent: 'a' });
	assert.equal(panel.state().conversation?.id, 'new');
	const [told] = panel.named('tellConversation');
	assert.equal(told?.[1], 'new');
	expected = /新页面的 slug 必须是 (chat-[a-z0-9-]+)/u.exec(String(told?.[2]))?.[1] ?? '';
	assert.match(expected, /^chat-[a-z0-9-]+$/u);
	assert.equal(told?.[2], organizeAsk('qna', '新对话', { slug: 'a', title: '甲' }, expected));
	// The new conversation carries the requested destination in its prompt.
	assert.deepEqual(told?.[3], {});
	assert.deepEqual((told?.[4] as { pastes: string[] }).pastes, ['【作者】推一下 HF\n\n【AI】$F = h + J - K$']);
	// Its turn over: the page it made under 甲 offered.
	const follows = panel.named('followConversation').filter((call) => call[1] === 'new');
	const watching = follows.at(-1)![2] as (event: ConversationEvent) => void;
	watching({ type: 'all', session: conversation('idle', { id: 'new' }), items: [] });
	watching({ type: 'session', session: conversation('running', { id: 'new' }) });
	watching({ type: 'session', session: conversation('idle', { id: 'new' }) });
	await settled();
	assert.equal(panel.toasts.at(-1), '整理好了：《HF 笔记》');
	panel.toastActions.get('整理好了：《HF 笔记》')!();
	assert.deepEqual(panel.named('openArticle'), [['openArticle', expected]]);
});

test('整理成笔记 given up: nothing begun', async () => {
	const panel = await shownPanel({ items: [said('u1', '你好')] });
	panel.actions.organize();
	await settled();
	assert.equal(panel.named('askOrganize').length, 1);
	assert.equal(panel.named('startConversation').length, 0);
});

test('整理成笔记 never credits the sole concurrent page, but offers the author a manual choice', async () => {
	let listed = 0;
	const panel = await shownPanel({
		items: [said('u1', '你好')],
		organize: { style: 'qna', parent: 'a' },
		answers: { listArticles: async () => (listed++ ? [{ slug: 'another', title: '并发新建', parent: 'a' }] : []) } as unknown as Partial<ConversationApi>,
	});
	panel.actions.organize();
	await settled();
	const watch = panel.named('followConversation').filter((call) => call[1] === 'new').at(-1)![2] as (event: ConversationEvent) => void;
	watch({ type: 'session', session: conversation('running', { id: 'new' }) });
	watch({ type: 'session', session: conversation('idle', { id: 'new' }) });
	await settled();
	assert.equal(panel.toasts.at(-1), '未能确认本次整理生成的笔记');
	panel.toastActions.get('未能确认本次整理生成的笔记')!();
	const candidates = panel.named('showMenu').at(-1)![1] as Array<{ label: string; action(): void }>;
	assert.equal(candidates[0]!.label, '并发新建');
	assert.equal(panel.named('openArticle').length, 0);
	candidates[0]!.action();
	assert.deepEqual(panel.named('openArticle'), [['openArticle', 'another']]);
});

test('insertion waits for the host, reports stale editor errors and only confirms a real insertion', async () => {
	const panel = await shownPanel();
	let finish!: (ok: boolean) => void;
	panel.host.insert = () => new Promise((resolve) => { finish = resolve; });
	const pending = panel.actions.insert('回答');
	assert.equal(panel.toasts.length, 0);
	finish(true);
	await pending;
	assert.equal(panel.toasts.at(-1), '已插入到页面');
	panel.host.insert = async () => { throw new Error('页面已变化'); };
	await panel.actions.insert('回答');
	assert.equal(panel.toasts.at(-1), '页面已变化');
	panel.host.insert = async () => false;
	await panel.actions.insert('回答');
	assert.equal(panel.toasts.at(-1), '先打开一个页面');
});

test('opening a source returns to the right answer, even within the same conversation', async () => {
	const panel = await shownPanel({ items: [said('u', '问'), answered('m', '答')] });
	await panel.panel.open('c1', { item: 'm' });
	for (const run of panel.frames.splice(0)) run();
	assert.equal(panel.state().jumpToItem, 'm');
	await panel.panel.open('c1', { item: 'deleted' });
	assert.equal(panel.toasts.at(-1), '原消息已不在这段对话里');
	const other = conversation('idle', { id: 'other' });
	await panel.panel.open('other', { item: 'm2', entry: other });
	panel.tell({ type: 'all', session: other, items: [answered('m2', '回答二')] });
	assert.equal(panel.state().jumpToItem, 'm2');
});

test('what 整理成笔记 gives: the author’s words with what they quoted, the answers; the page it is about, the last open', () => {
	const items = [
		{ kind: 'user', id: 'u1', text: '这个', quotes: ['原话'], context: { article: '甲', selection: null, mentions: [], articleSlug: 'a' } },
		{ kind: 'tool', id: 't1' },
		{ kind: 'message', id: 'm1', text: '回答' },
		{ kind: 'user', id: 'u2', text: '再看', context: { article: '丙', selection: null, mentions: [], articleSlug: 'gone' } },
	] as unknown as ConversationItem[];
	assert.equal(transcriptOf(items), '【作者】> 原话\n\n这个\n\n【AI】回答\n\n【作者】再看');
	assert.equal(pageAbout(items, [{ slug: 'a', title: '甲' }]), 'a');
	assert.equal(pageAbout(items, []), '');
	assert.match(organizeAsk('detailed', '对话', null), /不给 parent，放在最上层/u);
});

test('its AI not started: what was written goes back in the input, not lost; written meanwhile, both kept', async () => {
	let fail: ((error: Error) => void) | null = null;
	const panel = await shownPanel({ answers: { startConversation: (() => new Promise((_done, refuse) => (fail = refuse))) as never } });
	panel.actions.newConversation();
	fail!(new Error('No API key found for deepseek.'));
	await settled();
	assert.equal(panel.state().conversation, null);

	// Said with none started: started now, and that fails too. Back in the input as it was.
	panel.actions.type('解释一下熵');
	panel.actions.submit();
	await settled();
	assert.equal(panel.state().draft, '', 'the input empties as it is sent');
	fail!(new Error('No API key found for deepseek.'));
	await settled();
	assert.equal(panel.state().draft, '解释一下熵');
	assert.equal(panel.state().status.error, true);

	// Sent again, and something typed while it starts: both kept, what failed first.
	panel.actions.submit();
	await settled();
	panel.actions.type('还有焓呢');
	fail!(new Error('fetch failed'));
	await settled();
	assert.equal(panel.state().draft, '解释一下熵\n\n还有焓呢');
	assert.equal(panel.named('tellConversation').length, 0);
});

const leaveAsked: ConversationItem = { kind: 'permission', id: 'p1', title: 'echo hi', toolCallId: null, options: [{ optionId: 'yes', name: 'Yes', kind: 'allow_once' }, { optionId: 'no', name: 'No', kind: 'reject_once' }], chosen: null };
const basisAsked = (id: string, answer: Extract<ConversationItem, { kind: 'question' }>['answer'] = null): ConversationItem => ({
	kind: 'question',
	id,
	toolCallId: null,
	message: '用哪个基组？',
	schema: { type: 'object', properties: { question_0: { type: 'string', title: '基组', oneOf: [{ const: 'def2-SVP' }, { const: 'def2-TZVP' }] }, question_0_custom: { type: 'string', title: 'Other' } } },
	answer,
});

test('a card waiting: Enter in the input does not say it in between; a question that takes words is answered with them, leave asked keeps them', async () => {
	const panel = await shownPanel({ items: [said('u1', '跑个命令'), leaveAsked]});
	panel.tell({ type: 'session', session: conversation('running', { canSteer: true }) });

	// Leave asked: not said (in between, nor queued); kept in the input; the card flashed; the status says what it waits for.
	panel.actions.type('可以，运行吧');
	panel.actions.submit();
	await settled();
	panel.actions.submit(true);
	await settled();
	assert.equal(panel.named('tellConversation').length, 0);
	assert.deepEqual(panel.state().queued, []);
	assert.equal(panel.state().draft, '可以，运行吧');
	assert.equal(panel.state().nudged, 2);
	assert.equal(panel.state().status.text, 'AI 在等你点上面的「允许」或「拒绝」；你打的字留着，回答完再发');
	// Ticked on (each second, each event): still said while it waits.
	for (const tick of panel.timers) tick();
	assert.match(panel.state().status.text, /AI 在等你点上面/u);

	// Answered: the status line as it was; Enter is words in between again.
	panel.tell({ type: 'item', item: { ...leaveAsked, chosen: 'yes' } as ConversationItem });
	assert.equal(panel.state().status.text, '');
	panel.actions.submit();
	await settled();
	assert.deepEqual(panel.named('tellConversation'), [['tellConversation', 'c1', '可以，运行吧', {}, { steer: true, requestId: sendId(panel) }]]);

	// A question with words of one's own: what is typed its answer, out of the input.
	panel.tell({ type: 'item', item: basisAsked('q1') });
	panel.actions.type('用 def2-SVP 吧');
	panel.actions.submit();
	await settled();
	assert.deepEqual(panel.named('answerQuestion'), [['answerQuestion', 'c1', 'q1', { action: 'accept', content: { question_0_custom: '用 def2-SVP 吧' } }]]);
	assert.equal(panel.state().draft, '');
	assert.equal(panel.named('tellConversation').length, 1);
});

test('a question answered with nothing chosen or written is not sent; said as it was', async () => {
	const schema = (basisAsked('q') as Extract<ConversationItem, { kind: 'question' }>).schema;
	assert.equal(formAnswer(schema, {}), null);
	assert.equal(formAnswer(schema, { question_0: undefined, question_0_custom: '  ' }), null);
	assert.deepEqual(formAnswer(schema, { question_0: 'def2-TZVP', question_0_custom: '' }), { question_0: 'def2-TZVP' });
	assert.deepEqual(formAnswer(schema, { question_0_custom: ' 自己写的 ' }), { question_0_custom: '自己写的' });
	// Of several, none: nothing; a box alone, unticked: an answer (no).
	assert.equal(formAnswer({ type: 'object', properties: { many: { type: 'array', items: { anyOf: [{ const: 'a' }] } } } }, { many: [] }), null);
	assert.deepEqual(formAnswer({ type: 'object', properties: { sure: { type: 'boolean' } } }, {}), { sure: false });
	assert.equal(ownWordsField(schema), 'question_0_custom');
	assert.equal(ownWordsField({ type: 'object', properties: { q0: { type: 'string', oneOf: [{ const: 'a' }] }, q0_custom: { type: 'string' }, q1: { type: 'string', oneOf: [{ const: 'b' }] }, q1_custom: { type: 'string' } } }), null);

	const panel = await shownPanel({ items: [said('u1', '问我'), basisAsked('q1')]});
	panel.tell({ type: 'session', session: conversation('running') });
	assert.equal(await panel.actions.answerQuestion('q1', { action: 'accept', content: {} }), false);
	assert.equal(panel.named('answerQuestion').length, 0);
	assert.deepEqual(panel.toasts, ['先选一个，或者自己写一句']);

	assert.equal(answerWords(basisAsked('q', { action: 'accept', content: {} }) as Extract<ConversationItem, { kind: 'question' }>), '回答了，但什么都没选');
	assert.equal(answerWords(basisAsked('q', { action: 'cancel' }) as Extract<ConversationItem, { kind: 'question' }>), '没有回答（已停止）');
});

test('stopped by the author, what is queued waits for them (发出, 全部删掉); a turn over by itself, it is said', async () => {
	const panel = await shownPanel({ items: [said('u1', '开始')] });
	panel.tell({ type: 'session', session: conversation('running', { canSteer: true }) });
	panel.actions.type('然后加个图');
	panel.actions.submit(true);
	panel.actions.type('再写个总结');
	panel.actions.submit(true);
	await settled();
	assert.deepEqual(panel.state().queued.map((entry) => entry.text), ['然后加个图', '再写个总结']);

	// ■: stopped, the queue held.
	panel.actions.sendOrStop();
	assert.equal(panel.named('stopConversation').length, 1);
	panel.tell({ type: 'session', session: conversation('idle', { canSteer: true }) });
	await settled();
	assert.equal(panel.named('tellConversation').length, 0, 'nothing said by itself');
	assert.equal(panel.state().queueHeld, true);
	assert.equal(panel.state().queued.length, 2);

	// 发出: the first said now, the queue no longer held: the next said once that turn is over.
	panel.actions.releaseQueue();
	await settled();
	assert.deepEqual(panel.named('tellConversation').map((call) => call[2]), ['然后加个图']);
	assert.equal(panel.state().queueHeld, false);
	panel.tell({ type: 'session', session: conversation('running', { canSteer: true }) });
	panel.tell({ type: 'session', session: conversation('idle', { canSteer: true }) });
	await settled();
	assert.deepEqual(panel.named('tellConversation').map((call) => call[2]), ['然后加个图', '再写个总结']);
	assert.deepEqual(panel.state().queued, []);

	// Stopped again with one queued: 全部删掉, none of it said.
	panel.tell({ type: 'session', session: conversation('running', { canSteer: true }) });
	panel.actions.type('别发这句');
	panel.actions.submit(true);
	await settled();
	panel.actions.sendOrStop();
	panel.tell({ type: 'session', session: conversation('idle', { canSteer: true }) });
	await settled();
	assert.equal(panel.state().queueHeld, true);
	panel.actions.dropQueue();
	assert.deepEqual(panel.state().queued, []);
	assert.equal(panel.state().queueHeld, false);
	assert.equal(panel.named('tellConversation').length, 2);

	// 立刻发 (stops it to say its words): said once it has stopped.
	panel.tell({ type: 'session', session: conversation('running', { canSteer: true }) });
	panel.actions.type('先说这句');
	panel.actions.submit(true);
	await settled();
	panel.actions.sayNow(panel.state().queued[0]!.id);
	panel.tell({ type: 'session', session: conversation('idle', { canSteer: true }) });
	await settled();
	assert.deepEqual(panel.named('tellConversation').map((call) => call[2]), ['然后加个图', '再写个总结', '先说这句']);
});

test('设置 › AI opened from the panel with no AI named: the one the panel is on chosen in it', async () => {
	const panel = await shownPanel();
	panel.actions.openModels();
	assert.deepEqual(panel.named('openModels').at(-1), ['openModels', 'pi']);
	panel.actions.openModels('deepseek');
	assert.deepEqual(panel.named('openModels').at(-1), ['openModels', 'deepseek']);
	// The model menu's ＋: at the kinds to add.
	panel.actions.openModels('agent-services-claude', true);
	assert.deepEqual(panel.named('openModels').at(-1), ['openModels', 'agent-services-claude', true]);
});

test('同时问几个 AI: what is said goes to the conversation’s AI and, only reading, to the 1–3 chosen; chosen for one message', async () => {
	const delegated: unknown[][] = [];
	let shown: Awaited<ReturnType<typeof shownPanel>> | null = null;
	const panel = await shownPanel({ answers: { delegateTo: async (...args: unknown[]) => {
		// How many things had been said to the conversation's own AI by then.
		delegated.push([...args, shown?.named('tellConversation').length]);
		return { delegations: [] };
	} } as unknown as Partial<ConversationApi> });
	shown = panel;
	panel.actions.toggleAlso({ agent: 'claude', name: 'Claude Code' });
	// A starred model of an AI chosen besides it (its row: the AI, whatever model is chosen for it).
	panel.actions.toggleAlso({ agent: 'claude', name: 'Claude Code', model: 'opus', modelName: 'Opus', starred: true });
	panel.actions.toggleAlso({ agent: 'codex', name: 'Codex' });
	panel.actions.toggleAlso({ agent: 'opencode', name: 'OpenCode' });
	assert.equal(panel.state().alsoAsk.length, 3);
	panel.actions.toggleAlso({ agent: 'codex', name: 'Codex' });
	assert.deepEqual(panel.state().alsoAsk.map((pick) => pick.agent), ['claude', 'claude']);
	// The model of an AI's row changed: the same pick, not another.
	panel.actions.alsoModel({ agent: 'claude', name: 'Claude Code', model: 'sonnet', modelName: 'Sonnet' });
	panel.actions.alsoModel({ agent: 'claude', name: 'Claude Code' });
	assert.equal(panel.state().alsoAsk.length, 2);
	panel.actions.type('哪个基组够用？');
	panel.actions.submit();
	await settled();
	assert.equal(panel.named('tellConversation')[0]?.[2], '哪个基组够用？');
	// Delegated as the author's, only reading, after the conversation's own has it (their card at the end of its turn).
	assert.deepEqual(delegated, [['c1', [{ id: 'claude' }, { id: 'claude', model: 'opus', modelName: 'Opus' }], '哪个基组够用？', { readOnly: true, requestId: sendId(panel) }, 1]]);
	// For that message only; kept as 上次.
	assert.deepEqual(panel.state().alsoAsk, []);
	assert.deepEqual(panel.state().alsoLast.map((pick) => pick.model ?? ''), ['', 'opus']);
	panel.actions.type('再问一句');
	panel.actions.submit();
	await settled();
	assert.equal(delegated.length, 1);
	assert.equal(panel.named('tellConversation').length, 2);
});

test('同时问几个 AI from the AI menu: the AI chosen as the conversation’s own is no longer asked too (its starred models may be)', async () => {
	const panel = await shownPanel();
	panel.actions.toggleAlso({ agent: 'codex', name: 'Codex' });
	panel.actions.toggleAlso({ agent: 'claude', name: 'Claude Code', model: 'opus', modelName: 'Opus', starred: true });
	assert.equal(panel.state().alsoAsk.length, 2);
	panel.actions.chooseAgent('codex');
	assert.deepEqual(panel.state().alsoAsk.map((pick) => `${pick.agent}:${pick.model ?? ''}`), ['claude:opus']);
});

test('a conversation opened from the list: shown at once, the list of all not read again; one seen lately drawn at once as it was', async () => {
	const summaries: string[] = [];
	const panel = await shownPanel({ items: [said('u1', '你好')], answers: { conversationSummary: async (id: string) => (summaries.push(id), conversation('idle', { id })) } as unknown as Partial<ConversationApi> });
	const listed = panel.named('listConversations').length;
	void panel.panel.open('c2', { entry: conversation('idle', { id: 'c2', title: '乙' }) });
	// At once: its title, nothing of the one left, its words on their way (not the welcome of a new one).
	assert.equal(panel.state().conversation?.title, '乙');
	assert.equal(panel.state().opening, 'c2');
	assert.deepEqual(panel.state().items, []);
	assert.deepEqual(panel.named('followConversation').map((call) => call[1]), ['c1', 'c2']);
	panel.tell({ type: 'all', session: conversation('idle', { id: 'c2', title: '乙' }), items: [said('u2', '乙的问题')] });
	assert.equal(panel.state().opening, null);
	// Back to the one before: what was said in it drawn at once, as it was; its stream puts it right after.
	void panel.panel.open('c1');
	assert.equal(panel.state().conversation?.id, 'c1');
	assert.deepEqual(panel.state().items, [said('u1', '你好')]);
	assert.equal(panel.state().opening, 'c1');
	panel.tell({ type: 'all', session: conversation(), items: [said('u1', '你好'), answered('m1', '在')] });
	assert.deepEqual(panel.state().items, [said('u1', '你好'), answered('m1', '在')]);
	await settled();
	// Not in the list (only seen lately): asked of the server whether it is still there, one conversation, not all.
	assert.deepEqual(summaries, ['c1']);
	assert.equal(panel.named('listConversations').length, listed);
});

test('a conversation opened by its id alone: that one asked of the server, not the list of all; one gone, a new one said', async () => {
	const panel = await shownPanel({
		answers: {
			conversationSummary: async (id: string) => {
				if (id === 'c3') return conversation('idle', { id: 'c3', title: '丙' });
				throw Object.assign(new Error('没有这个对话'), { status: 404 });
			},
		} as unknown as Partial<ConversationApi>,
	});
	const listed = panel.named('listConversations').length;
	await panel.panel.open('c3');
	assert.equal(panel.state().conversation?.title, '丙');
	assert.equal(panel.named('listConversations').length, listed);
	await panel.panel.open('gone');
	await settled();
	assert.deepEqual(panel.toasts, ['这个对话已经不在了（可能删了），开了一个新对话']);
	assert.equal(panel.state().conversation?.id, 'new');
});

test('a conversation read ahead (the pointer resting on it): drawn at once when it is opened; its stream closed once all is here', async () => {
	const panel = await shownPanel({ items: [said('u1', '你好')] });
	panel.panel.prefetch('c4');
	assert.deepEqual(panel.named('followConversation').map((call) => call[1]), ['c1', 'c4']);
	panel.tell({ type: 'all', session: conversation('idle', { id: 'c4', title: '丁' }), items: [said('u4', '丁的问题')] });
	// Still the one shown; the other kept.
	assert.equal(panel.state().conversation?.id, 'c1');
	assert.deepEqual(panel.state().items, [said('u1', '你好')]);
	void panel.panel.open('c4', { entry: conversation('idle', { id: 'c4', title: '丁' }) });
	assert.deepEqual(panel.state().items, [said('u4', '丁的问题')]);
	// Read ahead again, or the one shown: nothing asked.
	panel.panel.prefetch('c4');
	panel.panel.prefetch('c1');
	assert.deepEqual(panel.named('followConversation').map((call) => call[1]), ['c1', 'c4', 'c4']);
});
