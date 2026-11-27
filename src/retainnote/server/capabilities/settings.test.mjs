import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AiSettings } from '../ai/ai-settings.mjs';
import { PanelModels } from '../ai/panel-models.mjs';
import { LocaleSettings } from '../locale-settings.mjs';
import { AppearanceSettings } from '../appearance-settings.mjs';
import { Notifier } from '../notify/notifier.mjs';
import { EmbeddingSettings } from '../semantic/embedding-settings.mjs';
import { createSettingsCapability } from './settings.mjs';

async function settingsAt(t, { initial = {}, reportChange } = {}) {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-settings-capability-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const file = join(folder, 'settings.json');
	await writeFile(file, JSON.stringify(initial));
	const localeSettings = new LocaleSettings(file);
	const appearanceSettings = new AppearanceSettings(file);
	const notifier = new Notifier({ settingsFile: file });
	const { capability, undo } = createSettingsCapability({
		localeSettings,
		appearanceSettings,
		notifier,
		aiSettings: new AiSettings(file, { env: { OPENAI_API_KEY: 'test-environment-secret' } }),
		embeddingSettings: new EmbeddingSettings(file),
		panelModels: new PanelModels(file),
		reportChange,
	});
	return { operations: capability.operations, localeSettings, appearanceSettings, notifier, undo };
}

test('settings read projects the supported values and keeps credentials, URLs and workspace IDs private', async (t) => {
	const { operations } = await settingsAt(t, {
		initial: {
			ai: { provider: 'openai', model: 'vision-test', baseUrl: 'https://hidden.example', workspaceId: 'workspace-secret' },
			embeddings: { model: 'embedding-test', baseUrl: 'https://hidden.example', apiKey: 'test-embedding-secret' },
			panelModels: { provider: 'deepseek', services: { deepseek: { main: 'model-test', baseUrl: 'https://hidden.example', apiKey: 'test-chat-secret' } } },
			notify: { quiet: '22:00-08:00', kinds: { job: false } },
			qq: { secret: 'test-qq-secret' },
		},
	});
	const result = await operations.read.execute({});
	assert.equal(result.locale.chosen, 'system');
	assert.equal(result.notifications.kinds.job, false);
	assert.equal(result.notifications.quiet, '22:00-08:00');
	assert.deepEqual(result.imageModel, { provider: 'openai', model: 'vision-test', hasKey: true, keySaved: false });
	assert.deepEqual(result.embeddings, { model: 'embedding-test', configured: true, keySaved: true });
	assert.equal(result.chatModels.chosen, 'deepseek');
	assert.equal(result.chatModels.providers.find(({ id }) => id === 'deepseek').hasKey, true);
	assert.doesNotMatch(JSON.stringify(result), /secret|hidden\.example/u);
});

test('appearance imports old choices once and undo guards the changed field', async (t) => {
	const { appearanceSettings, operations, undo } = await settingsAt(t);
	const events = [];
	appearanceSettings.subscribe((value) => events.push(value));
	await appearanceSettings.set({ theme: 'light', textSize: 17 }, { seed: true });
	await appearanceSettings.set({ theme: 'system', textSize: 16 }, { seed: true });
	const theme = await operations.set_theme.execute({ theme: 'dark' });
	const size = await operations.set_text_size.execute({ textSize: 20 });
	assert.equal((await operations.read.execute({})).appearance.textSize, 20);
	await undo(theme.id);
	await appearanceSettings.set({ textSize: 18 });
	await assert.rejects(undo(size.id), { statusCode: 409 });
	assert.deepEqual(await appearanceSettings.shown(), { theme: 'light', textSize: 18, revision: 5 });
	assert.deepEqual(events.map((value) => value.revision), [1, 2, 3, 4, 5]);
});

test('writes use the desktop services and report reversible before and after values', async (t) => {
	const notices = [];
	const { operations, localeSettings, notifier, undo } = await settingsAt(t, { reportChange: (notice) => notices.push(notice) });
	await assert.rejects(operations.set_locale.execute({ locale: 'unknown' }), { statusCode: 400 });
	assert.deepEqual(await operations.set_locale.execute({ locale: 'system' }), { changed: false });
	assert.equal(notices.length, 0);
	const language = await operations.set_locale.execute({ locale: 'zh-CN' });
	assert.equal(await localeSettings.chosen(), 'zh-CN');
	assert.equal(language.notified, true);
	assert.equal(notices[0].id, language.id);
	assert.deepEqual(notices[0].changes, [{ key: 'locale', before: 'system', after: 'zh-CN' }]);
	assert.deepEqual(await undo(language.id), { undone: true, group: 'locale', changes: [{ key: 'locale', before: 'zh-CN', after: 'system' }] });
	assert.equal(await localeSettings.chosen(), 'system');
	await assert.rejects(undo(language.id), { statusCode: 404 });

	const notifications = await operations.set_notifications.execute({ kind: 'job', enabled: false });
	await notifier.set({ kinds: { 'ai-done': false } });
	assert.equal((await notifier.settings()).kinds.job, false);
	assert.deepEqual((await undo(notifications.id)).changes, [{ key: 'job', before: false, after: true }]);
	const shown = await notifier.settings();
	assert.equal(shown.kinds.job, true);
	assert.equal(shown.kinds['ai-done'], false);
	assert.equal(operations.set_notifications.inputSchema.properties.kind.enum.includes('ai-waiting'), false);
});

test('a concurrent desktop edit wins and failed notice delivery keeps the undo record', async (t) => {
	const { operations, localeSettings, notifier, undo } = await settingsAt(t, {
		reportChange: async () => { throw new Error('Offline'); },
	});
	const language = await operations.set_locale.execute({ locale: 'zh-CN' });
	assert.equal(language.notified, false);
	await localeSettings.set('system');
	await assert.rejects(undo(language.id), { statusCode: 409 });
	assert.equal(await localeSettings.chosen(), 'system');

	const notifications = await operations.set_notifications.execute({ kind: 'job', enabled: false });
	await notifier.set({ kinds: { job: true } });
	await assert.rejects(undo(notifications.id), { statusCode: 409 });
	assert.equal((await notifier.settings()).kinds.job, true);
});
