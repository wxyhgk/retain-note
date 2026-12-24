import { createStore, useStore } from '../../common/store';
import { CiteDialog, type CiteAsk } from './CiteDialog';
import { DeletePageDialog, PublishCheckDialog, RewindDialog, type DeletePageAsk, type PublishCheckAsk, type RewindAsk } from './AskDialogs';
import { AutomationsDialog, type AutomationsAsk } from './AutomationsDialog';
import { BookmarksDialog, type BookmarksAsk } from './BookmarksDialog';
import { ChatSearchDialog, type ChatSearchAsk } from './ChatSearchDialog';
import { HistoryDialog, type HistoryHost } from './HistoryDialog';
import { ImportChatsDialog, type ImportChatsAsk } from './ImportChatsDialog';
import { MemoryDialog, type MemoryAsk } from './MemorySettings';
import { NewAppDialog, type NewAppAsk } from './NewAppDialog';
import { NotionDialog, type NotionAsk } from './NotionDialog';
import { OrganizeDialog, type OrganizeAsk } from './OrganizeDialog';
import { QuickFindDialog, type QuickFindAsk } from './QuickFindDialog';
import { ReplaceDialog, type ReplaceAsk } from './ReplaceDialog';
import { TemplatePicker, type TemplatePickerAsk } from './TemplatePicker';
import { customizing } from '../sidebar-layout';
import { SidebarCustomDialog } from './SidebarCustomDialog';
import { TrashDialog, type TrashHost } from './TrashDialog';
import { ShortcutsDialog, type ShortcutsAsk } from './ShortcutsDialog';
import { VisitsDialog, type VisitsAsk } from './VisitsDialog';
import { hotView } from '../../updates/views';
import { SettingsDialog as BuiltInSettingsDialog, type SettingsAsk } from './SettingsDialog';
import * as SettingsDialogHost from './SettingsDialog.host';

const SettingsDialog = hotView('settings-dialog', 'SettingsDialog', BuiltInSettingsDialog, SettingsDialogHost);

/** The RetainNote's dialogs, each with what it is opened with. */
type Asks = {
	trash: { host: TrashHost };
	history: { slug: string; host: HistoryHost };
	settings: SettingsAsk;
	memory: MemoryAsk;
	publishCheck: PublishCheckAsk;
	deletePage: DeletePageAsk;
	finder: QuickFindAsk;
	cite: CiteAsk;
	newApp: NewAppAsk;
	replace: ReplaceAsk;
	notion: NotionAsk;
	rewind: RewindAsk;
	chatSearch: ChatSearchAsk;
	organize: OrganizeAsk;
	automations: AutomationsAsk;
	importChats: ImportChatsAsk;
	bookmarks: BookmarksAsk;
	templates: TemplatePickerAsk;
	visits: VisitsAsk;
	shortcuts: ShortcutsAsk;
};

/** The dialogs open: one at a time of each kind. */
const open = createStore<{ [K in keyof Asks]?: Asks[K] }>({});

/** Opens a dialog (shell/dialogs/ask.ts and the rest of the RetainNote do), with what it shows and whom it tells. */
export function openDialog<K extends keyof Asks>(kind: K, ask: Asks[K]): void {
	open.set({ [kind]: ask });
}

const closer = (kind: keyof Asks) => () => open.set({ [kind]: undefined });

/** Whether a dialog of that kind is open; closed (a key that opens it closes it again). */
export const dialogOpen = (kind: keyof Asks): boolean => open.get()[kind] !== undefined;
export const closeDialog = (kind: keyof Asks): void => closer(kind)();

/** The dialogs open, drawn over the page (in #ui-layer, mount.tsx). */
export function Dialogs() {
	const asks = useStore(open);
	const custom = useStore(customizing);
	return (
		<>
			{asks.trash && <TrashDialog {...asks.trash} onClose={closer('trash')} />}
			{asks.history && <HistoryDialog {...asks.history} onClose={closer('history')} />}
			{/* Asked again while open (for another part): a new one, there. */}
			{asks.settings && <SettingsDialog key={`${asks.settings.section}-${asks.settings.why ?? ''}`} {...asks.settings} onClose={closer('settings')} />}
			{asks.publishCheck && <PublishCheckDialog {...asks.publishCheck} onClose={closer('publishCheck')} />}
			{asks.deletePage && <DeletePageDialog {...asks.deletePage} onClose={closer('deletePage')} />}
			{/* Asked again while open: a new one, empty. */}
			{asks.finder && <QuickFindDialog key={asks.finder.round} ask={asks.finder} onClose={closer('finder')} />}
			{asks.cite && <CiteDialog key={asks.cite.round} ask={asks.cite} onClose={closer('cite')} />}
			{asks.newApp && <NewAppDialog {...asks.newApp} onClose={closer('newApp')} />}
			{asks.replace && <ReplaceDialog key={asks.replace.round} ask={asks.replace} onClose={closer('replace')} />}
			{asks.notion && <NotionDialog {...asks.notion} onClose={closer('notion')} />}
			{asks.rewind && <RewindDialog {...asks.rewind} onClose={closer('rewind')} />}
			{asks.chatSearch && <ChatSearchDialog {...asks.chatSearch} onClose={closer('chatSearch')} />}
			{asks.organize && <OrganizeDialog {...asks.organize} onClose={closer('organize')} />}
			{asks.automations && <AutomationsDialog {...asks.automations} onClose={closer('automations')} />}
			{asks.importChats && <ImportChatsDialog {...asks.importChats} onClose={closer('importChats')} />}
			{asks.bookmarks && <BookmarksDialog key={asks.bookmarks.round} ask={asks.bookmarks} onClose={closer('bookmarks')} />}
			{asks.templates && <TemplatePicker key={asks.templates.round} ask={asks.templates} onClose={closer('templates')} />}
			{asks.visits && <VisitsDialog key={asks.visits.round} ask={asks.visits} onClose={closer('visits')} />}
			{asks.shortcuts && <ShortcutsDialog key={asks.shortcuts.round} ask={asks.shortcuts} onClose={closer('shortcuts')} />}
			{custom.open && <SidebarCustomDialog onClose={() => customizing.set({ open: false })} />}
			{/* Asked again while open (another file, the proposals): a new one, there. */}
			{asks.memory && <MemoryDialog key={asks.memory.round} {...asks.memory} onClose={closer('memory')} />}
		</>
	);
}
