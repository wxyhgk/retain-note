#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { doTrial } from '../src/retainnote/server/ai/trial/trial-child.mjs';

// One thing of the AI's trial (AI 每天试用), in a process of its own: src/retainnote/server/ai/trial/trial-run.mjs starts it, the
// job on its standard input; not for use by hand. In bin/ because the desktop package bundles these (stage-bundled.mjs).
let told = '';
for await (const piece of process.stdin) told += piece;
const job = JSON.parse(told);
const result = await doTrial(job).catch((error) => ({ task: job.task, broke: String(error?.stack ?? error).slice(0, 2000) }));
await writeFile(join(job.home, 'result.json'), JSON.stringify(result));
process.exit(0);
