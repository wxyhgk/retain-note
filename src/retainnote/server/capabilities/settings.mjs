import { randomUUID } from 'node:crypto';

import { availableLocales, t } from '@blog/i18n/index.mjs';
import { KINDS, quietWindow } from '../notify/notifier.mjs';
import { THEMES, TEXT_SIZES } from '../../common/appearance-values.mjs';
import { AGENT_MODEL_LIST, AGENT_MODEL_SET, agentModelList, agentModelSet, chatModelSetup } from './chat-model-setup.mjs';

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
	if (choice === 'light') return t('亮色');
	if (choice === 'dark') return t('暗色');
	if (typeof choice === 'boolean') return choice ? t('开启') : t('关闭');
	return availableLocales().find(({ id }) => id === choice)?.name ?? choice;
}

/**
 * Uses the same settings services as the desktop routes. `reportChange` hands a change to the host for desktop
 * notices. The desktop can call `undo` with the change ID. Undo records live for this server run.
 */
export function createSettingsCapability({ localeSettings, appearanceSettings, notifier, aiSettings, embeddingSettings, aiServices, agentModelSettings, unmanagedModelAgents, pluginsShown, reportChange }) {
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

	const appearanceOperation = (key, values, label, description) => ({
		description,
		access: 'write',
		permission: 'allow',
		inputSchema: {
			type: 'object',
			properties: { [key]: { type: typeof values[0] === 'number' ? 'integer' : 'string', enum: [...values] } },
			required: [key],
			additionalProperties: false,
		},
		async execute(patch) {
			const { before, after, fieldRevisions } = await appearanceSettings.set(patch);
			if (before[key] === after[key]) return { changed: false };
			return changed('appearance', key, label(), before[key], after[key], () => appearanceSettings.set({ [key]: before[key] }, { expectedRevision: fieldRevisions[key] }));
		},
	});

	const capability = {
		id: 'settings',
		version: 5,
		nodes: {
			'/settings/locale': {
				read: 'read', write: 'set_locale', schema: { type: 'string', enum: ['system', ...availableLocales().map(({ id }) => id)] },
				select: ({ locale }) => locale.chosen, input: (locale) => ({ locale }),
			},
			...Object.fromEntries(KINDS.map((kind) => [`/settings/notifications/${kind}`, {
				read: 'read', schema: { type: 'boolean' },
				select: ({ notifications }) => notifications.kinds[kind],
				...(Object.hasOwn(NOTICE_LABELS, kind) && { write: 'set_notifications', input: (enabled) => ({ kind, enabled }) }),
			}])),
			'/settings/image-model': { read: 'read', schema: { type: 'object' }, select: ({ imageModel }) => imageModel },
			'/settings/embedding-model': { read: 'read', schema: { type: 'object' }, select: ({ embeddings }) => embeddings },
			...(aiServices && { '/settings/chat-models': { read: 'read', schema: { type: 'object' }, select: ({ chatModels }) => chatModels } }),
			...(aiServices && { '/settings/configure-chat-model': { action: 'configure_chat_model' } }),
			...(agentModelSettings && { '/settings/agents': { action: 'agents_list' }, '/settings/agent-model': { action: 'agents_set_model' } }),
			...(pluginsShown && { '/plugins/enabled': { read: 'read', schema: { type: 'array', items: { type: 'object' } }, select: ({ plugins }) => plugins } }),
			...(appearanceSettings && {
				'/settings/theme': {
					read: 'read', write: 'set_theme', schema: { type: 'string', enum: [...THEMES] },
					select: (settings) => settings.appearance.theme, input: (theme) => ({ theme }),
				},
				'/settings/text-size': {
					read: 'read', write: 'set_text_size', schema: { type: 'integer', enum: [...TEXT_SIZES] },
					select: (settings) => settings.appearance.textSize, input: (textSize) => ({ textSize }),
				},
			}),
		},
		operations: {
			...(aiServices && {
				configure_chat_model: {
					...chatModelSetup,
					async execute(input, context) {
						const unmanagedAgents = !input.kind && unmanagedModelAgents ? await unmanagedModelAgents() : [];
						const result = await aiServices.configureModel(input, context?.canWriteChatModels, context?.signal);
						return { ...result, ...(unmanagedAgents.length ? { unmanagedAgents } : {}) };
					},
				},
			}),
			...(agentModelSettings ? {
				agents_list: {
					...agentModelList,
					async execute() {
						return { agents: await agentModelSettings.list() };
					},
				},
				agents_set_model: {
					...agentModelSet,
					async execute(input, context) {
						if (context?.canWriteChatModels?.() !== true) throw Object.assign(new Error(t('当前对话不能配置模型服务')), { statusCode: 403 });
						return agentModelSettings.setModel(input, { signal: context?.signal });
					},
				},
			} : {}),
			read: {
				description: 'Read appearance, enabled plugins, language, notification switches and model configuration status. Credentials and service URLs are omitted.',
				access: 'read',
				inputSchema: { type: 'object', properties: {}, additionalProperties: false },
				async execute() {
					const [locale, notifications, ai, embeddings, models, appearance, plugins] = await Promise.all([
						localeSettings.shown(),
						notifier.settings(),
						aiSettings.shown(),
						embeddingSettings.shown(),
						aiServices?.shown(),
						appearanceSettings?.shown(),
						pluginsShown?.(),
					]);
					return {
						locale,
						...(appearance && { appearance: { theme: appearance.theme, textSize: appearance.textSize, textSizes: TEXT_SIZES } }),
						...(plugins && { plugins }),
						notifications: {
							awayAfter: notifications.awayAfter,
							always: notifications.always,
							quiet: quietWindow(notifications.quiet) ? notifications.quiet : '',
							kinds: Object.fromEntries(KINDS.map((kind) => [kind, notifications.kinds[kind]])),
						},
						imageModel: { provider: ai.provider, model: ai.model, hasKey: ai.hasKey, keySaved: ai.keySaved },
						embeddings: { model: embeddings.model, configured: embeddings.configured, keySaved: embeddings.keySaved },
						...(models && {
							chatModels: { last: models.last, services: models.services.map(({ id, name, preset, protocols, usedBy, model, choices, hasKey }) => ({ id, name, preset, protocols, usedBy, model, models: choices, hasKey })) },
						}),
					};
				},
			},
			...(appearanceSettings && {
				set_theme: appearanceOperation('theme', THEMES, () => t('主题'), 'Set the desktop theme to system, light, or dark. The user can undo it.'),
				set_text_size: appearanceOperation('textSize', TEXT_SIZES, () => t('正文字号'), 'Set the desktop note text size to an allowed value from settings.read. The user can undo it.'),
			}),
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

	return { capability, undo, hasUndo: (id) => undoable.has(id) };
}
