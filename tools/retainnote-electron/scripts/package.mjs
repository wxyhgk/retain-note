import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = process.env.RETAINNOTE_REPO;
if (!repo) throw new Error('RETAINNOTE_REPO is required to package the desktop app');

const config = resolve(here, '..', 'electron-builder.generated.json');
const app = JSON.parse(await readFile(resolve(here, '..', 'package.json'), 'utf8'));
await writeFile(config, JSON.stringify({
	...app.build,
	// The shell has no runtime dependencies (electron + node builtins only): keep the repository's
	// node_modules, which the collector would otherwise walk up and pack (1.3G), out of the app.
	files: [...(app.build.files ?? ['dist/**', 'static/**', 'package.json']), '!node_modules/**'],
	asarUnpack: [],
	directories: { app: resolve(here, '..'), output: resolve(here, '..', 'target') },
	extraMetadata: { retainnoteRepo: resolve(repo) },
}, null, 2));
const result = spawnSync(resolve(here, '..', 'node_modules', '.bin', 'electron-builder'), ['--config', config, '--mac', 'dir'], {
	cwd: resolve(here, '..'),
	stdio: 'inherit',
});
if (result.error) throw result.error;
if (result.status !== 0) process.exitCode = result.status ?? 1;
