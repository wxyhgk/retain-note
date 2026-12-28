import { videoWidth } from './video.mjs';

/** How a video is written, for the AI (block_guide). */
export const guide = {
	name: '视频', // i18n-ignore: for the AI
	words: ['mp4', '影片', 'b站', 'bilibili', 'youtube'], // i18n-ignore: for the AI
	when: '放本机的视频文件，或 B 站、YouTube 的视频', // i18n-ignore: for the AI
	format: '代码块 video，第一行是地址：./assets/x.mp4（mp4、m4v、mov、webm、mkv），或 B 站、YouTube 视频页的完整链接；后面每行一个参数，写成「名字: 值」。', // i18n-ignore: for the AI
	options: [
		{ name: 'cover', in: 'line', values: '封面图 ./img/x.jpg；本机视频在博客上只显示封面，要发布就必须有', ok: () => true }, // i18n-ignore: for the AI
		{ name: 'caption', in: 'line', values: '下面的说明', ok: () => true }, // i18n-ignore: for the AI
		{ name: 'width', in: 'line', values: '80%、640px、640、40em', ok: (value) => videoWidth(value) !== '' }, // i18n-ignore: for the AI
	],
	examples: [
		{ says: '本机视频', markdown: '```video\n./assets/run.mp4\ncover: ./img/run.jpg\ncaption: 反应过程\nwidth: 80%\n```' }, // i18n-ignore: for the AI
		{ says: '在线视频', markdown: '```video\nhttps://www.bilibili.com/video/BV1xx411c7mD\n```' }, // i18n-ignore: for the AI
	],
	mistakes: ['b23.tv 短链接不认，要完整链接', '参数写在 ``` 那一行不起作用，要写在里面，一行一个'], // i18n-ignore: for the AI
	choose: ['别的网站的视频页、音频直链用 embed；不要用 <video> 标签，编辑器里只显示源码'], // i18n-ignore: for the AI
};
