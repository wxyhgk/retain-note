import { createElement, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { retainnoteRoot } from '../common/page-errors';

import { useStore, type Store } from '../common/store';
import { createTreeState, type ArticleListHost, type TreeActions, type TreeState } from './tree/tree-state';
import { hotView } from '../updates/views';
import { PageTree as BuiltInPageTree } from './tree/PageTree';
import * as PageTreeHost from './tree/PageTree.host';

const PageTree = hotView('page-tree', 'PageTree', BuiltInPageTree, PageTreeHost);

export type { ArticleListHost };

/** These effects are tied to opening a page, never to the lifetime of its row renderer. */
function Tree({ store, actions, root }: { store: Store<TreeState>; actions: TreeActions; root: HTMLElement }) {
	const state = useStore(store);
	// The open page in sight in the list: the page opened from elsewhere (a link, ⌘K) is found there. Once the page
	// is drawn: asked while it is being changed, the whole of it was laid out first, once more.
	useEffect(() => {
		const frame = requestAnimationFrame(() => setTimeout(() => root.querySelector('.page-item.active')?.scrollIntoView({ block: 'nearest' })));
		return () => cancelAnimationFrame(frame);
	}, [state.selected]);
	useEffect(() => {
		if (state.focus) root.querySelector<HTMLElement>(`.page-item[data-slug="${CSS.escape(state.focus.slug)}"] .page-row`)?.focus();
	}, [state.focus]);
	return createElement(PageTree, { live: state, actions, root });
}

/**
 * The pages in the left column (tree/PageTree.tsx draws them in #article-list, in `root`); what the list does and
 * keeps in tree/tree-state.ts. What the RetainNote around it asks of it: what is returned.
 */
export function createArticleList(root: HTMLElement, host: ArticleListHost) {
	const list = root.querySelector<HTMLElement>('#article-list')!;
	const { store, actions, api } = createTreeState(host);
	flushSync(() => retainnoteRoot(list, 'page-tree').render(createElement(Tree, { store, actions, root: list })));
	return api;
}
