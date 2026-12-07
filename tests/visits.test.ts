import assert from 'node:assert/strict';
import test from 'node:test';

import { createVisits } from '../src/retainnote/pages/visits.ts';

const all = () => true;
const titles = (places: Array<{ slug: string }>) => places.map((place) => place.slug);

test('‹ lists the pages before the open one, nearest first; › those after; the one open is neither', () => {
	let clock = 0;
	const visits = createVisits(() => ++clock);
	for (const slug of ['a', 'b', 'c', 'd']) visits.shown(slug);
	assert.deepEqual(titles(visits.places('back', all)), ['c', 'b', 'a']);
	assert.deepEqual(visits.places('forward', all), []);
	visits.shown(visits.step(-1, all)!);
	visits.shown(visits.step(-1, all)!);
	assert.equal(visits.current()?.slug, 'b');
	assert.deepEqual(titles(visits.places('back', all)), ['a']);
	assert.deepEqual(titles(visits.places('forward', all)), ['c', 'd']);
});

test('a page of the list is gone to in one step, passing those between; the history kept', () => {
	const visits = createVisits();
	for (const slug of ['a', 'b', 'c', 'd']) visits.shown(slug);
	const [, , first] = visits.places('back', all);
	assert.equal(visits.goTo(first!), 'a');
	visits.shown('a');
	assert.deepEqual(titles(visits.places('forward', all)), ['b', 'c', 'd']);
	// Forward to the farthest at once, then ‹ is one step back from there.
	assert.equal(visits.goTo(visits.places('forward', all).at(-1)!), 'd');
	visits.shown('d');
	assert.equal(visits.step(-1, all), 'c');
});

test('a page opened from the middle of the history drops what was ahead of it, as a browser does', () => {
	const visits = createVisits();
	for (const slug of ['a', 'b', 'c']) visits.shown(slug);
	visits.shown(visits.step(-1, all)!);
	visits.shown('x');
	assert.deepEqual(titles(visits.places('back', all)), ['b', 'a']);
	assert.deepEqual(visits.places('forward', all), []);
});

test('pages deleted since are left out of the lists and passed over by ‹ ›', () => {
	const visits = createVisits();
	for (const slug of ['a', 'gone', 'b']) visits.shown(slug);
	const exists = (slug: string) => slug !== 'gone';
	assert.deepEqual(titles(visits.places('back', exists)), ['a']);
	assert.equal(visits.step(-1, exists), 'a');
});

test('each place says when it was left; a place no longer where it was is not gone to', () => {
	let clock = 100;
	const visits = createVisits(() => clock);
	visits.shown('a');
	clock = 200;
	visits.shown('b');
	clock = 300;
	visits.shown('c');
	assert.deepEqual(visits.places('back', all).map((place) => place.at), [300, 200]);
	const stale = { slug: 'zzz', at: 0, index: 0 };
	assert.equal(visits.goTo(stale), null);
});

test('‹ then › at once is back where it was, not on the page before', () => {
	const visits = createVisits();
	for (const slug of ['a', 'b', 'c']) visits.shown(slug);
	assert.equal(visits.step(-1, all), 'b');
	assert.equal(visits.step(1, all), 'c');
	visits.shown('c');
	assert.deepEqual(titles(visits.places('back', all)), ['b', 'a']);
});
