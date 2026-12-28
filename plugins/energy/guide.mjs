/** How an energy diagram is written, for the AI (block_guide). */
export const guide = {
	name: '反应能量图', // i18n-ignore: for the AI
	words: ['能量图', '能垒', '势能面', '反应路径', '过渡态', 'energy profile', 'barrier'], // i18n-ignore: for the AI
	when: '画反应路径的能级图，可以几条路径对比', // i18n-ignore: for the AI
	format: '代码块 energy，一行一个物种「名字 能量」；「# 名字」开始另一条路径，不同路径里同名的物种对齐在一列；行末可加 @./assets/x.log（或 .out），点能级看那个结构。', // i18n-ignore: for the AI
	options: [
		{ name: 'y', in: 'line', values: '纵轴的名字和单位', ok: () => true }, // i18n-ignore: for the AI
		{ name: 'title', in: 'line', values: '图的标题', ok: () => true }, // i18n-ignore: for the AI
	],
	examples: [{ says: '两条路径', markdown: '```energy\ny: ΔG / kcal·mol⁻¹\n# 分步\n反应物 0\nTS1 12.3\n中间体 -4.1\n产物 -15.2\n# 协同\n反应物 0\nTS 18.5\n产物 -15.2\n```' }], // i18n-ignore: for the AI
	mistakes: ['能量后面带单位（12.3 kcal）读不出来：单位写在 y: 里', '能量要在行末，名字和能量之间空一格'], // i18n-ignore: for the AI
	choose: ['普通的折线图、柱状图才用交互模块'], // i18n-ignore: for the AI
};
