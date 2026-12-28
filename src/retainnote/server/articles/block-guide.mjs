import { CORE_GUIDES } from './core-block-guides.mjs';
import { pluginBlocks } from './markdown-pipeline.mjs';

/**
 * How each kind of block is written, for an AI about to write one (block_guide): the core's (core-block-guides.mjs) and
 * each plugin's, which its build.mjs registers with the block (`guide`; one the author installed too). No plugin's
 * browser code is loaded.
 */

/** Names said when there is none by the one asked. */
const NEAREST = 5;

const SAY = {
	how: '用 kind 查一种的写法：名字或代码块语言都行（分子、xyz、表格）。有自带的块就用，不要自己写交互模块。', // i18n-ignore: for the AI
	none: (kind) => `没有「${kind}」这种块。名字接近的在 nearest 里；不给 kind 就列出全部。`, // i18n-ignore: for the AI
	unknownOption: (name, known) => `参数 ${name} 不认识，不起作用；${known.length ? `能写的：${known.join('、')}` : '这种块没有参数'}`, // i18n-ignore: for the AI
	misplaced: (name, place) => `参数 ${name} 写错了地方，不起作用：要写在${place === 'fence' ? ' ``` 那一行，写成 ' + name + '=值' : '块里单独一行，写成 ' + name + ': 值'}`, // i18n-ignore: for the AI
	badValue: (name, value, values) => `参数 ${name}=${value} 写得不对，不起作用；要写 ${values}`, // i18n-ignore: for the AI
	untold: '插件没有提供写法说明', // i18n-ignore: for the AI
};

/** Every kind: its guide, and the fences it is written with. */
export function blockGuides() {
	return [
		...CORE_GUIDES.map((guide) => ({ guide, fences: guide.fences ?? [] })),
		...pluginBlocks.map((block) => ({
			guide: block.guide ?? { name: block.name, when: SAY.untold, format: SAY.untold, options: [], examples: [], mistakes: [], choose: [] },
			fences: [block.fence].flat(),
			block,
		})),
	];
}

const plain = (text) => String(text ?? '').trim().replace(/^`+/u, '').toLowerCase().replace(/[\s_-]+/gu, '');
const namesOf = ({ guide, fences }) => [guide.name, ...fences, ...(guide.words ?? [])].map(plain);

/** How alike two names are, 0–1: the pairs of letters they share. */
function alike(one, other) {
	const pairs = (text) => new Set(text.length < 2 ? [text] : Array.from({ length: text.length - 1 }, (_, index) => text.slice(index, index + 2)));
	const [left, right] = [pairs(one), pairs(other)];
	return (2 * [...left].filter((pair) => right.has(pair)).length) / (left.size + right.size);
}

/** How near a kind's names are to `asked`: one within the other before those merely alike. */
const nearness = (kind, asked) => Math.max(...namesOf(kind).map((name) => {
	const [short, long] = name.length < asked.length ? [name, asked] : [asked, name];
	return short.length > 1 && long.includes(short) ? 1 + short.length / long.length : alike(name, asked);
}));

function told({ guide, fences }) {
	return {
		name: guide.name,
		...(fences.length ? { fences } : {}),
		when: guide.when,
		format: guide.format,
		...(guide.options.length ? { options: guide.options.map(({ name, in: place, values }) => `${name}${place === 'fence' ? '=（写在 ``` 那一行）' : ': （写在块里，一行一个）'}${values}`) } : {}), // i18n-ignore: for the AI
		...(guide.inside ? { inside: guide.inside } : {}),
		examples: guide.examples,
		mistakes: guide.mistakes,
		choose: guide.choose,
	};
}

/** The list of all, one kind's guide, or the nearest names. */
export function blockGuide(kind) {
	const kinds = blockGuides();
	const asked = plain(kind);
	if (!asked) {
		return { how: SAY.how, kinds: kinds.map(({ guide, fences }) => `${guide.name}${fences.length ? `（${fences.join('、')}）` : ''}：${guide.when}`) }; // i18n-ignore: for the AI
	}
	const found = kinds.find(({ guide }) => plain(guide.name) === asked)
		?? kinds.find(({ fences }) => fences.map(plain).includes(asked))
		?? kinds.find((each) => namesOf(each).includes(asked));
	if (found) return told(found);
	const near = kinds.map((each) => ({ name: each.guide.name, score: nearness(each, asked) })).filter(({ score }) => score > 0).sort((left, right) => right.score - left.score);
	return { problem: SAY.none(String(kind).trim()), nearest: near.slice(0, NEAREST).map(({ name }) => name) };
}

/**
 * What a block's parameters say that its guide does not know, or that is not a value it takes: such a one does nothing
 * when it is drawn, and nothing says so.
 */
export function optionProblems(guide, node) {
	const written = [
		...[...String(node.meta ?? '').matchAll(/([\w-]+)=(?:"([^"]*)"|'([^']*)'|(\S+))/gu)].map(([, name, ...values]) => ({ place: 'fence', name: name.toLowerCase(), value: values.find((value) => value !== undefined) })),
		...(guide.options.some(({ in: place }) => place === 'line') ? [...node.value.matchAll(/^([a-z]+):[ \t]*(.*)$/gmu)].map(([, name, value]) => ({ place: 'line', name, value: value.trim() })).filter(({ value }) => !value.startsWith('//')) : []),
	];
	return written.flatMap(({ place, name, value }) => {
		const option = guide.options.find((each) => each.name === name);
		if (!option) return [SAY.unknownOption(name, guide.options.map((each) => each.name))];
		if (option.in !== place) return [SAY.misplaced(name, option.in)];
		return option.ok && !option.ok(value) ? [SAY.badValue(name, value, option.values)] : [];
	});
}

/** The kind a fence is, or null when it is plain code. */
export function guideOfFence(language) {
	const asked = String(language ?? '').trim().toLowerCase();
	return asked ? blockGuides().find(({ fences }) => fences.includes(asked)) ?? null : null;
}
