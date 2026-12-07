import { resolve } from 'node:path';

import { chatsRootOf } from '../../../articles/bundle-paths.mjs';
import { WelcomeSuggestions } from '../ai/welcome-suggestions.mjs';
import { retainnoteSettingsFile } from '../locale-settings.mjs';

/**
 * The AI panel's welcome (ai/welcome-suggestions.mjs): what it offers to ask, at once (what is kept, or put together
 * from the titles), and made by a model (the cheap one, or the panel's AI asked once through `inline`, the editor's
 * AI's sessions), the page waiting on it in the background.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'projectRoot' | 'blogRoot' | 'testing' | 'articles' | 'conversations' | 'chatLibrary'>} retainnote
 * @param {import('@blog/agents/inline-ai.mjs').InlineAi} inline
 */
export function welcomeRoutes(api, { projectRoot, blogRoot, testing, articles, conversations, chatLibrary }, inline) {
	const suggestions = new WelcomeSuggestions({
		settingsFile: retainnoteSettingsFile(projectRoot),
		// Beside the conversations (out of git), as the brief's and the 要点 are.
		file: resolve(chatsRootOf(blogRoot), 'welcome-suggestions.json'),
		articles,
		conversations,
		chatLibrary,
		askAgent: (agent, options, prompt, timeout) => inline.once(agent, prompt, { options, timeout }),
		// The browser tests' server: the panel's stand-in AI asked only when a test turns it on; the cheap model only of
		// this machine.
		agentByDefault: !testing?.blog,
		localOnly: Boolean(testing?.blog),
	});
	const text = (value) => (typeof value === 'string' ? value : '');
	api.get('/welcome/suggestions', ({ query }) => suggestions.shown({ page: query.get('page') ?? '', agent: query.get('agent') ?? '' }));
	api.post('/welcome/suggestions', async ({ json }) => {
		const asked = await json();
		const options = asked.options && typeof asked.options === 'object' ? Object.fromEntries(Object.entries(asked.options).filter(([, value]) => typeof value === 'string')) : {};
		return suggestions.make({ page: text(asked.page), agent: text(asked.agent), options, force: asked.force === true });
	});
}
