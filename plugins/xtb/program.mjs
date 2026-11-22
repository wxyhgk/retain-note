import { describeXtbCommon, joinArgs, readXtbCommon, splitArgs, writeXtbCommon, XTB_COMMON_FIELDS } from '@blog/compute/job-options.mjs';
import { signed } from '@blog/compute/numbers.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * xtb as a program of ```job blocks (@blog/compute/programs.mjs): its
 * tasks (a single point, an optimization, frequencies, both), its methods,
 * an optimization's level, and what it shares with the programs built on
 * it (charge, unpaired electrons, solvent).
 */

/** What an xtb job does; `--opt`, `--hess`, `--ohess` take a level. */
export const XTB_TASKS = Object.freeze({
	sp: {
		get name() {
			return t('单点能');
		},
		flag: '',
	},
	opt: {
		get name() {
			return t('结构优化');
		},
		flag: '--opt',
	},
	hess: {
		get name() {
			return t('频率');
		},
		flag: '--hess',
	},
	ohess: {
		get name() {
			return t('优化 + 频率');
		},
		flag: '--ohess',
	},
});

export const XTB_METHODS = Object.freeze({ gfn2: 'GFN2-xTB', gfn1: 'GFN1-xTB', gfn0: 'GFN0-xTB', gfnff: 'GFN-FF' });

export const OPT_LEVELS = Object.freeze(['crude', 'sloppy', 'loose', 'lax', 'normal', 'tight', 'vtight', 'extreme']);

/** The form's fields for an xtb command line. */
export function readXtbOptions(args) {
	const options = { task: 'sp', method: 'gfn2', level: '', charge: 0, uhf: 0, solvent: null, extra: [] };
	const words = splitArgs(args);
	for (let index = 0; index < words.length; index += 1) {
		const word = words[index];
		const next = words[index + 1];
		const common = readXtbCommon(words, index, options);
		if (common) {
			index += common - 1;
		} else if (['--opt', '--hess', '--ohess'].includes(word)) {
			options.task = word.slice(2);
			if (next !== undefined && OPT_LEVELS.includes(next)) {
				options.level = next;
				index += 1;
			}
		} else if (word === '--gfn' && ['0', '1', '2'].includes(next)) {
			options.method = `gfn${next}`;
			index += 1;
		} else if (word === '--gfnff') {
			options.method = 'gfnff';
		} else {
			options.extra.push(word);
		}
	}
	return options;
}

/** The command line for the form's fields, the words it did not know after them. */
export function writeXtbArgs(options) {
	const words = [];
	const task = XTB_TASKS[options.task];
	if (task?.flag) {
		words.push(task.flag);
		if (options.level && OPT_LEVELS.includes(options.level)) words.push(options.level);
	}
	if (options.method === 'gfnff') words.push('--gfnff');
	else if (options.method && options.method !== 'gfn2') words.push('--gfn', options.method.slice(3));
	return joinArgs([...words, ...writeXtbCommon(options), ...(options.extra ?? [])]);
}

/** @type {import('@blog/compute/programs.mjs').JobProgram} */
export const xtb = Object.freeze({
	name: 'xtb',
	label: 'xtb',
	order: 10,
	starter: '--opt',
	read: readXtbOptions,
	write: writeXtbArgs,
	describe: (options) => [XTB_TASKS[options.task]?.name ?? options.task, XTB_METHODS[options.method] ?? options.method, ...describeXtbCommon(options)].join(' · '),
	fields: [
		{
			key: 'task',
			get label() {
				return t('任务');
			},
			kind: 'select',
			choices: () => Object.entries(XTB_TASKS).map(([key, value]) => [key, value.name]),
			get: (options) => options.task,
			set: (options, value) => ({ ...options, task: value, level: ['opt', 'ohess'].includes(value) ? options.level : '' }),
		},
		{
			key: 'method',
			get label() {
				return t('方法');
			},
			kind: 'select',
			choices: () => Object.entries(XTB_METHODS),
			get: (options) => options.method,
			set: (options, value) => ({ ...options, method: value }),
		},
		{
			key: 'level',
			get label() {
				return t('优化精度');
			},
			kind: 'select',
			choices: () => [['', t('默认')], ...OPT_LEVELS.map((name) => [name, name])],
			shown: (options) => ['opt', 'ohess'].includes(options.task),
			get: (options) => options.level,
			set: (options, value) => ({ ...options, level: value }),
		},
		...XTB_COMMON_FIELDS,
	],
	// The threads, unless the command line already says how many.
	command: (input, args, threads) => {
		const words = splitArgs(args);
		const parallel = threads && !words.includes('-P') && !words.includes('--parallel') ? ['--parallel', String(threads)] : [];
		return ['xtb', input, ...words, ...parallel];
	},
	output: 'xtb.out',
	live: ['xtb.out', 'xtbopt.log'],
	scratch: ['xtbrestart', 'gfnff_topo', 'gfnff_charges', 'gfnff_adjacency', '*.mdrestart'],
	beside: ['crest'],
	// What a notice of a run that ended says of it (the server's 主动告诉你): its energies, whether the optimization
	// converged, the imaginary frequencies, or why it failed. The parser loaded only when asked (it is the browser's too).
	async told(output, record) {
		const { parseXtbOutput } = await import('@blog/compute/parsers/xtb.ts');
		const out = parseXtbOutput(output);
		const facts = [];
		if (record.state === 'failed') {
			const why = out.errors.find((line) => /^-1-/u.test(line))?.replace(/^-1-\s*/u, '') ?? out.errors[0];
			if (why) facts.push(why.trim());
		}
		if (out.energy !== null) facts.push(`E ${signed(out.energy, 6)} Eh`);
		if (out.freeEnergy !== null) facts.push(`G ${signed(out.freeEnergy, 6)} Eh`);
		if (out.optimization?.converged === true) facts.push(out.optimization.cycles ? t('结构优化收敛（{steps} 步）', { steps: out.optimization.cycles }) : t('结构优化收敛'));
		if (out.optimization?.converged === false) facts.push(t('结构优化没有收敛'));
		if (out.imaginary !== null) facts.push(out.imaginary ? t('{count} 个虚频', { count: out.imaginary }) : t('无虚频'));
		if (out.gap !== null) facts.push(t('能隙 {gap} eV', { gap: out.gap.toFixed(2) }));
		return facts;
	},
});
