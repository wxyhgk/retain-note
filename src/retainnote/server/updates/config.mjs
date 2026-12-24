import { createHash, createPublicKey } from 'node:crypto';
import { join } from 'node:path';
import { homedir } from 'node:os';

export function defaultUpdateDir() {
	const home = process.platform === 'win32' ? process.env.APPDATA :
		process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support') :
		process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
	if (!home) throw new Error('Specify the module data directory');
	return join(home, 'blog.retainnote.app', 'module-updates');
}

export function updateDirectory(base, publicKey) {
	const key = typeof publicKey === 'string' ? createPublicKey(publicKey) : publicKey;
	const fingerprint = createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
	return join(base, 'v1', fingerprint);
}

// No private material or signing configuration from the download ever reaches the shell.
export function publisherConfig(publicKey, feed) {
	if (!publicKey.startsWith('-----BEGIN PUBLIC KEY-----')) throw new Error('Expected a public signing key');
	const key = createPublicKey(publicKey);
	if (key.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 public key');
	if (feed) {
		const url = new URL(feed);
		if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search) throw new Error('Expected a public HTTPS feed URL');
	}
	return { publicKey: key.export({ type: 'spki', format: 'pem' }), feed: feed || null };
}
