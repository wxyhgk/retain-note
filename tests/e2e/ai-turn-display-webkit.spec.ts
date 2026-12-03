import { existsSync } from 'node:fs';

import { test, webkit } from '@playwright/test';

import { turnDisplayTests } from './ai-turn-display.tests.ts';

// A turn as it is drawn where it is not plain, in WebKit (the Mac app's): ai-turn-display.tests.ts has the tests.
test.use({ browserName: 'webkit', channel: '', launchOptions: {}, trace: 'off' });
test.skip(!existsSync(webkit.executablePath()), 'WebKit is not installed (npx playwright install webkit)');

turnDisplayTests();
