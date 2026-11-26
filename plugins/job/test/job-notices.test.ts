import assert from 'node:assert/strict';
import test from 'node:test';

import { JobNotices, RunsFollowed, sayEnded, type JobEnded } from '../retainnote/job-notices.ts';

const ended = (id: string, state: JobEnded['state'], more: Partial<JobEnded> = {}): JobEnded => ({ slug: 'note-a', id, run: '20261122-100000', state, title: '', molecule: '', page: '甲', ...more });

/** Timers the test moves by hand. */
function clock() {
	let now = 0;
	let timers: Array<{ at: number; run: () => void }> = [];
	return {
		now: () => now,
		schedule: (run: () => void, ms: number) => {
			const timer = { at: now + ms, run };
			timers.push(timer);
			return () => {
				timers = timers.filter((each) => each !== timer);
			};
		},
		pass(ms: number) {
			now += ms;
			for (const timer of timers.filter((each) => each.at <= now)) {
				timers = timers.filter((each) => each !== timer);
				timer.run();
			}
		},
	};
}

test('one ended: said by how it ended, its name, its molecule and its page', () => {
	assert.deepEqual(sayEnded([ended('water-opt', 'done', { title: '水的优化', molecule: 'H2O' })]), { title: '计算完成', body: '水的优化 · H2O · 《甲》' });
	assert.deepEqual(sayEnded([ended('water-opt', 'failed')]), { title: '计算失败', body: 'water-opt · 《甲》' });
	assert.deepEqual(sayEnded([ended('water-opt', 'lost')]).title, '计算失败');
	assert.deepEqual(sayEnded([ended('water-opt', 'cancelled')]).title, '计算已停止');
});

test('several: counted, how each ended, their names', () => {
	assert.deepEqual(sayEnded([ended('a', 'done'), ended('b', 'done', { title: '乙' }), ended('c', 'done')]), { title: '3 个计算完成', body: 'a、乙、c' });
	assert.deepEqual(sayEnded([ended('a', 'failed'), ended('b', 'lost')]), { title: '2 个计算失败', body: 'a、b' });
	assert.deepEqual(sayEnded([ended('a', 'done'), ended('b', 'failed'), ended('c', 'done'), ended('d', 'done'), ended('e', 'cancelled')]), { title: '5 个计算结束', body: '3 个完成，1 个失败，1 个停止：a、b、c 等' });
});

test('jobs ending close together are said once; one more after is said with all those not yet seen, not sooner than a while after', () => {
	const time = clock();
	const said: Array<{ batch: string[]; unseen: string[] }> = [];
	const notices = new JobNotices({ gather: 1500, quiet: 10_000, now: time.now, schedule: time.schedule, say: (batch, unseen) => said.push({ batch: batch.map((each) => each.id), unseen: unseen.map((each) => each.id) }) });
	notices.add(ended('a', 'done'));
	time.pass(500);
	notices.add(ended('b', 'done'));
	time.pass(500);
	notices.add(ended('c', 'failed'));
	assert.deepEqual(said, []);
	// Gathered from the first: said 1.5 s after it, whatever came in between.
	time.pass(500);
	assert.deepEqual(said, [{ batch: ['a', 'b', 'c'], unseen: ['a', 'b', 'c'] }]);
	// One more soon after: held till a while after the last, then said with all not yet seen.
	time.pass(2000);
	notices.add(ended('d', 'done'));
	time.pass(1500);
	assert.equal(said.length, 1);
	time.pass(10_000);
	assert.deepEqual(said[1], { batch: ['d'], unseen: ['a', 'b', 'c', 'd'] });
	// Seen (the window in front): counted from nothing again.
	notices.seen();
	time.pass(20_000);
	notices.add(ended('e', 'done'));
	time.pass(1500);
	assert.deepEqual(said[2], { batch: ['e'], unseen: ['e'] });
	// The same run said ended twice (two looks at its run.json): once.
	notices.add(ended('e', 'done'));
	time.pass(20_000);
	assert.equal(said.length, 3);
});

test('a run is said ended once it is seen go from going to over, or seen over first once the page is open; not again', () => {
	const followed = new RunsFollowed({ since: Date.parse('2026-11-22T10:00:00Z') });
	const record = (state: string, finished: string | null = null) => ({ id: 'water-opt', run: '20261122-095000', state, finished });
	assert.equal(followed.seen('note-a', record('running')), false);
	assert.equal(followed.seen('note-a', record('running')), false);
	assert.equal(followed.seen('note-a', record('done', '2026-11-22T10:05:00Z')), true);
	assert.equal(followed.seen('note-a', record('done', '2026-11-22T10:05:00Z')), false);
	// The page renamed: its runs with it, not said again.
	assert.equal(followed.seen('note-b', record('done', '2026-11-22T10:05:00Z')), false);
	// Over before the page was open (an old run's file touched): not said.
	assert.equal(followed.seen('note-a', { id: 'old', run: '20261101-090000', state: 'done', finished: '2026-11-01T09:10:00Z' }), false);
	// Started before the page was open, its first change its end: said.
	assert.equal(followed.seen('note-a', { id: 'long', run: '20261121-090000', state: 'failed', finished: '2026-11-22T11:00:00Z' }), true);
});
