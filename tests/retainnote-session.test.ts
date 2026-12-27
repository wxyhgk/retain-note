import assert from 'node:assert/strict';
import test from 'node:test';

import { articleFileUrl } from '../src/retainnote/api/client.ts';
import { ArticleSession, changedProperties, writtenElsewhere, type SaveState, type SessionApi, type SessionHost } from '../src/retainnote/state/article-session.ts';
import type { ArticlePayload, ArticleProperties } from '../src/retainnote/types.ts';
import type { Choice, Conflict as MergeConflict } from '../packages/document/three-way-merge.ts';
import { filterArticles } from '../src/retainnote/pages/tree/page-tree.ts';
import { autoSlug, cleanSlug, freeSlug, isAutoSlug, readableSlug } from '@blog/document/page-names.ts';
import { parseTags } from '../src/retainnote/pages/header/tags.ts';
import { RecentArticles } from '../src/retainnote/state/recent-articles.ts';
import { saveStateText } from '../src/retainnote/shell/top-bar.ts';

const SOURCE = "---\ntitle: '笔记'\ndescription: ''\npubDate: '2026-10-14'\ntags: []\ndraft: true\n---\n\n第一段  \n用了 *星号*。\n\n第二段。\n";
const PROPERTIES: ArticleProperties = { title: '笔记', description: '', pubDate: '2026-10-14', tags: [], draft: true };

class Conflict extends Error {}

/** The server: articles on a disk the test can change, and saves it can hold back or fail. */
function fakeApi(source = SOURCE) {
	const disk: { source: string; revision: string; writer?: ArticlePayload['writer'] } = { source, revision: 'r1' };
	let revisions = 1;
	const saves: string[] = [];
	/** What was kept in the article's history, with why. */
	const kept: [string, string][] = [];
	let hold: Promise<void> | null = null;
	let holdReads: Promise<void> | null = null;
	let failNext: Error | null = null;
	const article = (slug: string): ArticlePayload => ({ slug, source: disk.source, revision: disk.revision, properties: PROPERTIES, chemistryViews: {}, ...(disk.writer ? { writer: disk.writer } : {}) });
	const api: SessionApi = {
		getArticle: async (slug) => {
			if (holdReads) await holdReads;
			return article(slug);
		},
		async saveArticle(_slug, next, expected) {
			saves.push(next);
			if (hold) await hold;
			if (failNext) {
				const error = failNext;
				failNext = null;
				throw error;
			}
			if (expected !== disk.revision) throw new Conflict('changed on disk');
			disk.source = next;
			disk.revision = `r${++revisions}`;
			disk.writer = { client: 'this-page-id', device: null };
			return { revision: disk.revision };
		},
		saveMoleculeView: async () => ({ revision: disk.revision, chemistryViews: {} }),
		isConflict: (error) => error instanceof Conflict,
		page: 'this-page-id',
		keepVersion: async (_slug, kept_source, reason) => {
			kept.push([kept_source, reason]);
		},
	};
	return {
		api,
		disk,
		saves,
		kept,
		/** Someone else writes the article (`writer`: another RetainNote page, here or on another device; none: from outside). */
		write(next: string, writer?: ArticlePayload['writer']) {
			disk.source = next;
			disk.revision = `r${++revisions}`;
			disk.writer = writer;
		},
		holdSaves() {
			let release!: () => void;
			hold = new Promise((resolve) => { release = resolve; });
			return () => { hold = null; release(); };
		},
		holdReads() {
			let release!: () => void;
			holdReads = new Promise((resolve) => { release = resolve; });
			return () => { holdReads = null; release(); };
		},
		failNextSave(error: Error) { failNext = error; },
	};
}

/** The page: an editor that echoes the body, and a record of what was shown. */
function fakeHost(
	answers: boolean[] = [],
	decide: (body: string, shown: string) => string = (body) => body,
	choose: (conflicts: MergeConflict[]) => Promise<Choice[]> | Choice[] = (conflicts) => conflicts.map(() => 'mine'),
) {
	const states: string[] = [];
	const asked: string[] = [];
	const toasts: string[] = [];
	const mounted: string[] = [];
	const reviews: string[] = [];
	const saved: ArticleProperties[] = [];
	/** Bodies put in the editor in place of what it showed (a merge, the body without what came in). */
	const applied: string[] = [];
	const conflicts: MergeConflict[][] = [];
	/** Whose the other side of each choice was said to be (null: the disk's). */
	const from: (string | null)[] = [];
	let stopped: (() => void) | null = null;
	let roundtrip: boolean | null = null;
	let title = '';
	/** What the editor holds and has not reported yet. */
	let unreported: (() => void) | null = null;
	const host: SessionHost = {
		mount: async (_article, body) => {
			mounted.push(body);
			return body;
		},
		review: async (_article, body) => {
			reviews.push(body);
			const shown = decide(body, mounted.at(-1)!);
			mounted.push(shown);
			return shown;
		},
		apply: async (body) => {
			applied.push(body);
			mounted.push(body);
			return body;
		},
		resolve: (_article, shown, who) => {
			conflicts.push(shown);
			from.push(who ?? null);
			return new Promise((resolve) => {
				stopped = () => resolve(shown.map(() => 'both'));
				void Promise.resolve(choose(shown)).then(resolve);
			});
		},
		stopResolving: () => {
			const stop = stopped;
			stopped = null;
			stop?.();
		},
		settle: () => {
			const report = unreported;
			unreported = null;
			report?.();
		},
		confirm: (message) => {
			asked.push(message);
			return answers.shift() ?? false;
		},
		toast: (message) => { toasts.push(message); },
		opened: ({ properties }) => { title = properties.title; },
		saveState: (state: SaveState) => { states.push(saveStateText(state).text); },
		roundtrip: (exact) => { roundtrip = exact; },
		retitled: (next) => { title = next; },
		saved: (_slug, properties) => { saved.push(properties); },
	};
	return {
		host, states, asked, toasts, mounted, reviews, saved, applied, conflicts, from,
		roundtrip: () => roundtrip,
		title: () => title,
		/** The editor holds an edit it reports later, or when asked to settle. */
		holdEdit: (report: () => void) => { unreported = report; },
	};
}

const QUICK = { delay: 5, maxWait: 5, retryDelay: 5 };
const settle = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
/** Waits (a few seconds at most, on a busy machine) until `done` says so. */
async function eventually(done: () => boolean): Promise<void> {
	for (let waited = 0; !done() && waited < 5000; waited += 20) await settle(20);
}
const body = (source: string) => source.slice(source.indexOf('---\n', 4) + 4);

async function opened(api = fakeApi(), page = fakeHost()) {
	const session = new ArticleSession(api.api, page.host, QUICK);
	await session.open('note');
	return { session, api, page };
}

test('opening an article mounts its body and reports it loaded, kept byte for byte', async () => {
	const { session, page } = await opened();
	assert.equal(session.slug, 'note');
	assert.deepEqual(page.mounted, [body(SOURCE)]);
	assert.equal(page.title(), '笔记');
	assert.equal(page.roundtrip(), true);
	assert.deepEqual(page.states, ['正在载入…', '已载入']);
	assert.equal(session.current.dirty, false);
});

test('returning to the current article cancels a pending navigation', async () => {
	const api = fakeApi();
	const original = api.api.getArticle;
	const { promise: fetching, resolve: started } = Promise.withResolvers<void>();
	const { promise: response, resolve: finish } = Promise.withResolvers<ArticlePayload>();
	api.api.getArticle = (slug) => {
		if (slug === 'note') return original(slug);
		started();
		return response;
	};
	const { session, page } = await opened(api);
	const switching = session.open('other');
	await fetching;
	await session.open('note');
	finish(await original('other'));
	await switching;
	assert.equal(session.slug, 'note');
	assert.equal(page.states.at(-1), '已载入');
	assert.equal(page.mounted.length, 1);
});

test('an edit is saved by itself, and blocks it did not touch keep their bytes', async () => {
	const { session, api, page } = await opened();
	// The editor writes the first paragraph its own way: that is not an edit.
	session.editBody('第一段\\\n用了 _星号_。\n\n第二段，改过。\n');
	assert.equal(session.current.dirty, true);
	assert.equal(page.states.at(-1), '未保存');
	await settle();
	assert.equal(api.disk.source, SOURCE.replace('第二段。', '第二段，改过。'));
	assert.deepEqual(page.states.slice(-2), ['正在保存…', '已保存']);
	assert.deepEqual(page.saved, [PROPERTIES]);
	assert.equal(session.current.dirty, false);
});

test('properties that cannot be saved hold the save back until they can', async () => {
	const { session, api, page } = await opened();
	// A note may have no title (as in Notion); a date that is not one cannot be saved.
	assert.equal(session.editProperties({ ...PROPERTIES, title: '' }), null);
	assert.equal(session.editProperties({ ...PROPERTIES, pubDate: '2026-13' }), '发布日期格式无效');
	assert.match(page.states.at(-1)!, /属性有误，修正后才能保存：发布日期格式无效/u);
	session.editBody(`${body(SOURCE)}\n第三段。\n`);
	assert.match(page.states.at(-1)!, /属性有误，修正后才能保存：发布日期格式无效/u);
	await settle();
	assert.equal(api.saves.length, 0);
	assert.equal(session.editProperties({ ...PROPERTIES, title: '新标题' }), null);
	assert.equal(page.title(), '新标题');
	await settle();
	assert.equal(api.saves.length, 1);
	assert.match(api.disk.source, /^---\ntitle: "新标题"\n/u);
	assert.match(api.disk.source, /第三段。/u);
});

test('what is typed while a save is under way is saved next', async () => {
	const { session, api } = await opened();
	const release = api.holdSaves();
	session.editBody(`${body(SOURCE)}\n先\n`);
	await settle();
	assert.equal(api.saves.length, 1);
	session.editBody(`${body(SOURCE)}\n先后\n`);
	release();
	await settle();
	assert.equal(api.saves.length, 2);
	assert.match(api.disk.source, /先后/u);
	assert.equal(session.current.dirty, false);
});

test('a failed save is tried again', async () => {
	const { session, api, page } = await opened();
	api.failNextSave(new Error('连接断了'));
	session.editBody(`${body(SOURCE)}\n第三段。\n`);
	await settle(10);
	assert.ok(page.states.includes('连接断了，稍后自动重试'));
	await settle();
	assert.match(api.disk.source, /第三段。/u);
	assert.equal(page.states.at(-1), '已保存');
});

test('a save that meets a change on disk elsewhere asks nothing: both are merged, both versions kept in the history', async () => {
	const mine = `${body(SOURCE)}\n我的改动\n`;
	const { session, api, page } = await opened();
	const release = api.holdSaves();
	session.editBody(mine);
	await settle(10);
	api.write(SOURCE.replace('第二段。', '终端改的。'));
	release();
	await eventually(() => api.disk.source.includes('我的改动'));
	assert.equal(page.asked.length, 0);
	// What was saved before the change on disk, and the edits not yet saved.
	assert.deepEqual(api.kept.map(([, reason]) => reason), ['before-change', 'unsaved']);
	assert.equal(api.kept[0][0], SOURCE);
	assert.match(api.kept[1][0], /我的改动/u);
	assert.equal(page.reviews.length, 0);
	assert.equal(page.conflicts.length, 0);
	assert.ok(page.toasts.includes('已合并磁盘上的改动（1 处）'));
	assert.match(api.disk.source, /终端改的。\n\n我的改动\n$/u);
	assert.equal(page.states.at(-1), '已保存');
});

test('a change saved on another device: merged in as the disk’s is, said as that device’s, nothing to look over; where both changed one block, the choice names it', async () => {
	const { session, api, page } = await opened();
	api.write(SOURCE.replace('第二段。', 'iPad 上改的。'), { client: 'other-page-id', device: '我的 iPad' });
	session.changedOnDisk(['index.md']);
	await settle();
	assert.deepEqual(page.applied, [body(api.disk.source)]);
	assert.deepEqual(page.toasts, ['我的 iPad 上改了这一页，已合进来']);
	assert.equal(page.states.at(-1), '已保存');
	// Nothing to look over: 查看 has nothing.
	await session.reviewIncoming();
	assert.equal(page.reviews.length, 0);

	// Another window here (no device): said so. Both changed one block: the choice names the other side.
	session.editBody(body(api.disk.source).replace('iPad 上改的。', '这边改的。'));
	api.write(api.disk.source.replace('iPad 上改的。', '另一个窗口改的。'), { client: 'third-page-id', device: null });
	session.changedOnDisk(['index.md']);
	await eventually(() => page.conflicts.length === 1);
	assert.deepEqual(page.from, ['另一个窗口里']);
});

test('a change this page saved itself, or one from outside (no RetainNote page wrote it), is not said as another device’s', async () => {
	const { session, api, page } = await opened();
	api.write(SOURCE.replace('第二段。', '终端改的。'));
	session.changedOnDisk(['index.md']);
	await settle();
	assert.deepEqual(page.toasts, ['已合并磁盘上的改动（1 处）']);
	// Its own save: no one else's.
	const own = { slug: 'note', source: '', revision: 'r9', properties: PROPERTIES, chemistryViews: {} };
	assert.equal(writtenElsewhere({ ...own, writer: { client: 'this-page-id', device: '我的 iPad' } }, 'this-page-id'), null);
	assert.equal(writtenElsewhere({ ...own, writer: { client: 'other', device: '我的 iPad' } }, 'this-page-id'), '我的 iPad 上');
	assert.equal(writtenElsewhere(own, 'this-page-id'), null);
});

test('a change on disk with nothing unsaved comes into the editor where it is, as one edit; 查看 reviews what came in', async () => {
	const { session, api, page } = await opened();
	api.write(SOURCE.replace('第二段。', '终端改的。'));
	session.changedOnDisk(['img/plot.png']);
	await settle();
	assert.equal(page.applied.length, 0, 'other files do not count');
	session.changedOnDisk(['index.md']);
	await settle();
	assert.deepEqual(page.applied, [body(api.disk.source)]);
	assert.equal(page.mounted.length, 2, 'put in where it is, not opened anew');
	assert.equal(page.reviews.length, 0);
	assert.equal(page.states.at(-1), '已保存');
	assert.equal(api.saves.length, 0);
	assert.equal(session.current.source, api.disk.source);
	assert.equal(session.current.dirty, false);
	assert.deepEqual(page.toasts, ['已合并磁盘上的改动（1 处）']);
	// What was there before the change is kept, to go back to.
	assert.deepEqual(api.kept, [[SOURCE, 'before-change']]);

	// 查看: the body without what came in shown, reviewed towards what is there now; accepted, nothing changes.
	await session.reviewIncoming();
	assert.equal(page.applied.at(-1), body(SOURCE));
	assert.deepEqual(page.reviews, [body(api.disk.source)]);
	assert.ok(page.states.includes('改动待审阅'));
	await settle();
	assert.equal(api.saves.length, 0);
	assert.equal(session.current.dirty, false);
	await session.reviewIncoming();
	assert.equal(page.reviews.length, 1, 'looked at once');
});

test('what the AI changed in its turn is looked over at once; changes on disk one after another are all in what is looked over', async () => {
	const page = fakeHost();
	// The author takes their time: a review is decided only when asked.
	const open: Array<(markdown: string) => void> = [];
	page.host.review = (_article, body) => {
		page.reviews.push(body);
		return new Promise((resolve) => open.push(() => resolve(body)));
	};
	const { session, api } = await opened(fakeApi(), page);
	api.write(SOURCE.replace('第二段。', 'AI 改的第一处。'));
	session.changedOnDisk(['index.md']);
	await settle();
	assert.equal(page.reviews.length, 0, 'not an AI turn: offered (查看), not shown');
	api.write(api.disk.source.replace('第一段', 'AI 改的第二处'));
	session.changedOnDisk(['index.md'], { lookOver: true });
	await settle();
	assert.equal(page.reviews.length, 1);
	assert.equal(page.reviews[0], body(api.disk.source));
	// Without both: the body as the author had it before either came in.
	assert.equal(page.applied.at(-1), body(SOURCE));
	// Each version the AI wrote is kept, to go back to.
	assert.deepEqual(api.kept.map(([, reason]) => reason), ['before-change', 'before-change']);
	open.at(-1)!('');
	await settle();
	assert.equal(session.current.source, api.disk.source);
});

test('what is rejected in review is saved back over the change on disk', async () => {
	// The author rejects every change: the editor keeps what it showed.
	const { session, api } = await opened(fakeApi(), fakeHost([], (_body, shown) => shown));
	api.write(SOURCE.replace('第二段。', '终端改的。'));
	session.changedOnDisk(['index.md'], { lookOver: true });
	await eventually(() => api.saves.length > 0);
	assert.equal(api.saves.length, 1);
	assert.equal(api.disk.source, SOURCE);
	assert.equal(session.current.dirty, false);
});

test('a change to the properties alone is taken without review, naming what changed', async () => {
	const api = fakeApi();
	const { session, page } = await opened(api);
	const changed = SOURCE.replace("title: '笔记'", "title: '新题目'");
	api.write(changed);
	// The page reads properties from the article it is given: as the server would, from the new source.
	const getArticle = api.api.getArticle;
	api.api.getArticle = async (slug) => ({ ...(await getArticle(slug)), properties: { ...PROPERTIES, title: '新题目' } });
	session.changedOnDisk(['index.md']);
	await settle();
	assert.equal(page.reviews.length, 0);
	assert.equal(page.mounted.length, 1);
	assert.equal(session.current.source, api.disk.source);
	assert.deepEqual(page.toasts, ['磁盘上改了标题']);
	assert.deepEqual(api.kept, [[SOURCE, 'before-change']]);
});

test('the same paragraph changed on both sides: chosen on; the disk’s taken, the author’s unsaved one is in the history', async () => {
	const { session, api, page } = await opened(fakeApi(), fakeHost([], undefined, (conflicts) => conflicts.map(() => 'theirs')));
	session.editBody(body(SOURCE).replace('第二段。', '第二段，我的。'));
	api.write(SOURCE.replace('第二段。', '第二段，终端的。').replace('第一段', '第一段（终端）'));
	session.changedOnDisk(['index.md']);
	await eventually(() => page.toasts.some((toast) => toast.includes('历史版本')));
	assert.deepEqual(page.conflicts, [[{ base: '第二段。', mine: '第二段，我的。', theirs: '第二段，终端的。' }]]);
	assert.equal(page.asked.length, 0);
	assert.equal(session.current.source, api.disk.source);
	assert.ok(api.kept.some(([source, reason]) => reason === 'unsaved' && source.includes('第二段，我的。')));
	assert.ok(page.toasts.some((toast) => toast.includes('你没保存的版本已存进「历史版本」')));
	// Meanwhile the other change came in, the author's side of the conflict shown till chosen.
	assert.match(page.applied[0]!, /第一段（终端）[\s\S]*第二段，我的。/u);
});

test('discard opens wait for explicit conflict choices and save only what was chosen', async () => {
	let choose!: (choices: Choice[]) => void;
	const { session, api, page } = await opened(fakeApi(), fakeHost([], undefined, () => new Promise((resolve) => { choose = resolve; })));
	session.editBody(body(SOURCE).replace('第二段。', '第二段，我的。'));
	api.write(SOURCE.replace('第二段。', '第二段，终端的。'));
	session.changedOnDisk(['index.md']);
	await eventually(() => page.conflicts.length > 0);
	assert.equal(page.conflicts.length, 1);
	assert.equal(api.saves.length, 0);
	let left = false;
	const leaving = session.open('other', { discard: true }).then(() => { left = true; });
	await settle(10);
	assert.equal(left, false, 'navigation waits while conflict choices are unresolved');
	assert.equal(typeof choose, 'function');
	choose(['mine']);
	await leaving;
	assert.equal(session.slug, 'other');
	assert.match(api.disk.source, /第二段，我的。/u);
	assert.doesNotMatch(api.disk.source, /第二段，终端的。/u);
});

test('the page shown takes nothing while the next is read; it does again when that one is there, or could not be read', async () => {
	const api = fakeApi();
	const page = fakeHost();
	const told: (boolean | 'stays')[] = [];
	page.host.leaving = (leaving, stays) => void told.push(stays ? 'stays' : leaving);
	const session = new ArticleSession(api.api, page.host, { setTimer: () => null });
	await session.open('note');
	assert.deepEqual(told, []);
	const release = api.holdReads();
	const opening = session.open('other');
	await eventually(() => told.length > 0);
	assert.deepEqual(told, [true]);
	release();
	await opening;
	assert.deepEqual(told, [true, false]);
	const read = api.api.getArticle;
	api.api.getArticle = async () => { throw new Error('连接断了'); };
	await session.open('note');
	api.api.getArticle = read;
	assert.equal(session.slug, 'other');
	assert.deepEqual(told, [true, false, true, 'stays']);
});

test('edits made while a discard-open is fetching are saved before navigation', async () => {
	const api = fakeApi();
	const { session } = await opened(api);
	const release = api.holdReads();
	const opening = session.open('other', { discard: true });
	await settle(10);
	session.editBody(`${body(SOURCE)}\n载入期间新输入。\n`);
	release();
	await opening;
	assert.match(api.disk.source, /载入期间新输入。/u);
	assert.equal(session.slug, 'other');
});

test('a failed save of edits made during navigation keeps the current article and its edits', async () => {
	const api = fakeApi();
	const page = fakeHost();
	const session = new ArticleSession(api.api, page.host, { setTimer: () => null });
	await session.open('note');
	const release = api.holdReads();
	const opening = session.open('other');
	await eventually(() => page.states.at(-1) === '正在载入…');
	session.editBody(`${body(SOURCE)}\n还没存下。\n`);
	api.failNextSave(new Error('连接断了'));
	release();
	await opening;
	assert.equal(session.slug, 'note');
	assert.equal(session.current.dirty, true);
	assert.match(session.current.source, /还没存下/u);
	assert.equal(await session.flush(), true);
	assert.match(api.disk.source, /还没存下/u);
});

test('the final save before switching also includes edits typed while that save was in flight', async () => {
	const api = fakeApi();
	const page = fakeHost();
	const session = new ArticleSession(api.api, page.host, { setTimer: () => null });
	await session.open('note');
	const releaseRead = api.holdReads();
	const releaseSave = api.holdSaves();
	const opening = session.open('other', { discard: true });
	await eventually(() => page.states.at(-1) === '正在载入…');
	session.editBody(`${body(SOURCE)}\n切页中。\n`);
	releaseRead();
	await eventually(() => api.saves.length === 1);
	session.editBody(`${body(SOURCE)}\n切页中。\n\n保存中。\n`);
	releaseSave();
	await opening;
	assert.match(api.disk.source, /保存中/u);
	assert.equal(session.slug, 'other');
	assert.equal(page.asked.length, 0);
});

test('undo back to the original text while navigating is saved over an intermediate save', async () => {
	const api = fakeApi();
	const page = fakeHost();
	const session = new ArticleSession(api.api, page.host, { setTimer: () => null });
	await session.open('note');
	const release = api.holdReads();
	const opening = session.open('other');
	await eventually(() => page.states.at(-1) === '正在载入…');
	session.editBody(`${body(SOURCE)}\n临时输入。\n`);
	assert.equal(await session.flush(), true);
	session.editBody(body(SOURCE));
	release();
	await opening;
	assert.equal(session.slug, 'other');
	assert.equal(api.disk.source, SOURCE);
});

test('leaving during an AI review stays on the page until accepted edits are saved', async () => {
	const { session, api, page } = await opened();
	let finishReview!: (markdown: string) => void;
	page.host.review = async () => new Promise((resolve) => { finishReview = resolve; });
	const proposal = session.reviewProposal(body(SOURCE).replace('第二段。', '第二段，已接受。'));
	await eventually(() => page.states.at(-1) === '改动待审阅');
	await session.open('other', { discard: true });
	assert.equal(session.slug, 'note', 'the current article remains mounted during review');
	assert.match(page.toasts.at(-1)!, /请先完成当前改动审阅/u);
	await session.reload();
	assert.equal(session.slug, 'note', 'a reload cannot interrupt an active review');
	finishReview(body(SOURCE).replace('第二段。', '第二段，已接受。'));
	await proposal;
	assert.equal(await session.flush(), true);
	assert.match(api.disk.source, /第二段，已接受。/u);
	await session.open('other');
	assert.equal(session.slug, 'other');
});

test('the author’s side of a conflict chosen: their text saved over the disk’s', async () => {
	const { session, api } = await opened();
	session.editBody(body(SOURCE).replace('第二段。', '第二段，我的。'));
	api.write(SOURCE.replace('第二段。', '第二段，终端的。'));
	session.changedOnDisk(['index.md']);
	await eventually(() => api.disk.source.includes('第二段，我的。'));
	assert.match(api.disk.source, /第二段，我的。/u);
	assert.doesNotMatch(api.disk.source, /终端的/u);
	assert.equal(session.current.dirty, false);
});

test('an earlier version is brought back through review; what was there is kept first', async () => {
	const { session, api, page } = await opened();
	const earlier = SOURCE.replace('第二段。', '早先的第二段。');
	await session.restoreVersion(earlier);
	assert.deepEqual(api.kept, [[SOURCE, 'before-restore']]);
	assert.equal(page.reviews.length, 1);
	assert.match(page.reviews[0], /早先的第二段/u);
	await settle();
	// Accepted: saved as an edit.
	assert.match(api.disk.source, /早先的第二段/u);

	await session.restoreVersion(api.disk.source);
	assert.equal(page.reviews.length, 1);
	assert.equal(page.toasts.at(-1), '正文和这个版本一样，没有要恢复的');
});

test('which properties changed, by their names on the page', () => {
	assert.deepEqual(changedProperties(PROPERTIES, { ...PROPERTIES, title: '新', tags: ['DFT'], draft: false }), ['标题', '标签', '状态']);
	assert.deepEqual(changedProperties(PROPERTIES, { ...PROPERTIES }), []);
	assert.deepEqual(changedProperties({ ...PROPERTIES, icon: '' }, PROPERTIES), []);
});

test('saving at once, or leaving, takes in what was just typed and not yet reported', async () => {
	const api = fakeApi();
	const page = fakeHost();
	const later = (run: () => void, ms: number) => setTimeout(run, ms).unref();
	const session = new ArticleSession(api.api, page.host, { delay: 60_000, maxWait: 60_000, retryDelay: 60_000, setTimer: later });
	await session.open('note');
	page.holdEdit(() => session.editBody(`${body(SOURCE)}\n刚打的字\n`));
	assert.equal(session.hasUnsavedEdits(), true);
	assert.equal(await session.flush(), true);
	assert.match(api.disk.source, /刚打的字/u);

	page.holdEdit(() => session.editBody(`${body(api.disk.source)}\n又打的字\n`));
	await session.open('other');
	assert.equal(api.saves.length, 2);
	assert.match(api.disk.source, /又打的字/u);
});

test('leaving an article saves it first; when that fails, the author decides', async () => {
	const api = fakeApi();
	const page = fakeHost([false]);
	// Saves only when asked; the timers left waiting do not keep the test running.
	const later = (run: () => void, ms: number) => setTimeout(run, ms).unref();
	const session = new ArticleSession(api.api, page.host, { delay: 60_000, maxWait: 60_000, retryDelay: 60_000, setTimer: later });
	await session.open('note');
	session.editBody(`${body(SOURCE)}\n第三段。\n`);
	await session.open('other');
	assert.equal(session.slug, 'other');
	assert.match(api.disk.source, /第三段。/u);
	assert.equal(page.asked.length, 0);

	session.editBody(`${body(api.disk.source)}\n第四段。\n`);
	api.failNextSave(new Error('连接断了'));
	await session.open('note');
	assert.equal(page.asked.length, 1);
	assert.equal(session.slug, 'other', 'the author chose to stay');
});

test('a moved file’s new name reaches unsaved edits as well as the disk', async () => {
	const source = SOURCE.replace('第二段。', '![图](./img/plot.png)');
	const api = fakeApi(source);
	const { session, page } = await opened(api, fakeHost());
	const release = api.holdSaves();
	session.editBody(`${body(source)}\n还没保存\n`);
	// The server renamed the file and rewrote the saved article.
	api.write(source.replace('./img/plot.png', './img/figure.png'));
	await session.fileMoved('img/plot.png', 'img/figure.png', true);
	assert.match(page.mounted.at(-1)!, /\.\/img\/figure\.png/u);
	assert.match(page.mounted.at(-1)!, /还没保存/u);
	release();
});

test('small helpers of the page', () => {
	assert.equal(articleFileUrl('note', './img/水 1.png'), '/api/retainnote/articles/note/files/img/%E6%B0%B4%201.png');
	assert.equal(articleFileUrl('note', 'https://x.y/a.png'), 'https://x.y/a.png');
	assert.equal(articleFileUrl('note', './ai/a.png'), './ai/a.png');
	assert.deepEqual(parseTags('量子化学， Python,,  '), ['量子化学', 'Python']);
	// Folder names the author never types: made up for a new page, read from the title when it is published.
	assert.equal(autoSlug(new Date(2026, 9, 4, 8, 5, 9)), 'note-20261004-080509');
	assert.equal(isAutoSlug('note-20261004-080509'), true);
	assert.equal(isAutoSlug('note-20261004-0805-2'), true);
	assert.equal(isAutoSlug('hartree-fock'), false);
	assert.equal(readableSlug('Hartree–Fock 学习笔记'), 'hartree-fock-xue-xi-bi-ji');
	assert.equal(readableSlug('基组的选择：6-31G*'), 'ji-zu-de-xuan-ze-6-31g');
	assert.equal(readableSlug('🧪'), '');
	assert.ok(readableSlug('很长的标题'.repeat(10)).length <= 60);
	assert.equal(freeSlug('note', ['note', 'note-2']), 'note-3');
	assert.equal(cleanSlug('My Note_1'), 'mynote1');
	const articles = [{ slug: 'hf', title: 'Hartree–Fock 方程' }, { slug: 'water', title: '水分子' }];
	assert.deepEqual(filterArticles(articles, '  HARTREE').map((article) => article.slug), ['hf']);
	assert.deepEqual(filterArticles(articles, 'wat').map((article) => article.slug), ['water']);
	assert.equal(filterArticles(articles, '').length, 2);
	assert.deepEqual(saveStateText({ kind: 'failed', message: '断了' }), { text: '断了，稍后自动重试', tone: 'error' });
	assert.deepEqual(saveStateText({ kind: 'blocked', message: '发布日期格式无效' }), { text: '属性有误，修正后才能保存：发布日期格式无效', tone: 'error' });
});

test('an article that cannot be loaded leaves the one open as it was', async () => {
	const { session, api, page } = await opened();
	const getArticle = api.api.getArticle;
	api.api.getArticle = async (slug) => {
		if (slug === 'gone') throw new Error('页面不存在');
		return getArticle(slug);
	};
	await session.open('gone');
	assert.equal(session.slug, 'note');
	assert.equal(page.toasts.at(-1), '打不开「gone」：页面不存在');
	assert.equal(page.states.at(-1), '已载入');
});

test('when the body cannot be shown, the properties shown are still the new article’s', async () => {
	const api = fakeApi();
	const page = fakeHost();
	const session = new ArticleSession(api.api, page.host, QUICK);
	await session.open('note');
	const mount = page.host.mount;
	page.host.mount = async (article, body, again) => {
		if (article.slug === 'broken') throw new Error('插件出错');
		return mount(article, body, again);
	};
	await session.open('broken');
	assert.equal(session.slug, 'broken');
	assert.equal(page.states.at(-1), '编辑器没能显示正文：插件出错');
	// The page heard of the new article before its body failed.
	assert.equal(page.title(), '笔记');
	assert.equal(session.editProperties({ ...PROPERTIES, title: '改过' }), null);
	await settle();
	assert.match(api.disk.source, /title: "改过"/u);
});

// 实时协同: the body shared with the other pages open on it (state/article-session.ts #collab), the file written back by
// one of them, the scribe, when the server asks.

test('a shared AI proposal needs acceptance and cannot overwrite edits during preview', async () => {
	const { session, page } = await shared(false);
	const original = session.current.source;
	await session.reviewProposal('未接受', original, async () => false);
	assert.equal(page.applied.length, 0);
	await assert.rejects(session.reviewProposal('旧的建议', original, async () => {
		session.editBody('别人改过');
		return true;
	}), /已变化/u);
	assert.equal(page.applied.length, 0);
	await session.reviewProposal('新的建议', session.current.source, async text => text === '新的建议');
	assert.deepEqual(page.applied, ['新的建议']);
});

/** Opened, then shared: `scribe` or not. What each save was asked to be (written by the scribe: `collab`). */
async function shared(scribe: boolean) {
	const api = fakeApi();
	const asked: boolean[] = [];
	const save = api.api.saveArticle;
	api.api.saveArticle = (slug, next, expected, options) => {
		asked.push(options?.collab === true);
		return save(slug, next, expected, options);
	};
	const page = fakeHost();
	const session = new ArticleSession(api.api, page.host, QUICK);
	await session.open('note');
	session.setCollab({ scribe });
	return { session, api, page, asked };
}

test('shared, the scribe: the body typed (here or by the others) is written when the server asks, marked as the scribe’s', async () => {
	const { session, api, asked } = await shared(true);
	session.editBody(`${body(SOURCE)}\n一起写的。\n`);
	await settle();
	// Not saved as typed: the server keeps the shared body meanwhile.
	assert.equal(api.saves.length, 0);
	assert.equal(session.hasUnsavedEdits(), true);
	assert.equal(await session.collabStore(), true);
	assert.equal(api.disk.source, `${SOURCE}\n一起写的。\n`);
	assert.deepEqual(asked, [true]);
	assert.equal(session.hasUnsavedEdits(), false);
});

test('shared, not the scribe: the body is never written here; the properties typed are, on the body as on disk', async () => {
	const { session, api, asked } = await shared(false);
	session.editBody(`${body(SOURCE)}\n别处一起写的。\n`);
	await settle();
	assert.equal(api.saves.length, 0);
	// Nothing of this page's own to lose: the body is the shared one.
	assert.equal(session.hasUnsavedEdits(), false);
	assert.equal(await session.collabStore(), true);
	assert.equal(api.saves.length, 0);
	assert.equal(session.editProperties({ ...PROPERTIES, title: '新标题' }), null);
	assert.equal(session.hasUnsavedEdits(), true);
	await eventually(() => api.saves.length === 1);
	assert.match(api.disk.source, /^---\ntitle: "新标题"\n/u);
	assert.equal(body(api.disk.source), body(SOURCE));
	assert.deepEqual(asked, [false]);
});

test('shared: the scribe’s write on disk is taken as saved, not merged in; a page not the scribe does not merge one from outside either', async () => {
	const { session, api, page } = await shared(false);
	const sharedBody = `${body(SOURCE)}\n一起写的。\n`;
	session.editBody(sharedBody);
	// Another page, the scribe, writes the shared body.
	api.write(`${SOURCE}\n一起写的。\n`, { client: 'scribe-page', device: null, collab: true });
	session.changedOnDisk(['index.md']);
	await settle();
	assert.deepEqual(page.applied, []);
	assert.deepEqual(page.toasts, []);
	assert.equal(session.current.revision, api.disk.revision);
	assert.equal(session.current.dirty, false);
	// From outside (the terminal): the scribe merges it into the shared body, which brings it here; not merged here.
	api.write(`${SOURCE}\n一起写的。\n终端加的。\n`);
	session.changedOnDisk(['index.md']);
	await settle();
	assert.deepEqual(page.applied, []);
	assert.equal(session.current.revision, api.disk.revision);
	assert.equal(body(session.current.source), sharedBody);
});

test('shared: accepted AI changes are applied as a single undoable edit', async () => {
	const { session, page } = await shared(true);
	await session.reviewProposal(`${body(SOURCE)}\nAI 写的。\n`, session.current.source, async () => true);
	assert.deepEqual(page.reviews, []);
	assert.deepEqual(page.applied, [`${body(SOURCE)}\nAI 写的。\n`]);
	assert.match(page.toasts.at(-1)!, /不逐处审阅/u);
	assert.equal(session.current.dirty, true);
});

test('no longer shared: what is not written is saved by itself as any edit', async () => {
	const { session, api } = await shared(false);
	session.editBody(`${body(SOURCE)}\n留在这里的。\n`);
	await settle();
	assert.equal(api.saves.length, 0);
	session.setCollab(null);
	await eventually(() => api.saves.length === 1);
	assert.equal(api.disk.source, `${SOURCE}\n留在这里的。\n`);
});

test('window cache bounds, recency, unversioned payloads and invalidation', () => {
	const pages = new RecentArticles();
	const item = (slug: string, source = SOURCE) => ({ slug, bodyStamp: 'stamp', revision: 'r1', properties: PROPERTIES, chemistryViews: {}, source });
	for (let index = 0; index < 12; index++) pages.keep(item(String(index)));
	pages.keep(pages.get('0')!);
	pages.keep(item('new'));
	assert.ok(pages.get('0'));
	assert.equal(pages.get('1'), undefined);
	pages.keep({ ...item('new'), bodyStamp: undefined });
	assert.equal(pages.get('new'), undefined);
	pages.keep(item('large', 'x'.repeat(256_001)));
	assert.equal(pages.get('large'), undefined);
	for (let index = 1; index <= 10; index++) pages.keep(item('page-' + index, 'x'.repeat(240_000)));
	assert.equal(pages.get('page-1'), undefined);
	assert.ok(pages.get('page-10'));
	pages.invalidate();
	assert.equal(pages.get('page-10'), undefined);
});

test('invalidation during a stamp check requires a fresh read, and vetoed sharing never changes the page', async () => {
	const api = fakeApi();
	const page = fakeHost();
	const get = api.api.getArticle;
	let checks = 0, reads = 0;
	api.api.getArticle = async (slug, previous) => {
		if (previous) {
			checks++;
			api.write(SOURCE.replace('第二段。', '外部改过。'));
			session.invalidatePage(slug);
			return previous;
		}
		reads++;
		return { ...await get(slug), bodyStamp: 'stamp' };
	};
	const session = new ArticleSession(api.api, page.host, QUICK);
	await session.open('one');
	await session.open('two');
	page.host.closeSharing = async () => false;
	await session.open('one');
	assert.equal(session.slug, 'two');
	assert.equal(checks, 0);
	page.host.closeSharing = async () => true;
	await session.open('one');
	assert.equal(session.slug, 'one');
	assert.equal(checks, 1);
	assert.equal(reads, 3);
	assert.match(session.current.source, /外部改过/u);
});

test('a same-name replacement cannot overwrite a pending edit or receive a stale save', async () => {
	const api = fakeApi();
	const page = fakeHost();
	const get = api.api.getArticle;
	let folder = 'before';
	api.api.getArticle = async slug => ({ ...await get(slug), pageIdentity: folder });
	let expected: string | undefined;
	api.api.saveArticle = async (_slug, _source, _revision, options) => {
		expected = options?.expectedIdentity;
		throw Object.assign(new Conflict('page replaced'), { code: 'page-replaced' });
	};
	const session = new ArticleSession(api.api, page.host, { setTimer: () => null });
	await session.open('note');
	session.editBody('我的草稿');
	folder = 'after';
	api.write(SOURCE.replace('第二段。', '同名新文件。'));
	session.changedOnDisk(['index.md']);
	await settle();
	assert.equal(await session.flush(), false);
	assert.equal(expected, 'before');
	assert.match(session.current.source, /我的草稿/u);
	assert.doesNotMatch(session.current.source, /同名新文件/u);
	assert.equal(page.mounted.length, 1);
});
test('invitation sharing routes native typing to the room and persists only frontmatter through the room', async () => {
	const { session, page, api } = await opened();
	const prefix = SOURCE.slice(0, -body(SOURCE).length);
	let titlePrefix = '';
	let typed = '';
	let dirty = false;
	const detach = session.attachSharing({
		changed(value) { typed = value; dirty = true; },
		async flush() { dirty = false; return true; },
		dirty: () => dirty,
		async saveProperties(previous, next) {
			assert.equal(previous, prefix);
			titlePrefix = next;
			return true;
		},
	});
	session.editBody('正文');
	assert.equal(session.hasUnsavedEdits(), true);
	assert.equal(typed, '正文');
	session.editProperties({ ...PROPERTIES, title: '改标题' });
	session.receiveSharing('正文与协作者\n', prefix, PROPERTIES, 'r2');
	assert.equal(session.current.dirty, true);
	assert.match(session.current.source, /改标题/u);
	assert.equal(await session.flush(), true);
	assert.match(titlePrefix, /改标题/u);
	assert.equal(session.current.source, titlePrefix + '正文与协作者\n');
	assert.equal(session.hasUnsavedEdits(), false);
	assert.equal(page.saved.at(-1)?.title, '改标题');
	assert.deepEqual(api.saves, []);
	session.receiveSharing('新段落\n', prefix, PROPERTIES, 'r3');
	assert.equal(page.title(), '笔记');
	assert.equal(session.current.revision, 'r3');
	await session.reload();
	session.changedOnDisk(['index.md']);
	await settle();
	assert.equal(page.mounted.length, 1);
	assert.equal(session.current.source, prefix + '新段落\n');
	detach();
	session.editBody('普通输入');
	await session.flush();
	assert.equal(api.saves.length, 1);
});

test('a title reverted while a room save is pending survives both its acknowledgement and remote typing', async () => {
	const original = SOURCE.replaceAll("'", '"');
	const { session, api } = await opened(fakeApi(original));
	const prefix = original.slice(0, -body(original).length);
	const sent = Promise.withResolvers<string>();
	const ack = Promise.withResolvers<boolean>();
	const changes: string[] = [];
	const detach = session.attachSharing({
		changed() {}, dirty: () => false, flush: async () => true,
		async saveProperties(_, next) {
			changes.push(next);
			sent.resolve(next);
			return ack.promise;
		},
	});
	const changed = { ...PROPERTIES, title: '改标题' };
	session.editProperties(changed);
	const saving = session.flush();
	const first = await sent.promise;
	session.editProperties(PROPERTIES);
	session.receiveSharing('对方输入', first, changed, 'r2');
	ack.resolve(true);
	await saving;
	await session.flush();
	assert.equal(session.current.source, prefix + '对方输入');
	assert.deepEqual(changes, [first, prefix]);
	assert.deepEqual(api.saves, []);
	detach();
});

test('failed room property writes retain the draft and never fall back to a whole-document save', async () => {
	const { session, api } = await opened(fakeApi(SOURCE.replaceAll('\n', '\r\n')));
	const detach = session.attachSharing({
		changed() {}, dirty: () => false, flush: async () => true, saveProperties: async () => false,
	});
	session.editProperties({ ...PROPERTIES, title: '草稿未保存' });
	session.receiveSharing('新正文\n');
	assert.equal(await session.flush(), false);
	assert.equal(session.hasUnsavedEdits(), true);
	assert.match(session.current.source, /草稿未保存/u);
	assert.ok(session.current.source.endsWith('新正文\r\n'));
	assert.deepEqual(api.saves, []);
	detach();
});

test('competing room titles require confirmation before adopting the remote properties and leave the live body intact', async () => {
	const page = fakeHost([false, true]);
	let adopt: (() => void) | undefined;
	page.host.toast = (_, action) => { adopt = action?.run; };
	const { session, api } = await opened(fakeApi(), page);
	const detach = session.attachSharing({
		changed() {}, dirty: () => false, flush: async () => true, saveProperties: async () => false,
	});
	session.editProperties({ ...PROPERTIES, title: '本地草稿' });
	const prefix = SOURCE.slice(0, -body(SOURCE).length).replace('笔记', '对方标题');
	session.receiveSharing('正文', prefix, { ...PROPERTIES, title: '对方标题' }, 'r2');
	assert.equal(await session.flush(), false);
	assert.ok(adopt);
	adopt();
	assert.match(page.asked[0]!, /标题/u);
	assert.equal(page.title(), '本地草稿');
	assert.equal(session.hasUnsavedEdits(), true);
	session.receiveSharing('仍在共同编辑的正文', prefix, { ...PROPERTIES, title: '对方标题' }, 'r3');
	adopt();
	assert.equal(page.title(), '对方标题');
	assert.equal(session.current.source, prefix + '仍在共同编辑的正文');
	assert.equal(session.current.revision, 'r3');
	assert.equal(await session.flush(), true);
	assert.deepEqual(api.saves, []);
	detach();
});
