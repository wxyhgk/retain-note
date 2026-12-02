import { existsSync } from 'node:fs';

import { test, webkit } from '@playwright/test';

import { modsTests } from './mods.tests.ts';

// 改装 (mods) in WebKit, the Mac app's: its dynamic import of a mod compiled by the server, its menus and buttons.
// mods.tests.ts has the tests.
test.use({ browserName: 'webkit', channel: '', launchOptions: {}, trace: 'off' });
test.skip(!existsSync(webkit.executablePath()), 'WebKit is not installed (npx playwright install webkit)');

modsTests();
