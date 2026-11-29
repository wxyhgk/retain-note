import assert from 'node:assert/strict';
import test from 'node:test';

import { keptToStructura, splitSelectors } from '../structura-style.ts';

test('a selector list split at its own commas, not those in :is(), an attribute or escaped', () => {
	assert.deepEqual(splitSelectors('.a, .b:hover'), ['.a', '.b:hover']);
	assert.deepEqual(splitSelectors('.a:is(.x,.y), .b'), ['.a:is(.x,.y)', '.b']);
	assert.deepEqual(splitSelectors('.grid-cols-\\[1fr\\,auto\\]'), ['.grid-cols-\\[1fr\\,auto\\]']);
	assert.deepEqual(splitSelectors('[data-a="x,y"] .c,.d'), ['[data-a="x,y"] .c', '.d']);
});

test("Structura's Tailwind utilities match only on its roots and within them; its own rules are left as they are", () => {
	const roots = ':where(.chem-app,.chem-overlay)';
	assert.equal(keptToStructura('.bg-background:not(#\\#)'), `${roots}.bg-background:not(#\\#),${roots} .bg-background:not(#\\#)`);
	assert.equal(keptToStructura('.focus\\:bg-accent:focus, .x'), `${roots}.focus\\:bg-accent:focus,${roots} .focus\\:bg-accent:focus,${roots}.x,${roots} .x`);
	// The utilities written as :where(…) (space-y-*) too.
	assert.equal(keptToStructura(':where(.space-y-1>:not(:last-child))'), `${roots}:where(.space-y-1>:not(:last-child)),${roots} :where(.space-y-1>:not(:last-child))`);
	assert.equal(keptToStructura(':where(.chem-app,.chem-overlay) button'), null);
	assert.equal(keptToStructura('.chem-sheet-button:hover'), null);
	assert.equal(keptToStructura('chem-molecule[editable]'), null);
});
