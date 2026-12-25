import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const root = join(import.meta.dirname, '../src/retainnote');
const exceptions = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/ui-colors.json'), 'utf8')) as Record<string, string[]>;
// Include new CSS and React components automatically. Only the palette can introduce a literal.
// Masking and syntax highlighting predate this rule. Keep their literal budgets file-specific.
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).map(file => file.replaceAll('\\', '/'))
	.filter(file => file !== 'design.css' && (/\.(?:css|tsx)$/u.test(file) || /^(?:ui|sharing)\/.+\.ts$/u.test(file)));
const literals = /#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\(\s*[-+.\d][^)]*\)|\b(?:bg|text|border|ring|fill|stroke)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/giu;
const fixedStyle = /(?:font-size|border-radius|border-[\w-]+-radius)\s*:\s*\d+(?:\.\d+)?px\b|(?:transition|animation)(?:-duration)?\s*:[^;{}]*\d+m?s\b/gu;
const strict = new Set(['ai/panel/workbench-chat.css', 'shell/workbench-nav.css', 'shell/dialogs/finder.css', 'sharing/sharing.css']);

function code(file: string) {
	return readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//gu, comment => comment.replace(/[^\n]/gu, ' '));
}

test('new UI colors use the shared palette', () => {
	const errors: string[] = [];
	for (const file of files) {
		const remaining = [...(exceptions[file] ?? [])];
		const css = code(file);
		for (const match of css.matchAll(literals)) {
			const at = remaining.indexOf(match[0]);
			if (at !== -1) remaining.splice(at, 1);
			else errors.push(file + ':' + css.slice(0, match.index).split('\n').length + ' ' + match[0]);
		}
		if (remaining.length) errors.push(file + ' remove retired exceptions: ' + remaining.join(', '));
	}
	assert.deepEqual(errors, [], 'Use design.css tokens. Remove retired literals from tests/fixtures/ui-colors.json.\n' + errors.join('\n'));
});

test('navigation, session bars, finder and sharing use type, corner and motion tokens', () => {
	for (const file of strict) {
		assert.ok(files.includes(file), file);
		assert.equal(exceptions[file], undefined, file);
		assert.deepEqual(code(file).match(fixedStyle) ?? [], [], file);
	}
});
