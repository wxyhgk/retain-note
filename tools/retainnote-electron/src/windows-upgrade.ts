import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

// One private rendezvous per running copy. Never listen on a network port.
// The installer must still be connected and confirm after the save completes.
export function listenForUpgrade(cache: string, prepare: () => Promise<boolean>, resume: () => void, quit: () => void) {
	const file = join(cache, 'upgrade-' + process.pid);
	const name = 'RetainNote-' + randomBytes(24).toString('hex');
	let pending = false;
	const server = createServer(socket => {
		socket.on('error', () => socket.destroy());
		socket.setTimeout(15000, () => socket.destroy());
		socket.once('data', async request => {
			if (pending || request.toString() !== 'S') return socket.end('B');
			pending = true;
			let committed = false;
			socket.once('close', () => {
				pending = false;
				if (!committed) resume();
			});
			try {
				if (!await prepare()) return socket.end('B');
				if (socket.destroyed) return;
				socket.once('data', ack => {
					if (ack.toString() !== 'Q') return socket.destroy();
					committed = true;
					socket.end();
					quit();
				});
				socket.write('R');
			} catch { socket.destroy(); }
		});
	});
	server.on('error', () => server.close());
	server.listen('\\\\.\\pipe\\' + name, () => {
		try {
			mkdirSync(cache, { recursive: true });
			writeFileSync(file, name, { mode: 0o600 });
		} catch { server.close(); }
	});
	return () => {
		server.close();
		try { rmSync(file, { force: true }); } catch { /* stale records cannot answer */ }
	};
}
