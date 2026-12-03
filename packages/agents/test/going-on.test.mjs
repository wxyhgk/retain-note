import assert from 'node:assert/strict';
import test from 'node:test';

import { workedBefore } from '../going-on.mjs';

test('how long a turn had worked when it is gone on with: to its end, or (cut off) to its last step; what it worked before added', () => {
	// Ended (stopped, failed): to its end.
	assert.equal(workedBefore({ startedAt: 1000, endedAt: 4000 }, []), 3000);
	// Cut off by RetainNote going away (never ended): to the last time a step of it began or ended.
	const steps = [
		{ kind: 'thought', id: 'a', text: '', startedAt: 2000, endedAt: 2500 },
		{ kind: 'tool', id: 'b', startedAt: 3000 },
		{ kind: 'user', id: 'c', text: '插话', steer: true },
		{ kind: 'notice', id: 'd' },
	];
	assert.equal(workedBefore({ startedAt: 1000 }, steps), 2000);
	// Gone on with before: that added.
	assert.equal(workedBefore({ startedAt: 1000, worked: 5000 }, steps), 7000);
	// Nothing known of it: none.
	assert.equal(workedBefore({ startedAt: 1000 }, [{ kind: 'notice', id: 'x' }]), 0);
	assert.equal(workedBefore(undefined, steps), 0);
	assert.equal(workedBefore({ startedAt: 1000, worked: 5000 }, []), 5000);
});
