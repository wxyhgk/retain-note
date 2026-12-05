import assert from 'node:assert/strict';
import test from 'node:test';

import { clampY, draggedY, isWebAddress, presetFileName } from '../src/retainnote/pages/header/cover-position.ts';
import { addZhKeywords, firstEmoji, hexKey, suffixes, type EmojiMartData, type ZhKeywords } from '../src/retainnote/pages/header/emoji-search.ts';

// The page's cover and icon, apart from drawing them (pages/header/; from Ramet: PageCover.tsx, emoji-search.test.ts).

test('a drag down shows more of the cover’s top; within 0–100; a picture no taller than its box does not move', () => {
	const natural = { width: 1920, height: 1280 };
	const box = { width: 960, height: 280 };
	// Shown 960 × 640: 360 to move over.
	assert.equal(draggedY(50, 36, natural, box), 40);
	assert.equal(draggedY(50, -36, natural, box), 60);
	assert.equal(draggedY(50, 1000, natural, box), 0);
	assert.equal(draggedY(50, -1000, natural, box), 100);
	assert.equal(draggedY(30, 50, { width: 1920, height: 400 }, box), 30);
	assert.equal(draggedY(30, 50, { width: 0, height: 0 }, box), 30);
	assert.equal(clampY(-3), 0);
	assert.equal(clampY(120), 100);
});

test('a cover’s link is http(s); the gallery’s are named cover-<name>.webp in img/', () => {
	assert.equal(isWebAddress('https://example.com/a.jpg'), true);
	assert.equal(isWebAddress(' http://example.com/a '), true);
	assert.equal(isWebAddress('file:///etc/passwd'), false);
	assert.equal(isWebAddress('example.com/a.jpg'), false);
	assert.equal(presetFileName('dolomites'), 'cover-dolomites.webp');
});

/** emoji-mart's search as it is (node_modules/emoji-mart/dist/module.js): the start of a comma-separated word. */
function matches(keywords: string[], query: string): boolean {
	return `,${keywords.map((word) => word.toLowerCase()).join(',')}`.includes(`,${query.toLowerCase()}`);
}

test('Chinese words put into emoji-mart’s: each from any of its characters, the English kept', () => {
	assert.equal(hexKey('2764-FE0F'), '2764');
	assert.equal(hexKey('1F926-200D-2642-FE0F'), '1f926-200d-2642');
	assert.deepEqual(suffixes('火箭'), ['火箭', '箭']);
	const zh: ZhKeywords = { '1f680': ['火箭', '发射'], '1f1e6': ['区域指标 A'] };
	const data: EmojiMartData = {
		emojis: {
			rocket: { keywords: ['ship', 'launch'], skins: [{ unified: '1f680' }] },
			regional_indicator_a: { skins: [{ unified: '1f1e6' }] },
			unlisted: { keywords: ['x'], skins: [{ unified: '1f9ff' }] },
		},
	};
	const out = addZhKeywords(data, zh);
	const rocket = out.emojis.rocket!.keywords!;
	for (const query of ['火', '箭', '发射', 'launch']) assert.ok(matches(rocket, query), query);
	assert.ok(!matches(rocket, '猫'));
	assert.ok(out.emojis.regional_indicator_a!.keywords!.includes('指标'));
	assert.deepEqual(out.emojis.unlisted!.keywords, ['x']);
});

test('the icon typed: its first emoji whole (a family, a flag, one with a skin tone)', () => {
	assert.equal(firstEmoji('  🚀 rocket'), '🚀');
	assert.equal(firstEmoji('👨‍👩‍👧 一家'), '👨‍👩‍👧');
	assert.equal(firstEmoji('🇨🇳'), '🇨🇳');
	assert.equal(firstEmoji('👍🏽!'), '👍🏽');
	assert.equal(firstEmoji('   '), '');
});
