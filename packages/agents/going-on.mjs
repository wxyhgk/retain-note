import { t } from '@blog/i18n/index.mjs';

/**
 * A turn gone on with where it stopped (AgentSession.again): after 重试 or 继续, once RetainNote is back after going
 * away (AgentSessions.goOnAfterRestart), once a usage limit has reset. What said it went wrong is taken away; what the
 * agent is told, and what the conversation says of it, are here.
 */

/** What says a turn went wrong or was stopped: taken away when it is gone on with (again). */
const GONE_WRONG = new Set(['error', 'notice', 'stop']);
/**
 * What is put after a turn by the host, not by its agent (what it changed of the notes, of the memory; a notice the
 * author was sent, `notified`): not what the turn ended with.
 */
const AFTER_TURN = new Set(['changes', 'remembered', 'notified']);

/** Told an agent other than pi in this process when a turn that failed or was stopped is gone on with (重试, 继续). */
const AGAIN = '[上一次回答中途出错或被停下了，没有完成。请从中断的地方接着完成我上面的请求；已经做完的步骤不用重做。]'; // i18n-ignore: for the AI
/**
 * Said to it when RetainNote went away in the middle of its turn and has come back (AgentSessions.goOnAfterRestart):
 * what it started may have finished, or still be running; one that changes something is not done twice on a guess.
 * After t3code's RestartContinuation.ts (MIT; THIRD_PARTY_NOTICES.md).
 */
const AFTER_RESTART = '[RetainNote 刚才重启了，你上一轮做到一半被打断。请从中断的地方接着完成我上面的请求。被打断时，你已经开始的命令或操作可能已经做完，也可能还在跑：在重做任何会改变东西的步骤之前（写文件、提交计算任务、sbatch、安装软件），先确认它没有生效、也没有还在运行；确认不了就说出来，不要重做。已经做完的步骤不用重做。]'; // i18n-ignore: for the AI
/** Said to it once its usage limit has reset (AgentSessions, usage-limits.mjs). */
const AFTER_LIMIT = '[额度已经恢复。请从中断的地方接着做刚才没做完的事；已经做完的步骤不用重做。]'; // i18n-ignore: for the AI

/** What is told the agent to go on (`why`: none for 重试/继续, `restart`, `limit`); `plain` whether it is the plain one. */
export function goOnWords(why) {
	const told = why === 'restart' ? AFTER_RESTART : why === 'limit' ? AFTER_LIMIT : AGAIN;
	return { told, plain: told === AGAIN };
}

/** What is said again to an agent that does not remember the turn (another chosen): after a restart, with why. */
export const afterRestartSaid = (said) => `${said}\n\n${AFTER_RESTART}`;

/** The notice put in the conversation as it is gone on with on its own (none for 重试/继续). */
export function goOnNotice(why) {
	if (why === 'restart') return { severity: 'info', title: t('RetainNote 重启了，接着做'), description: t('上一轮做到一半被打断了；已经叮嘱它先确认做过的步骤，不要重复做。') };
	if (why === 'limit') return { severity: 'info', title: t('额度恢复了，接着做'), description: '' };
	return null;
}

/** What said the turn after `asked` (its index) went wrong or was stopped: those after it, back to what the turn did. */
export function goneWrongAfter(items, asked) {
	const gone = [];
	for (let at = items.length - 1; at > asked; at -= 1) {
		if (GONE_WRONG.has(items[at].kind)) gone.unshift(items[at]);
		else if (!AFTER_TURN.has(items[at].kind)) break;
	}
	return gone;
}

/**
 * How long a turn had worked when it is gone on with (TurnRecord.worked): what it had worked before that, and from when
 * it began to when it ended; cut off by RetainNote going away (never ended), to the last time one of its steps began or
 * ended (`after`: its items), the time it lay stopped not counted. Nothing known of it: 0.
 */
export function workedBefore(turn, after) {
	if (!turn || !Number.isFinite(turn.startedAt)) return 0;
	const before = Number.isFinite(turn.worked) ? Math.max(0, turn.worked) : 0;
	let until = Number.isFinite(turn.endedAt) ? turn.endedAt : 0;
	if (!until) for (const item of after) for (const at of [item.startedAt, item.endedAt]) if (Number.isFinite(at) && at > until) until = at;
	return before + (until > turn.startedAt ? until - turn.startedAt : 0);
}
