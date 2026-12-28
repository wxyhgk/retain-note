import { JOB_ID_PATTERN, RUN_NAME_PATTERN } from '@blog/compute/job-fence.mjs';

/** How a calculation is written, for the AI (block_guide). */
export const guide = {
	name: '计算', // i18n-ignore: for the AI
	words: ['计算块', 'xtb', 'crest', '优化', '构象搜索', 'calculation'], // i18n-ignore: for the AI
	when: '用 xtb、CREST 算一个分子：作者在块上点「运行」，结果留在文章里', // i18n-ignore: for the AI
	format: '代码块 job，参数写在 ``` 那一行；里面是起始结构（XYZ），或一行 @file ./assets/mol.xyz。', // i18n-ignore: for the AI
	options: [
		{ name: 'id', in: 'fence', values: '必写，本页内不重复，小写字母、数字、连字符，如 water-opt', ok: (value) => JOB_ID_PATTERN.test(value) }, // i18n-ignore: for the AI
		{ name: 'program', in: 'fence', values: 'xtb（默认）或 crest', ok: () => true }, // i18n-ignore: for the AI
		{ name: 'args', in: 'fence', values: '命令行参数，带引号。xtb：--opt、--hess、--ohess、--gfn 2、--gfnff、--chrg 0、--uhf 0、--alpb water；crest：--gfn2、--ewin 6', ok: () => true }, // i18n-ignore: for the AI
		{ name: 'host', in: 'fence', values: 'local（默认），或设置里的计算机器名', ok: () => true }, // i18n-ignore: for the AI
		{ name: 'threads', in: 'fence', values: '线程数', ok: (value) => /^\d{1,4}$/u.test(value) }, // i18n-ignore: for the AI
		{ name: 'title', in: 'fence', values: '标题，带引号', ok: () => true }, // i18n-ignore: for the AI
		{ name: 'run', in: 'fence', values: '显示哪次运行；运行后 RetainNote 自己写，不要手写', ok: (value) => RUN_NAME_PATTERN.test(value) }, // i18n-ignore: for the AI
	],
	examples: [{ says: '优化水分子', markdown: '```job id=water-opt program=xtb args="--opt --alpb water" title="水的结构优化"\n3\nwater\nO  0.0000  0.0000  0.1173\nH  0.0000  0.7572 -0.4692\nH  0.0000 -0.7572 -0.4692\n```' }], // i18n-ignore: for the AI
	mistakes: ['写了块不等于算过：要作者点「运行」，不要编结果'], // i18n-ignore: for the AI
	choose: ['已有 Gaussian、ORCA 输出用 qc；只显示结构用分子块'], // i18n-ignore: for the AI
};
