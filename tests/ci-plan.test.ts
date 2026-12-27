import assert from 'node:assert/strict';
import test from 'node:test';

import { shareOut, timingsOf } from '../tools/ci/plan.mjs';

test('the browser tests shared out by how long they took: each once, the machines about even', () => {
	const timings = { a: 60, b: 30, c: 30, d: 20, e: 20, f: 20 };
	const shared = shareOut([...Object.keys(timings), 'new'], timings, 3);
	assert.deepEqual(shared.flat().sort(), ['a', 'b', 'c', 'd', 'e', 'f', 'new']);
	assert.equal(shared[0]![0], 'a');
	const time = (files: string[]) => files.reduce((sum, file) => sum + (timings[file as keyof typeof timings] ?? 30), 0);
	assert.ok(Math.max(...shared.map(time)) - Math.min(...shared.map(time)) <= 30);
	assert.deepEqual(shareOut(['a'], {}, 2), [['a'], []]);
});

test('how long a file took: all its tests, those in groups and tried again too', () => {
	const spec = (...durations: number[]) => ({ tests: [{ results: durations.map((duration) => ({ duration })) }] });
	assert.deepEqual(timingsOf([{ suites: [{ file: 'b.spec.ts', specs: [spec(1000, 2000)], suites: [{ specs: [spec(3000)] }] }] }, { suites: [{ file: 'a.spec.ts', specs: [spec(10)] }] }]), { 'a.spec.ts': 1, 'b.spec.ts': 6 });
});
