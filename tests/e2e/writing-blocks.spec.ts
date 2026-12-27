import { expect, test } from '@playwright/test';

import { BLOCKS } from './writing/blocks.ts';
import { AROUND, body, bodyOf, caretAt, cleanPages, copied, OTHER, openPage, pasteHere, save, selectTried, writePages } from './writing/page.ts';

/**
 * Every kind of block (writing/blocks.ts) moved, duplicated, deleted, cut, and copied into every kind of place, and each
 * undone: what the page's file has after is the block as it was, where it should be, the rest untouched. The table of
 * it: docs/writing/blocks.md. (Columns are not here: their handle holds the block in the column.)
 */
const { above, below, places } = AROUND;

test.afterEach(() => cleanPages());

/** The lines with `prefix` before each (the blank ones with none, or `blank`). */
const under = (text: string, prefix: string, blank = '') => text.split('\n').map((line) => (line ? prefix + line : blank)).join('\n');

for (const sample of BLOCKS.filter((each) => each.name !== '分栏'))
	test(`${sample.name}: moved, duplicated, deleted, cut, pasted anywhere, and undone`, async ({ page }) => {
		test.slow();
		const X = sample.markdown;
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		const original = writePages(sample);
		await openPage(page);

		const bullet = X.startsWith('- ');
		const number = X.startsWith('1. ');
		// Beside a list of its kind, one list with it (join-lists.ts).
		const twice = bullet ? `${X}\n${X}` : number ? `${X}\n${X.replace('1.', '2.')}` : `${X}\n\n${X}`;

		const step = async (name: string, wanted: string, act: () => Promise<void>) => {
			await act();
			expect.soft(await save(page), name).toBe(wanted);
			for (let at = 0; at < 4 && (await save(page)) !== original; at += 1) await page.keyboard.press('ControlOrMeta+z');
			expect(await save(page), `${name}, undone`).toBe(original);
			await page.keyboard.press('Escape');
		};
		const chosen = (keys: string) => async () => {
			await selectTried(page);
			await page.keyboard.press(keys);
		};

		await step('up', body(X, above, below, places), chosen('ControlOrMeta+Shift+ArrowUp'));
		await step('down', bullet ? body(above, below, `${X}\n${places}`) : body(above, below, X, places), chosen('ControlOrMeta+Shift+ArrowDown'));
		await step('duplicated', body(above, twice, below, places), chosen('ControlOrMeta+d'));
		await step('deleted', body(above, below, places), chosen('Backspace'));
		let data: Record<string, string> = {};
		await step('cut', body(above, below, places), async () => {
			await selectTried(page);
			data = await copied(page, 'x');
		});
		expect.soft(data['text/plain'], 'as plain text: its Markdown').toBe(`${X}\n`);
		await selectTried(page);
		data = await copied(page);

		const after = (words: string) => async () => {
			await caretAt(page, words);
			await page.keyboard.press('Enter');
			await pasteHere(page, data);
		};
		await step('pasted on an empty line', body(above, X, below, places, X), after('结尾。'));
		await step('pasted in a line', body(above, X, below, places.replace('结尾。', '结'), X, '尾。'), async () => {
			await caretAt(page, '结尾。');
			for (let at = 0; at < 2; at += 1) await page.keyboard.press('ArrowLeft');
			await pasteHere(page, data);
		});
		// In a list: its own item when it is one, or a line; anything else between two lists, not in an item with a bare bullet.
		const line = sample.name === '段落' || sample.group === '页面' && X !== '[TOC]';
		const inList = bullet ? `- 列表甲\n${X}\n- 列表乙` : line ? `- 列表甲\n- ${X}\n- 列表乙` : `- 列表甲\n\n${X}\n\n${sample.lineAfter ? '<br />\n\n' : ''}- 列表乙`;
		await step('pasted in a list', body(above, X, below, places.replace('- 列表甲\n- 列表乙', () => inList)), after('列表甲'));
		await step('pasted in a toggle', body(above, X, below, places.replace('折叠里。', () => `折叠里。\n\n${X}`)), after('折叠里。'));
		await step('pasted in a quote', body(above, X, below, places.replace('> 引用里。', () => `> 引用里。\n>\n${under(X, '> ', '>')}`)), after('引用里。'));

		await page.locator('#article-list .page-row', { hasText: '写作另一页' }).click();
		await after('另一页的正文。')();
		await expect.poll(async () => (await save(page, OTHER)), 'pasted in another page').toBe(body('另一页的正文。', X));
		expect(bodyOf(OTHER)).not.toContain('<br');
		expect(errors).toEqual([]);
	});
