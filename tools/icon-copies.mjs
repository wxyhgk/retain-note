// The icons written out where no module is imported (a stylesheet's mask, a plugin's own string): each is a copy of one in
// packages/icons, written there by `node --experimental-strip-types tools/icon-copies.mjs`. After a change to the
// icons run it again; tests/design.test.ts fails while a copy is behind.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as actions from '@blog/icons/actions.ts';
import * as blocks from '@blog/icons/blocks.ts';
import { block, body, markup, WEIGHT } from '@blog/icons/draw.ts';
import * as objects from '@blog/icons/objects.ts';
import * as plugins from '@blog/icons/plugins.ts';

const root = join(import.meta.dirname, '..');
/** The shapes alone, for an `<svg>` of the file's own. */
const shapes = (drawing) => markup(drawing).replace(/^<svg[^>]*>|<\/svg>$/gu, '');
/** What closes the hole of an icon that is on is not the block's (a bookmark's in the / menu). */
const off = ({ name, shapes: all }) => ({ name, shapes: all.filter(([, attrs]) => attrs.fill) });
const outline = (drawing) => drawing.shapes.map(([, attrs]) => attrs.d).join('');
const mask = (drawing) => `<path fill-rule='evenodd' d='${outline(drawing)}'/>`.replaceAll('<', '%3C').replaceAll('>', '%3E');
/** A chevron as a mask: a line, so its width is written with it. */
const lineMask = (drawing) => `stroke-width='${WEIGHT.line}'%3E%3Cpath d='${outline(drawing)}'/%3E`;

/** `at`: what comes before the copy, the copy, what comes after it. Every place it is found has the same one. */
const iconOf = (file, name, drawing, options) => ({ file, at: new RegExp(`(const ${name} =\\s+')(<svg[^\\n]*?</svg>)(')`, 'gu'), text: markup(drawing, options) });
const inMark = (name, drawing) => ({ file: 'packages/editor-kit/inline-marks.ts', at: new RegExp(`(name: '${name}'[\\s\\S]*?icon: svg\\(')([^']*)('\\))`, 'gu'), text: shapes(drawing) });
const fileCard = (kind, drawing) => ({ file: 'packages/markdown/files/file-cards.css', at: new RegExp(`(\\[data-file-kind="${kind}"\\][^%]*%3Csvg [^%]*%3E)(.*?)(%3C/svg%3E)`, 'gu'), text: mask(drawing) });
/** Every mask of a page in a stylesheet (the page before a link to it). */
const pageMask = (file) => ({ file, at: /(viewBox='0 0 24 24' fill='(?:black|%23[\da-f]+)'%3E)(%3Cpath fill-rule='evenodd' d='M4 1\.75[^']*'\/%3E)(%3C\/svg%3E)/gu, text: mask(objects.fileText) });

export const copies = [
	inMark('underline', blocks.underline),
	inMark('highlight', blocks.highlight),
	inMark('superscript', blocks.superscript),
	inMark('subscript', blocks.subscript),
	inMark('keyboard', objects.keyboard),
	{ file: 'packages/editor-kit/color-marks.ts', at: /(const ICON = `<svg [^>]*>)(.*?)(<\/svg>`)/gu, text: shapes(blocks.colour) },
	{ file: 'packages/editor-kit/blocks/table-grow.ts', at: /(const PLUS =\s+'<svg [^>]*>)(.*?)(<\/svg>')/gu, text: shapes(actions.plus) },
	{ file: 'packages/editor-kit/blocks/columns-block.ts', at: /(const GRIP = '<svg [^>]*>)(.*?)(<\/svg>')/gu, text: shapes(actions.gripVertical) },
	{ file: 'packages/editor-kit/blocks/block-stage.ts', at: /(const POINT_ICON = '<svg [^>]*>)(.*?)(<\/svg>')/gu, text: shapes(actions.mousePointerClick) },
	iconOf('packages/editor-kit/blocks/callout-block.ts', 'NO_ICON', objects.smile),
	{ file: 'packages/editor-kit/blocks/callout-block.ts', at: /(arrow\.innerHTML = '<svg [^>]*>)(.*?)(<\/svg>')/gu, text: shapes(actions.chevronRight) },
	{ file: 'packages/editor-kit/blocks/blocks.css', at: /(fill='none' stroke='black' )(stroke-width=.*?)(%3C\/svg%3E)/gu, text: lineMask(actions.chevronDown) },
	fileCard('file', objects.file),
	fileCard('pdf', objects.fileText),
	fileCard('text', objects.fileText),
	fileCard('image', objects.fileImage),
	fileCard('video', objects.fileVideo),
	fileCard('audio', objects.fileAudio),
	fileCard('table', objects.fileSpreadsheet),
	fileCard('code', objects.fileCode),
	fileCard('archive', objects.fileArchive),
	fileCard('data', objects.fileChart),
	pageMask('src/retainnote/page/retainnote-page.css'),
	pageMask('src/retainnote/ai/ai-panel.css'),
	// A line bookmarked: the ribbon whole.
	{ file: 'src/retainnote/reading/reading.css', at: /(viewBox='0 0 24 24'[^%]*%3E)(%3Cpath d='M4\.5 [^']*'\/%3E)(%3C\/svg%3E)/gu, text: `%3Cpath d='${block(body.ribbon)[1].d}'/%3E` },
	iconOf('plugins/bookmark/retainnote.ts', 'ICON', off(objects.bookmark)),
	{ file: 'plugins/bookmark/link-mention.ts', at: /(const GLOBE =\s+'<svg [^>]*>)(.*?)(<\/svg>')/gu, text: shapes(objects.globe) },
	iconOf('plugins/chemistry/science-slash-menu.ts', 'scienceSlashIcon', objects.flaskConical),
	iconOf('plugins/qc/retainnote.ts', 'ICON', objects.fileChart),
	iconOf('plugins/widget/retainnote.ts', 'ICON', plugins.widget),
	{ file: 'plugins/widget/widget-host.ts', at: /(const EXPAND_ICON = '<svg [^>]*>)(.*?)(<\/svg>')/gu, text: shapes(actions.maximize2) },
	iconOf('plugins/embed/retainnote.ts', 'ICON', plugins.embed),
	iconOf('plugins/mermaid/retainnote.ts', 'ICON', objects.network),
	{ file: 'plugins/mermaid/diagram.ts', at: /(const EXPAND_ICON = '<svg [^>]*>)(.*?)(<\/svg>')/gu, text: shapes(actions.maximize2) },
	{ file: 'plugins/mermaid/diagram-blocks.ts', at: /(const PICTURE_ICON = '<svg [^>]*>)(.*?)(<\/svg>')/gu, text: shapes(objects.image) },
	{ file: 'plugins/mermaid/diagram-blocks.ts', at: /(const BOTH_ICON = '<svg [^>]*>)(.*?)(<\/svg>')/gu, text: shapes(actions.columns2) },
	{ file: 'plugins/mermaid/diagram-blocks.ts', at: /(const CODE_ICON = '<svg [^>]*>)(.*?)(<\/svg>')/gu, text: shapes(objects.codeXml) },
	iconOf('plugins/energy/retainnote.ts', 'ICON', plugins.energy),
	iconOf('plugins/video/retainnote.ts', 'ICON', plugins.video),
	iconOf('plugins/compare/retainnote.ts', 'ICON', plugins.compare),
	iconOf('plugins/app-blocks/retainnote.ts', 'ICON', plugins.appBlocks),
	iconOf('plugins/job/retainnote.ts', 'ICON', plugins.job),
	iconOf('plugins/word-count/retainnote.ts', 'CHART_ICON', plugins.wordCount),
];

/** What is wrong with a copy: not found, or not the icon as it is now; '' when it is. `write`: made so. */
export function check({ file, at, text }, write = false) {
	const source = readFileSync(join(root, file), 'utf8');
	const found = [...source.matchAll(at)];
	if (!found.length) return `${file}: no icon where one was (${at.source})`;
	if (found.every((each) => each[2] === text)) return '';
	if (write) writeFileSync(join(root, file), source.replace(at, (_all, before, _old, after) => before + text + after));
	return `${file}: an old copy`;
}

if (process.argv[1] === import.meta.filename) {
	const said = copies.map((copy) => check(copy, true)).filter(Boolean);
	console.log(said.length ? said.map((line) => line.replace('an old copy', 'written')).join('\n') : `${copies.length} copies, all as they should be`);
	if (said.some((line) => line.includes('no icon'))) process.exitCode = 1;
}
