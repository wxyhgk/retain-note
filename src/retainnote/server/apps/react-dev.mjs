import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

import react from '@vitejs/plugin-react';
import { createServer, searchForWorkspaceRoot } from 'vite';

const { values } = parseArgs({
	options: {
		port: { type: 'string' },
		base: { type: 'string' },
	},
});
const root = process.cwd();
const fromApp = createRequire(join(root, 'package.json'));
const fromHost = createRequire(import.meta.url);

// Apps outside the code checkout use their own dependencies when installed and the host React otherwise.
const alias = {};
const allow = [searchForWorkspaceRoot(root)];
for (const name of ['react', 'react-dom']) {
	try {
		fromApp.resolve(`${name}/package.json`);
	} catch (error) {
		if (error.code !== 'MODULE_NOT_FOUND') throw error;
		const path = dirname(fromHost.resolve(`${name}/package.json`));
		alias[name] = path;
		allow.push(path);
	}
}

const server = await createServer({
	root,
	base: values.base,
	plugins: [react()],
	resolve: { alias },
	server: { host: '127.0.0.1', port: Number(values.port), strictPort: true, fs: { allow } },
});
await server.listen();
server.printUrls();

// Ended with the RetainNote that started it, however that went (killed outright, no exit of its own run): its parent
// gone, it is another's child (launchd's). A server left so ran for days, its port taken.
const parent = process.ppid;
const watch = setInterval(() => {
	if (process.ppid === parent) return;
	clearInterval(watch);
	const exit = () => process.exit(0);
	setTimeout(exit, 2000).unref();
	server.close().then(exit, exit);
}, 1000);
watch.unref();
