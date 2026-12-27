import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { drawings, svgFile } from '../../../tools/icon-pack.mjs';
import { WEIGHT } from '../draw.ts';
import * as components from '../index.ts';

const root = join(import.meta.dirname, '..');
const all: { group: string; key: string; name: string; drawing: { name: string; shapes: readonly unknown[] }; components: string[] }[] = drawings();

test('an icon is drawn once, under one name', () => {
	const twice = (of: (each: (typeof all)[number]) => string) => {
		const seen = new Map<string, string>();
		return all.flatMap(each => {
			const first = seen.get(of(each));
			seen.set(of(each), first ?? each.key);
			return first ? [`${first} = ${each.key}`] : [];
		});
	};
	assert.ok(all.length > 300);
	assert.deepEqual(twice(each => each.key), []);
	assert.deepEqual(twice(each => each.name), []);
	assert.deepEqual(twice(each => JSON.stringify(each.drawing.shapes)), []);
});

test('every drawing is a component', () => {
	assert.deepEqual(all.filter(each => !each.components.length).map(each => `${each.group}.${each.key}`), []);
});

test('every drawing is a file, as it is drawn now (else: npm run icons:pack)', () => {
	assert.deepEqual(readdirSync(join(root, 'svg')).sort(), all.map(each => `${each.name}.svg`).sort());
	const old = all.filter(each => readFileSync(join(root, 'svg', `${each.name}.svg`), 'utf8').replaceAll('\r\n', '\n') !== svgFile(each.drawing));
	assert.deepEqual(old.map(each => each.name), []);
});

test('the icons have no colour of their own', () => {
	for (const each of all) assert.doesNotMatch(svgFile(each.drawing), /#[\da-f]{3,8}\b|rgb|hsl|oklch/iu, each.name);
});

test('a component takes a size, a class and a name', () => {
	const plain = renderToStaticMarkup(createElement(components.FileText));
	assert.match(plain, /class="lucide lucide-file-text"/u);
	assert.match(plain, /width="24" height="24"/u);
	assert.match(plain, new RegExp(`stroke-width="${WEIGHT.line}"`, 'u'));
	assert.match(plain, /aria-hidden="true"/u);
	const named = renderToStaticMarkup(createElement(components.FileText, { size: 14, className: 'mine', 'aria-label': 'Page' }));
	assert.match(named, /class="lucide lucide-file-text mine"/u);
	assert.match(named, /width="14" height="14"/u);
	assert.doesNotMatch(named, /aria-hidden/u);
});
