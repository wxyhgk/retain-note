import type { KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { Folder, Globe, Library, Sparkles, SquareTerminal, X, type LucideIcon } from '../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { Button, useActions, useShell, type SideTab } from './SideTabs.host';

/** The RetainNote's own tabs' icons; a plugin's tab has its own (or shows its name). */
const ICONS: Record<string, LucideIcon> = { ai: Sparkles, files: Folder, terminal: SquareTerminal, drive: Library, 'web-browser': Globe };

/** A tab's icon: the RetainNote's, or the plugin's SVG or character; none, its name. */
function TabMark({ tab }: { tab: SideTab }) {
	const Icon = ICONS[tab.key];
	if (Icon) return <Icon aria-hidden className="size-4 flex-none" />;
	if (tab.icon?.trimStart().startsWith('<svg')) return <span aria-hidden className="grid size-4 flex-none place-items-center [&_svg]:size-4" dangerouslySetInnerHTML={{ __html: tab.icon }} />;
	if (tab.icon) return <span aria-hidden>{tab.icon}</span>;
	return <span className="truncate">{tab.label}</span>;
}

/** The right column's tabs, quiet as Notion's: the one shown has its name beside its icon, the others their icons alone (side-panel.ts says which there are and which is shown; it shows their panes), and ×. */
export function SideTabs() {
	const { tabs, tab: shown } = useShell();
	const act = useActions();

	/** ← and → go through the tabs, round. */
	function step(event: KeyboardEvent, at: number): void {
		if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
		event.preventDefault();
		const next = tabs[(at + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
		if (!next) return;
		flushSync(() => act.chooseTab(next.key));
		document.getElementById(next.id)?.focus();
	}

	return (
		<>
			{tabs.map((entry, at) => (
				<button
					key={entry.key}
					id={entry.id}
					role="tab"
					type="button"
					aria-controls={entry.controls}
					aria-selected={entry.key === shown}
					tabIndex={entry.key === shown ? 0 : -1}
					data-panel={entry.id.startsWith('side-tab-plugin-') ? entry.key : undefined}
					data-tip={entry.key === shown ? undefined : entry.label}
					aria-label={entry.label}
					className="flex h-7 min-w-8 flex-none items-center justify-center gap-1.5 rounded-sm px-2 text-(length:--retainnote-fs-ui) whitespace-nowrap text-muted-foreground outline-none transition-colors hover:bg-(--retainnote-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-selected:min-w-0 aria-selected:shrink aria-selected:bg-accent aria-selected:font-medium aria-selected:text-foreground"
					onClick={() => act.chooseTab(entry.key)}
					onKeyDown={(event) => step(event, at)}
				>
					<TabMark tab={entry} />
					{entry.key === shown && (entry.icon || ICONS[entry.key]) && <span className="truncate">{entry.label}</span>}
				</button>
			))}
			<Button id="close-side-panel" type="button" variant="ghost" size="icon-sm" className="ml-auto size-7 flex-none self-center text-muted-foreground hover:text-foreground" data-tip={t('收起右侧面板')} aria-label={t('收起右侧面板')} onClick={act.closePanel}>
				<X aria-hidden className="size-4" />
			</Button>
		</>
	);
}
