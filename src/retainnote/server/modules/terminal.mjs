import { resolve } from 'node:path';
import { TerminalHost } from '../system/terminal-host.mjs';
import { terminalRoutes } from '../routes/terminal.mjs';

export const terminalModule = {
	name: 'terminal',
	requires: ['projectRoot'],
	provides: ['terminals'],
	install: installTerminal,
	routes: [
		{ register: terminalRoutes, requires: ['drive', 'driveText', 'notesRoot', 'articleFolder', 'terminals', 'programEnv', 'manager'] },
	],
};

function installTerminal({ projectRoot }, life) {
	const terminals = new TerminalHost(resolve(projectRoot, 'tools', 'retainnote-terminal'));
	life.onClose(() => terminals.close());
	return { terminals };
}
