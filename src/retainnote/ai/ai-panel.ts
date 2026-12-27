import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { retainnoteRoot } from '../common/page-errors';

import { showContextMenu } from '../common/context-menu';
import { askOrganize, askRewind, importChats, openMemory, openSettings, scheduledTasks, searchChats } from '../shell/dialogs/ask';
import { AiPanel } from './panel/AiPanel';
import { serverConversations } from './panel/conversation-api';
import { createPanelState, keptChoices, type AiPanelHost, type ChoiceStorage, type PanelServices } from './panel/panel-state';
import { FAVORITES_KEY } from './panel/model-choice';
import { onPref, setPref } from '../common/shared-prefs';

export { chosenAI } from './panel/panel-state';
export type { AiPanelHost };

/**
 * The panel's choices as this browser keeps them, but the models starred: those follow the author to their other
 * devices (common/shared-prefs.ts), kept in this browser under the same key.
 */
const choices: ChoiceStorage = {
	get: keptChoices.get,
	keys: () => Object.keys(localStorage),
	set(key, value) {
		if (key !== FAVORITES_KEY) return keptChoices.set(key, value);
		let starred: unknown = [];
		try {
			starred = value === null ? [] : JSON.parse(value);
		} catch {
			// Not a list: none starred.
		}
		setPref('favorites', starred);
	},
	watch: (key, listener) => (key === FAVORITES_KEY ? onPref('favorites', listener) : () => {}),
};

/** What the panel uses of the RetainNote's shell and of the browser, as the RetainNote has them (in its window, and in one of its own). */
const retainnoteServices: PanelServices = {
	askRewind,
	askOrganize,
	searchChats,
	scheduledTasks,
	importChats,
	openModels: (card, begin) => openSettings('ai-models', card, begin),
	openCheapModel: () => openSettings('auto', 'cheap-model'),
	openMemory: (path, line) => openMemory({ ...(path ? { path } : {}), ...(line ? { line } : {}) }),
	showMenu: (items, anchor) => showContextMenu(items, anchor),
	confirm: (message) => window.confirm(message),
	storage: choices,
	nextFrame: (run) => void requestAnimationFrame(run),
	every(run, ms) {
		const timer = window.setInterval(run, ms);
		return () => clearInterval(timer);
	},
};

/**
 * The AI panel (the right column's AI tab), drawn by React in `pane` (panel/AiPanel.tsx); its conversation and what goes
 * with it in panel/panel-state.ts. What the RetainNote around it asks of it: what is returned; `models`, what 设置 › AI ›
 * 设置 › AI asks of it, for whoever makes it to give the dialogs (shell/dialogs/ask.ts provideModels).
 */
export function createAiPanel(pane: HTMLElement, host: AiPanelHost) {
	const { store, actions, panel, models } = createPanelState(pane, host, serverConversations, retainnoteServices);
	// Drawn at once: what is asked of it next finds it there.
	flushSync(() => retainnoteRoot(pane, 'ai-panel').render(createElement(AiPanel, { store, actions, pane })));
	return { ...panel, models, store };
}
