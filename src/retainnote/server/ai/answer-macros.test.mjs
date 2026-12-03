import assert from 'node:assert/strict';
import test from 'node:test';

import { macrosFor } from '@blog/math/macros.mjs';
import { resolveAnswerMacros } from './answer-macros.mjs';

const user = (id, articleSlug, extra = {}) => ({ kind: 'user', id, context: { articleSlug }, ...extra });
const answer = (id) => ({ kind: 'message', id, text: '$\\energy$' });

test('answer macros come from the initiating user item and carry across steering and intermediate steps', async () => {
	const read = [];
	const items = [
		user('u1', 'kinetic'),
		answer('a1'),
		user('steer', 'potential', { steer: true }),
		{ kind: 'tool', id: 'tool' },
		answer('a2'),
		user('u2', 'potential'),
		answer('a3'),
		user('u3', 'kinetic'),
		answer('a4'),
	];
	const contexts = await resolveAnswerMacros(items, {
		readArticle: async (slug) => {
			read.push(slug);
			return { macros: { energy: slug === 'kinetic' ? 'T' : 'V', dd: '\\partial' } };
		},
	});

	assert.deepEqual(read, ['kinetic', 'potential']);
	assert.equal(contexts.get('a1').macros['\\energy'], 'T');
	assert.equal(contexts.get('a1').macros['\\dd'], '\\partial');
	assert.equal(contexts.get('a2').macrosHash, contexts.get('a1').macrosHash);
	assert.equal(contexts.get('a4').macrosHash, contexts.get('a1').macrosHash);
	assert.equal(contexts.get('a3').macros['\\energy'], 'V');
	assert.notEqual(contexts.get('a3').macrosHash, contexts.get('a1').macrosHash);
});

test('unattached, missing, and unreadable articles use site macros without carrying a preceding turn forward', async () => {
	const read = [];
	const contexts = await resolveAnswerMacros([
		answer('migration'),
		user('u1', 'known'),
		answer('attached'),
		{ kind: 'user', id: 'legacy', context: { article: 'Known', mentionSlugs: ['known'] } },
		answer('unattached'),
		user('u2', 'deleted'),
		answer('missing'),
		user('u3', 'unreadable'),
		answer('error'),
	], {
		readArticle: async (slug) => {
			read.push(slug);
			if (slug === 'deleted') return null;
			if (slug === 'unreadable') throw new Error('Article read failed');
			return { macros: { energy: 'E' } };
		},
	});
	assert.deepEqual(read, ['known', 'deleted', 'unreadable']);
	assert.equal(contexts.get('attached').macros['\\energy'], 'E');
	for (const id of ['migration', 'unattached', 'missing', 'error']) {
		assert.deepEqual(contexts.get(id).macros, macrosFor(null));
		assert.equal(contexts.get(id).macrosHash, contexts.get('migration').macrosHash);
	}
});

test('the macro digest ignores key order and changes when saved definitions change', async () => {
	let definitions = { energy: 'E', state: '\\psi' };
	const items = [user('u1', 'a'), answer('a1')];
	const resolve = async () => (await resolveAnswerMacros(items, { readArticle: async () => ({ macros: definitions }) })).get('a1');
	const before = await resolve();
	definitions = { state: '\\psi', energy: 'E' };
	assert.equal((await resolve()).macrosHash, before.macrosHash);
	definitions = { energy: 'V', state: '\\psi' };
	assert.notEqual((await resolve()).macrosHash, before.macrosHash);
});

test('a subset of answer IDs reads only the article needed by those answers', async () => {
	const read = [];
	const contexts = await resolveAnswerMacros([
		user('u1', 'first'), answer('a1'), user('u2', 'second'), answer('a2'),
	], {
		messageIds: new Set(['a2']),
		readArticle: async (slug) => {
			read.push(slug);
			return { macros: { energy: 'V' } };
		},
	});
	assert.deepEqual(read, ['second']);
	assert.deepEqual([...contexts.keys()], ['a2']);
	assert.equal(contexts.get('a2').macros['\\energy'], 'V');
});
