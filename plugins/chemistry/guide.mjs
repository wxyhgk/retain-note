import { fenceOption, shownHeight, shownWidth } from '@blog/markdown/widgets/fence-size.mjs';
import { checkMolecule } from '@blog/science/parsers/molecule-check.ts';
import { parseMoleculeBlock } from '@blog/science/parsers/molecule-block.ts';
import { MAX_SCIENCE_FILE_BYTES, scienceFileText, scienceFileTooLarge } from '@blog/science/parsers/resource-text.ts';

/** How a molecule is written, for the AI (block_guide). */
export const guide = {
	name: '分子', // i18n-ignore: for the AI
	words: ['化学', '化学分子', '分子结构', '三维分子', '轨道', 'molecule', 'chemistry', 'structure', 'orbital', 'pdb', '轨迹', 'trajectory'], // i18n-ignore: for the AI
	when: '显示分子结构、轨迹、轨道：二维结构式、能转动缩放的三维结构', // i18n-ignore: for the AI
	format: '代码块，语言是格式名，里面放结构。二维（RDKit）：smiles、sdf-2d、mol-2d。三维（鼠标能转、能缩放）：xyz、gjf、com、cube、xyz-3d、sdf-3d、mol-3d、cube-3d。sdf、mol 看 z 坐标自动选二维或三维。xyz：第一行原子个数，第二行说明，然后每行「元素 x y z」（Å）；多帧接着写就是轨迹。', // i18n-ignore: for the AI
	options: [
		{ name: 'height', in: 'fence', values: '80–2000 的像素数，如 360；只对三维有用', ok: (value) => shownHeight(value) > 0 }, // i18n-ignore: for the AI
		{ name: 'width', in: 'fence', values: '20%–99%，占正文宽度，要带 %；只对三维有用，不写就和正文一样宽', ok: (value) => shownWidth(value) > 0 }, // i18n-ignore: for the AI
	],
	examples: [
		{ says: '三维，拖动旋转', markdown: '```xyz height=360 width=60%\n3\nwater\nO  0.0000  0.0000  0.1173\nH  0.0000  0.7572 -0.4692\nH  0.0000 -0.7572 -0.4692\n```' }, // i18n-ignore: for the AI
		{ says: '二维结构式', markdown: '```smiles\nCC(=O)Oc1ccccc1C(=O)O\n```' }, // i18n-ignore: for the AI
		{ says: '画文章里的结构文件（.xyz、.sdf、.mol、.smi、.gjf、.cube）', markdown: '```xyz height=360\n@file ./assets/water.xyz\n```' }, // i18n-ignore: for the AI
		{ says: '轨道、密度：cube 文件放进 assets/', markdown: '```cube height=420\n@file ./assets/homo.cube\n```' }, // i18n-ignore: for the AI
	],
	mistakes: [
		'xyz 第一行的原子个数和下面的行数不一致；漏了第二行说明', // i18n-ignore: for the AI
		'sdf、mol 开头固定三行（名称、程序、备注，可以空着），第 4 行是计数行，坐标按固定列宽对齐。三维只认 V2000', // i18n-ignore: for the AI
		'@file 要单独一行，文件在 assets/ 或 img/ 里，不超过 8 MB；三维最多 4000 个原子；语言要和文件内容一致（.smi 用 smiles）。smiles 和二维的 sdf 里有多个结构时只画第一个；xyz 里首尾相接写多帧（各帧原子一样）就是轨迹，下面有播放和拖动条', // i18n-ignore: for the AI
		'不认 pdb、mol2、cif：先转成 xyz 或 sdf。gjf 只认笛卡尔坐标。没有 title 参数，说明写在块外面', // i18n-ignore: for the AI
	],
	choose: [
		'显示一个或几个分子就用它，不要在交互模块里自己写分子查看器。一块只放一个结构', // i18n-ignore: for the AI
		'几十上百个分子要翻看、筛选：写一个交互模块，数据放 assets/，图先生成好（二维结构图），模块里只管列表和筛选；挑出来细看的再用分子块', // i18n-ignore: for the AI
		'叠加比较两个结构用 compare；Gaussian、ORCA 输出用 qc；要算用 job；反应能垒用 energy', // i18n-ignore: for the AI
	],
};

const SAY = {
	file: (path) => `文章里的文件 ./${path}`, // i18n-ignore: for the AI
	noFile: (path) => `读不出来：./${path} 不在文章里`, // i18n-ignore: for the AI
	flat: 'height、width 只对三维的有用，二维的不起作用', // i18n-ignore: for the AI
};

/** What preview_page says of one: the atoms counted, whether it is drawn, and why not. */
export async function preview(node, article) {
	const language = node.lang.toLowerCase();
	const name = `分子（${language}）`; // i18n-ignore: for the AI
	const broken = (reason, line) => `${name}读不出来：${line ? `第 ${line} 行：` : ''}${reason}`; // i18n-ignore: for the AI
	let block;
	try {
		block = parseMoleculeBlock(language, node.value);
	} catch (error) {
		return [broken(error.message)];
	}
	const path = block.resource.kind === 'file' ? block.resource.path.slice(2) : null;
	let source = node.value;
	const has = [];
	if (path) {
		const file = await article.file(path);
		if (!file) return [`${name}${SAY.noFile(path)}`];
		has.push(SAY.file(path));
		// Read as the page reads it (@blog/science/browser/resource-context.ts).
		try {
			if (file.size > MAX_SCIENCE_FILE_BYTES) throw scienceFileTooLarge();
			source = scienceFileText(await file.bytes());
		} catch (error) {
			return [broken(error.message), ...has];
		}
	}
	const { view, drawn, atoms, frames, problem, line, note } = checkMolecule(language, source, path ? { named: block.resource.path } : {});
	if (view === '2d' && (fenceOption(node.meta, 'height') || fenceOption(node.meta, 'width'))) has.push(SAY.flat);
	if (note) has.push(note);
	const doubt = problem ? `${line ? `第 ${line} 行：` : ''}${problem}` : ''; // i18n-ignore: for the AI
	if (drawn === 'no') return [broken(problem, line), ...has];
	const counted = atoms ? `，${atoms} 个原子${frames > 1 ? `，${frames} 帧` : ''}` : ''; // i18n-ignore: for the AI
	const answer = drawn === 'yes' ? '能画，三维' : doubt ? '多半画不出来' : '二维，能不能画出来要在页面里看'; // i18n-ignore: for the AI
	return [`${name}${counted}，${answer}`, ...(doubt ? [doubt] : []), ...has];
}
