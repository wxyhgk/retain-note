import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { createRoot } from 'react-dom/client';
import * as jsx from 'react/jsx-runtime';
import { applyView, hotView, onViewFailure, prepareView } from '../../../src/retainnote/updates/views';

Reflect.set(globalThis, Symbol.for('retainnote.view.shared'), {
	react: React, 'react-dom': ReactDOM, 'react/jsx-runtime': jsx, '@blog/i18n/index.mjs': { t: (text: string) => text },
});

let clicked = '';
const SideTabs = hotView('side-tabs', 'SideTabs', () => <span>installed</span>, {
	Button: () => null,
	useShell: () => ({ tabs: [{ key: 'ai', label: 'AI', id: 'ai', controls: 'chat' }], tab: 'ai' }),
	useActions: () => ({ chooseTab: (id: string) => { clicked = id; } }),
});
const Setting = hotView('settings', 'EditingSettings', () => <button aria-label="key" />);
const Tree = hotView('page-tree', 'PageTree', () => <span>initial</span>);
const Answer = hotView('ai-answer', 'AnswerBody', () => <span>builtin</span>);
const root = createRoot(document.querySelector('main')!, { onCaughtError: () => {} });
const tree = document.querySelector<HTMLElement>('#article-list')!;
const treeRoot = createRoot(tree);
let failures = 0;
onViewFailure(() => { failures++; });
const show = (answers: boolean) => ReactDOM.flushSync(() => {
	root.render(<><textarea id="draft" /><SideTabs /><div id="settings-dialog"><Setting /></div>{answers && <section><Answer /><Answer /></section>}</>);
});
const good = { moduleStyle: 'section { color: blue; }', AnswerBody: () => <span>valid</span> };
const broken = { moduleStyle: 'section { color: red; }', AnswerBody() { throw new Error('render failed'); } };

export async function exercise(source: string) {
	show(true);
	const draft = document.querySelector('textarea')!;
	draft.value = 'untouched';
	draft.focus();
	draft.setSelectionRange(1, 5);
	prepareView('side-tabs');
	const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
	try {
		await applyView('side-tabs', await import(url));
	} finally {
		URL.revokeObjectURL(url);
	}
	document.getElementById('ai')!.click();
	await applyView('ai-answer', good);
	const rejected: string[] = [];
	for (const candidate of [{}, broken]) {
		try { await applyView('ai-answer', candidate); }
		catch (error) { rejected.push((error as Error).message); }
	}
	const afterFailure = document.querySelector('section')!.textContent;
	const color = getComputedStyle(document.querySelector('section')!).color;
	show(false);
	await applyView('ai-answer', broken);
	show(true);
	const afterLaterFailure = document.querySelector('section')!.textContent;
	await applyView('ai-answer', null);
	const reset = document.querySelector('section')!.textContent;
	const styles = document.querySelectorAll('[data-retainnote-update]').length;
	const focused = draft === document.activeElement;
	document.querySelector<HTMLElement>('button[aria-label=key]')!.focus();
	await applyView('settings', { EditingSettings: () => <button aria-label="key">new</button> });
	const restored = document.activeElement?.textContent;
	return { restored, clicked, rejected, color, afterFailure, afterLaterFailure, failures, reset, styles, focused, draft: draft.value, start: draft.selectionStart, end: draft.selectionEnd };
}

export async function rename() {
	const render = (editing: boolean) => ReactDOM.flushSync(() => {
		treeRoot.render(<><Tree />{editing && <input className="page-rename" />}</>);
	});
	render(true);
	tree.scrollTop = 51;
	let busy: unknown;
	try { await applyView('page-tree', { PageTree: () => <span>obsolete</span> }); }
	catch (error) { busy = (error as { code?: string }).code; }
	const held = tree.textContent;
	render(false);
	await applyView('page-tree', { PageTree: () => <span>latest</span> });
	return { held, busy };
}
