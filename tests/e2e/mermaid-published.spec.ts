import { expect, test } from '@playwright/test';
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { buildBlocks } from '@blog/kernel/testing.mjs';
import { markdownPlugins } from '@blog/markdown/pipeline.mjs';

import * as mermaid from '../../plugins/mermaid/build.mjs';

// The blog's page of an article with diagrams: its script asked for by its source's address (tools/ci/plan.mjs, SOURCE).

test('the published page draws it from its code, as its fence says; one it cannot draw stays as code', async ({ page }) => {
	const { remarkPlugins, rehypePlugins } = markdownPlugins({ blocks: await buildBlocks(mermaid) });
	const html = String(await unified()
		.use(remarkParse)
		.use(remarkPlugins as never)
		.use(remarkRehype, { allowDangerousHtml: true })
		.use(rehypePlugins as never)
		.use(rehypeStringify)
		.process('```mermaid\nflowchart LR\n  A[甲] --> B[乙]\n```\n\n```mermaid view=both\nflowchart LR\n  C --> D\n```\n\n```mermaid view=code\nflowchart LR\n  E --> F\n```\n\n```mermaid\nflowchart LR\n  G -> H\n```'));
	await page.route('**/published-mermaid-fixture', (route) => route.fulfill({
		contentType: 'text/html; charset=utf-8',
		body: `<!doctype html><meta charset="utf-8">${html}<script type="module">
			import { startPage } from '/packages/kernel/page.ts';
			import * as mermaid from '/plugins/mermaid/page.ts';
			await startPage({ '/plugins/mermaid/page.ts': mermaid }, 'mermaid-fixture');
		</script>`,
	}));
	await page.goto('/published-mermaid-fixture');
	await expect(page.locator('img.note-mermaid-picture')).toHaveCount(2);
	const codes = page.locator('pre');
	await expect(codes.nth(0)).toBeHidden();
	await expect(codes.nth(1)).toBeVisible();
	await expect(codes.nth(2)).toBeVisible();
	await expect(codes.nth(3)).toBeVisible();
	await page.locator('img.note-mermaid-picture').first().click();
	await expect(page.getByRole('dialog')).toBeVisible();
});
