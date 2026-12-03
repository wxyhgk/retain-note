import { test } from '@playwright/test';

import { renderedAnswerTests, renderedAnswerTimings } from './ai-rendered-answers.tests.ts';

// Answers the server has drawn, put in the AI panel: ai-rendered-answers.tests.ts, here in Chromium.
renderedAnswerTests();
test.describe('timed', renderedAnswerTimings);
