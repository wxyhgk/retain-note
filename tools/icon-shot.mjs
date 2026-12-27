// A picture of a local page (the icons: packages/icons/dist/preview.html): `node tools/icon-shot.mjs <page.html> <out.png>`.
import { chromium } from '@playwright/test';
const [page, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome' });
const tab = await browser.newPage({ viewport: { width: 1100, height: 300 }, deviceScaleFactor: 2 });
await tab.goto(new URL(page, `file://${process.cwd()}/`).href);
await tab.screenshot({ path: out, fullPage: true });
await browser.close();
