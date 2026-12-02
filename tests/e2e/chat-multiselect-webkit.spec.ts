import { existsSync } from 'node:fs';

import { test, webkit } from '@playwright/test';

import { multiselectTests } from './chat-multiselect.tests.ts';

// Several conversations chosen at once (the column, 对话管理, the lasso) in WebKit, the Mac app's: its pointer
// capture, ⌘-clicks and drags are its own. chat-multiselect.tests.ts has the tests.
test.use({ browserName: 'webkit', channel: '', launchOptions: {}, trace: 'off' });
test.skip(!existsSync(webkit.executablePath()), 'WebKit is not installed (npx playwright install webkit)');

multiselectTests();
