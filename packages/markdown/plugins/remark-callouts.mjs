import { visit } from 'unist-util-visit';

import { CALLOUT_KINDS, calloutType, takeCallout } from '../callouts/callouts.mjs';

/** Plain words of inline nodes (a title's, for its label). */
const wordsOf = (nodes) => nodes.map((node) => node.value ?? wordsOf(node.children ?? [])).join('');

/**
 * `> [!TIP]` blockquotes become callouts (`../callouts/`): a box of their kind, its icon first, then what the quote
 * holds. A title (`> [!TIP] 标题`) is the first line of it; one that folds (`> [!TIP]-`, `+`) is a `<details>`, shut
 * or open as the mark says, its title (or its kind's name) what opens it: no script needed. One with an icon or a
 * colour of its own has that icon (or none) and `data-color`.
 */
export default function remarkCallouts() {
	return (tree) => {
		visit(tree, 'blockquote', (node) => {
			const callout = takeCallout(node);
			if (!callout) return;
			const kind = calloutType(callout.kind) ?? 'note';
			const { label } = CALLOUT_KINDS[kind];
			const icon = callout.icon === 'none' ? '' : callout.icon ?? CALLOUT_KINDS[kind].icon;
			const titled = callout.titleNodes.length > 0;
			node.data = { hName: 'aside', hProperties: { className: ['callout', `callout-${kind}`], role: 'note', ariaLabel: titled ? wordsOf(callout.titleNodes) : label, ...(callout.color ? { dataColor: callout.color } : {}) } };
			const head = !icon ? [] : [{ type: 'calloutIcon', data: { hName: 'span', hProperties: { className: ['callout-icon'], ariaHidden: 'true' }, hChildren: [{ type: 'text', value: icon }] } }];
			if (callout.fold) {
				const summary = { type: 'calloutTitle', data: { hName: 'summary', hProperties: { className: ['callout-title'] } }, children: titled ? callout.titleNodes : [{ type: 'text', value: label }] };
				node.children = [...head, { type: 'calloutBody', data: { hName: 'details', hProperties: { className: ['callout-body', 'callout-fold'], open: callout.fold === '+' } }, children: [summary, ...node.children] }];
				return;
			}
			const title = titled ? [{ type: 'calloutTitle', data: { hName: 'div', hProperties: { className: ['callout-title'] } }, children: callout.titleNodes }] : [];
			node.children = [...head, { type: 'calloutBody', data: { hName: 'div', hProperties: { className: ['callout-body'] } }, children: [...title, ...node.children] }];
		});
	};
}
