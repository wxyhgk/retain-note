import { useEffect, useMemo, type MouseEvent } from 'react';

import { Ellipsis, History, Maximize2, NotebookPen, PanelRight, PictureInPicture2, Settings2, SquarePen, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { useStore, type Store } from '../../common/store';
import { ItemsContext, PanelContext } from './Items';
import { CitePeek } from './CitePeek';
import { Composer } from './Composer';
import { Transcript } from './Transcript';
import { PagePeek } from './PagePeek';
import { typeToInput } from './type-to-input';
import { setFoldLevel } from './answer-fold-state';
import { FoldMenu } from './AnswerFold';
import type { FoldLevel } from '../answer-fold';
import { type PanelActions, type PanelState } from './panel-state';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../ui/dropdown-menu';

function Toolbar({ state, actions }: { state: PanelState; actions: PanelActions }) {
	// One of before being opened, not yet read: not 新对话 meanwhile (its title comes with it).
	const title = state.conversation?.title || (state.opening ? '' : t('新对话'));
	const button = (label: string, Icon: LucideIcon, onClick: (event: MouseEvent<HTMLButtonElement>) => void, hint = label) => (
		<button type="button" title={hint} aria-label={label} onClick={onClick}>
			<Icon aria-hidden />
		</button>
	);
	return (
		<header className="pane-toolbar ai-toolbar">
			<span className="ai-title" title={title}>
				{title}
			</span>
			<span className="ai-where">{state.conversation?.service ?? ''}</span>
			{/* As Notion AI's: where it is shown, its conversations, a new one; the rest under ···. */}
			<div className="pane-actions">
				{button(t('显示方式'), state.full ? Maximize2 : state.floating ? PictureInPicture2 : PanelRight, (event) => actions.layout(event.currentTarget), t('显示方式：侧栏、悬浮、全屏'))}
				{button(t('对话记录'), History, (event) => actions.history(event.currentTarget))}
				{button(t('新对话'), SquarePen, actions.newConversation)}
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<button type="button" title={t('更多')} aria-label={t('更多')}>
							<Ellipsis aria-hidden />
						</button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end" className="ai-toolbar-menu min-w-44">
						{state.items.some((item) => item.kind === 'user') && (
							<DropdownMenuItem onSelect={actions.organize} title={t('AI 把这段对话写成一篇笔记')}>
								<NotebookPen aria-hidden />
								{t('整理成笔记')}
							</DropdownMenuItem>
						)}
						{/* How folded its answers are read (回答折叠, AnswerFold.tsx; ⌥1–⌥5 too). */}
						<FoldMenu />
						<DropdownMenuItem onSelect={() => actions.openModels()} title={t('设置 › AI')}>
							<Settings2 aria-hidden />
							{t('设置 › AI')}
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
		</header>
	);
}

/**
 * The AI panel (the right column's AI tab, or whole in the middle: AI 问答): a coding agent (Claude Code, Codex, pi)
 * that does what it is asked by itself, reading, running commands and changing files in the article's folder, shown as
 * it goes; its work (thinking, tools, the plan) one row a stretch, its detail in a dialog. Under the input: which AI,
 * and its options (who decides, model, effort).
 */
export function AiPanel({ store, actions, pane }: { store: Store<PanelState>; actions: PanelActions; pane: HTMLElement }) {
	const state = useStore(store);
	const context = useMemo(() => ({ conversation: state.conversation, items: state.items, actions }), [state.conversation, state.items]);
	const panel = useMemo(() => ({ conversation: state.conversation, actions }), [state.conversation]);
	// The panel's keys, from wherever in it (the input's own first): ⌘/ the model picker, ⌥⌘↑↓ the starred models in
	// turn, Esc stops it while it works, ⌥1–⌥5 how folded its answers are read. Menus and dialogs are put outside it (portals): their keys are theirs.
	useEffect(() => {
		const keyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.isComposing) return;
			const command = event.metaKey || event.ctrlKey;
			if (command && !event.altKey && !event.shiftKey && event.key === '/') actions.pick();
			else if (command && event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) actions.cycleFavorite(event.key === 'ArrowDown' ? 1 : -1);
			else if (event.key === 'Escape' && !command && store.get().conversation?.state === 'running') actions.sendOrStop();
			// ⌥1–⌥5: the level answers are read at (回答折叠; by the key's place, whatever ⌥ makes of it: ¡ ™ £…).
			else if (event.altKey && !command && !event.shiftKey && /^Digit[1-5]$/u.test(event.code)) setFoldLevel(Number(event.code.slice(5)) as FoldLevel);
			else return;
			event.preventDefault();
		};
		pane.addEventListener('keydown', keyDown);
		return () => pane.removeEventListener('keydown', keyDown);
	}, [pane]);
	// Typed or pasted with nothing to take it, the panel looked at last: into the input (type-to-input.ts).
	useEffect(() => typeToInput(pane, (text, pasted) => actions.typeAtEnd(text, pasted)), [pane]);
	return (
		<ItemsContext value={context}>
			<PanelContext value={panel}>
				<PagePeek root={pane} pages={actions.articles} open={actions.openArticle} />
				<CitePeek open={actions.openLines} />
				<Toolbar state={state} actions={actions} />
				<Transcript state={state} actions={actions} />
				<Composer state={state} actions={actions} />
			</PanelContext>
		</ItemsContext>
	);
}
