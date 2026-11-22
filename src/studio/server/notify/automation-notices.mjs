import { t } from '@blog/i18n/index.mjs';
import { cut } from './session-notices.mjs';

/**
 * 主动告诉你, of the scheduled tasks (定时任务, automations.mjs `ended`): a run that found something (its answer not
 * begun with [quiet]: automation-dispatch.mjs) told with the task's name and the start of what it found; one that
 * failed, said so with why; one quiet, stopped or skipped, not at all. Key `automation:<task>:<run>`.
 * @param {import('../ai/automations.mjs').Automation} task
 * @param {import('../ai/automations.mjs').AutomationRun} run
 * @param {import('../ai/automations.mjs').RunOutcome} outcome
 */
export function automationNotice(task, run, outcome) {
	const key = `automation:${task.id}:${run.id}`;
	const conversation = run.conversationId ?? null;
	if (outcome.status === 'failed') {
		return { kind: 'automation', title: t('定时任务没做成：{name}', { name: task.name }), body: cut(String(outcome.error ?? '').split('\n')[0], 300), key, conversation };
	}
	if (outcome.status !== 'succeeded' || outcome.quiet) return null;
	return { kind: 'automation', title: t('定时任务：{name}', { name: task.name }), body: cut(outcome.answer ?? '') || t('做完了'), key, conversation };
}
