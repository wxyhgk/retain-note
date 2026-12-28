import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { t } from '@blog/i18n/index.mjs';
import { projectRoot } from '../../project-root.mjs';

/** The program one thing of the trial is done in (bundled in the desktop package: tools/desktop-build/stage-bundled.mjs). */
const CHILD = join(projectRoot, 'bin', 'retainnote-trial.mjs');
/** The most one may take: calls, time, tokens (those read again from the service's cache counted). */
export const TASK_MOST = Object.freeze({ calls: 30, ms: 5 * 60_000, tokens: 500_000 });
/** Past its own time, how long until it is ended by force. */
const GRACE = 30_000;

/**
 * @typedef {{ name: string, args: string, ok: boolean | null, ms: number, size: number, said: string, detour?: 'shell' | 'outside' | 'other' }} TrialCall
 * @typedef {{ task: string, ms: number, stopped: '' | 'calls' | 'time' | 'tokens', error: string, answer: string, spent: { input: number, output: number, cached: number, total: number }, calls: TrialCall[], wrong: string[], broken: Array<{ page: string, message: string }>, pages: Record<string, string> }} TrialResult
 */

/**
 * What the process is given of this one's environment: none of the RetainNote's own (its notes, its address), no key,
 * and a home of its own, so that nothing set up for the author's AI (~/.pi, their skills) is read or changed.
 */
export function trialEnv(env, home) {
	const kept = Object.entries(env).filter(([name, value]) => typeof value === 'string' && !/^(?:RETAINNOTE_|PI_|E2E_)/u.test(name) && !/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/iu.test(name));
	return { ...Object.fromEntries(kept), HOME: home, USERPROFILE: home, PI_OFFLINE: '1' };
}

/**
 * One thing done (trial-tasks.mjs, by its id) by the model of `service` (as 设置 › AI › 服务 has it, its `model` the one
 * asked), in a folder made for it and deleted after. `signal`: given up, its process ended.
 * @param {{ task: string, service: Record<string, any>, most?: { calls: number, ms: number, tokens: number }, signal?: AbortSignal }} asked
 * @returns {Promise<TrialResult>}
 */
export async function runTrial({ task, service, most = TASK_MOST, signal }) {
	signal?.throwIfAborted();
	const home = await mkdtemp(join(tmpdir(), 'retainnote-trial-'));
	try {
		const own = join(home, 'home');
		await mkdir(own);
		const child = spawn(process.execPath, [CHILD], { cwd: home, env: trialEnv(process.env, own), stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
		let stderr = '';
		child.stderr.setEncoding('utf8').on('data', (text) => (stderr = (stderr + text).slice(-2000)));
		child.stdin.on('error', () => {});
		const end = () => void child.kill('SIGKILL');
		const timer = setTimeout(end, most.ms + GRACE);
		signal?.addEventListener('abort', end, { once: true });
		try {
			await new Promise((resolve, reject) => {
				child.once('error', reject);
				child.once('close', resolve);
				// By its input, not its arguments or environment: a key there would be seen by every program.
				child.stdin.end(JSON.stringify({ task, service, most, home }));
			});
		} finally {
			clearTimeout(timer);
			signal?.removeEventListener('abort', end);
		}
		signal?.throwIfAborted();
		const result = JSON.parse(await readFile(join(home, 'result.json'), 'utf8').catch(() => 'null'));
		if (!result || result.broke) throw new Error(t('试用没有跑起来：{why}', { why: (result?.broke ?? stderr.trim()).slice(0, 500) || t('进程提前退出了') }));
		return result;
	} finally {
		await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
	}
}
