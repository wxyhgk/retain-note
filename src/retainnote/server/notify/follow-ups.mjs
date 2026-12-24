import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { t } from '@blog/i18n/index.mjs';
import { ToReview } from '../articles/to-review.mjs';
import { atomicWriteText } from '../files/atomic-write.mjs';
import { cut } from '../day-and-cut.mjs';
import { datesSoon, scheduledToday } from './daily-brief.mjs';
import { inQuiet, quietWindow } from './notifier.mjs';

// Remember a decision about this version of a source. Never copy prompts,
// note text or memory entries into the preferences file.
const keyOf = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const snooze = 60 * 60_000;
const invalid = () => Object.assign(new Error(t('跟进操作无效')), { statusCode: 400 });

/** The most recent plan supersedes its predecessors, including when finished. */
export function conversationCards(records, { chats, folders }) {
	const cards = [];
	const archived = new Set(folders.filter((folder) => folder.archived).map((folder) => folder.id));
	for (const chat of records) {
		const place = chats[chat.id];
		if (place?.archived || archived.has(place?.folder) || place?.channel || chat.delegatedFrom) continue;
		const goal = chat.goal;
		if (goal?.status === 'paused') continue;
		const active = goal?.status === 'active' && goal.objective.trim();
		const plan = chat.items?.findLast((item) => item.kind === 'plan');
		const entries = plan?.entries ?? [];
		const next = entries.find((step) => step.status === 'in_progress') ?? entries.find((step) => step.status === 'pending');
		if (!active && !next) continue;
		cards.push({
			id: keyOf('chat', chat.id, active, goal?.updated, plan?.id, next?.content),
			kind: active ? 'goal' : 'plan', conversation: chat.id,
			title: cut(active || next.content, 180), source: cut(chat.title || chat.id, 90),
			...(next && { step: cut(next.content, 180), done: entries.filter((step) => step.status === 'completed').length, total: entries.length }),
			at: Date.parse(chat.updated) || 0, busy: chat.state === 'running' || chat.state === 'starting',
		});
	}
	return cards.sort((a, b) => b.at - a.at);
}

/** On demand, plus once when an explicit reminder is due. No model call,
 * channel delivery, or waking an agent just to inspect its last plan. */
export class FollowUps {
	#writing = Promise.resolve();
	#timer;

	constructor({ root, blogRoot, conversations, chatLibrary, memory, automations, dailyBrief, inbox, notifier, now = Date.now }) {
		Object.assign(this, { root, blogRoot, conversations, chatLibrary, memory, automations, dailyBrief, inbox, notifier, now });
		this.file = join(root, 'follow-ups.json');
	}

	async #cards(now) {
		// The main server owns the review list. Reopen its atomic snapshot since
		// the AI process may run separately and cannot keep its own cache.
		const reviews = new ToReview({ file: join(this.root, 'to-review.json'), blogRoot: this.blogRoot });
		const [stored, library, review, brief, scheduled, memory] = await Promise.all([
			this.conversations.store?.list() ?? [], this.chatLibrary.shown(), reviews.list(), this.dailyBrief.latest(),
			scheduledToday(this.automations, now), this.memory.on().then((on) => on ? this.memory.snapshot() : new Map()),
		]);
		const records = new Map(stored.map((chat) => [chat.id, chat]));
		for (const chat of this.conversations.live()) {
			records.set(chat.id, { ...chat, items: this.conversations.get(chat.id).items });
		}
		const cards = conversationCards(records.values(), library);
		for (const page of review.pages) {
			cards.push({ id: keyOf('review', page.slug, page.last), kind: 'review', page: page.slug, source: page.slug, title: page.slug,
				changed: page.files.length, at: page.last });
		}
		for (const task of scheduled) {
			cards.push({ id: keyOf('task', task.name, task.at), kind: 'task', source: t('定时任务'), title: task.name, at: task.at });
		}
		for (const { file, line } of datesSoon(memory, now)) {
			cards.push({ id: keyOf('memory', file, line), kind: 'memory', title: line, source: file });
		}
		return { cards: [...new Map(cards.map((card) => [card.id, card])).values()], brief };
	}

	async #state() {
		try {
			const state = JSON.parse(await readFile(this.file, 'utf8'));
			if (!Array.isArray(state.marks)) throw new Error(t('跟进记录格式不正确'));
			return state;
		} catch (error) {
			if (error.code !== 'ENOENT') throw error;
			return { reminders: true, marks: [] };
		}
	}

	async #save(state) {
		await mkdir(this.root, { recursive: true });
		await atomicWriteText(this.file, JSON.stringify(state));
	}

	#queue(change) {
		const done = this.#writing.then(change);
		this.#writing = done.catch(() => {});
		return done;
	}

	async shown() {
		const now = this.now();
		const [state, { cards, brief }] = await Promise.all([this.#state(), this.#cards(now)]);
		const marks = new Map(state.marks.map((mark) => [mark.id, mark]));
		return {
			brief, reminders: state.reminders,
			items: cards.map((card) => {
				const mark = marks.get(card.id);
				if (mark?.action === 'ignore') return { ...card, state: 'ignored' };
				if (mark?.until > now) return { ...card, state: 'later', until: mark.until };
				return { ...card, state: 'ready' };
			}),
		};
	}

	change(request) {
		return this.#queue(async () => {
			const { id, action, enabled } = request ?? {};
			const state = await this.#state();
			if (action === 'reminders' && typeof enabled === 'boolean') {
				state.reminders = enabled;
			} else {
				if (typeof id !== 'string' || !/^[a-f0-9]{64}$/u.test(id) || !['later', 'ignore', 'restore'].includes(action)) throw invalid();
				const now = this.now();
				const { cards } = await this.#cards(now);
				if (!cards.some((card) => card.id === id)) throw Object.assign(new Error(t('这条跟进已经变化，请刷新')), { statusCode: 409 });
				state.marks = state.marks.filter((mark) => mark.id !== id);
				if (action !== 'restore') state.marks.unshift({ id, action, ...(action === 'later' && { until: now + snooze }) });
				state.marks = state.marks.slice(0, 1000);
			}
			await this.#save(state);
			return this.shown();
		});
	}

	/** Only the author's explicit snoozes can cause an alert. Group due ones,
	 * respect quiet hours, and persist a deduplication key before forgetting. */
	check() {
		return this.#queue(async () => {
			const now = this.now();
			const state = await this.#state();
			const due = state.marks.filter((mark) => mark.action === 'later' && mark.until <= now);
			if (!due.length) return;
			if (state.reminders) {
				if (inQuiet(quietWindow((await this.notifier.settings()).quiet), now)) return;
				const { cards } = await this.#cards(now);
				const remaining = new Set(cards.map((card) => card.id));
				const count = due.filter(({ id }) => remaining.has(id)).length;
				if (count) await this.inbox.add({
					kind: 'follow-up', title: t('有 {count} 项跟进到了提醒时间', { count }), body: '',
					key: 'follow-up:' + keyOf(due),
				}, 'here');
			}
			state.marks = state.marks.filter((mark) => !due.includes(mark));
			await this.#save(state);
		});
	}

	start(warn) {
		this.#timer = setInterval(() => void this.check().catch((error) => warn(error.message)), 60_000);
		this.#timer.unref();
	}

	stop() {
		clearInterval(this.#timer);
	}
}
