// The icon pack out of packages/icons: `npm run icons:pack`. Writes packages/icons/svg/ (a file each, in git), and in
// packages/icons/dist/ (not in git) preview.html and retainnote-icons.zip: the SVG files, the React components built to
// plain JavaScript, the preview, the licence. Nothing is published anywhere.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import * as actions from '@blog/icons/actions.ts';
import * as blocks from '@blog/icons/blocks.ts';
import { component, markup, WEIGHT } from '@blog/icons/draw.ts';
import * as objects from '@blog/icons/objects.ts';
import * as plugins from '@blog/icons/plugins.ts';
import * as properties from '@blog/icons/properties.ts';

const root = join(import.meta.dirname, '../packages/icons');
const groups = { actions, objects, blocks, properties, plugins };
const TITLES = { actions: '动作', objects: '东西和状态', blocks: '编辑器', properties: '数据库', plugins: '插件' };

/** An icon as a file by itself: no class, no React, its colour the text's around it. */
export const svgFile = (drawing) => `${markup(drawing).replace(/ class="[^"]*"/u, '').replace(' aria-hidden="true"', '')}\n`;

/** Every drawing: its name (its file's), its group, its components' names. */
export function drawings() {
	const index = readFileSync(join(root, 'index.ts'), 'utf8');
	const components = Object.groupBy([...index.matchAll(/^export const (\w+) = .*component\((\w+\.\w+)\);$/gmu)], (each) => each[2]);
	return Object.entries(groups).flatMap(([group, all]) => Object.entries(all).filter(([, each]) => each?.shapes)
		.map(([key, drawing]) => ({ group, key, drawing, name: drawing.name, components: (components[`${group}.${key}`] ?? []).map((each) => each[1]) })));
}

function preview(all) {
	const cell = ({ name, components, drawing }) => `<button type="button" data-find="${name} ${components.join(' ').toLowerCase()}" data-component="${components[0]}">${markup(drawing, { size: 32 })}<span>${name}</span></button>`;
	const sections = Object.keys(groups).map((group) => {
		const own = all.filter((each) => each.group === group);
		return `<section><h2>${TITLES[group]} <small>${own.length}</small></h2><div class="grid">${own.map(cell).join('')}</div></section>`;
	}).join('\n');
	return `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>RetainNote 图标</title>
<style>
:root { color-scheme: light; --paper: #fff; --ink: #28292d; --quiet: #6b6c70; --line: #dcdcd8; --hover: #f1f1ee; --size: 24px; }
:root.dark { color-scheme: dark; --paper: #1a1b1e; --ink: #ecece8; --quiet: #9b9ca0; --line: #3a3b40; --hover: #2a2b2f; }
* { box-sizing: border-box; }
body { margin: 0; color: var(--ink); background: var(--paper); font: 14px/1.5 system-ui, sans-serif; }
header { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 14px 24px; background: var(--paper); border-bottom: 1px solid var(--line); }
h1 { margin: 0 auto 0 0; font-size: 16px; }
h2 { margin: 28px 0 10px; font-size: 14px; }
small, #said { color: var(--quiet); font-weight: 400; }
main { padding: 0 24px 48px; }
input, select, header button { height: 32px; padding: 0 10px; color: inherit; background: transparent; border: 1px solid var(--line); border-radius: 4px; font: inherit; }
input { width: 220px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(116px, 1fr)); gap: 4px; }
.grid button { display: grid; justify-items: center; align-content: center; gap: 8px; height: 92px; padding: 6px; color: inherit; background: transparent; border: 1px solid transparent; border-radius: 4px; font: inherit; cursor: pointer; }
.grid button:hover { background: var(--hover); }
:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; }
.grid svg { width: var(--size); height: var(--size); }
.grid span { max-width: 100%; overflow: hidden; color: var(--quiet); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
[hidden] { display: none !important; }
</style>
<header><h1>RetainNote 图标 <small>${all.length}</small></h1>
<output id="said" aria-live="polite"></output>
<input id="find" type="search" placeholder="按名字找" aria-label="按名字找">
<select id="size" aria-label="大小"><option>14</option><option>16</option><option>20</option><option selected>24</option><option>32</option><option>48</option></select>
<select id="copy" aria-label="点一下复制什么"><option value="svg">点一下复制 SVG</option><option value="component">点一下复制组件名</option></select>
<button id="theme" type="button">明 / 暗</button></header>
<main>${sections}<p id="none" hidden>没有叫这个名字的图标。</p></main>
<script>
const $ = (id) => document.getElementById(id);
const root = document.documentElement;
root.classList.toggle('dark', matchMedia('(prefers-color-scheme: dark)').matches);
$('theme').onclick = () => root.classList.toggle('dark');
$('size').onchange = () => root.style.setProperty('--size', $('size').value + 'px');
$('find').oninput = () => {
	const word = $('find').value.trim().toLowerCase();
	for (const section of document.querySelectorAll('section')) {
		const cells = [...section.querySelectorAll('.grid button')];
		for (const cell of cells) cell.hidden = !cell.dataset.find.includes(word);
		section.hidden = cells.every((cell) => cell.hidden);
	}
	$('none').hidden = [...document.querySelectorAll('section')].some((section) => !section.hidden);
};
async function copy(text) {
	try { await navigator.clipboard.writeText(text); return true; } catch {
		const field = document.body.appendChild(Object.assign(document.createElement('textarea'), { value: text }));
		field.select();
		const done = document.execCommand('copy');
		field.remove();
		return done;
	}
}
document.querySelector('main').onclick = async (event) => {
	const cell = event.target.closest('.grid button');
	if (!cell) return;
	const svg = cell.querySelector('svg').cloneNode(true);
	for (const name of ['class', 'aria-hidden']) svg.removeAttribute(name);
	svg.setAttribute('width', 24); svg.setAttribute('height', 24);
	const name = cell.querySelector('span').textContent;
	const done = await copy($('copy').value === 'svg' ? svg.outerHTML : cell.dataset.component);
	$('said').textContent = done ? '已复制 ' + name : '没能复制 ' + name;
};
</script></html>
`;
}

/** The components as one module of plain JavaScript, and its types. Each icon is its data alone, so a bundler takes the ones used. */
function components(all) {
	const index = readFileSync(join(root, 'index.ts'), 'utf8');
	const drawn = all.flatMap((each) => each.components.map((name) => `export const ${name} = /* @__PURE__ */ component(${JSON.stringify(each.drawing)});`));
	const aliases = [...index.matchAll(/^export const (\w+) = (\w+);$/gmu)].map(([, name, of]) => `export { ${of} as ${name} };`);
	const code = `import { createElement, forwardRef } from 'react';\n\nconst WEIGHT = ${JSON.stringify({ line: WEIGHT.line })};\n${component}\n\n${[...drawn, ...aliases].join('\n')}\n`;
	const names = [...index.matchAll(/^export const (\w+)/gmu)].map((each) => each[1]);
	const types = `import type { ForwardRefExoticComponent, RefAttributes, SVGProps } from 'react';\n\nexport type IconProps = Omit<SVGProps<SVGSVGElement>, 'ref'> & { size?: number | string };\nexport type IconType = ForwardRefExoticComponent<IconProps & RefAttributes<SVGSVGElement>>;\n\n${names.map((name) => `export declare const ${name}: IconType;`).join('\n')}\n`;
	return { code, types };
}

async function pack() {
	const all = drawings();
	rmSync(join(root, 'svg'), { recursive: true, force: true });
	mkdirSync(join(root, 'svg'));
	mkdirSync(join(root, 'dist'), { recursive: true });
	for (const { name, drawing } of all) writeFileSync(join(root, 'svg', `${name}.svg`), svgFile(drawing));
	const page = preview(all);
	writeFileSync(join(root, 'dist/preview.html'), page);

	const { default: JSZip } = await import('jszip');
	const { code, types } = components(all);
	const archive = new JSZip();
	const zip = archive.folder('retainnote-icons');
	for (const file of readdirSync(join(root, 'svg'))) zip.file(`svg/${file}`, readFileSync(join(root, 'svg', file)));
	zip.file('preview.html', page);
	zip.file('index.js', code);
	zip.file('index.d.ts', types);
	zip.file('LICENSE', readFileSync(join(root, '../../LICENSE')));
	zip.file('README.md', `# RetainNote 图标\n\n${all.length} 个图标，MIT 许可。双击 \`preview.html\` 看全部、按名字找、点一下复制。\n\n- \`svg/\`：一个图标一个文件，24×24，颜色跟着文字走（\`currentColor\`）。\n- React：\`import { FileText } from 'retainnote-icons'\`，\`<FileText size={16} />\`。\n`);
	zip.file('package.json', `${JSON.stringify({ name: 'retainnote-icons', version: '1.0.0', description: 'The icons of RetainNote', license: 'MIT', type: 'module', sideEffects: false, exports: { '.': { types: './index.d.ts', default: './index.js' }, './svg/*': './svg/*' }, peerDependencies: { react: '>=18' } }, null, 2)}\n`);
	writeFileSync(join(root, 'dist/retainnote-icons.zip'), await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
	console.log(`${all.length} icons → packages/icons/svg, packages/icons/dist/preview.html, packages/icons/dist/retainnote-icons.zip`);
}

if (process.argv[1] === import.meta.filename) await pack();
