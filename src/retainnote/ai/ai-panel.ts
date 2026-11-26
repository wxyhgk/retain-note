import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { retainnoteRoot } from '../common/page-errors';

import { showContextMenu } from '../common/context-menu';
import { askOrganize, askRewind, importChats, openMemory, openSettings, scheduledTasks, searchChats } from '../shell/dialogs/ask';
import { AiPanel } from './panel/AiPanel';
import { serverConversations } from './panel/conversation-api';
import { createPanelState, keptChoices, type AiPanelHost, type PanelServices } from './panel/panel-state';

export { chosenAI } from './panel/panel-state';
export type { AiPanelHost };

/** What the panel uses of the RetainNote's shell and of the browser, as the RetainNote has them (in its window, and in one of its own). */
const retainnoteServices: PanelServices = {
	askRewind,
	askOrganize,
	searchChats,
	scheduledTasks,
	importChats,
	openModels: () => openSettings('ai-models'),
	openMemory: (path, line) => openMemory({ ...(path ? { path } : {}), ...(line ? { line } : {}) }),
	showMenu: (items, anchor) => showContextMenu(items, anchor),
	confirm: (message) => window.confirm(message),
	storage: keptChoices,
	onSelectionChange: (listener) => document.addEventListener('selectionchange', listener),
	nextFrame: (run) => void requestAnimationFrame(run),
	every(run, ms) {
		const timer = window.setInterval(run, ms);
		return () => clearInterval(timer);
	},
};

/**
 * The AI panel (the right column's AI tab), drawn by React in `pane` (panel/AiPanel.tsx); its conversation and what goes
 * with it in panel/panel-state.ts. What the RetainNote around it asks of it: what is returned; `models`, what 设置 › AI ›
 * 模型和账号 asks of it, for whoever makes it to give the dialogs (shell/dialogs/ask.ts provideModels).
 */
export function createAiPanel(pane: HTMLElement, host: AiPanelHost) {
	const { store, actions, panel, models } = createPanelState(pane, host, serverConversations, retainnoteServices);
	// Drawn at once: what is asked of it next finds it there.
	flushSync(() => retainnoteRoot(pane, 'ai-panel').render(createElement(AiPanel, { store, actions, pane })));
	return { ...panel, models };
}
