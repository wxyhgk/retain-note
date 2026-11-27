import { randomUUID } from 'node:crypto';

import { availableLocales, t } from '@blog/i18n/index.mjs';
import { KINDS, quietWindow } from '../notify/notifier.mjs';

const MAX_UNDO = 200;
const NOTICE_LABELS = {
	job: () => t('计算完成'),
	'ai-done': () => t('AI 做完了'),
	automation: () => t('定时任务'),
	brief: () => t('每天简报'),
	found: () => t('推荐'),
	'ai-message': () => t('AI 消息'),
};

function choiceLabel(choice) {
	if (choice === 'system') return t('跟随系统');
	if (typeof choice === 'boolean') return choice ? t('开启') : t('关闭');
	return availableLocales().find(({ id }) => id === choice)?.name ?? choice;
}

/**
 * Uses the same settings services as the desktop routes. `reportChange` hands a change to the host for desktop
 * notices. The desktop can call `undo` with the change ID. Undo records live for this server run.
 */
export function createSettingsCapability({ localeSettings, notifier, aiSettings, embeddingSettings, panelModels, reportChange }) {
	const undoable = new Map();

	async function changed(group, key, label, before, after, restore) {
		const id = randomUUID();
		const changes = [{ key, before, after }];
		undoable.set(id, { group, changes, restore });
		if (undoable.size > MAX_UNDO) undoable.delete(undoable.keys().next().value);
		const title = t('AI 修改了设置');
		const body = t('{setting}：{before} → {after}', { setting: label, before: choiceLabel(before), after: choiceLabel(after) });
		let notified = false;
		if (reportChange) {
			try {
				await reportChange({ id, group, changes, title, body });
				notified = true;
			} catch {
				// The setting was saved and can still be undone if notice delivery failed.
			}
		}
		return { changed: true, id, group, changes, notified };
	}

	const capability = {
		id: 'settings',
		version: 1,
		operations: {
			read: {
				description: 'Read language, notification switches and model configuration status. Credentials and service URLs are omitted.',
				access: 'read',
				inputSchema: { type: 'object', properties: {}, additionalProperties: false },
				async execute() {
					const [locale, notifications, ai, embeddings, models] = await Promise.all([
						localeSettings.shown(),
						notifier.settings(),
						aiSettings.shown(),
						embeddingSettings.shown(),
						panelModels?.shown(),
					]);
					return {
						locale,
						notifications: {
							awayAfter: notifications.awayAfter,
							always: notifications.always,
							quiet: quietWindow(notifications.quiet) ? notifications.quiet : '',
							kinds: Object.fromEntries(KINDS.map((kind) => [kind, notifications.kinds[kind]])),
						},
						imageModel: { provider: ai.provider, model: ai.model, hasKey: ai.hasKey, keySaved: ai.keySaved },
						embeddings: { model: embeddings.model, configured: embeddings.configured, keySaved: embeddings.keySaved },
						...(models && {
							chatModels: { chosen: models.chosen, providers: models.providers.map(({ id, main, fast, hasKey }) => ({ id, main, fast, hasKey })) },
						}),
					};
				},
			},
			set_locale: {
				description: 'Set the interface language. Use settings.read to see available locale IDs, or use system.',
				access: 'write',
				permission: 'allow',
				inputSchema: {
					type: 'object',
					properties: { locale: { type: 'string' } },
					required: ['locale'],
					additionalProperties: false,
				},
				async execute({ locale }) {
					const before = await localeSettings.chosen();
					if (before === locale) return { changed: false };
					await localeSettings.set(locale, { expected: before });
					return changed('locale', 'locale', t('语言'), before, locale, () => localeSettings.set(before, { expected: locale }));
				},
			},
			set_notifications: {
				description: 'Enable or disable one category of routine notifications.',
				access: 'write',
				permission: 'allow',
				inputSchema: {
					type: 'object',
					properties: { kind: { type: 'string', enum: Object.keys(NOTICE_LABELS) }, enabled: { type: 'boolean' } },
					required: ['kind', 'enabled'],
					additionalProperties: false,
				},
				async execute({ kind, enabled }) {
					const before = (await notifier.settings()).kinds[kind];
					if (before === enabled) return { changed: false };
					const set = (value, expected) => notifier.set({ kinds: { [kind]: value } }, { expectedKinds: { [kind]: expected } });
					await set(enabled, before);
					return changed('notifications', kind, NOTICE_LABELS[kind](), before, enabled, () => set(before, enabled));
				},
			},
		},
	};

	async function undo(id) {
		const entry = undoable.get(id);
		if (!entry) throw Object.assign(new Error(t('这项设置修改已经撤销或找不到了')), { statusCode: 404 });
		await entry.restore();
		undoable.delete(id);
		return { undone: true, group: entry.group, changes: entry.changes.map(({ key, before, after }) => ({ key, before: after, after: before })) };
	}

	return { capability, undo };
}
