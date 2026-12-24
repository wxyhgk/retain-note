import { t } from '@blog/i18n/index.mjs';

/** Stable across a retry, including after a lost response. Neither titles nor directory ordering identify answers. */
export type AnswerSource = { conversation: string; item: string; title: string; markdown: string };
export type NoteVersion = { slug: string; source: string; revision: string };
export type NoteTarget = { kind: 'new'; title: string; parent: string } | { kind: 'append'; before: NoteVersion };
export type NoteReceipt = { slug: string; duplicate: boolean; undo?: { before: NoteVersion; revision: string } };
export type NoteIO = {
	read(slug: string): Promise<NoteVersion>;
	create(slug: string, title: string, parent: string, options: { body: string }): Promise<{ slug: string }>;
	save(slug: string, source: string, revision: string): Promise<{ revision: string }>;
};

function answerLink(answer: AnswerSource): string {
	return '/retainnote?' + new URLSearchParams({ chat: answer.conversation, item: answer.item }).toString();
}

/** Recognise only local RetainNote answer links, never another website with similar query parameters. */
export function answerDestination(href: string): { chat: string; item: string } | null {
	if (!href.startsWith('/retainnote?')) return null;
	const params = new URLSearchParams(href.slice('/retainnote?'.length));
	const chat = params.get('chat');
	const item = params.get('item');
	return chat && item ? { chat, item } : null;
}

export function answerBody(answer: AnswerSource): string {
	const title = answer.title.replace(/[\r\n\[\]\\]/gu, ' ').trim() || t('AI 对话');
	return `${answer.markdown.trim()}\n\n> [${t('来自对话「{title}」', { title })}](${answerLink(answer)})\n`;
}

/** Each answer has one default page. A collision can never overwrite a page or count as a successful write. */
export function answerSlug(answer: AnswerSource): string {
	const token = (id: string) => id.toLowerCase().replace(/[^a-z0-9]/gu, '').slice(-24);
	return `answer-${token(answer.conversation)}-${token(answer.item)}`;
}

export function hasAnswer(page: NoteVersion, answer: AnswerSource): boolean {
	return page.source.includes(`](${answerLink(answer)})`);
}

export async function writeAnswer(io: NoteIO, answer: AnswerSource, target: NoteTarget): Promise<NoteReceipt> {
	if (!answer.markdown.trim() || !answer.item || !answer.conversation) throw new Error(t('这条回答还没有可写入的内容'));
	const body = answerBody(answer);
	if (target.kind === 'new') {
		const slug = answerSlug(answer);
		const title = target.title.trim();
		if (!title) throw new Error(t('请填写笔记标题'));
		try {
			const made = await io.create(slug, title, target.parent, { body });
			if (made.slug !== slug) throw new Error(t('新建页面的标识不匹配，请先检查页面列表'));
		} catch (error) {
			const found = await io.read(slug).catch(() => null);
			if (found && hasAnswer(found, answer)) return { slug, duplicate: true };
			throw error;
		}
		const checked = await io.read(slug);
		if (checked.slug !== slug || !checked.source.includes(body)) throw new Error(t('未能核对新笔记，请先检查页面列表'));
		return { slug, duplicate: false };
	}
	const { before } = target;
	const { slug, source, revision } = before;
	const current = await io.read(slug);
	if (hasAnswer(current, answer)) return { slug, duplicate: true };
	if (!revision || current.revision !== revision || current.source !== source) throw new Error(t('预览后页面已变化，请刷新预览再试'));
	// Preserve the existing bytes, including front matter, fenced blocks and trailing spaces.
	const separator = !source || source.endsWith('\n\n') ? '' : source.endsWith('\n') ? '\n' : '\n\n';
	const next = source + separator + body;
	const saved = await io.save(slug, next, revision);
	const checked = await io.read(slug);
	if (checked.slug !== slug || !checked.source.includes(body)) throw new Error(t('未能核对追加内容，请先检查页面'));
	// A later writer may have kept the answer. Never offer to undo their edit along with ours.
	const undo = saved.revision && saved.revision === checked.revision && checked.source === next ? { before, revision: saved.revision } : undefined;
	return { slug, duplicate: false, undo };
}

export async function undoAppend(io: NoteIO, { before, revision }: NonNullable<NoteReceipt['undo']>): Promise<void> {
	if ((await io.read(before.slug)).revision !== revision) throw new Error(t('页面已有新改动，无法撤销这次追加'));
	const saved = await io.save(before.slug, before.source, revision);
	const checked = await io.read(before.slug);
	if (saved.revision !== checked.revision || checked.source !== before.source) throw new Error(t('未能核对撤销结果，请先检查页面'));
}
