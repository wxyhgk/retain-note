import type { KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { Folder, Library, Sparkles, SquareTerminal, X, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { ChromeButton } from './ChromeButton';
import { useActions, useShell, type SideTab } from './shell-state';

/** The Studio's own tabs' icons; a plugin's tab has its own (or shows its name). */
const ICONS: Record<string, LucideIcon> = { ai: Sparkles, files: Folder, terminal: SquareTerminal, drive: Library };

/** A tab's icon: the Studio's, or the plugin's SVG or character; none, its name. */
function TabMark({ tab }: { tab: SideTab }) {
	const Icon = ICONS[tab.key];
	if (Icon) return <Icon aria-hidden className="size-4" />;
	if (tab.icon?.trimStart().startsWith('<svg')) return <span aria-hidden className="grid size-4 place-items-center [&_svg]:size-4" dangerouslySetInnerHTML={{ __html: tab.icon }} />;
	if (tab.icon) return <span aria-hidden>{tab.icon}</span>;
	return <>{tab.label}</>;
}

/**
 * The right column's tabs, on the chrome level with the bar above the page's card (ArcMD's question panel's header), each
 * its icon, its name on hover; the one shown on glass (side-panel.ts says which there are and which is shown; it shows
 * their panes, each a card below), and ×.
 */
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
					title={entry.label}
					aria-label={entry.label}
					className="grid h-[30px] min-w-[30px] place-items-center rounded-[8px] px-[7px] text-xs whitespace-nowrap text-foreground/70 outline-none transition-colors hover:bg-[var(--studio-chrome-hover)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-selected:bg-[var(--studio-glass)] aria-selected:font-medium aria-selected:text-foreground aria-selected:shadow-[var(--studio-glass-edge)]"
					onClick={() => act.chooseTab(entry.key)}
					onKeyDown={(event) => step(event, at)}
				>
					<TabMark tab={entry} />
				</button>
			))}
			<ChromeButton id="close-side-panel" className="ml-auto" aria-label={t('收起右侧面板')} title={t('收起右侧面板（⇧⌘J）')} onClick={act.closePanel}>
				<X aria-hidden />
			</ChromeButton>
		</>
	);
}
