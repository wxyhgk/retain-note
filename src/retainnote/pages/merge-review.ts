import { t } from '@blog/i18n/index.mjs';
import type { Choice, Conflict } from '@blog/document/three-way-merge.ts';
import { markedSides, type Span } from '@blog/document/text-diff.ts';

/**
 * Over the body, when the article changed on disk where the author has unsaved edits of the same blocks: those
 * blocks, each as the author has it (你的) and as it is on disk (磁盘上的), what differs marked character by
 * character, to keep one or both. What only one side changed is merged already; the editor shows the author's
 * blocks meanwhile. Once every one is chosen, it goes.
 */
export function createMergeReview(root: HTMLElement) {
	const panel = document.createElement('section');
	panel.id = 'merge-review';
	panel.className = 'merge-review';
	panel.hidden = true;
	panel.setAttribute('aria-label', t('选择保留哪一版'));
	const head = document.createElement('header');
	head.className = 'merge-review-head';
	const count = document.createElement('strong');
	count.id = 'merge-count';
	const hint = document.createElement('span');
	hint.className = 'merge-review-hint';
	hint.textContent = t('其余的改动已经合并；这几处请选一个');
	const allMine = button(t('全部用你的'), 'merge-all-mine');
	const allTheirs = button(t('全部用磁盘上的'), 'merge-all-theirs');
	head.append(count, hint, allMine, allTheirs);
	const list = document.createElement('ol');
	list.className = 'merge-conflicts';
	panel.append(head, list);
	// Right after the review bar, before the body.
	root.querySelector('#review-bar')?.after(panel);

	let pending: { choices: (Choice | null)[]; finish: (choices: Choice[]) => void } | null = null;
	/** Whose the other side is: the disk's, or another device's or window's (「iPad 上」), as resolve() was told. */
	let theirs: string | null = null;
	const theirsName = () => (theirs ? t('{who}的', { who: theirs }) : t('磁盘上的'));
	/** `words` after `lead`, a space between when one is Chinese and the other a Latin letter or digit (用 iPad 上的). */
	const joined = (lead: string, words: string) => (/^[A-Za-z0-9]/u.test(words) ? `${lead} ${words}` : `${lead}${words}`);

	function button(label: string, className: string): HTMLButtonElement {
		const element = document.createElement('button');
		element.type = 'button';
		element.className = className;
		element.textContent = label;
		return element;
	}

	function marked(spans: Span[]): HTMLElement {
		const text = document.createElement('div');
		text.className = 'merge-text';
		for (const span of spans) text.append(span.changed ? Object.assign(document.createElement('mark'), { textContent: span.text }) : span.text);
		return text;
	}

	function side(label: string, className: string, spans: Span[], empty: string): HTMLElement {
		const element = document.createElement('div');
		element.className = `merge-side ${className}`;
		const name = document.createElement('div');
		name.className = 'merge-side-name';
		name.textContent = label;
		const text = spans.some((span) => span.text.trim()) ? marked(spans) : Object.assign(document.createElement('div'), { className: 'merge-text merge-empty', textContent: empty });
		element.append(name, text);
		return element;
	}

	function counted(): void {
		if (!pending) return;
		const left = pending.choices.filter((choice) => !choice).length;
		const all = pending.choices.length;
		count.textContent = left === all ? (theirs ? t('你的改动和{who}的改动碰在 {count} 处', { who: joined('', theirs), count: all }) : t('你的改动和磁盘上的改动碰在 {count} 处', { count: all })) : t('已选 {chosen} 处，还剩 {left} 处', { chosen: all - left, left });
	}

	function finish(fill: Choice | null): void {
		const open = pending;
		if (!open) return;
		if (fill) open.choices = open.choices.map((choice) => choice ?? fill);
		if (open.choices.some((choice) => !choice)) {
			counted();
			return;
		}
		pending = null;
		panel.hidden = true;
		list.replaceChildren();
		open.finish(open.choices as Choice[]);
	}

	allMine.addEventListener('click', () => finish('mine'));
	allTheirs.addEventListener('click', () => finish('theirs'));

	return {
		/** Shows the conflicts; resolves with a choice for each, in order, once all are made (or stop()). */
		resolve(conflicts: Conflict[], from: string | null = null): Promise<Choice[]> {
			// One shown already (an earlier change on disk): over, both kept, this one in its place.
			finish('both');
			theirs = from;
			allTheirs.textContent = joined(t('全部用'), theirsName());
			return new Promise((resolve) => {
				const open = { choices: conflicts.map((): Choice | null => null), finish: resolve };
				pending = open;
				list.replaceChildren(
					...conflicts.map((conflict, index) => {
						const sides = markedSides(conflict.mine, conflict.theirs);
						const item = document.createElement('li');
						item.className = 'merge-conflict';
						const both = document.createElement('div');
						both.className = 'merge-sides';
						both.append(side(t('你的'), 'merge-mine', sides.a, t('（你删掉了这里）')), side(theirsName(), 'merge-theirs', sides.b, from ? t('（{who}删掉了这里）', { who: from }) : t('（磁盘上删掉了这里）')));
						const actions = document.createElement('div');
						actions.className = 'merge-actions';
						const choices: Array<[Choice, string]> = [
							['mine', t('用你的')],
							['theirs', joined(t('用'), theirsName())],
							['both', t('两个都留')],
						];
						for (const [choice, label] of choices) {
							const choose = button(label, `merge-choose merge-choose-${choice}`);
							choose.setAttribute('aria-pressed', 'false');
							choose.addEventListener('click', () => {
								if (pending !== open) return;
								open.choices[index] = choice;
								item.dataset.choice = choice;
								for (const other of actions.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === choose));
								finish(null);
							});
							actions.append(choose);
						}
						item.append(both, actions);
						return item;
					}),
				);
				counted();
				panel.hidden = false;
			});
		},
		/** What is shown is over: what is not chosen keeps both. */
		stop(): void {
			finish('both');
		},
	};
}
