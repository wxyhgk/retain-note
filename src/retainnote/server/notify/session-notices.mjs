import { t } from '@blog/i18n/index.mjs';
import { redacted } from '@blog/agents/redact.mjs';

/**
 * 主动告诉你, of the AI panel's conversations (AgentSessions' hooks: `turnOver`, `changed`), from the server, so that
 * it is said with no page open: a turn over (`ai-done`: the conversation's title, the start of the answer; one that
 * failed, said so with why), the AI asking leave or asking a question (`ai-waiting`, urgent: what it asks and how to
 * answer, numbered). The notifier sends them only when the author is away from the Mac (the page says it there).
 *
 * Only the panel's conversations are hooked (问问 and the editor's AI are not listed); a scheduled task's run is told of
 * by the task (automation-notices.mjs), not as the AI done. Keys: `ai-done:<conversation>:<user item>` (the item that
 * began the turn; the QQ channel answers a turn asked from QQ under the same key, so it is said once),
 * `ai-failed:<conversation>:<error item>` (another key: tried again, the answer is still told),
 * `ai-waiting:<conversation>:<item>`.
 */

/** How much of an answer a notice says (characters). */
export const ANSWER_MAX = 400;
/** How long what the AI asks must stay unanswered before it is said (answered at once, by the page or a rule: not). */
const WAIT_BEFORE = 1500;

/** What a permission's option is called, by its kind (the agents' own names are English). */
const OPTION_NAMES = {
	allow_once: () => t('允许'),
	allow_always: () => t('总是允许'),
	reject_once: () => t('拒绝'),
	reject_always: () => t('总是拒绝'),
};

/** `text` cut to `max` characters (not in the middle of one), … after it when cut. */
export function cut(text, max = ANSWER_MAX) {
	const characters = [...String(text ?? '').trim()];
	return characters.length > max ? `${characters.slice(0, max).join('').trimEnd()}…` : characters.join('');
}

/** What a permission asks, and its options numbered as they are answered by number (1 允许 / 2 拒绝). */
export function permissionBody(item, tool = null) {
	const command = typeof tool?.rawInput?.command === 'string' ? tool.rawInput.command : '';
	const lines = [item.title || tool?.title || t('一个操作')];
	if (command && command !== item.title) lines.push(`\`${cut(command, 200)}\``);
	const options = (item.options ?? []).map((option, at) => `${at + 1} ${OPTION_NAMES[option.kind]?.() ?? option.name}`);
	if (options.length) lines.push(options.join(' / '));
	return lines.join('\n');
}

/** What a question asks: its words, and each field with its choices numbered (a field to write in, said so). */
export function questionBody(item) {
	const lines = [item.message || t('AI 有个问题')];
	for (const [key, field] of Object.entries(item.schema?.properties ?? {})) {
		const choices = field.oneOf ?? field.items?.anyOf ?? [];
		// Claude Code's 「Other」 of a question: what is written instead of a choice.
		if (!choices.length && /_custom$/u.test(key)) continue;
		const named = field.title || key;
		if (choices.length) lines.push(`${named}：${choices.map((choice, at) => `${at + 1} ${choice.title || choice.const}`).join(' / ')}`);
		else lines.push(t('{name}：直接写', { name: named }));
	}
	return lines.join('\n');
}

export class SessionNotices {
	/** Items asked, waiting to be said (their timers). */
	#waiting = new Map();

	/**
	 * @param {{ notifier: { send(notice: object): Promise<unknown> }, automating?: Set<string>, fromQQ?: Set<string>, waitBefore?: number }} options
	 * `automating`: the conversations a scheduled task's run is going on in (automation-dispatch.mjs `running`);
	 * `fromQQ`: those whose turn was asked from QQ, its end (answer or failure) told there by qq-link.mjs itself
	 */
	constructor({ notifier, automating = new Set(), fromQQ = new Set(), waitBefore = WAIT_BEFORE }) {
		this.fromQQ = fromQQ;
		this.notifier = notifier;
		this.automating = automating;
		this.waitBefore = waitBefore;
	}

	/** A turn of a listed conversation over, however it ended (AgentSessions' `turnOver`). */
	turnOver(session) {
		if (this.automating.has(session.id) || this.fromQQ.has(session.id)) return;
		const notice = turnNotice(session);
		if (notice) void this.notifier.send(notice);
	}

	/** A change of a listed conversation (AgentSessions' `changed`): leave or a question asked, said if left unanswered. */
	changed(session, event) {
		if (event.type !== 'item') return;
		const { item } = event;
		const asking = (item.kind === 'permission' && !item.chosen) || (item.kind === 'question' && !item.answer);
		if (!asking || this.#waiting.has(item.id)) return;
		const timer = setTimeout(() => {
			this.#waiting.delete(item.id);
			const now = session.item(item.id);
			if (!now || (now.kind === 'permission' ? now.chosen : now.answer)) return;
			const title = conversationTitle(session);
			const body = now.kind === 'permission' ? permissionBody(now, now.toolCallId ? session.item(now.toolCallId) : null) : questionBody(now);
			void this.notifier.send({
				kind: 'ai-waiting',
				title: now.kind === 'permission' ? t('AI 在等你允许：{title}', { title }) : t('AI 在问你：{title}', { title }),
				body,
				key: `ai-waiting:${session.id}:${now.id}`,
				conversation: session.id,
				urgent: true,
			});
		}, this.waitBefore);
		timer.unref?.();
		this.#waiting.set(item.id, timer);
	}

	stop() {
		for (const timer of this.#waiting.values()) clearTimeout(timer);
		this.#waiting.clear();
	}
}

function conversationTitle(session) {
	return session.summary().title || t('新对话');
}

/**
 * The notice of the turn of `session` just over: its answer (the last words it said), or why it failed or stopped;
 * none when the author stopped it, or nothing was asked.
 */
export function turnNotice(session) {
	const items = session.items;
	const at = items.findLastIndex((item) => item.kind === 'user' && !item.steer);
	if (at < 0) return null;
	const asked = items[at];
	const turn = items.slice(at + 1);
	const title = conversationTitle(session);
	const conversation = session.id;
	// What the turn ended with (what it changed, listed after it, is not).
	const end = turn.findLast((item) => item.kind !== 'changes' && item.kind !== 'remembered' && item.kind !== 'memory' && item.kind !== 'notified');
	if (end?.kind === 'error') {
		// Sent on, maybe off this machine (QQ, a mail): no keys, no home folder in it (redact.mjs).
		return { kind: 'ai-done', title: t('AI 出错了：{title}', { title }), body: cut(redacted(String(end.message ?? '')).split('\n')[0], 300), key: `ai-failed:${conversation}:${end.id}`, conversation };
	}
	if (end?.kind === 'stop') {
		if (end.reason === 'cancelled') return null;
		return { kind: 'ai-done', title: t('AI 没做完：{title}', { title }), body: t('停在了 {reason}', { reason: end.reason }), key: `ai-failed:${conversation}:${end.id}`, conversation };
	}
	const said = turn.findLast((item) => item.kind === 'message' && item.text.trim());
	if (!said) {
		const notice = end?.kind === 'notice' ? end.title : t('它这一轮没有说话');
		return { kind: 'ai-done', title: t('AI 做完了：{title}', { title }), body: notice, key: `ai-done:${conversation}:${asked.id}`, conversation };
	}
	return { kind: 'ai-done', title: t('AI 回答完了：{title}', { title }), body: cut(said.text), key: `ai-done:${conversation}:${asked.id}`, conversation };
}
