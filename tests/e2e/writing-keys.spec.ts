import { expect, test } from '@playwright/test';

import { editor, removeArticle, writeArticle } from './retainnote.ts';
import { openPage, OTHER, PAGE, save } from './writing/page.ts';

/**
 * The keys at the edges of each kind of block: what the file has after them, `●` typed last to show where the caret was.
 * The table of it: docs/writing/keys.md. A key that does something new is one more line here.
 */
const F = '```';
const fold = (title: string, ...inside: string[]) => `<details>\n<summary>${title}</summary>\n\n${inside.join('\n\n')}\n\n</details>`;
type Try = { name: string; from: string; at: string; keys: string[]; to: string };
const t = (name: string, from: string, at: string, keys: string, to: string): Try => ({ name, from, at, keys: keys.split(' '), to });
const M = 'ControlOrMeta';

const KEYS: Record<string, Try[]> = {
	列表: [
		t('↩ 末尾有下级：新项是第一个下级', '- 甲\n  - 子\n- 乙', '甲', 'End Enter', '- 甲\n  - ●\n  - 子\n- 乙'),
		t('Tab 第一项：不动，不写空格', '- 甲\n- 乙', '甲', 'End Tab', '- 甲●\n- 乙'),
		t('⇧Tab：后面的同级成为它的下级', '- 甲\n  - 乙\n  - 丙', '乙', 'Home Shift+Tab', '- 甲\n- ●乙\n  - 丙'),
		t('⌦ 末尾：下一项的字接上来', '- 甲\n- 乙\n- 丙', '甲', 'End Delete', '- 甲●乙\n- 丙'),
		t('⌦ 末尾：下一项的下级跟着', '- 甲\n- 乙\n  - 子', '甲', 'End Delete', '- 甲●乙\n  - 子'),
		t('选中两项 Tab：一起进一级', '- 甲\n- 乙\n- 丙', '乙', 'Escape Shift+ArrowDown Tab Enter', '- 甲\n  - 乙\n  - 丙●'),
		t('行首 1.：这一项变编号，下级留着', '- 甲\n- 乙\n  - 子', '乙', 'Home =1.␣', '- 甲\n\n1. ●乙\n   - 子'),
		t('行首 #：这一项变标题', '- 甲\n- 乙', '乙', 'Home =#␣', '- 甲\n\n# ●乙'),
		t('后面一行 Tab：放进这一项', '- 甲\n\n后文。', '后文。', 'Home Tab', '- 甲\n\n  ●后文。'),
		t('放进去再 ⇧Tab：原样出来', '- 甲\n\n后文。', '后文。', 'End Tab Shift+Tab', '- 甲\n\n后文。●'),
	],
	待办: [
		t('↩ 勾好的末尾：新的没勾', '- [x] 甲', '甲', 'End Enter', '- [x] 甲\n- [ ] ●'),
		t('↩ 勾好的开头：上面加一个没勾的', '- [x] 甲', '甲', 'Home Enter', '- [ ] <br />\n- [x] ●甲'),
		t('↩ 嵌套的空项：退一级还是待办', '- [ ] 甲\n- [ ] 乙', '乙', 'End Tab Enter Enter', '- [ ] 甲\n  - [ ] 乙\n- [ ] ●'),
		t('⌘↩：勾上', '- [ ] 甲', '甲', `End ${M}+Enter`, '- [x] 甲●'),
		t('⌘↩ 两次：又没勾', '- [ ] 甲', '甲', `End ${M}+Enter ${M}+Enter`, '- [ ] 甲●'),
		t('行首 -：变普通列表项', '- [ ] 甲\n- [ ] 乙', '乙', 'Home =-␣', '- [ ] 甲\n- ●乙'),
	],
	标题: [
		t('行首 #：就是标题 1，不是再低一级', '## 甲\n\n后文。', '甲', 'Home =#␣', '# ●甲\n\n后文。'),
		t('行首 -：变列表', '## 甲\n\n后文。', '甲', 'Home =-␣', '- ●甲\n\n后文。'),
		t('行首 []：变待办', '## 甲\n\n后文。', '甲', 'Home =[]␣', '- [ ] ●甲\n\n后文。'),
		t('Tab：不动', '前文。\n\n## 甲', '甲', 'End Tab', '前文。\n\n## 甲●'),
	],
	引用和提示块: [
		t('⌦ 引用末尾：下一行接上来', '> 甲\n\n后文。', '甲', 'End Delete', '> 甲●后文。'),
		t('引用后面一行 Tab：放进去', '> 甲\n\n后文。', '后文。', 'Home Tab', '> 甲\n>\n> ●后文。'),
		t('提示块后面一行 Tab ⇧Tab：进去又出来', '> [!NOTE]\n> 甲\n\n后文。', '后文。', 'End Tab Shift+Tab', '> [!NOTE]\n> 甲\n\n后文。●'),
		t('⌦ 有标题的提示块前面：标题不丢', '前文。\n\n> [!NOTE] 题\n> 甲', '前文。', 'End Delete', '前文。●\n\n> [!NOTE] 题\n> 甲'),
	],
	折叠块: [
		t('⌫ 内容开头：回到标题，块不散', `前文。\n\n${fold('题', '甲')}`, '甲', 'Home Backspace', `前文。\n\n${fold('题●', '甲')}`),
		t('⌦ 前面一行末尾：到标题，块不散', `前文。\n\n${fold('题', '甲')}`, '前文。', 'End Delete', `前文。\n\n${fold('●题', '甲')}`),
		t('↩ 标题末尾，展开着：里面第一行', fold('题', '甲'), '题', 'End Enter', fold('题', '●', '甲')),
		t('↩ 标题中间，展开着：后半段进里面', fold('题目', '甲'), '题目', 'Home ArrowRight Enter', fold('题', '●目', '甲')),
		t('↩ 标题末尾，收着：下面一个新的', fold('题', '甲'), '题', `End ${M}+Enter Enter`, `${fold('题', '甲')}\n\n${fold('●', '<br />')}`),
		t('⌫ 标题开头：标题变正文，内容留着', fold('题', '甲'), '题', 'Home Backspace', '●题\n\n甲'),
		t('后面一行 Tab：放进去', `${fold('题', '甲')}\n\n后文。`, '后文。', 'Home Tab', fold('题', '甲', '●后文。')),
		t('收着时后面一行 ⌫：到标题，不并进看不见的地方', `${fold('题', '甲')}\n\n后文。`, '题', `End ${M}+Enter @后文。 Home Backspace`, `${fold('题●', '甲')}\n\n后文。`),
	],
	整块: [
		t('⌫ 代码后面：到代码末尾', `${F}python\nprint(1)\n${F}\n\n后文。`, '后文。', 'Home Backspace', `${F}python\nprint(1)●\n${F}\n\n后文。`),
		t('选中的分割线 ↩：下面加一行', '***\n\n后文。', '后文。', 'Home Backspace Enter', '***\n\n●\n\n后文。'),
		t('选中的分割线打字：写在下面，线还在', '前文。\n\n***\n\n后文。', '后文。', 'Home Backspace', '前文。\n\n***\n\n●\n\n后文。'),
		t('选中的目录打字：写在下面，目录还在', '前文。\n\n[TOC]\n\n后文。', '后文。', 'Home Backspace', '前文。\n\n[TOC]\n\n●\n\n后文。'),
		t('⌫ 子页面后面：选中它，字不并进去', '前文。\n\n[写作另一页](/blog/writing-other/)\n\n后文。', '后文。', 'Home Backspace Backspace', '前文。\n\n●后文。'),
		t('Tab 正文：不动，不写空格', '前文。\n\n后文。', '后文。', 'Home Tab', '前文。\n\n●后文。'),
	],
};

// Each worker writes pages of its own: the groups are run beside each other.
test.describe.configure({ mode: 'parallel' });
const mine = (folder: string) => `${folder}-keys-${test.info().parallelIndex}`;
test.afterEach(() => [PAGE, OTHER].forEach((folder) => removeArticle(mine(folder))));

for (const [group, tries] of Object.entries(KEYS))
	test(`the keys at the edges of blocks: ${group}`, async ({ page }) => {
		test.slow();
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		const click = async (words: string) => {
			const title = editor(page).locator('.toggle-summary');
			if ((await title.count()) && (await title.first().inputValue()) === words) await title.first().click();
			else await editor(page).getByText(words, { exact: true }).first().click();
		};
		for (const each of tries) {
			removeArticle(mine(PAGE));
			writeArticle(mine(OTHER), `---\ntitle: '写作另一页'\npubDate: '2026-12-01'\ntags: []\n---\n\n另一页。\n`);
			writeArticle(mine(PAGE), `---\ntitle: '写作测试'\ndescription: ''\npubDate: '2026-12-01'\ntags: []\ndraft: true\n---\n\n${each.from.replace(OTHER, mine(OTHER))}\n`);
			await openPage(page, mine(PAGE));
			await click(each.at);
			for (const key of each.keys) {
				if (key.startsWith('=')) await page.keyboard.type(key.slice(1).replaceAll('␣', ' '));
				else if (key.startsWith('@')) await click(key.slice(1));
				else await page.keyboard.press(key);
				// The caret the browser tells of a moment later.
				await page.waitForTimeout(20);
			}
			await page.keyboard.type('●');
			expect.soft((await save(page, mine(PAGE))).trimEnd(), each.name).toBe(each.to);
		}
		expect(errors).toEqual([]);
	});
