import { resolve } from 'node:path';
import { TerminalHost } from '../system/terminal-host.mjs';
import { terminalRoutes } from '../routes/terminal.mjs';

export function installTerminal({ projectRoot }, life) {
	const terminals = new TerminalHost(resolve(projectRoot, 'tools', 'retainnote-terminal'));
	life.onClose(() => terminals.close());
	life.routes(terminalRoutes);
	return { terminals };
}
