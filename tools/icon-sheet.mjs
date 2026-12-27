// The icons drawn in src/retainnote/icons, beside lucide's of the same name: `node --experimental-strip-types
// tools/icon-sheet.mjs <out.html> [actions|objects|blocks|properties|plugins]`. Open it in a browser (light above, dark under it).
import { writeFileSync } from 'node:fs';
import { icons as lucide } from 'lucide-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { markup } from '../src/retainnote/icons/draw.ts';

const [out, only] = process.argv.slice(2);
if (!out) throw new Error('node --experimental-strip-types tools/icon-sheet.mjs <out.html> [group]');
const pascal = (name) => name.replace(/(^|-)([a-z0-9])/gu, (_all, _dash, letter) => letter.toUpperCase());
const cells = [];
for (const group of only ? [only] : ['actions', 'objects', 'blocks', 'properties', 'plugins']) {
	for (const each of Object.values(await import(`../src/retainnote/icons/${group}.ts`))) {
		if (!each?.shapes) continue;
		const theirs = lucide[pascal(each.name)];
		const before = theirs ? renderToStaticMarkup(createElement(theirs, { size: 16, strokeWidth: 1.75 })) : '';
		cells.push(`<figure><div>${[14, 16, 20, 32].map((size) => markup(each, { size })).join('')}<i>${before}</i></div><figcaption>${each.name}</figcaption></figure>`);
	}
}
const sheet = `<section>${cells.join('')}</section>`;
writeFileSync(out, `<!doctype html><meta charset="utf-8"><style>body{margin:0;font:11px system-ui}section{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px;padding:20px;color:#28292d;background:#fbfbf8}section+section{color:#e6e6e1;background:#26272b}figure{margin:0}div{display:flex;align-items:center;gap:8px;height:36px}i{display:flex;padding-left:8px;border-left:1px solid #8886;opacity:.55}figcaption{opacity:.6}</style>${sheet}${sheet}`);
console.log(`${cells.length} icons → ${out}`);
