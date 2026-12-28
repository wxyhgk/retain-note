/**
 * The kinds of block a page can have, each as its file has it: what the tables of docs/writing/ are run on
 * (tests/e2e/writing-blocks.spec.ts). A new kind of block is one more line here.
 */
export type BlockSample = {
	/** Its name, in the tables and the tests. */
	readonly name: string;
	/** Its group in the tables. */
	readonly group: '文字' | '容器' | '嵌入' | '科研' | '页面';
	readonly markdown: string;
	/** An empty line is left after it when pasted, for the caret (caret-past-pasted.ts): between two lists, kept as `<br />`. */
	readonly lineAfter?: true;
	/** Files of the page it shows. */
	readonly files?: Readonly<Record<string, string>>;
};

const F = '```';

export const BLOCKS: readonly BlockSample[] = [
	{ name: '段落', group: '文字', markdown: '甲段 **粗体** 和公式 $x^2$。' },
	{ name: '标题', group: '文字', markdown: '### 甲标题' },
	{ name: '无序列表项', group: '文字', markdown: '- 甲项' },
	{ name: '嵌套列表', group: '文字', markdown: '- 甲项\n  - 甲子项一\n  - 甲子项二' },
	{ name: '有序列表', group: '文字', markdown: '1. 甲项' },
	{ name: '待办', group: '文字', markdown: '- [x] 甲待办' },
	{ name: '引用', group: '容器', markdown: '> 甲引用一\n>\n> 甲引用二' },
	{ name: '提示块', group: '容器', markdown: '> [!NOTE]\n> 甲提示' },
	{ name: '折叠块', group: '容器', markdown: '<details>\n<summary>甲折叠</summary>\n\n甲折叠内容。\n\n</details>' },
	{ name: '分栏', group: '容器', markdown: '<div class="columns">\n<div>\n\n甲左栏\n\n</div>\n<div>\n\n甲右栏\n\n</div>\n</div>' },
	{ name: '表格', group: '容器', markdown: '| 甲表头 | 乙 |\n| --- | --- |\n| 格一 | 格二 |', lineAfter: true },
	{ name: '代码', group: '嵌入', markdown: `${F}python\nprint("甲代码")\n${F}`, lineAfter: true },
	{ name: '公式块', group: '嵌入', markdown: '$$\nE = mc^2\n$$' },
	{ name: '分割线', group: '嵌入', markdown: '***' },
	{ name: '视频', group: '嵌入', markdown: `${F}video\nhttps://youtu.be/dQw4w9WgXcQ\n${F}` },
	{ name: '分子', group: '科研', markdown: `${F}smiles\nCCO\n${F}` },
	{ name: '能量图', group: '科研', markdown: `${F}energy\n甲反应物 0\nTS1 12.3\n${F}`, lineAfter: true },
	{ name: 'Mermaid 图', group: '嵌入', markdown: `${F}mermaid\nflowchart LR\n  甲 --> 乙\n${F}`, lineAfter: true },
	{ name: '文件', group: '页面', markdown: '[甲论文](./assets/paper.pdf)', files: { 'assets/paper.pdf': '%PDF-1.4\n' } },
	{ name: '直接看的 PDF', group: '页面', markdown: '[甲论文](./assets/paper.pdf "view=inline height=300")', files: { 'assets/paper.pdf': '%PDF-1.4\n' } },
	{ name: '子页面', group: '页面', markdown: '[写作另一页](/blog/writing-other/)' },
	{ name: '目录', group: '页面', markdown: '[TOC]' },
];
