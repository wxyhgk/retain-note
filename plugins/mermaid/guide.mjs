/** How a diagram is written, for the AI (block_guide). */
export const guide = {
	name: 'Mermaid 图', // i18n-ignore: for the AI
	words: ['流程图', '时序图', '甘特图', '思维导图', '状态图', '类图', 'diagram', 'flowchart'], // i18n-ignore: for the AI
	when: '用文字画流程图、时序图、状态图、甘特图、思维导图这类图', // i18n-ignore: for the AI
	format: '代码块 mermaid，里面写 Mermaid 的语法。默认只显示图；颜色和明暗自动跟着 RetainNote。', // i18n-ignore: for the AI
	options: [
		{ name: 'caption', in: 'fence', values: '图注，带引号，显示在图下面' }, // i18n-ignore: for the AI
		{ name: 'view', in: 'fence', values: 'both（代码和图）或 code（只有代码）；只看图不用写', ok: (value) => ['picture', 'both', 'code'].includes(value.toLowerCase()) }, // i18n-ignore: for the AI
	],
	examples: [{ says: '流程图', markdown: '```mermaid\nflowchart LR\n  A[建模] --> B[优化]\n  B --> C{收敛?}\n  C -->|是| D[频率]\n  C -->|否| B\n```' }], // i18n-ignore: for the AI
	mistakes: ['方框里的字有括号、引号这类符号时用双引号包起来：A["能量 (eV)"]', '不要自己指定主题和颜色：换明暗时会看不清'], // i18n-ignore: for the AI
	choose: ['反应路径的能级图用 energy', '数据的折线图、柱状图用交互模块'], // i18n-ignore: for the AI
};
