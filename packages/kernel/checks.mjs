import { t } from '@blog/i18n/index.mjs';
import { Service } from '@deepseek-ai/cordis';

/**
 * @typedef {{ severity: 'error' | 'warning', message: string, line?: number }} Finding
 * @typedef {{ blogRoot: string, slug: string, source: string, frontmatter: Record<string, unknown> | null }} CheckedArticle
 */

/** Checks registered by trusted build plugins, outside the Markdown rendering pipeline. */
export class Checks extends Service {
	constructor(ctx) {
		super(ctx, 'checks');
		/** @type {Map<string, (article: CheckedArticle) => Finding[] | Promise<Finding[]>>} */
		this.rules = new Map();
	}

	/** @param {{ id: string, run: (article: CheckedArticle) => Finding[] | Promise<Finding[]> }} rule */
	register({ id, run }) {
		if (typeof id !== 'string' || !/^[a-z][a-z0-9.-]*$/u.test(id) || typeof run !== 'function') {
			throw new TypeError(t('发布检查需要 id 和 run 函数'));
		}
		return this.ctx.effect(() => {
			if (this.rules.has(id)) throw new Error(t('发布检查 {id} 已经注册', { id }));
			this.rules.set(id, run);
			return () => { this.rules.delete(id); };
		}, `checks.register(${id})`);
	}

	/** @param {CheckedArticle} article */
	async run(article) {
		const checked = await Promise.all([...this.rules].map(async ([id, check]) => {
			try {
				const findings = await check(article);
				return findings.map(({ severity, message, line }) => {
					if ((severity !== 'error' && severity !== 'warning') || typeof message !== 'string' || !message.trim()
						|| (line !== undefined && (!Number.isInteger(line) || line < 1))) {
						throw new TypeError('Invalid publishing check finding');
					}
					return { check: id, severity, message, ...(line === undefined ? {} : { line }) };
				});
			} catch {
				return [{ check: id, severity: 'warning', message: t('发布检查 {id} 未能完成', { id }) }];
			}
		}));
		return checked.flat();
	}
}
