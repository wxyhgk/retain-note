/** Dependencies shared with the built-in view. Dynamic imports use these same instances. */
export { cn } from '@retainnote/lib/utils';
export { useStore } from '../../common/store';
export { assistant, loadAssistant } from '../../common/assistant';
export { channelName } from '../../common/inbox';
export { openSettings } from '../../shell/dialogs/ask';
export { FoldMenu } from './AnswerFold';
export { waitingAsk, type PanelActions, type PanelState } from './panel-state';
export { AgentLogo } from '../logos/AgentLogo';
export { layoutItems } from '../../common/layout-menu';
export { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '../../ui/dropdown-menu';
export { SlotItems, SlotOne, type UiAttrs } from '../../slots/Slot';
