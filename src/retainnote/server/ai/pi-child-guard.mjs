import { articleGuard } from './article-guard.mjs';
import { riskOf } from '@blog/agents/risky-commands.mjs';
import { createBashToolDefinition } from '@earendil-works/pi-coding-agent';
import { sandboxedBash } from './bash-sandbox.mjs';
import { protectedFileCall } from './protected-files.mjs';

/**
 * A pi extension for the pi a subagent is (pi-child.mjs): its shell commands held to what the RetainNote's AIs may do
 * (@blog/agents/risky-commands.mjs), an article's properties and the whole of it kept from its file tools (article-guard.mjs).
 * The RetainNote's own pi asks the author before what loses work or stops the RetainNote; a subagent runs with no one to ask,
 * so that is refused too, its reason said, for the conversation that started it to ask.
 */
export default function retainnoteGuard(pi) {
	const articles = articleGuard();
	const policy = JSON.parse(process.env.RETAINNOTE_PI_BASH_POLICY ?? 'null');
	if (policy) pi.registerTool(createBashToolDefinition(process.cwd(), { operations: sandboxedBash(policy) }));
	pi.on('tool_result', (event) => articles.after(event));
	pi.on('tool_call', async (event, context) => {
		if (!policy) return undefined;
		const cwd = context?.cwd ?? process.cwd();
		const protectedPath = await protectedFileCall(event, cwd, policy?.privateFiles);
		if (protectedPath) return protectedPath;
		const article = articles.before(event, cwd);
		if (article) return article;
		if (event.toolName !== 'bash' || typeof event.input?.command !== 'string') return undefined;
		const risk = riskOf(event.input.command, context?.cwd ?? process.cwd());
		if (!risk) return undefined;
		return { block: true, reason: risk.refuse ? risk.why : `${risk.why}（子代理不能问作者，要做的话交回给主对话，由它问作者）` }; // i18n-ignore: said to the AI
	});
}
