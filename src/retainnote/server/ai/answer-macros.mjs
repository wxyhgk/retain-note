import { hashText } from '@blog/answer-text/hash.ts';
import { macrosFor } from '@blog/math/macros.mjs';

function describeMacros(articleMacros) {
	const macros = macrosFor(articleMacros);
	const ordered = Object.keys(macros).sort().map((name) => [name, macros[name]]);
	return { macros, macrosHash: hashText(JSON.stringify(ordered)) };
}

/**
 * Resolves the saved article macros for the turn that produced each answer.
 * The host supplies readArticle(slug), which returns the saved article's { macros }.
 * Readers of the result must copy the macro table before giving it to KaTeX, which can mutate it.
 * @param {readonly import('@blog/agent-protocol/conversation.ts').ConversationItem[]} items
 * @param {{ readArticle?: (slug: string) => Promise<{ macros?: unknown } | null>, messageIds?: ReadonlySet<string> }} [options]
 */
export async function resolveAnswerMacros(items, { readArticle, messageIds } = {}) {
	const site = describeMacros(null);
	const byArticle = new Map();
	const answers = [];
	let slug = null;
	for (const item of items) {
		if (item.kind === 'user' && !item.steer) {
			slug = item.context?.articleSlug || null;
		} else if (item.kind === 'message' && (!messageIds || messageIds.has(item.id))) {
			let context = site;
			if (slug && readArticle) {
				if (!byArticle.has(slug)) {
					const source = slug;
					byArticle.set(source, Promise.resolve()
						.then(() => readArticle(source))
						.then((article) => article?.macros ? describeMacros(article.macros) : site)
						.catch(() => site));
				}
				context = byArticle.get(slug);
			}
			answers.push([item.id, context]);
		}
	}
	return new Map(await Promise.all(answers.map(async ([id, context]) => [id, await context])));
}
