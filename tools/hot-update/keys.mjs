import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Create new files only. Never print a private key or put it in a checkout. */
export function createSigningKeys(directory) {
	if (!directory) throw new Error('Specify a new directory outside the repository');
	const requested = resolve(directory);
	const parent = realpathSync(dirname(requested));
	const checkout = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
	for (let path = parent; ; path = dirname(path)) {
		if (path === checkout || existsSync(join(path, '.git'))) throw new Error('Keep module signing keys outside repositories');
		if (path === dirname(path)) break;
	}
	const folder = join(parent, basename(requested));
	mkdirSync(folder, { mode: 0o700 });
	const { publicKey, privateKey } = generateKeyPairSync('ed25519', {
		publicKeyEncoding: { format: 'pem', type: 'spki' },
		privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
	});
	writeFileSync(join(folder, 'private.pem'), privateKey, { flag: 'wx', mode: 0o600 });
	writeFileSync(join(folder, 'public.pem'), publicKey, { flag: 'wx', mode: 0o644 });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	try {
		if (process.argv.length !== 3) throw new Error('Usage: node tools/hot-update/keys.mjs <new-directory>');
		createSigningKeys(process.argv[2]);
		console.log('Created private.pem and public.pem. Keep private.pem on the signing machine only.');
	} catch (error) {
		console.error(error.message);
		process.exitCode = 1;
	}
}
