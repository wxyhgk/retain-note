import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { hard } from '../src/retainnote/icons/outline.ts';

const root = join(import.meta.dirname, '../src/retainnote');
// Components never opt out by file or color. Document content and independently
// hosted mini-app templates do not inherit the workspace's CSS.
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).map(file => file.replaceAll('\\', '/'))
	.filter(file => file !== 'design.css' && (/\.(?:css|tsx)$/u.test(file) || /^(?:ui|sharing|panels)\/.+\.ts$/u.test(file)));
const literals = /#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\(\s*[-+.\d][^)]*\)|\b(?:bg|text|border|ring|fill|stroke)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/giu;
const fixedStyle = /(?<![\w-])(?:(?:font-size|border-(?:[\w-]+-)?radius)\s*:[^;{}]*?[\d.]+px\b|(?:transition|animation)(?:-duration|-delay)?\s*:[^;{}]*?(?<![\d.])(?:[1-9]\d*(?:\.\d+)?|0?\.\d+)m?s\b)/gu;

function code(file: string) {
	return readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//gu, comment => comment.replace(/[^\n]/gu, ' '));
}

function check(paths: string[], pattern: RegExp) {
	const errors: string[] = [];
	for (const file of paths) {
		const css = code(file);
		for (const match of css.matchAll(pattern)) {
			errors.push(file + ':' + css.slice(0, match.index).split('\n').length + ' ' + match[0]);
		}
	}
	assert.deepEqual(errors, [], 'Use design.css tokens.\n' + errors.join('\n'));
}

test('UI colors use the shared palette without exceptions', () => check(files, literals));

test('workspace styles use type, corner and motion tokens', () => {
	const styles = files.filter(file => file.endsWith('.css') && !file.startsWith('server/apps/templates/'));
	check(styles, fixedStyle);
	// Old panel skins sometimes specify bare RGB channels for rgb(var(--gray-dark)).
	check(styles, /--[\w-]+:\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(?=[;}])/gu);
});

/** Shadows and gradients a part writes itself: a shadow is one of design.css's (or none, or clear, for one that fades away);
 *  a gradient only cuts (a mask has no colour). */
function ownMaterial(css: string) {
	const found: string[] = [];
	for (const [whole, name, value] of css.matchAll(/(?<![\w-])([\w-]+)\s*:\s*([^;{}]+)/gu)) {
		if (name === 'box-shadow') {
			const plain = value.replace('!important', '').replace(/var\(--[\w-]+\)/gu, 'var').split(',').map(part => part.trim());
			if (!plain.every(part => /^(?:var|none|inherit|(?:inset )?[\w.() -]+ transparent)$/u.test(part))) found.push(whole);
		} else if (/\b(?:linear|radial|conic)-gradient\(|\bdrop-shadow\(/u.test(value) && !name.endsWith('mask-image') && !name.endsWith('mask')) found.push(whole);
	}
	return found;
}

test('components take shadows and gradients from design.css, and never its --look-… sources', () => {
	const errors: string[] = [];
	for (const file of files.filter(file => !file.startsWith('server/apps/templates/'))) {
		const text = code(file);
		if (file.endsWith('.css')) errors.push(...ownMaterial(text).map(found => file + ' ' + found));
		// Tailwind's own: shadow-(--retainnote-…), bg-(image:--retainnote-…).
		else errors.push(...[...text.matchAll(/\b(?:drop-)?shadow-\[[^\]]*\]|\bbg-(?:linear|radial|conic|gradient)[\w-]*|\bbg-\[[^\]]*gradient[^\]]*\]/gu)].map(found => file + ' ' + found[0]));
		errors.push(...[...text.matchAll(/--look-[\w-]+/gu)].map(found => file + ' ' + found[0]));
	}
	assert.deepEqual(errors, [], 'Use (or add) a --retainnote-… of design.css, part 2.\n' + errors.join('\n'));
	assert.equal(ownMaterial('a { box-shadow: 0 1px 2px var(--retainnote-line); background: linear-gradient(var(--surface), transparent); }').length, 2);
	assert.equal(ownMaterial('a { box-shadow: var(--retainnote-rim), var(--retainnote-shadow-sm) !important; mask-image: linear-gradient(currentColor, transparent); }').length, 0);
});

test('each theme gives the whole look, and nothing else gives any of it', () => {
	const css = code('design.css');
	const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
		.map(([, selector, body]) => ({ selector: selector.trim(), names: [...body.matchAll(/(--look-[\w-]+)\s*:/gu)].map(found => found[1]) }))
		.filter(block => block.names.length);
	assert.equal(blocks.length, 2, 'One block for the light, one for the dark: ' + blocks.map(block => block.selector).join(' | '));
	const [light, dark] = blocks;
	assert.match(dark.selector, /data-theme='dark'/u);
	assert.deepEqual([...dark.names].sort(), [...light.names].sort());
	assert.equal(new Set(light.names).size, light.names.length, 'A name twice.');
	const used = new Set([...css.matchAll(/var\((--look-[\w-]+)/gu)].map(found => found[1]));
	assert.deepEqual([...used].sort(), [...light.names].sort(), 'Used and not given, or given and not used.');
});

test('detect embedded sizes and delays, allow zero time and variable names', () => {
	assert.equal('border-radius: 0 6px; font-size: max(1em, 16px); animation-delay: .2s;'.match(fixedStyle)?.length, 3);
	assert.equal('transition-delay: 0ms; --retainnote-editor-font-size: 16px;'.match(fixedStyle), null);
});

test('icons are cut, not rounded: a fillet becomes a corner, a circle stays round', () => {
	assert.equal(hard('M4 4h8a3 3 0 0 1 3 3v8'), 'M4 4L12 4L15 4L15 7L15 15');
	assert.equal(hard('M4 4c0 .97.78 1.75 1.75 1.75'), 'M4 4L4 5.75L5.75 5.75');
	assert.equal(hard('M9 8h-3a3 3 0 0 0 0 6h3'), 'M9 8L6 8L3 8L3 14L6 14L9 14');
	assert.match(hard('M20.5 12A8.5 8.5 0 1 1 12 3.5'), /^M20\.5 12A8\.5/u);
});

test('icons come from icons/, not from lucide-react itself', () => {
	const around = readdirSync(root, { recursive: true, encoding: 'utf8' }).map(file => file.replaceAll('\\', '/'))
		.filter(file => /\.tsx?$/u.test(file) && !file.startsWith('icons/') && /from ['"]lucide-react['"]/u.test(code(file)));
	assert.deepEqual(around, [], 'Import them from src/retainnote/icons/index.ts.');
});
