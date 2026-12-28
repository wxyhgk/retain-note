import { RUNNERS } from './run-blocks.mjs';

/** How code that runs is written, for the AI (block_guide). */
export const guide = {
	name: '能运行的代码', // i18n-ignore: for the AI
	words: ['运行代码', '运行', 'run', ...Object.keys(RUNNERS)], // i18n-ignore: for the AI
	when: '代码块上有「运行」，作者点了就在本机跑，输出写在下面', // i18n-ignore: for the AI
	format: `普通代码块，语言写 ${Object.keys(RUNNERS).join('、')}。在页面的文件夹里运行，读文件用 assets/x.csv 这样的相对路径。`, // i18n-ignore: for the AI
	options: [],
	examples: [{ says: 'Python', markdown: '```python\nprint(sum(range(10)))\n```' }], // i18n-ignore: for the AI
	mistakes: ['不要自己编 ```output title="运行结果"：那是运行后 RetainNote 写的，再运行会被换掉'], // i18n-ignore: for the AI
	choose: ['读者要在页面里操作的用交互模块（博客上也能用）'], // i18n-ignore: for the AI
};
