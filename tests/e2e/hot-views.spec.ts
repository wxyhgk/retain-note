import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { build } from 'esbuild';
import { buildModule } from '../../tools/hot-update/build.mjs';

test('view rollback keeps the composer, shared React host and previous stylesheet intact', async ({ page }) => {
	const bundle = await build({
		entryPoints: [fileURLToPath(new URL('./fixtures/hot-views.tsx', import.meta.url))],
		bundle: true, format: 'esm', platform: 'browser', write: false,
		define: { 'process.env.NODE_ENV': '"production"' },
	});
	await page.setContent('<main></main><style>#article-list { overflow:auto; height:20px } #article-list span { display:block; height:500px }</style><nav id="article-list"></nav>');
	const results = await page.evaluate(async ({ fixture, tabs }) => {
		const url = URL.createObjectURL(new Blob([fixture], { type: 'text/javascript' }));
		const { exercise, rename } = await import(url);
		URL.revokeObjectURL(url);
		return { ...await exercise(tabs), ...await rename() };
	}, { fixture: bundle.outputFiles[0].text, tabs: await buildModule('side-tabs') });
	expect(results).toEqual({
		restored: 'new', clicked: 'ai', rejected: ['Expected a view export: AnswerBody', 'render failed'],
		color: 'rgb(0, 0, 255)', afterFailure: 'validvalid', afterLaterFailure: 'validvalid', failures: 1,
		reset: 'builtinbuiltin', styles: 0, focused: true, draft: 'untouched', start: 1, end: 5, held: 'initial', busy: 'UPDATE_BUSY',
	});
	await expect(page.locator('#article-list')).toHaveText('latest');
	expect(await page.locator('#article-list').evaluate(node => node.scrollTop)).toBe(51);
});
