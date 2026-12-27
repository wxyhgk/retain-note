import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { retainnoteRoot } from '../common/page-errors';
import { ArrowUpRight, FileCode2, FileSpreadsheet, FileText, Folder, Maximize2, Minimize2, NotebookPen, PanelRightClose, PanelRightOpen, SquareTerminal, X } from '@blog/icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { showContextMenu, type MenuItem } from '../common/context-menu';
import { toolKey, type Tools, type ToolTab } from './workbench-tools-state';
import './workbench-tools.css';

type Actions = {
	title(slug: string): string;
	pick(): void;
	terminal(): void;
	select(index: number): void;
	close(index: number): void;
	fold(): void;
	maximize(): void;
	expand(): void;
};

function describe(tab: ToolTab, actions: Actions) {
	if (tab.kind === 'terminal') return { Icon: SquareTerminal, label: t('终端'), title: t('终端（与页面共用）') };
	if (tab.kind === 'note') {
		const title = actions.title(tab.slug);
		return { Icon: FileText, label: title, title };
	}
	const path = tab.stack.at(-1)!.path;
	const Icon = /[\\/]$/u.test(path) ? Folder : /\.(?:xlsx?|xlsm|ods|csv|tsv)$/iu.test(path) ? FileSpreadsheet : FileCode2;
	return { Icon, label: path.split(/[\\/]/u).filter(Boolean).at(-1) ?? path, title: path };
}

function WorkbenchTools({ state, actions, host, narrow }: { state: Tools; actions: Actions; host: HTMLElement; narrow: boolean }) {
	const tabs = useRef<HTMLDivElement>(null);
	const active = state.tabs[state.selected];
	useLayoutEffect(() => {
		tabs.current?.querySelector('[aria-selected=true]')?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}, [state.selected, state.folded, state.tabs, narrow]);

	const navigate = (event: KeyboardEvent) => {
		const count = state.tabs.length;
		let index = state.selected;
		switch (event.key) {
			case 'ArrowLeft': index = (index + count - 1) % count; break;
			case 'ArrowRight': index = (index + 1) % count; break;
			case 'Home': index = 0; break;
			case 'End': index = count - 1; break;
			case 'Delete': actions.close(index); break;
			default: return;
		}
		event.preventDefault();
		event.stopPropagation();
		if (event.key !== 'Delete') actions.select(index);
		requestAnimationFrame(() => tabs.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus());
	};
	const pick = t('打开笔记');
	const terminal = t('打开终端');
	const fold = state.folded ? t('展开辅助面板') : t('收起辅助面板');
	const maximize = state.maximized ? t('还原辅助面板') : t('最大化辅助面板');
	const menu = (anchor: HTMLElement) => {
		const items: MenuItem[] = [{ label: pick, icon: NotebookPen, action: actions.pick }, { label: terminal, icon: SquareTerminal, action: actions.terminal }];
		if (active) items.push('separator', { label: fold, icon: state.folded ? PanelRightOpen : PanelRightClose, action: actions.fold });
		showContextMenu(items, anchor);
	};

	return <>
		{createPortal(<>
			<button className="tools-direct" type="button" data-tip={pick} aria-label={pick} onClick={actions.pick}><NotebookPen aria-hidden /></button>
			<button className="tools-direct" type="button" data-tip={terminal} aria-label={terminal} onClick={actions.terminal}><SquareTerminal aria-hidden /></button>
			{active && state.folded && <button className="tools-direct" type="button" data-tip={fold} aria-label={fold} onClick={actions.fold}><PanelRightOpen aria-hidden /></button>}
			<button className="tools-compact" type="button" data-tip={t('笔记和终端')} aria-label={t('笔记和终端')} aria-haspopup="menu" onClick={event => menu(event.currentTarget)}><NotebookPen aria-hidden /></button>
		</>, host)}
		{active && !state.folded && <>
			<div className="tools-tabs" ref={tabs} role="tablist" aria-label={t('辅助面板')} onKeyDown={navigate}>
				{state.tabs.map((tab, index) => {
					const { Icon, label, title } = describe(tab, actions);
					const selected = index === state.selected;
					return <div className="tools-tab" key={toolKey(tab)} data-kind={tab.kind}>
						<button type="button" role="tab" aria-selected={selected} tabIndex={selected ? 0 : -1} title={title} onClick={() => actions.select(index)}>
							<Icon aria-hidden /><span>{label}</span>
						</button>
						<button type="button" className="note-beside-close" tabIndex={selected ? 0 : -1} data-tip={t('关闭「{title}」', { title: label })} aria-label={selected ? t('关闭') : t('关闭「{title}」', { title: label })} onClick={() => actions.close(index)}><X aria-hidden /></button>
					</div>;
				})}
			</div>
			{active.kind === 'note' && <button type="button" className="note-beside-expand" data-tip={t('整页打开')} aria-label={t('整页打开')} onClick={actions.expand}><ArrowUpRight aria-hidden /></button>}
			{!narrow && <button type="button" data-tip={maximize} aria-label={maximize} onClick={actions.maximize}>{state.maximized ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}</button>}
			<button type="button" data-tip={fold} aria-label={fold} onClick={actions.fold}><PanelRightClose aria-hidden /></button>
		</>}
	</>;
}

export function mountToolBar(bar: HTMLElement, host: HTMLElement, actions: Actions) {
	const root = retainnoteRoot(bar, 'workbench-tools');
	return (state: Tools, narrow: boolean) => root.render(<WorkbenchTools state={state} actions={actions} host={host} narrow={narrow} />);
}
