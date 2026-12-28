/** How a calculation's output is shown, for the AI (block_guide). */
export const guide = {
	name: '计算结果', // i18n-ignore: for the AI
	words: ['量化计算', 'gaussian 输出', 'orca 输出', '频率', '光谱', 'log', 'quantum chemistry'], // i18n-ignore: for the AI
	when: '把 Gaussian、ORCA 的输出文件显示成卡片：能量、频率、结构、优化路径', // i18n-ignore: for the AI
	format: '代码块 qc，一行 @file ./assets/x.log（或 .out），文件要先放进页面的 assets/ 或 img/。', // i18n-ignore: for the AI
	options: [
		{ name: 'title', in: 'line', values: '卡片的标题', ok: () => true }, // i18n-ignore: for the AI
	],
	examples: [{ says: '一个输出', markdown: '```qc\n@file ./assets/freq.log\ntitle: 水的频率计算\n```' }], // i18n-ignore: for the AI
	mistakes: ['把输出内容贴进块里不行，只认 @file', '输出里有服务器路径时，发布后谁都能看到'], // i18n-ignore: for the AI
	choose: ['看输出原文的几行用 output 代码块；还没算、要在本机跑 xtb 用 job'], // i18n-ignore: for the AI
};
