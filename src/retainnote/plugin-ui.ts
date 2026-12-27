import type { CommandContext, RetainNoteCommand, RetainNotePanel } from '@blog/kernel/ui.ts';

import { pluginCommands, pluginPanels } from './plugins';
import { showToast } from './common/toast';
import { pluginKey, sidebarPlugins } from './shell/sidebar-layout';

/**
 * Where the plugins' tabs and commands (`ctx.panels`, `ctx.commands`) show
 * in the RetainNote, kept in step with them: their tabs in the right column,
 * their buttons in the left one, their shortcuts. The slash menu
 * (block-slash-menu.ts) and the page's ⋯ menu (main.ts) read the commands
 * when they are made.
 */

/** Runs a command; what goes wrong is said in red, with its name. */
export function runCommand(command: RetainNoteCommand, from: CommandContext['from']): void {
	void Promise.resolve()
		.then(() => command.run({ from }))
		.catch((error: unknown) => {
			console.error(`[plugins] 命令 ${command.id}`, error); // i18n-ignore: developer log
			showToast(`${command.label}：${error instanceof Error ? error.message : String(error)}`, true);
		});
}

export type PluginUiHost = {
	/** The right column: its tabs are these plugins' too. */
	setPanels(panels: RetainNotePanel[]): void;
};

/** Once the plugins have started: follows their tabs and commands from then on. */
export function showPluginUi(host: PluginUiHost): void {
	const panels = pluginPanels();
	const commands = pluginCommands();
	if (!panels || !commands) return;

	const drawPanels = () => host.setPanels(panels.list());
	// The commands shown in the left column: the column draws them itself (shell/Sidebar.tsx), pinned as rows or in its 更多 menu.
	const drawSidebar = () => {
		sidebarPlugins.set({ list: commands.list('sidebar').map((command) => ({ key: pluginKey(command.id), label: command.label, icon: command.icon, run: () => runCommand(command, 'sidebar') })) });
	};
	panels.watch(drawPanels);
	commands.watch(drawSidebar);
	drawPanels();
	drawSidebar();

	// After the editor's and the RetainNote's own keys: what they took (defaultPrevented) is theirs.
	document.addEventListener('keydown', (event) => {
		if (event.defaultPrevented || event.isComposing || event.repeat) return;
		const command = commands.forKey(event);
		if (!command) return;
		event.preventDefault();
		runCommand(command, 'keys');
	});
}
