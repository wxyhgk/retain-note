import { configured } from '@blog/agents/inline-ai.mjs';
import { QUIET_MARKER, splitQuiet } from '@blog/agents/quiet.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * Told each run (as OpenMuse's background passes are, its SURFACING): when there is nothing new, or nothing worth the
 * author's attention, the answer begins with the marker, so that they are not told of it (quiet.mjs).
 */
const QUIET_RULE = `这是定时任务按时自己跑的一次，作者多半不在电脑前；有值得告诉作者的新东西或进展才会通知他。如果这次没有新东西、没有值得作者注意的事（只是查了一遍、在等、什么也没找到），回答的第一行以 ${QUIET_MARKER} 开头，后面用一句话说查了什么，这样就不会打扰作者；有值得说的，就照常回答，不要写 ${QUIET_MARKER}。`; // i18n-ignore: for the AI

/**
 * How a scheduled task's run is told the AI (automations.mjs's `dispatch`): in the AI panel's conversations, so the
 * author opens it there like any other. By default every run goes on in the task's one conversation (named after it);
 * a task asking for a new one each run (`reuse` off), or whose conversation is gone, begins one. The task's model and
 * options are chosen in it first. Resolves once the AI's turn is over: done, failed (what it said went wrong), or
 * stopped (by the author, or the RetainNote closing); with its answer, and whether that began with [quiet] (nothing worth
 * telling: the answer marked `quiet`, the time it ended, for the panel to show it as one gray line).
 * @param {{ panel: ReturnType<typeof import('./panel-conversations.mjs').panelConversations>, conversations: import('@blog/agents/agent-sessions.mjs').AgentSessions, running?: Set<string> }} options
 * `running`: the conversations a run's turn is going on in, while it does (their turns are the run's, told of by
 * the task, not as the AI done: session-notices.mjs)
 * @returns {import('./automations.mjs').Dispatch}
 */
export function agentDispatch({ panel, conversations, running = new Set() }) {
	return async (task, _run, started) => {
		let session = null;
		if (task.reuse && task.conversationId) {
			try {
				session = await panel.awake(task.conversationId);
			} catch (error) {
				// Deleted by the author, or its AI not in the panel any more: a new one.
				if (error?.statusCode !== 404) throw error;
			}
		}
		if (!session) {
			session = await conversations.start(await panel.begun(task.agent));
			await conversations.rename(session.id, task.name);
		}
		await started(session.id);
		// The author talking in it just now: not interrupted.
		if (session.state !== 'idle') return { status: 'skipped', error: t('这个对话正在做别的事，这一次跳过了') };
		await configured(session, task.options);
		const asked = session.items.length;
		running.add(session.id);
		try {
			session.prompt(task.prompt, { rules: [QUIET_RULE] });
			const outcome = await turnOver(session, asked);
			return { ...outcome, ...answerOf(session, asked) };
		} finally {
			running.delete(session.id);
		}
	};
}

/**
 * The answer of the turn begun at item `from` (its last words said), and whether it began with [quiet]: marked so in
 * the conversation (the time it ended), to be shown as one gray line.
 */
function answerOf(session, from) {
	const said = session.items.slice(from).findLast((item) => item.kind === 'message' && item.text.trim());
	if (!said) return { answer: '', quiet: false };
	const { quiet, text } = splitQuiet(said.text);
	if (quiet) {
		try {
			session.putItem({ ...said, quiet: Date.now() });
		} catch {
			// Taken out meanwhile (gone back from).
		}
	}
	return { answer: quiet ? text : said.text, quiet };
}

/** How the turn begun at item `from` of `session` went, once it is over. */
function turnOver(session, from) {
	return new Promise((resolve) => {
		let done = false;
		let stop = null;
		const check = () => {
			if (done || session.state === 'running' || session.state === 'starting') return;
			done = true;
			stop?.();
			const turn = session.items.slice(from);
			const failed = turn.findLast((item) => item.kind === 'error');
			const ended = turn.findLast((item) => item.kind === 'stop');
			if (session.state === 'failed') resolve({ status: 'failed', error: session.error || t('AI 出错了') });
			else if (session.state === 'closed') resolve({ status: 'stopped', error: t('对话在它做完前关掉了') });
			else if (failed) resolve({ status: 'failed', error: failed.message ?? '' });
			else if (ended?.reason === 'cancelled') resolve({ status: 'stopped', error: t('被停下了') });
			else if (ended) resolve({ status: 'failed', error: t('没有做完（{reason}）', { reason: ended.reason }) });
			else resolve({ status: 'succeeded' });
		};
		stop = session.subscribe(check);
		if (done) stop();
	});
}
