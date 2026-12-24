import { tmpdir } from 'node:os';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import { t } from '@blog/i18n/index.mjs';

/**
 * What an AI in the RetainNote may not do on its own (blog/AGENTS.md says so; this keeps it so): push (the author pushes),
 * and, without the author saying yes, what loses work or stops the RetainNote: deleting folders outside the temporary
 * ones, throwing changes away in git, starting a development server on the notes or the RetainNote (there is one, the
 * RetainNote's), killing processes.
 */

/**
 * A push nowhere: a remote's address with `<helper>::` in front is git's remote helper `git-remote-<helper>`, looked
 * for on the PATH. With none of that name, git says it cannot find it and pushes nothing; a host gives its own, there,
 * to say why (the RetainNote's: bin/git-remote-retainnote-ai-may-not-push).
 */
const NO_HELPER = 'ai-may-not-push';

/** How addresses begin (a path, the web, ssh), each taken to the helper when pushed to. */
const PUSHED_FROM = ['/', '~', '.', 'file://', 'https://', 'http://', 'ssh://', 'git://', 'git@'];
// Git matches pushInsteadOf literally before it resolves drive and UNC paths.
if (process.platform === 'win32') {
	PUSHED_FROM.push('\\\\', ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'].map(letter => letter + ':'));
}

/**
 * The environment of an AI's programs (its agent, the commands it runs, the agents those start) in which git pushes
 * nowhere: `pushInsteadOf` from the environment (GIT_CONFIG_*), so a repository's own settings and the author's
 * terminal are as they were, and fetching still is. `helper`: the remote helper pushes go to (`git-remote-<helper>`,
 * on the programs' PATH: the host's, saying why; none there, git refuses all the same).
 * @param {Record<string, string | undefined>} [env]
 * @param {{ helper?: string }} [options]
 */
export function noPushEnv(env = process.env, { helper = NO_HELPER } = {}) {
	const at = Number(env.GIT_CONFIG_COUNT) || 0;
	const added = {};
	PUSHED_FROM.forEach((prefix, index) => {
		added[`GIT_CONFIG_KEY_${at + index}`] = `url.${helper}::.pushInsteadOf`;
		added[`GIT_CONFIG_VALUE_${at + index}`] = prefix;
	});
	return { ...added, GIT_CONFIG_COUNT: String(at + PUSHED_FROM.length) };
}

/** The commands of a line of shell, each its words (roughly: quotes kept together, `;`, `&&`, `||`, `|`, newlines between). */
function commandsOf(line) {
	const commands = [];
	let words = [];
	let word = '';
	let quote = '';
	const end = () => {
		if (word) words.push(word);
		word = '';
	};
	for (let index = 0; index < line.length; index += 1) {
		const char = line[index];
		if (quote) {
			if (char === quote) quote = '';
			else word += char;
		} else if (char === '"' || char === "'") quote = char;
		else if (/\s/u.test(char) && char !== '\n') end();
		else if (';&|\n()'.includes(char)) {
			end();
			if (words.length) commands.push(words);
			words = [];
		} else word += char;
	}
	end();
	if (words.length) commands.push(words);
	// `sudo`, `env A=b`, `nohup`, `time` before a command: the command.
	return commands.map((command) => {
		let at = 0;
		while (at < command.length && (['sudo', 'nohup', 'time', 'env', 'command', 'exec'].includes(command[at]) || /^\w+=/u.test(command[at]))) at += 1;
		return command.slice(at);
	});
}

/** Whether a path is in a temporary folder (what an AI makes and clears as it works), and not in the notes it works in. */
function temporary(path, cwd) {
	const full = resolve(cwd, path.replace(/^~(?=\/|$)/u, process.env.HOME ?? '~').replace(/^\$(?:TMPDIR\b|\{TMPDIR\})/u, tmpdir()));
	const below = (parent, child) => {
		const rest = relative(parent, child);
		return rest !== '..' && !rest.startsWith('..' + sep) && !isAbsolute(rest);
	};
	if (below(cwd, full) || below(full, cwd)) return false;
	// On Windows a root-relative /tmp denotes a directory on the current drive.
	// Only a literal child of the system temp directory qualifies there.
	if (process.platform === 'win32' && !/^[a-z]:[\\/]/iu.test(path)) return false;
	const roots = process.platform === 'win32' ? [tmpdir()] : [tmpdir(), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders'];
	return !roots.some(root => !relative(root, full)) && roots.some(root => below(root, full));
}

/**
 * What is risky in a shell command an AI runs in `cwd`: `{ refuse: true, why }` for what it may not do at all (push),
 * `{ refuse: false, why }` for what the author is asked about first, null for the rest.
 * @returns {{ refuse: boolean, why: string } | null}
 */
export function riskOf(command, cwd) {
	for (const words of commandsOf(String(command))) {
		const [name = '', ...rest] = words;
		const program = name.split('/').at(-1);
		const args = rest.filter((word) => !word.startsWith('-'));
		const flags = rest.filter((word) => word.startsWith('-')).join(' ');
		if (program === 'git') {
			// `git -C folder push`: what it does is the first word not an option (nor an option's value).
			const verbs = [];
			for (let index = 0; index < rest.length; index += 1) {
				if (['-C', '-c', '--git-dir', '--work-tree'].includes(rest[index])) index += 1;
				else if (!rest[index].startsWith('-')) verbs.push(rest[index]);
			}
			const [verb, ...more] = verbs;
			if (verb === 'push') return { refuse: true, why: t('推送由作者自己做，RetainNote 里的 AI 不推送') };
			if (verb === 'reset' && /--hard\b/u.test(flags)) return { refuse: false, why: t('会丢掉没提交的改动') };
			if (verb === 'clean' && /-\w*f/u.test(flags)) return { refuse: false, why: t('会删掉没进 git 的文件（笔记大多不在 git 里）') };
			if ((verb === 'checkout' || verb === 'restore') && (more.includes('.') || rest.includes('--'))) return { refuse: false, why: t('会丢掉没提交的改动') };
			if (verb === 'stash' && ['drop', 'clear'].includes(more[0])) return { refuse: false, why: t('会丢掉存起来的改动') };
			if (verb === 'branch' && /-\w*D/u.test(flags)) return { refuse: false, why: t('会删掉没合并的分支') };
		}
		if (program === 'rm' && /(^|\s)(-\w*[rR]\w*|--recursive)\b/u.test(flags) && args.some((path) => !temporary(path, cwd))) {
			return { refuse: false, why: t('会删掉文件夹（删页面请用回收站）') };
		}
		if (['kill', 'pkill', 'killall'].includes(program)) return { refuse: false, why: t('可能停掉 RetainNote 的服务器') };
		const run = words.join(' ');
		if (/^(npm|pnpm|yarn|bun) (run )?(dev|start|retainnote:serve)\b|^(npx )?astro dev\b|serve\.mjs\b/u.test(run)) {
			return { refuse: false, why: t('会再开一个开发服务器（RetainNote 已经有一个，不要再开）') };
		}
	}
	return null;
}
