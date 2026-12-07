import { resolve } from 'node:path';

import { readAgentHostFile, running } from './server/agent-host-file.mjs';
import { notesRoot } from './server/notes-root.mjs';
import { ownEnv } from './server/own-names.mjs';
import { rpcClient } from './server/rpc.mjs';

/**
 * The AI's process ended, for its code changed on disk to be run (docs/plans/agent-process.md): the RetainNote's server
 * starts another at once (agent-process/launcher.mjs), and what its conversations were at is gone on with
 * (goOnAfterRestart). The main side is not touched.
 *
 *     npm run retainnote:restart-ai
 */
const root = process.cwd();
const privateRoot = ownEnv('BLOG_DIR') ? resolve(ownEnv('BLOG_DIR')) : notesRoot(root);
const found = readAgentHostFile(privateRoot);
if (!found || !running(found.pid)) {
	console.log('RetainNote 的 AI 进程没有在跑；服务器开着的话，它会自己起一个。'); // i18n-ignore: command line
	process.exit(0);
}
await rpcClient(() => found).call('shutdown', 'restart-ai').catch(() => {});
for (let tries = 0; tries < 100 && running(found.pid); tries += 1) await new Promise((done) => setTimeout(done, 100));
console.log(running(found.pid) ? `AI 进程（pid ${found.pid}）还没停下。` : `AI 进程（pid ${found.pid}）停了，服务器会起一个新的。`); // i18n-ignore: command line
