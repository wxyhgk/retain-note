/** How two structures are compared, for the AI (block_guide). */
export const guide = {
	name: '结构比较', // i18n-ignore: for the AI
	words: ['叠加', 'rmsd', '比较结构', 'overlay', 'align'], // i18n-ignore: for the AI
	when: '把两个结构叠在一起看差别：RMSD、变化大的键长', // i18n-ignore: for the AI
	format: '代码块 compare，正好两行 @file ./assets/…（.xyz、.log、.out），第一个是参照。', // i18n-ignore: for the AI
	options: [],
	examples: [{ says: '两个结构', markdown: '```compare\n@file ./assets/reference.xyz\n@file ./assets/target.xyz\n```' }], // i18n-ignore: for the AI
	mistakes: ['两个结构的原子个数和顺序要一样', '文件只能在 assets/ 里，坐标不能直接写在块里'], // i18n-ignore: for the AI
	choose: ['只显示一个结构用分子块'], // i18n-ignore: for the AI
};
