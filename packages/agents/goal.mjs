// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src/lib/goals/goalState.ts, MIT License, Copyright (c) 2026 ReinAgent Contributors.

import { t } from '@blog/i18n/index.mjs';

/**
 * A conversation's goal (`/goal 把 HF 推导写完整`): set by the author, kept with the conversation (chats/), told its
 * agent with each thing said until it is paused or cleared. What `/goal …` asks (`parseGoalCommand`, the AI panel
 * reads it), and how the goal is told (`goalSaid`: tell.context puts it where the author is, so pi has it in its
 * system prompt each run, another agent after each thing said).
 *
 * As ReinAgent's (after ZCode's session goal): pause, resume and clear are the whole of what follows /goal, not its
 * first word, so that 「/goal clear the build cache」 is a goal, not clearing it; the goal written between tags of its
 * own, escaped, so what it says cannot close them.
 */

/**
 * @typedef {'active' | 'paused'} GoalStatus
 * @typedef {{ objective: string, status: GoalStatus, updated: string }} Goal
 * @typedef {{ action: 'show' } | { action: 'pause' } | { action: 'resume' } | { action: 'clear' } | { action: 'set', objective: string }} GoalCommand
 */

/** How long a goal may be (it goes with every turn). */
export const GOAL_MAX = 2000;

/**
 * What follows `/goal`: nothing, to show it; `pause`, `resume`, `clear` (the whole of it, any case); `replace <goal>`
 * to set one that is one of those words; anything else, the goal.
 * @param {string} args
 * @returns {GoalCommand}
 */
export function parseGoalCommand(args) {
	const trimmed = (args ?? '').trim();
	if (!trimmed) return { action: 'show' };
	const lower = trimmed.toLowerCase();
	if (lower === 'pause') return { action: 'pause' };
	if (lower === 'resume') return { action: 'resume' };
	if (lower === 'clear') return { action: 'clear' };
	if (lower === 'replace') return { action: 'set', objective: '' };
	if (lower.startsWith('replace ')) return { action: 'set', objective: trimmed.slice('replace '.length).trim() };
	return { action: 'set', objective: trimmed };
}

/**
 * The goal after `command` (set, pause, resume, clear): null when cleared. One that cannot be (an empty goal, pausing
 * none) throws, with a statusCode for the server to answer by.
 * @param {Goal | null} goal
 * @param {GoalCommand} command
 * @returns {Goal | null}
 */
export function goalAfter(goal, command, now = new Date().toISOString()) {
	const refused = (message) => Object.assign(new Error(message), { statusCode: goal || command.action === 'set' ? 400 : 409 });
	switch (command?.action) {
		case 'set': {
			const objective = typeof command.objective === 'string' ? command.objective.trim() : '';
			if (!objective) throw refused(t('目标不能为空：/goal 后面写上要达成的事'));
			if (objective.length > GOAL_MAX) throw refused(t('目标太长了（最多 {count} 字）', { count: GOAL_MAX }));
			return { objective, status: 'active', updated: now };
		}
		case 'pause':
		case 'resume':
			if (!goal) throw refused(t('这段对话还没有目标'));
			return { ...goal, status: command.action === 'pause' ? 'paused' : 'active', updated: now };
		case 'clear':
			return null;
		default:
			throw Object.assign(new Error(t('不认识的 /goal 命令')), { statusCode: 400 });
	}
}

/** The goal as written between its tags: what would close them escaped. */
export function escapeGoalPromptText(input) {
	return String(input).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/**
 * The goal as its agent is told it, each turn (where the author is: tell.context's standing part); empty for none.
 * @param {Goal | null | undefined} goal
 */
export function goalSaid(goal) {
	if (!goal || typeof goal.objective !== 'string' || !goal.objective.trim()) return '';
	const lines = [
		`这段对话的目标（作者用 /goal 定的，以这里为准）：${goal.status === 'paused' ? '已暂停' : '进行中'}`, // i18n-ignore: for the AI
		'<goal>',
		escapeGoalPromptText(goal.objective.trim()),
		'</goal>',
	];
	if (goal.status === 'paused') lines.push('目标暂停了：作者说继续或换一个目标之前，不要接着做它，只做这一轮说的事。'); // i18n-ignore: for the AI
	else lines.push('每一轮都朝这个目标做；这一轮说的事和它无关时先做说的事，做完了说一声离目标还差什么。'); // i18n-ignore: for the AI
	return lines.join('\n');
}
