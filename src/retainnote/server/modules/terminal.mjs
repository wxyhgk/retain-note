import { resolve } from 'node:path';
import { TerminalHost } from '../system/terminal-host.mjs';
import { terminalRoutes } from '../routes/terminal.mjs';

export const terminalModule = {
	name: 'terminal',
	handoff: {
		version: 1,
		methods: { terminals: ['open', 'close'] },
	},
	requires: ['projectRoot'],
	provides: ['terminals'],
	install: installTerminal,
	routes: [
		{ register: terminalRoutes, requires: ['drive', 'driveText', 'notesRoot', 'articleFolder', 'terminals', 'programEnv', 'manager'] },
	],
};

function installTerminal({ projectRoot }, life) {
	const session = life.resource('session', () => ({ child: null, ready: null, acks: new Map() }),
		shared => shared.child?.stdin.end());
	const terminals = new TerminalHost(resolve(projectRoot, 'tools', 'retainnote-terminal'), { session });
	return { terminals };
}
