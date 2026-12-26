import { useEffect, useMemo, useState } from 'react';

import { useStore, type Store } from '../../common/store';
import { ItemsContext, PanelContext } from './Items';
import { TeamContext } from './item-base';
import { CitePeek } from './CitePeek';
import { Composer } from './Composer';
import { Transcript } from './Transcript';
import { PagePeek } from './PagePeek';
import { FilePeek } from './FilePeek';
import { FileView } from './FileView';
import { typeToInput } from './type-to-input';
import { moveAnswer, pointedAnswer } from './answer-fold-state';
import type { FoldLevel } from '@blog/answer-text/fold.ts';
import type { PanelActions, PanelState } from './panel-state';
import { useSlotsVersion } from '../../slots/Slot';
import { ColumnGrips } from './ColumnGrips';
import './workbench-chat.css';
import { hotView } from '../../updates/views';
import { AiToolbar as BuiltInAiToolbar } from './AiToolbar';
import * as AiToolbarHost from './AiToolbar.host';

const AiToolbar = hotView('ai-toolbar', 'AiToolbar', BuiltInAiToolbar, AiToolbarHost);

/**
 * Whole in the middle (AI 问答): the places in the window's bar for the panel's title and actions (shell/TopBar.tsx),
 * so that there is one bar, not the window's and the panel's under it, both half empty. None (its own window): null.
 */
function windowBar(pane: HTMLElement): { title: HTMLElement; actions: HTMLElement } | null {
	const title = pane.ownerDocument.getElementById('chat-bar-title');
	const actions = pane.ownerDocument.getElementById('chat-bar-actions');
	return title && actions ? { title, actions } : null;
}

/**
 * The AI panel (the right column's AI tab, or whole in the middle: AI 问答): a coding agent (Claude Code, Codex, pi)
 * that does what it is asked by itself, reading, running commands and changing files in the article's folder, shown as
 * it goes; its work (thinking, tools, the plan) one row a stretch, its detail in a dialog. Under the input: which AI,
 * and its options (who decides, model, effort).
 */
export function AiPanel({ store, actions, pane }: { store: Store<PanelState>; actions: PanelActions; pane: HTMLElement }) {
	const state = useStore(store);
	// What plugins and 改装 changed (words, slots): everything that reads the panel's context drawn again with them.
	const slots = useSlotsVersion();
	const context = useMemo(() => ({ conversation: state.conversation, items: state.items, actions }), [state.conversation, state.items, slots]);
	const panel = useMemo(() => ({ conversation: state.conversation, actions, delegations: state.delegations }), [state.conversation, state.delegations, slots]);
	// What the 子 AI are doing, apart (it changes as they work: only their card drawn again).
	const team = useMemo(() => ({ steps: state.delegationSteps, retrying: state.retrying, agents: state.agents, agentModels: state.agentModels }), [state.delegationSteps, state.retrying, state.agents, state.agentModels]);
	// The panel's keys, from wherever in it (the input's own first): ⌘/ the model picker, ⌥⌘↑↓ the starred models in
	// turn, Esc stops it while it works, ⌥1–⌥5 how folded the answer pointed at is read. Menus and dialogs are put outside it (portals): their keys are theirs.
	useEffect(() => {
		const keyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.isComposing) return;
			const command = event.metaKey || event.ctrlKey;
			if (command && !event.altKey && !event.shiftKey && event.key === '/') actions.pick();
			else if (command && event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) actions.cycleFavorite(event.key === 'ArrowDown' ? 1 : -1);
			else if (event.key === 'Escape' && !command && store.get().conversation?.state === 'running') actions.sendOrStop();
			// ⌥1–⌥5: the level the answer pointed at (or last, else the latest) is read at (回答折叠; by the key's place,
			// whatever ⌥ makes of it: ¡ ™ £…).
			else if (event.altKey && !command && !event.shiftKey && /^Digit[1-5]$/u.test(event.code)) {
				const answers = [...pane.querySelectorAll<HTMLElement>('.ai-answer[data-item]')].filter((each) => each.querySelector('.ai-fold-pick'));
				const pointed = pointedAnswer();
				const id = pointed && answers.some((each) => each.dataset.item === pointed) ? pointed : answers.at(-1)?.dataset.item;
				if (id) moveAnswer(id, Number(event.code.slice(5)) as FoldLevel);
			}
			else return;
			event.preventDefault();
		};
		pane.addEventListener('keydown', keyDown);
		return () => pane.removeEventListener('keydown', keyDown);
	}, [pane]);
	// Typed or pasted with nothing to take it, the panel looked at last: into the input (type-to-input.ts).
	useEffect(() => typeToInput(pane, (text, pasted) => actions.typeAtEnd(text, pasted)), [pane]);
	const bar = state.full ? windowBar(pane) : null;
	// Where the 要点's chip goes by the title (Transcript.tsx puts it there, scrolled past the 要点).
	const [digestHost, setDigestHost] = useState<HTMLElement | null>(null);
	// Keep the Milkdown input mounted across the first send and pane switches.
	const [startTray, setStartTray] = useState<HTMLDivElement | null>(null);
	const starting = state.full && !state.opening && !state.items.length;
	return (
		<ItemsContext value={context}>
			<PanelContext value={panel}>
			<TeamContext value={team}>
				<PagePeek root={pane} pages={actions.articles} open={actions.openArticle} />
				<CitePeek open={actions.openLines} />
				{/* A file the conversation names, the pointer resting on it: a card of it (FilePeek.tsx). */}
				<FilePeek pane={pane} store={store} />
				<AiToolbar state={state} actions={actions} digest={setDigestHost} bar={bar} />
				<Transcript state={state} actions={actions} digestHost={digestHost} startTray={starting ? startTray : null} />
				<Composer state={state} actions={actions} />
				{starting && <div className="ai-start-tray" ref={setStartTray} />}
				{/* AI 问答: the column's edges, dragged wider or narrower (ColumnGrips.tsx). */}
				{state.full && <ColumnGrips pane={pane} />}
				{/* A file the conversation names, clicked: over it, or beside it where there is room (FileView.tsx). */}
				<FileView pane={pane} store={store} />
			</TeamContext>
			</PanelContext>
		</ItemsContext>
	);
}
