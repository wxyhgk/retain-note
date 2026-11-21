import { configured } from '@blog/agents/inline-ai.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * How a scheduled task's run is told the AI (automations.mjs's `dispatch`): in the AI panel's conversations, so the
 * author opens it there like any other. By default every run goes on in the task's one conversation (named after it);
 * a task asking for a new one each run (`reuse` off), or whose conversation is gone, begins one. The task's model and
 * options are chosen in it first. Resolves once the AI's turn is over: done, failed (what it said went wrong), or
 * stopped (by the author, or the Studio closing).
 * @param {{ panel: ReturnType<typeof import('./panel-conversations.mjs').panelConversations>, conversations: import('@blog/agents/agent-sessions.mjs').AgentSessions }} options
 * @returns {import('./automations.mjs').Dispatch}
 */
export function agentDispatch({ panel, conversations }) {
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
		session.prompt(task.prompt);
		return turnOver(session, asked);
	};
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
