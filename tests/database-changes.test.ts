import assert from 'node:assert/strict';
import test from 'node:test';

import { databasesTouched } from '../src/retainnote/editor/database/database-changes.ts';

// Changes on disk (an AI's set_row_props, edit_database), as the databases shown are told to read them again.

const pages = [
	{ slug: 'project', title: '项目' },
	{ slug: 'table', title: '计算记录', type: 'database' as const, parent: 'project' },
	{ slug: 'row', title: 'H2O', parent: 'table' },
	{ slug: 'other', title: '别的', parent: 'project' },
];

test('a database’s own page or a row of it: that database; another page: none; a page not known yet: every database', () => {
	assert.deepEqual(databasesTouched(pages, [{ slug: 'row', paths: ['index.md'] }]), ['table']);
	assert.deepEqual(databasesTouched(pages, [{ slug: 'table', paths: ['index.md'] }, { slug: 'row', paths: ['index.md'] }]), ['table']);
	assert.deepEqual(databasesTouched(pages, [{ slug: 'other', paths: ['index.md'] }, { slug: 'project', paths: [''] }]), []);
	assert.deepEqual(databasesTouched(pages, [{ slug: 'row', paths: ['index.md'] }, { slug: 'note-new', paths: [''] }]), [null]);
});
