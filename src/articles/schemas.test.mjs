import assert from 'node:assert/strict';
import test from 'node:test';

import { articleProblems, articleProperties, createArticleSource, localDay } from './schemas.mjs';

test('a new page is dated by the day where the RetainNote runs, not UTC’s, and holds no text of its own', () => {
	// 7 in the morning in China is still yesterday in UTC.
	const morning = new Date(2026, 10, 2, 7, 30);
	assert.equal(localDay(morning), '2026-11-02');
	const source = createArticleSource({ title: '日志', date: morning });
	assert.match(source, /\npubDate: '2026-11-02'\n/u);
	assert.match(source, /\n---\n\n$/u);
	assert.match(createArticleSource({ title: '子页', body: '一节正文' }), /\n---\n\n一节正文\n$/u);
});

test('where the cover shows from (heroImagePosition): read as coverY; none written, none given; out of 0–100, said', () => {
	const page = (more) => `---\ntitle: T\ndescription: ''\npubDate: 2026-12-05\nheroImage: ./img/a.png\n${more}---\n`;
	assert.equal(articleProperties(page('heroImagePosition: 0\n')).coverY, 0);
	assert.equal(articleProperties(page('heroImagePosition: 37.5\n')).coverY, 37.5);
	assert.equal('coverY' in articleProperties(page('')), false, 'a page from before: the middle');
	assert.deepEqual(articleProblems(page('heroImagePosition: 30\n')), []);
	assert.equal(articleProblems(page('heroImagePosition: 150\n')).length, 1);
});
