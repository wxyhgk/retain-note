import { t } from '@blog/i18n/index.mjs';

/**
 * An AI's own timers (set_timer, list_timers, cancel_timer): a reminder it sets itself, told in the conversation it set
 * it in when it is due (automation-dispatch.mjs's timerDispatch). Each is a 定时任务 (automations.mjs, with `timer`), so
 * the author sees it in 对话记录 › 定时任务, can run it now, pause or delete it there; a run that found something is told
 * them as any task's.
 *
 * Kept from running away: at most TIMER_LIMITS.pending waiting in a conversation and TIMER_LIMITS.total in all, at
 * most TIMER_LIMITS.perDay set by a conversation in a day (a timer setting the next when it is due: a chain, not a
 * loop), none sooner than a minute from now, none repeating more often than hourly, none further than 90 days off. A
 * conversation that only reads, and a 子 AI's (a delegated task's), set none.
 *
 * watch_page: a page watched (and the pages under it), the conversation told once it has changed and been left alone
 * a while (Automations.noted, told by the blog watcher); the conversation's own turns' changes not counted. At most
 * TIMER_LIMITS.watches a conversation.
 *
 * The tools' shape (a schedule of kinds, each its own fields; what is said back) is Ramet's:
 * packages/server/src/mcp/tools/timers.mjs (set_timer, list_timers, delete_timer) and watches.mjs (watch_page).
 */

export const TIMER_LIMITS = Object.freeze({ pending: 5, total: 40, perDay: 20, minDelayMinutes: 1, everyMinutes: 60, aheadDays: 90, watches: 5, quietDefault: 10, quietMax: 120 });
const NAME_MAX = 40;
const INSTRUCTION_MAX = 4000;
const DAY = 24 * 60 * 60_000;

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const pad = (value) => String(value).padStart(2, '0');
/** A time as the AI is told it: this machine's, 2026-12-05 14:30 (周六). */
export function localTime(ms) {
	if (ms === null || ms === undefined) return '';
	const date = new Date(ms);
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * A time the AI wrote: this machine's local time `YYYY-MM-DDTHH:MM` (a space for the T, seconds or not), or one with
 * its zone (ISO 8601). Null: not one.
 */
export function parseLocalTime(text) {
	if (typeof text !== 'string') return null;
	const local = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/u.exec(text.trim());
	if (local) {
		const [year, month, day, hour, minute, second] = local.slice(1).map((part) => Number(part ?? 0));
		const date = new Date(year, month - 1, day, hour, minute, second);
		return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day && date.getHours() === hour ? date.getTime() : null;
	}
	if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/u.test(text.trim())) return null;
	const at = Date.parse(text.trim());
	return Number.isFinite(at) ? at : null;
}

/** `HH:MM` as hour and minute; null: not a time of day. */
function clockOf(text) {
	const match = typeof text === 'string' ? /^(\d{1,2}):(\d{2})$/u.exec(text.trim()) : null;
	if (!match) return null;
	const hour = Number(match[1]);
	const minute = Number(match[2]);
	return hour <= 23 && minute <= 59 ? { hour, minute } : null;
}

/**
 * The schedule asked (`{ kind, … }`, as Ramet's set_timer takes it) as a 定时任务's rule (schedule.mjs): `once` (`at`, or
 * `in_minutes` from `now`), `daily` (`time`), `weekly` (`days`, 1 Monday … 7 Sunday, and `time`), `every` (`minutes`,
 * at least TIMER_LIMITS.everyMinutes, at most a day: counted from 0:00 each day). Refused with why.
 */
export function timerRule(schedule, now) {
	if (!schedule || typeof schedule !== 'object' || Array.isArray(schedule)) throw fail(t('schedule 要写成 {"kind": "once", "in_minutes": 30} 这样'));
	switch (schedule.kind) {
		case 'once': {
			const minutes = schedule.in_minutes;
			let at;
			if (minutes !== undefined) {
				if (typeof minutes !== 'number' || !Number.isFinite(minutes)) throw fail(t('in_minutes 要是分钟数'));
				at = now + Math.round(minutes * 60_000);
			} else {
				at = parseLocalTime(schedule.at);
				if (at === null) throw fail(t('at 要写成本机时间 YYYY-MM-DDTHH:MM，比如 {example}', { example: localTime(now + 3_600_000).replace(' ', 'T') }));
			}
			if (at < now + TIMER_LIMITS.minDelayMinutes * 60_000) throw fail(t('定时最早也要在 {count} 分钟以后（现在是 {now}）', { count: TIMER_LIMITS.minDelayMinutes, now: localTime(now) }));
			if (at > now + TIMER_LIMITS.aheadDays * DAY) throw fail(t('定时最多只能设到 {count} 天以后', { count: TIMER_LIMITS.aheadDays }));
			return { unit: 'once', at };
		}
		case 'daily': {
			const clock = clockOf(schedule.time);
			if (!clock) throw fail(t('daily 要给 time（HH:MM）'));
			return { unit: 'daily', ...clock };
		}
		case 'weekly': {
			const clock = clockOf(schedule.time);
			const days = Array.isArray(schedule.days) ? [...new Set(schedule.days.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7))] : [];
			if (!clock || !days.length) throw fail(t('weekly 要给 days（1 是周一 … 7 是周日）和 time（HH:MM）'));
			return { unit: 'weekly', ...clock, weekdays: days.map((day) => day % 7) };
		}
		case 'every': {
			const minutes = schedule.minutes;
			if (!Number.isInteger(minutes) || minutes < TIMER_LIMITS.everyMinutes || minutes > 1440) throw fail(t('every 的 minutes 要在 {least} 到 1440 之间', { least: TIMER_LIMITS.everyMinutes }));
			return { unit: 'minute', interval: minutes };
		}
		default:
			throw fail(t('schedule.kind 只能是 once、daily、weekly、every'));
	}
}

/** A timer still to run (on, with a next time; not a watch's, which waits for its pages). */
const pending = (task) => Boolean(task.timer) && !task.timer.watch && task.enabled && task.nextRunAt !== null && task.nextRunAt !== undefined;

/** What the AI is told of a timer. */
function timerLine(task) {
	const last = task.runs?.[0];
	return {
		id: task.id,
		name: task.name,
		instruction: task.prompt,
		...(task.timer?.watch ? { watching: { page: task.timer.watch.slug, subtree: task.timer.watch.subtree, quiet_minutes: task.timer.watch.quiet, ...(task.timer.watch.pending?.length ? { changed: task.timer.watch.pending } : {}) } } : {}),
		schedule: task.rule.unit === 'watch' ? 'watch' : task.rule.unit === 'once' ? 'once' : task.rule.unit === 'minute' ? `every ${task.rule.interval} min` : task.rule.unit === 'weekly' ? `weekly ${task.rule.weekdays.map((day) => day || 7).join(',')} ${pad(task.rule.hour)}:${pad(task.rule.minute)}` : `${task.rule.unit} ${pad(task.rule.hour)}:${pad(task.rule.minute)}`,
		next: task.enabled && task.nextRunAt ? localTime(task.nextRunAt) : null,
		enabled: task.enabled,
		...(last ? { last: { at: localTime(last.started), status: last.status, ...(last.error ? { error: last.error } : {}) } } : {}),
	};
}

function textResult(text, details) {
	return { content: [{ type: 'text', text }], details };
}

/**
 * The timer tools of the conversation `session` (pi's in this process; the others' by the RetainNote MCP, as the
 * delegation tools are: routes/agent-delegation.mjs), on `automations`. `readOnly`: it only reads (none set);
 * `mayNot(session)`: why this conversation may set none now (a 子 AI's), or null; `sets`: when each conversation set
 * its timers (this server's, kept across its conversations' tools); `pageOf(slug)`: the page's title, null when there is
 * none (watch_page's check).
 * @param {{ automations: import('./automations.mjs').Automations, session: { id: string, agent?: { id: string } }, readOnly?: boolean, mayNot?: ((session: any) => Promise<string | null> | string | null) | null, sets?: Map<string, number[]>, now?: () => number, pageOf?: ((slug: string) => Promise<string | null>) | null }} options
 */
export function createTimerTools({ automations, session, readOnly = false, mayNot = null, sets = new Map(), now = Date.now, pageOf = null }) {
	if (!automations || typeof session?.id !== 'string' || !session.id) throw new TypeError(t('定时工具需要定时任务和对话'));
	const own = async () => (await automations.list()).tasks.filter((task) => task.timer?.conversation === session.id);
	/** Refused: a conversation that only reads, or may not (a 子 AI's). */
	const allowed = async () => {
		if (readOnly || session.readOnly === true) throw fail(t('这个对话只读，不能设定时'), 403);
		const why = await mayNot?.(session);
		if (why) throw fail(why, 403);
	};
	/** Those set by this conversation in the last day; refused when that is as many as may be. */
	const setToday = (at) => {
		const recent = (sets.get(session.id) ?? []).filter((when) => at - when < DAY);
		if (recent.length >= TIMER_LIMITS.perDay) throw fail(t('这个对话一天里已经设了 {count} 个定时，不能再设了', { count: recent.length }), 429);
		return recent;
	};

	const set = {
		name: 'set_timer',
		label: t('设定时'),
		description: `给自己设一个定时：到点时 RetainNote 在这个对话里发一条以「[定时提醒]」开头的消息，叫你按 instruction 去做（原样发给你；对话太长时前面的可能已被压缩，要写清楚做什么、为什么）。作者要你「过一会儿 / 到点 / 每天 / 每周」做某件事或提醒他时用，或者一件事要等一会儿才有结果（计算在跑、等对方回复）时，设好就结束这一轮，不要在这一轮里干等。时间按这台电脑的本地时间；不确定现在几点就用 in_minutes，或先用 list_timers 看现在的时间。schedule：{"kind": "once", "in_minutes": 30} 或 {"kind": "once", "at": "YYYY-MM-DDTHH:MM"} 只一次；{"kind": "daily", "time": "09:00"} 每天；{"kind": "weekly", "days": [1,3,5], "time": "09:00"}（1 是周一 … 7 是周日）；{"kind": "every", "minutes": 120} 每隔多少分钟（最少 ${TIMER_LIMITS.everyMinutes}）。限制：最早 ${TIMER_LIMITS.minDelayMinutes} 分钟以后，最远 ${TIMER_LIMITS.aheadDays} 天；一个对话同时最多 ${TIMER_LIMITS.pending} 个没到点的，一天最多设 ${TIMER_LIMITS.perDay} 个。作者在「对话记录 › 定时任务」里看得到、能删。返回 id 和下次的时间，告诉作者。`, // i18n-ignore: for the AI
		parameters: {
			type: 'object',
			properties: {
				name: { type: 'string', minLength: 1, maxLength: NAME_MAX, description: `短名字，${NAME_MAX} 字以内，比如「看计算结果」「日报」` }, // i18n-ignore: for the AI
				instruction: { type: 'string', minLength: 1, maxLength: INSTRUCTION_MAX, description: '到点要做什么，写清楚（到点时原样发给你）' }, // i18n-ignore: for the AI
				schedule: {
					type: 'object',
					description: '什么时候：once（in_minutes 或 at）、daily（time）、weekly（days、time）、every（minutes）', // i18n-ignore: for the AI
					properties: {
						kind: { type: 'string', enum: ['once', 'daily', 'weekly', 'every'] },
						in_minutes: { type: 'number', description: 'once 用：多少分钟以后' }, // i18n-ignore: for the AI
						at: { type: 'string', description: 'once 用：本机时间 YYYY-MM-DDTHH:MM' }, // i18n-ignore: for the AI
						time: { type: 'string', description: 'daily / weekly 用：24 小时制 HH:MM' }, // i18n-ignore: for the AI
						days: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 7 }, description: 'weekly 用：1 是周一 … 7 是周日' }, // i18n-ignore: for the AI
						minutes: { type: 'integer', minimum: TIMER_LIMITS.everyMinutes, maximum: 1440, description: 'every 用：间隔分钟数' }, // i18n-ignore: for the AI
					},
					required: ['kind'],
				},
			},
			required: ['name', 'instruction', 'schedule'],
			additionalProperties: false,
		},
		async execute(_id, input) {
			await allowed();
			const args = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
			const name = typeof args.name === 'string' ? args.name.trim() : '';
			const instruction = typeof args.instruction === 'string' ? args.instruction.trim() : '';
			if (!name || [...name].length > NAME_MAX) throw fail(t('name 要有，最多 {count} 个字', { count: NAME_MAX }));
			if (!instruction || instruction.length > INSTRUCTION_MAX) throw fail(t('instruction 要有，最多 {count} 个字', { count: INSTRUCTION_MAX }));
			const at = now();
			const rule = timerRule(args.schedule, at);
			const recent = setToday(at);
			const task = await automations.create(
				{ name, prompt: instruction, agent: session.agent?.id || 'pi', options: {}, rule, reuse: true },
				{
					timer: { conversation: session.id, setAt: at },
					// Under the file's lock: the limits as the timers are there now.
					admit: (tasks) => {
						const waiting = tasks.filter(pending);
						if (waiting.filter((task) => task.timer.conversation === session.id).length >= TIMER_LIMITS.pending) throw fail(t('这个对话已经有 {count} 个没到点的定时：先用 cancel_timer 取消不要的', { count: TIMER_LIMITS.pending }), 429);
						if (waiting.length >= TIMER_LIMITS.total) throw fail(t('所有对话加起来已经有 {count} 个没到点的定时了', { count: TIMER_LIMITS.total }), 429);
					},
				},
			);
			sets.set(session.id, [...recent, at]);
			const next = localTime(task.nextRunAt);
			return textResult(`已设定时「${task.name}」，id: ${task.id}，下次 ${next}（现在 ${localTime(at)}）。`, { timer: timerLine(task), now: localTime(at) }); // i18n-ignore: for the AI
		},
	};

	const watch = {
		name: 'watch_page',
		label: t('盯着页面'),
		description: `盯着一个页面（默认连它下面的页面一起）：作者要你「盯着 / 留意 / 有人改了告诉我」某一页时用，比如等作者写完一节再帮他检查、另一个 AI 改了数据库就核对。那里有改动、并且停手 quiet_minutes 分钟（默认 ${TIMER_LIMITS.quietDefault}）后，RetainNote 在这个对话里发一条以「[页面有改动]」开头的消息，写着哪些页面改了，叫你按 instruction 处理；你自己这个对话做事时改的不算。一直盯着，直到用 cancel_timer 取消（list_timers 里能看到它的 id）。一个对话最多盯 ${TIMER_LIMITS.watches} 处。作者在「对话记录 › 定时任务」里看得到、能删。`, // i18n-ignore: for the AI
		parameters: {
			type: 'object',
			properties: {
				page: { type: 'string', minLength: 1, description: '要盯的页面的文件夹名（slug）' }, // i18n-ignore: for the AI
				subtree: { type: 'boolean', description: '连它下面的页面一起盯（默认 true）；数据库的各行就在它下面' }, // i18n-ignore: for the AI
				quiet_minutes: { type: 'integer', minimum: 1, maximum: TIMER_LIMITS.quietMax, description: `停手多少分钟算改完（默认 ${TIMER_LIMITS.quietDefault}）` }, // i18n-ignore: for the AI
				instruction: { type: 'string', maxLength: INSTRUCTION_MAX, description: '有改动时要做什么（默认：看看改了什么，值得作者知道的简要告诉他）' }, // i18n-ignore: for the AI
				name: { type: 'string', maxLength: NAME_MAX, description: '短名字；默认「盯着 <页面标题>」' }, // i18n-ignore: for the AI
			},
			required: ['page'],
			additionalProperties: false,
		},
		async execute(_id, input) {
			await allowed();
			const args = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
			const slug = typeof args.page === 'string' ? args.page.trim() : '';
			const title = slug && !/[/\\]|^\.\.?$/u.test(slug) ? (pageOf ? await pageOf(slug) : slug) : null;
			if (!title) throw fail(t('没有文件夹名为 {slug} 的页面', { slug }), 404);
			const quiet = args.quiet_minutes === undefined ? TIMER_LIMITS.quietDefault : args.quiet_minutes;
			if (!Number.isInteger(quiet) || quiet < 1 || quiet > TIMER_LIMITS.quietMax) throw fail(t('quiet_minutes 要在 1 到 {most} 之间', { most: TIMER_LIMITS.quietMax }));
			const subtree = args.subtree !== false;
			const name = (typeof args.name === 'string' && args.name.trim() ? args.name.trim() : `盯着 ${title}`).slice(0, NAME_MAX); // i18n-ignore: the watch's name, as the AI reads it back
			const instruction = typeof args.instruction === 'string' && args.instruction.trim() ? args.instruction.trim().slice(0, INSTRUCTION_MAX) : '看看改了什么；值得作者知道的，简要告诉他，不用管的就以 [quiet] 开头说一句。'; // i18n-ignore: for the AI
			const at = now();
			const recent = setToday(at);
			const task = await automations.create(
				{ name, prompt: instruction, agent: session.agent?.id || 'pi', options: {}, rule: { unit: 'watch' }, reuse: true },
				{
					timer: { conversation: session.id, setAt: at, watch: { slug, subtree, quiet, pending: [] } },
					admit: (tasks) => {
						const watching = tasks.filter((task) => task.timer?.conversation === session.id && task.timer.watch && task.enabled);
						if (watching.length >= TIMER_LIMITS.watches) throw fail(t('这个对话已经盯着 {count} 处了：先用 cancel_timer 取消不要的', { count: TIMER_LIMITS.watches }), 429);
						if (watching.some((task) => task.timer.watch.slug === slug)) throw fail(t('已经在盯着 {slug} 了', { slug }), 409);
					},
				},
			);
			sets.set(session.id, [...recent, at]);
			return textResult(`已盯着「${title}」${subtree ? '和它下面的页面' : ''}，id: ${task.id}；有改动并停手 ${quiet} 分钟后在这个对话里告诉你。`, { timer: timerLine(task) }); // i18n-ignore: for the AI
		},
	};

	const list = {
		name: 'list_timers',
		label: t('看定时'),
		description: '列出你在这个对话里设的定时和盯着的页面（watch_page）：id、名字、要做什么、时间或盯着哪一页、下次什么时候、是否还开着、最近一次的结果。取消之前先用它找 id。', // i18n-ignore: for the AI
		parameters: { type: 'object', properties: {}, additionalProperties: false },
		async execute() {
			const timers = (await own()).map(timerLine);
			const at = localTime(now());
			return textResult(timers.length ? JSON.stringify({ now: at, timers }, null, 2) : `这个对话还没有定时（现在是 ${at}）。`, { now: at, timers }); // i18n-ignore: for the AI
		},
	};

	const cancel = {
		name: 'cancel_timer',
		label: t('取消定时'),
		description: '取消你在这个对话里设的一个定时或盯着的页面（删掉，之后不再提醒）。只能取消这个对话自己的。', // i18n-ignore: for the AI
		parameters: { type: 'object', properties: { id: { type: 'string', minLength: 1, maxLength: 128, description: 'set_timer 或 list_timers 给出的 id' } }, required: ['id'], additionalProperties: false }, // i18n-ignore: for the AI
		async execute(_id, input) {
			const id = typeof input?.id === 'string' ? input.id.trim() : '';
			const task = (await own()).find((entry) => entry.id === id);
			if (!task) throw fail(t('这个对话没有 id 为 {id} 的定时', { id }), 404);
			await automations.remove(id);
			return textResult(`已取消定时「${task.name}」。`, { id, cancelled: true }); // i18n-ignore: for the AI
		},
	};

	return [set, watch, list, cancel];
}
