import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { retainnoteRoot } from '../common/page-errors';
import { ArrowUpRight, FileCode2, FileSpreadsheet, FileText, Folder, Maximize2, Minimize2, Plus, SquareTerminal, X } from '@blog/icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { ToolsStart, type ToolsStartProps } from './ToolsStart';
import { toolKey, type Tools, type ToolTab } from './workbench-tools-state';
import './workbench-tools.css';

type Actions = {
	title(slug: string): string;
	pick(): void;
	terminal(): void;
	select(index: number): void;
	close(index: number): void;
	start(): void;
	sidePanel(): void;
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

function WorkbenchTools({ state, actions, host, store, narrow }: { state: Tools; actions: Actions; host: HTMLElement; store: ToolsStartProps['store']; narrow: boolean }) {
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
	const maximize = state.maximized ? t('还原辅助面板') : t('最大化辅助面板');
	const more = t('打开别的工具');

	return <>
		{state.start && !state.folded && createPortal(<ToolsStart store={store} pickNote={actions.pick} terminal={actions.terminal} sidePanel={actions.sidePanel} />, host)}
		{(active || state.start) && !state.folded && <>
			{!active && <strong className="tools-title">{t('工具')}</strong>}
			{active && <div className="tools-tabs" ref={tabs} role="tablist" aria-label={t('辅助面板')} onKeyDown={navigate}>
				{state.tabs.map((tab, index) => {
					const { Icon, label, title } = describe(tab, actions);
					const selected = !state.start && index === state.selected;
					return <div className="tools-tab" key={toolKey(tab)} data-kind={tab.kind}>
						<button type="button" role="tab" aria-selected={selected} tabIndex={index === state.selected ? 0 : -1} title={title} onClick={() => actions.select(index)}>
							<Icon aria-hidden /><span>{label}</span>
						</button>
						<button type="button" className="note-beside-close" tabIndex={index === state.selected ? 0 : -1} data-tip={t('关闭「{title}」', { title: label })} aria-label={selected ? t('关闭') : t('关闭「{title}」', { title: label })} onClick={() => actions.close(index)}><X aria-hidden /></button>
					</div>;
				})}
			</div>}
			{active && <button type="button" className="tools-more" data-tip={more} aria-label={more} aria-pressed={state.start} onClick={actions.start}><Plus aria-hidden /></button>}
			{active?.kind === 'note' && !state.start && <button type="button" className="note-beside-expand" data-tip={t('整页打开')} aria-label={t('整页打开')} onClick={actions.expand}><ArrowUpRight aria-hidden /></button>}
			{!narrow && <button type="button" data-tip={maximize} aria-label={maximize} onClick={actions.maximize}>{state.maximized ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}</button>}
		</>}
	</>;
}

export function mountToolBar(bar: HTMLElement, host: HTMLElement, store: ToolsStartProps['store'], actions: Actions) {
	const root = retainnoteRoot(bar, 'workbench-tools');
	return (state: Tools, narrow: boolean) => root.render(<WorkbenchTools state={state} actions={actions} host={host} store={store} narrow={narrow} />);
}
