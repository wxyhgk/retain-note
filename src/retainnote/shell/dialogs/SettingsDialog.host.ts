/** Dependencies shared with the built-in view. Dynamic imports use these same instances. */
export { cn } from '@retainnote/lib/utils';
export { Button } from '@retainnote/ui/button';
export { Dialog, DialogContent, DialogDescription, DialogTitle } from '@retainnote/ui/dialog';
export { appearance } from '../../common/appearance';
export { useStore } from '../../common/store';
export { AiGeneralCard, GoOnCard, useAgentsGeneral, type AgentsGeneral } from './AiGeneralSettings';
export { openMemory } from './ask';
export { BriefSettings } from './BriefSettings';
export { TrialSettings } from './TrialSettings';
export { ChatTidySettings } from './ChatTidySettings';
export { CheapModelSettings } from './CheapModelSettings';
export { ModelsSettings, type ModelsHost } from './ModelsSettings';
export { FileOpenSettings, IN_RETAINNOTE } from './FileOpenSettings';
export { ALWAYS_TYPED } from './EditingSettings';
export { ErrorsSettings } from './ErrorsSettings';
export { FilesCheckSettings } from './FilesCheckSettings';
export { MemorySwitches } from './MemorySwitches';
export { RemoteSettings } from './RemoteSettings';
export { StorageSettings } from './StorageSettings';
export { ThemeSettings } from './ThemeSettings';
export { LocaleSettings } from './LocaleSettings';
export { NotionSettings } from './NotionSettings';
export { PluginSettings, type PluginsHost } from './PluginSettings';
export { ReachSettings } from './ReachSettings';
export { ShortcutSettings } from './ShortcutSettings';
export { Fold, Hint, PointedCard, SettingsCard, SettingsTabs, usePointed, type Pointed } from './settings-parts';
export { cardIcon, findCards, PAGE_ICONS, pageInfo, PAGES, placeOf, type SettingsCardEntry, type SettingsPage, type SettingsSection } from './settings-registry';
import { hotView } from '../../updates/views';
import { EditingSettings as BuiltInEditingSettings } from './EditingSettings';
import * as EditingSettingsHost from './EditingSettings.host';

// A dialog update must keep the installed settings card and its own independent revision.
export const EditingSettings = hotView('settings', 'EditingSettings', BuiltInEditingSettings, EditingSettingsHost);
