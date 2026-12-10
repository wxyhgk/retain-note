import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { AiSettings } from '../ai/ai-settings.mjs';
import { AiServices } from '../ai/ai-services.mjs';
import { LocaleSettings } from '../locale-settings.mjs';
import { AppearanceSettings } from '../appearance-settings.mjs';
import { Notifier } from '../notify/notifier.mjs';
import { EmbeddingSettings } from '../semantic/embedding-settings.mjs';
import { createSettingsCapability } from './settings.mjs';
import { CapabilityRegistry } from './registry.mjs';

async function settingsAt(t, { initial = {}, reportChange } = {}) {
	const folder = await mkdtemp(join(tmpdir(), 'retainnote-settings-capability-'));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const file = join(folder, 'settings.json');
	await writeFile(file, JSON.stringify(initial));
	const localeSettings = new LocaleSettings(file);
	const appearanceSettings = new AppearanceSettings(file);
	const notifier = new Notifier({ settingsFile: file });
	const { capability, undo, hasUndo } = createSettingsCapability({
		localeSettings,
		appearanceSettings,
		notifier,
		aiSettings: new AiSettings(file, { env: { OPENAI_API_KEY: 'test-environment-secret' } }),
		embeddingSettings: new EmbeddingSettings(file),
		aiServices: new AiServices(file),
		reportChange,
	});
	return { file, capability, operations: capability.operations, localeSettings, appearanceSettings, notifier, undo, hasUndo };
}

test('[TREE-01] settings paths retain live values and keep credentials, URLs and workspace IDs private', async (t) => {
	const { operations, capability, localeSettings, notifier } = await settingsAt(t, {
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
	// Claude Code's service of before, as one of 设置 › AI › 服务 now: chosen for it, its key there, never shown.
	assert.equal(result.chatModels.last.claude.service, 'svc-deepseek');
	assert.equal(result.chatModels.services.find(({ id }) => id === 'svc-deepseek').hasKey, true);
	assert.doesNotMatch(JSON.stringify(result), /secret|hidden\.example/u);
	const registry = new CapabilityRegistry();
	registry.register(capability);
	assert.deepEqual(await registry.readControl('/settings/chat-models'), result.chatModels);
	assert.deepEqual(await registry.readControl('/settings/embedding-model'), result.embeddings);
	await registry.writeControl('/settings/locale', 'zh-CN');
	await registry.writeControl('/settings/notifications/job', true);
	assert.equal(await localeSettings.chosen(), 'zh-CN');
	assert.equal((await notifier.settings()).kinds.job, true);
	await assert.rejects(registry.writeControl('/settings/notifications/job', false, {}, { readOnly: true }), { code: 'denied' });
	assert.equal(await registry.readControl('/settings/notifications/job'), true);
	assert.equal(registry.listControls('/settings/notifications/ai-waiting')[0].writable, false);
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
	assert.deepEqual(await appearanceSettings.shown(), { theme: 'light', textSize: 18, seasonalTouch: true, seasonalTheme: 'auto', revision: 5 });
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

test('[SET-02] an older settings file gets independent field revisions and skips no-op events', async (t) => {
	const notices = [];
	const initial = { appearance: { theme: 'light', textSize: 16, revision: 7 } };
	const { file, operations, appearanceSettings, undo } = await settingsAt(t, { initial, reportChange: (notice) => notices.push(notice) });
	const events = [];
	appearanceSettings.subscribe((event) => events.push(event));
	const theme = await operations.set_theme.execute({ theme: 'dark' });
	assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).appearance,
		{ theme: 'dark', textSize: 16, seasonalTouch: true, seasonalTheme: 'auto', revision: 8, fieldRevisions: { theme: 8, textSize: 7, seasonalTouch: 7, seasonalTheme: 7 } });
	assert.deepEqual(await operations.set_theme.execute({ theme: 'dark' }), { changed: false });
	assert.equal(notices.length, 1);
	assert.equal(events.length, 1);
	const size = await operations.set_text_size.execute({ textSize: 18 });
	await undo(theme.id);
	assert.deepEqual(await appearanceSettings.shown(), { theme: 'light', textSize: 18, seasonalTouch: true, seasonalTheme: 'auto', revision: 10 });

	await appearanceSettings.set({ textSize: 20 });
	await assert.rejects(undo(size.id), { statusCode: 409 });
	await appearanceSettings.set({ textSize: 18 });
	await assert.rejects(undo(size.id), { statusCode: 409 });
	assert.deepEqual(await appearanceSettings.shown(), { theme: 'light', textSize: 18, seasonalTouch: true, seasonalTheme: 'auto', revision: 12 });
});

test('[SET-03] failed settings storage has no side effects and a failed notice keeps undo', async (t) => {
	let noticeAttempts = 0;
	const { file, operations, appearanceSettings, undo, hasUndo } = await settingsAt(t, {
		initial: { appearance: { theme: 'light', textSize: 16, revision: 1 } },
		reportChange: async () => { noticeAttempts += 1; throw new Error('Notice disk unavailable'); },
	});
	const events = [];
	appearanceSettings.subscribe((event) => events.push(event));
	const backup = file + '.bak';
	await rename(file, backup);
	await mkdir(file);
	await assert.rejects(operations.set_theme.execute({ theme: 'dark' }), { code: 'EISDIR' });
	await rm(file, { recursive: true });
	await rename(backup, file);
	assert.equal((await appearanceSettings.shown()).theme, 'light');
	assert.deepEqual(events, []);
	assert.equal(noticeAttempts, 0);

	const change = await operations.set_theme.execute({ theme: 'dark' });
	assert.equal(change.changed, true);
	assert.equal(change.notified, false);
	assert.equal(noticeAttempts, 1);
	assert.equal((await new AppearanceSettings(file).shown()).theme, 'dark');
	assert.equal(hasUndo(change.id), true);
	await undo(change.id);
	assert.equal((await appearanceSettings.shown()).theme, 'light');
	assert.equal(hasUndo(change.id), false);
});
