import { serverPackages } from './backend-catalog.mjs';

// API 1 is the contract between a signed module and the installed shell.
// Never interpret an id from an update as a file name or an arbitrary import.
export const views = Object.freeze({
	'ai-answer': 'ai/panel/ServerAnswer.tsx',
	'ai-toolbar': 'ai/panel/AiToolbar.tsx',
	'page-tree': 'pages/tree/PageTree.tsx',
	'side-tabs': 'shell/SideTabs.tsx',
	settings: 'shell/dialogs/EditingSettings.tsx',
	'settings-dialog': 'shell/dialogs/SettingsDialog.tsx',
	editor: 'editor/database/DatabaseGallery.tsx',
	'editor-board': 'editor/database/DatabaseBoard.tsx',
	'editor-table': 'editor/database/DatabaseTable.tsx',
	'editor-calendar': 'editor/database/DatabaseCalendar.tsx',
	'editor-timeline': 'editor/database/DatabaseTimeline.tsx',
	'editor-list': 'editor/database/DatabaseList.tsx',
	'editor-chart': 'editor/database/DatabaseChart.tsx',
	'editor-toolbar': 'pages/header/PageActions.tsx',
});

export const services = Object.freeze({
	...serverPackages,
	'server-runtime': 'src/retainnote/server/capabilities/runtime-status.mjs',
	'compute-xtb': 'plugins/xtb/program.mjs',
	'compute-crest': 'plugins/crest/program.mjs',
	'agent-host': 'src/retainnote/agent-host.mjs',
	'server-plugin': null, // supplied explicitly by the publisher
});

export const builtIn = '// retainnote:use-installed-module-v1';
export const updatePath = '/retainnote-updates/';
