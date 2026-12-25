import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// The shell uses only Electron and Node builtins. stage-bundled supplies the
// server dependencies separately. Tell the builder to skip its workspace-wide
// npm collector only while the shell has no runtime dependencies of its own.
export async function beforeBuild({ appDir }) {
	const manifest = JSON.parse(await readFile(join(appDir, 'package.json'), 'utf8'));
	return ['dependencies', 'optionalDependencies', 'peerDependencies'].some(
		field => Object.keys(manifest[field] ?? {}).length > 0,
	);
}
