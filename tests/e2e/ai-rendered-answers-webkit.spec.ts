import { existsSync } from 'node:fs';

import { test, webkit } from '@playwright/test';

import { renderedAnswerTests, renderedAnswerTimings } from './ai-rendered-answers.tests.ts';

// Answers the server has drawn, put in the AI panel, in WebKit (the Mac app's): its drags, selections and pixels are its
// own. ai-rendered-answers.tests.ts has the tests.
test.use({ browserName: 'webkit', channel: '', launchOptions: {}, trace: 'off' });
test.skip(!existsSync(webkit.executablePath()), 'WebKit is not installed (npx playwright install webkit)');

renderedAnswerTests();
test.describe('timed', renderedAnswerTimings);
