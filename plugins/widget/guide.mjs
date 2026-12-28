import { shownHeight, shownWidth } from '@blog/markdown/widgets/fence-size.mjs';

/** How a widget is written, for the AI (block_guide). */
export const guide = {
	name: '交互模块', // i18n-ignore: for the AI
	words: ['互动', '交互', '模块', '动画', '画布', '滑块', '图表', 'canvas', 'interactive', 'chart', 'svg'], // i18n-ignore: for the AI
	when: '自己写 HTML/CSS/JS：带滑块的演示、自绘图表、动画。没有自带的块能做时才用', // i18n-ignore: for the AI
	format: '代码块 widget，里面是 HTML（不用写 html、head、body），或只写一行 @file ./assets/x.html。有脚本就在沙盒框里运行，没脚本就直接画在页面里。', // i18n-ignore: for the AI
	options: [
		{ name: 'title', in: 'fence', values: '显示在下面的标题，带引号', ok: () => true }, // i18n-ignore: for the AI
		{ name: 'height', in: 'fence', values: '40–2000，载入前先占的像素高，默认 240；之后跟着内容变高', ok: (value) => /^\d+$/u.test(value) && Number(value) >= 40 && Number(value) <= 2000 }, // i18n-ignore: for the AI
		{ name: 'fixed-height', in: 'fence', values: '80–2000，固定的像素高，里面超出就滚动；要用 100vh 撑满就写它，不写时框跟着内容变高，100vh 没有意义', ok: (value) => shownHeight(value) > 0 }, // i18n-ignore: for the AI
		{ name: 'width', in: 'fence', values: '20%–99%，要带 %', ok: (value) => shownWidth(value) > 0 }, // i18n-ignore: for the AI
	],
	inside: [
		'颜色用页面的 CSS 变量：var(--ink) 文字、var(--muted) 次要文字、var(--line) 边线、var(--surface) 底色，明暗主题自动跟着变', // i18n-ignore: for the AI
		"note.theme、note.onTheme(fn) 明暗；note.color('ink') 取颜色；await note.file('assets/data.csv') 读本页 assets/ 或 img/ 里的文件；note.ask('…') 替读者问 AI；note.tell(值) 把当前状态交给 AI，之后在 note.state", // i18n-ignore: for the AI
	],
	examples: [
		{ says: '滑块', markdown: '```widget title="平方" height=80\n<label>x <input id="x" type="range" max="10" value="3"></label> x² = <output id="y">9</output>\n<script>\nx.oninput = () => { y.value = x.value ** 2; };\n</script>\n```' }, // i18n-ignore: for the AI
	],
	mistakes: [
		'写死像素宽，窄屏横向溢出：用 width:100%、max-width，缩到 320px 也不能横向滚动', // i18n-ignore: for the AI
		'外部脚本不写版本号：写成 https://cdn.jsdelivr.net/npm/包@1.2.3/…', // i18n-ignore: for the AI
		'用 fetch 读本页的文件：沙盒里读不到，用 note.file', // i18n-ignore: for the AI
		'写完没验：用 check_widgets 运行一遍', // i18n-ignore: for the AI
	],
	choose: ['分子用分子块，反应能量图用 energy，视频用 video，网页用 embed，流程不需要交互的用表格、图片、公式'], // i18n-ignore: for the AI
};
