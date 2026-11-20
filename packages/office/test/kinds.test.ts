import assert from 'node:assert/strict';
import test from 'node:test';

import { officeKind, tableSource } from '../kinds.mjs';

test('office files by extension, what reads as a table', () => {
	assert.equal(officeKind('assets/组会.PPTX'), 'slides');
	assert.equal(officeKind('a/b.docx'), 'document');
	assert.equal(officeKind('data.xls'), 'sheet');
	assert.equal(officeKind('old.doc'), 'old');
	assert.equal(officeKind('notes.pdf'), null);
	assert.deepEqual(tableSource('a.tsv'), { sheet: false, delimiter: '\t' });
	assert.deepEqual(tableSource('a.ods'), { sheet: true, delimiter: ',' });
});
