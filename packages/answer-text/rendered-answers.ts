import { hashText } from './hash.ts';
import { RULES_VERSION } from './rules.ts';

type AnswerItem = { kind: string; id: string; steer?: boolean; turn?: { endedAt?: number } };

const SETTLED = new Set(['idle', 'saved', 'closed', 'failed']);

/** r4: pipes in a table's formulas survive GFM column splitting. */
export const answerHtmlVersion = (text: string): string => `r4.${RULES_VERSION}.${hashText(text)}`;

/** Answer IDs in transcript order. Only legacy turns without a record use session state as a fallback. */
export function finishedAnswers(items: readonly AnswerItem[], state: string | undefined): string[] {
	const done: string[] = [];
	let answers: string[] = [];
	let turn: AnswerItem | undefined;
	const finish = (legacyEnded: boolean) => {
		if (turn && (turn.turn ? Number.isFinite(turn.turn.endedAt) : legacyEnded)) {
			for (const id of answers) done.push(id);
		}
		answers = [];
	};
	for (const item of items) {
		if (item.kind === 'user' && !item.steer) {
			finish(true);
			turn = item;
		} else if (item.kind === 'message') answers.push(item.id);
	}
	finish(state !== undefined && SETTLED.has(state));
	return done;
}
