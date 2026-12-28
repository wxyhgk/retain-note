import { shownWidth } from '@blog/markdown/widgets/fence-size.mjs';

import { embedHeight } from './embed.mjs';

/** How a page is embedded, for the AI (block_guide). */
export const guide = {
	name: '嵌入网页', // i18n-ignore: for the AI
	words: ['嵌入', '网页', 'iframe', '音频', 'audio', 'mp3'], // i18n-ignore: for the AI
	when: '在页面里直接显示一个网页，或播放网上的音频、视频文件', // i18n-ignore: for the AI
	format: '代码块 embed，第一行是 http(s) 链接；后面每行一个参数，写成「名字: 值」。', // i18n-ignore: for the AI
	options: [
		{ name: 'height', in: 'line', values: '120–2000 的像素数，默认 420', ok: (value) => embedHeight(value) > 0 }, // i18n-ignore: for the AI
		{ name: 'width', in: 'line', values: '20%–99%，要带 %', ok: (value) => shownWidth(value) > 0 }, // i18n-ignore: for the AI
		{ name: 'caption', in: 'line', values: '下面的说明', ok: () => true }, // i18n-ignore: for the AI
	],
	examples: [{ says: '一个网页', markdown: '```embed\nhttps://www.desmos.com/calculator\nheight: 480\ncaption: 函数作图\n```' }], // i18n-ignore: for the AI
	mistakes: ['本机、内网地址不嵌入', '有些网站不许别人嵌入，框里会是空的：这要在页面里看，不行就改用 bookmark'], // i18n-ignore: for the AI
	choose: ['只要一张能点开的卡片用 bookmark；B 站、YouTube 用 video；自己写的 HTML 用 widget'], // i18n-ignore: for the AI
};
