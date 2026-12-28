import { shownWidth } from '@blog/markdown/widgets/fence-size.mjs';

const size = [
	{ name: 'height', in: 'fence', values: '120–1600 的像素数', ok: (value) => /^\d+$/u.test(value) && Number(value) >= 120 && Number(value) <= 1600 }, // i18n-ignore: for the AI
	{ name: 'width', in: 'fence', values: '20%–99%，要带 %', ok: (value) => shownWidth(value) > 0 }, // i18n-ignore: for the AI
];

/** How an app is put in a page, for the AI (block_guide). */
export const guide = {
	name: '小程序', // i18n-ignore: for the AI
	words: ['应用', 'app', 'apps'], // i18n-ignore: for the AI
	when: '把作者已经装好的小程序整个放进页面', // i18n-ignore: for the AI
	format: '代码块 app，里面只写小程序的文件夹名；有哪些用 list_apps 查。', // i18n-ignore: for the AI
	options: size,
	examples: [{ says: '放一个小程序', markdown: '```app height=480\ntodo\n```' }], // i18n-ignore: for the AI
	mistakes: ['写显示名不行，要写文件夹名', '只在 RetainNote 里能用，博客上只是一行说明'], // i18n-ignore: for the AI
	choose: ['只给这一页用的小演示用交互模块'], // i18n-ignore: for the AI
};

/** A block one of the author's apps gives: what its app.json says of it, its text being the app's own. */
export const guideOfApp = ({ fence, title, app }) => ({
	name: title,
	words: [app],
	when: `小程序 ${app} 提供的块`, // i18n-ignore: for the AI
	format: `代码块 ${fence}，里面是小程序自己存的状态，在 RetainNote 里打开后由它写；手写前先看已有的块里是什么样。`, // i18n-ignore: for the AI
	options: size,
	examples: [],
	mistakes: ['博客上显示的是它存的图：没在 RetainNote 里打开过就没有图'], // i18n-ignore: for the AI
	choose: [],
});
