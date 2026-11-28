import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalBashOperations } from '@earendil-works/pi-coding-agent';
import { t } from '@blog/i18n/index.mjs';
import { containsPath } from './protected-files.mjs';

const network = { allowedDomains: [], deniedDomains: [], strictAllowlist: true };
let ready;

/** The host chooses write roots. A tool call can change directories only within those roots. */
export function sandboxedBash({ roots, protectedPaths, agentDir, workspace }) {
	const shell = createLocalBashOperations({ shellPath: '/bin/bash' });
	return {
		async exec(command, cwd, options) {
			const work = await workspace?.();
			const allowed = await Promise.all([...roots, ...(work ? [work] : [])].map((root) => realpath(root)));
			const directory = await realpath(cwd);
			if (!allowed.some((root) => containsPath(root, directory))) throw new Error(t('命令的工作目录不在 RetainNote 的沙箱范围内'));
			const privatePaths = await Promise.all(protectedPaths.map((path) => realpath(path).catch(() => path)));
			const blocked = [...new Set([...protectedPaths, ...privatePaths, ...(agentDir ? [agentDir] : [])])];
			ready ??= (async () => {
				const { SandboxManager } = await import('@anthropic-ai/sandbox-runtime');
				if (!['darwin', 'linux'].includes(process.platform) || !SandboxManager.isSupportedPlatform()) throw new Error(t('当前系统不支持 Pi 命令沙箱'));
				const { errors } = await SandboxManager.checkDependenciesAsync();
				if (errors.length) throw new Error(t('Pi 命令沙箱不可用：{error}', { error: errors.join(', ') }));
				await SandboxManager.initialize({ network, filesystem: { allowWrite: [], denyWrite: [], denyRead: [] } });
				return SandboxManager;
			})().catch((error) => { ready = undefined; throw error; });
			const SandboxManager = await ready;
			const env = Object.fromEntries(Object.entries(options.env ?? {}).filter(([name]) =>
				/^(?:PATH|HOME|USER|LOGNAME|SHELL|LANG|LC_[A-Z_]+|TERM|RETAINNOTE_(?:NOTES_DIR|ARTICLE|ARTICLE_DIR|ARTICLE_FILE|CONVERSATION))$/u.test(name)));
			const scratch = await mkdtemp(join(await realpath(tmpdir()), 'retainnote-pi-'));
			try {
				await mkdir(join(scratch, 'tmp'));
				const filesystem = {
					allowWrite: [...allowed, scratch],
					denyWrite: blocked,
					denyRead: [...blocked, ...['.ssh', '.aws', '.gnupg', '.config', '.local/share/keyrings'].map((name) => join(homedir(), name))],
				};
				const wrapped = await SandboxManager.wrapWithSandbox(command, '/bin/bash', { filesystem }, options.signal);
				return await shell.exec(wrapped, directory, { ...options, env: { ...env, TMPDIR: join(scratch, 'tmp') } });
			} finally {
				SandboxManager.cleanupAfterCommand();
				await rm(scratch, { recursive: true, force: true }).catch(() => {});
			}
		},
	};
}
