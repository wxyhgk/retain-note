import type { ScheduleRule } from '../ai/automations/schedule-rules.ts';
import { jsonOptions, request } from './http.ts';

/** 定时任务 (server/routes/automations.mjs, server/ai/automations.mjs): prompts an AI is told at set times. */

export type AutomationRunStatus = 'running' | 'succeeded' | 'failed' | 'stopped' | 'skipped';

export type AutomationRun = {
	id: string;
	task: string;
	trigger: 'schedule' | 'manual';
	/** When it was due (a scheduled run); `missed`: long before it ran (the RetainNote was closed then). */
	due: number | null;
	missed: boolean;
	started: number;
	ended: number | null;
	status: AutomationRunStatus;
	error: string;
	conversationId: string | null;
};

export type Automation = {
	id: string;
	name: string;
	prompt: string;
	agent: string;
	/** The options chosen for its conversation (its model, how hard it thinks). */
	options: Record<string, string>;
	rule: ScheduleRule;
	/** Every run goes on in the same conversation (`conversationId`); off: a new one each run. */
	reuse: boolean;
	enabled: boolean;
	conversationId: string | null;
	created: number;
	updated: number;
	nextRunAt: number | null;
	lastRunAt: number | null;
	/** An AI's own timer (set_timer): set in the conversation `conversation`, run there; `watch`: a page it watches (watch_page). */
	timer?: { conversation: string; setAt: number; watch?: { slug: string; subtree: boolean; quiet: number; pending?: string[] } };
	running: boolean;
	/** The latest first. */
	runs: AutomationRun[];
};

export type AutomationAsked = Pick<Automation, 'name' | 'prompt' | 'agent' | 'options' | 'rule' | 'reuse'>;

const automationApi = (id: string, action = '') => `/api/retainnote/automations/${encodeURIComponent(id)}${action ? `/${action}` : ''}`;

export function listAutomations(): Promise<{ tasks: Automation[] }> {
	return request('/api/retainnote/automations');
}

export type SchedulePreview = { runs: number[]; timeZone: string; now: number };

export function previewAutomation(rule: ScheduleRule, signal: AbortSignal): Promise<SchedulePreview> {
	return request('/api/retainnote/automations/preview', { ...jsonOptions('POST', rule), signal });
}

export function createAutomation(asked: AutomationAsked): Promise<Automation> {
	return request('/api/retainnote/automations', jsonOptions('POST', asked));
}

export function updateAutomation(id: string, asked: Partial<AutomationAsked>): Promise<Automation> {
	return request(automationApi(id), jsonOptions('PUT', asked));
}

/** Paused (no runs till resumed), or resumed (`paused` false). */
export function pauseAutomation(id: string, paused: boolean): Promise<Automation> {
	return request(automationApi(id, 'pause'), jsonOptions('POST', { paused }));
}

/** 立即运行: its run, begun. */
export function runAutomation(id: string): Promise<AutomationRun> {
	return request(automationApi(id, 'run'), jsonOptions('POST', {}));
}

export function deleteAutomation(id: string): Promise<{ id: string }> {
	return request(automationApi(id, 'delete'), jsonOptions('POST', {}));
}
