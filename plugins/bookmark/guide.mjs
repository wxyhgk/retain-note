/** How a bookmark is written, for the AI (block_guide). */
export const guide = {
	name: '网页书签', // i18n-ignore: for the AI
	words: ['书签', '链接卡片', '链接提及', 'mention', 'link-mention'], // i18n-ignore: for the AI
	when: '把一个网址显示成卡片，或句子里带网站图标的链接', // i18n-ignore: for the AI
	format: '代码块 bookmark，第一行是 http(s) 链接；后面每行一个参数，写成「名字: 值」。句子里的链接提及不用代码块：[标题](网址 "mention")。', // i18n-ignore: for the AI
	options: [
		{ name: 'title', in: 'line', values: '标题', ok: () => true }, // i18n-ignore: for the AI
		{ name: 'description', in: 'line', values: '简介，一行', ok: () => true }, // i18n-ignore: for the AI
		{ name: 'image', in: 'line', values: '配图的网址', ok: () => true }, // i18n-ignore: for the AI
		{ name: 'site', in: 'line', values: '网站名', ok: () => true }, // i18n-ignore: for the AI
	],
	examples: [
		{ says: '卡片', markdown: '```bookmark\nhttps://www.rdkit.org/\ntitle: RDKit\ndescription: 开源化学信息学工具\nsite: rdkit.org\n```' }, // i18n-ignore: for the AI
		{ says: '句子里的链接提及', markdown: '工具用 [RDKit](https://www.rdkit.org/ "mention")。' }, // i18n-ignore: for the AI
	],
	mistakes: ['不写 title 就只显示网址：博客不会去读那个网页，标题要自己写'], // i18n-ignore: for the AI
	choose: ['要在页面里直接看网页用 embed；链接到自己的笔记用页面链接'], // i18n-ignore: for the AI
};
