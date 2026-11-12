import remarkCjkFriendly from 'remark-cjk-friendly';

/**
 * `**粗体**` and `*斜体*` next to Chinese punctuation, as a writer means them: `**公制（mm）**微观` is bold, which
 * CommonMark's rule for where emphasis may end leaves as stars; and written back so, not as `**公制（mm）**&#x5FAE;观`
 * (remark-cjk-friendly, both ways).
 *
 * Its writing takes every paragraph and heading to have `children`; the editor's (Milkdown) gives an empty one none,
 * which it then could not write. Here one without is written as one with none.
 */
export default function remarkCjkEmphasis() {
	remarkCjkFriendly.call(this);
	const extensions = this.data().toMarkdownExtensions ?? [];
	const added = extensions[extensions.length - 1];
	const root = added?.handlers?.root;
	if (!root) return;
	added.handlers.root = (node, parent, state, info) => {
		if (!guarded.has(state)) {
			guarded.add(state);
			let phrasing = state.containerPhrasing;
			Object.defineProperty(state, 'containerPhrasing', {
				configurable: true,
				get: () => phrasing,
				set: (given) => {
					phrasing = (container, at) => given(container.children ? container : { ...container, children: [] }, at);
				},
			});
		}
		return root(node, parent, state, info);
	};
}

const guarded = new WeakSet();
