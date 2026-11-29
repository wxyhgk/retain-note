import { Readable, Writable } from 'node:stream';

import { agent, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk';

const app = agent({ name: 'early-session-updates' })
	.onRequest('initialize', () => ({
		protocolVersion: PROTOCOL_VERSION,
		agentCapabilities: {},
		authMethods: [],
	}))
	.onRequest('session/new', async ({ client }) => {
		const sessionId = `early-session-${process.pid}`;
		await client.notify('session/update', {
			sessionId: 'unrelated-session',
			update: {
				sessionUpdate: 'available_commands_update',
				availableCommands: [{ name: 'wrong', description: 'Wrong session command' }],
			},
		});
		await client.notify('session/update', {
			sessionId,
			update: {
				sessionUpdate: 'available_commands_update',
				availableCommands: [{ name: 'early-command', description: 'Created before session/new returned' }],
			},
		});
		return { sessionId, configOptions: [] };
	});

app.connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
