import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { keepLastGood } from '../system/last-good.mjs';
import { t } from '@blog/i18n/index.mjs';
import { ownEnv } from '../own-names.mjs';
import { refuse } from '../api.mjs';

/**
 * The RetainNote's own settings (not the AI's, not the plugins'): the language it speaks. And whether it has started: the
 * page says so once its article is shown, which RetainNote.app waits for (a RetainNote that does not get there was broken by an
 * edit: it offers the last good version), and the code's commit is kept as that version (last-good.mjs).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'localeSettings' | 'appearanceSettings' | 'projectRoot' | 'remote' | 'onPageStarted'>} retainnote
 */
export function settingRoutes(api, { localeSettings, appearanceSettings, projectRoot, remote, onPageStarted = () => {} }) {
	// 其他设备访问 (remote/remote-access.mjs): seen and changed on this machine only, never from a device let in by it.
	const here = (request) => {
		if (request.headers['x-retainnote-remote']) throw Object.assign(new Error(t('其他设备访问只能在这台 Mac 上设置')), { statusCode: 403 });
	};
	api.get('/remote', async ({ request }) => {
		here(request);
		return remote.shown();
	});
	api.put('/remote', async ({ request, json }) => {
		here(request);
		return remote.setEnabled((await json())?.enabled === true);
	});
	api.post('/remote/pairing', async ({ request }) => {
		here(request);
		return remote.pairingCode();
	});
	api.delete('/remote/devices/:id', async ({ request, params }) => {
		here(request);
		return remote.removeDevice(params.id);
	});
	api.get('/settings/locale', () => localeSettings.shown());
	api.put('/settings/locale', async ({ json }) => localeSettings.set((await json())?.locale));
	api.get('/settings/appearance', async ({ request }) => ({ ...(await appearanceSettings.shown()), canWrite: !request.headers['x-retainnote-remote'] }));
	api.put('/settings/appearance', async ({ request, json }) => {
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('请在 RetainNote 桌面端修改外观'));
		const { seed, appearance } = (await json()) ?? {};
		return { ...(await appearanceSettings.set(appearance, { seed: seed === true })).after, canWrite: true };
	});
	let started = null;
	api.post('/started', async () => {
		const firstStart = started === null;
		started ??= new Date().toISOString();
		if (firstStart) onPageStarted();
		// A RetainNote opened from the last good version (RETAINNOTE_RESCUE) keeps nothing: its code is that version.
		const kept = ownEnv('RESCUE') === '1' ? { commit: null, why: 'rescue' } : await keepLastGood(projectRoot);
		return { started, kept };
	});
	api.get('/started', () => ({ started }));
	// What the page saw going wrong that it cannot tell itself (overflow-watch.ts): kept for whoever looks into it.
	api.post('/notes', async ({ json }) => {
		const { what } = (await json()) ?? {};
		if (typeof what !== 'string' || !what) return { kept: false };
		await mkdir(join(projectRoot, '.retainnote-cache'), { recursive: true });
		await appendFile(join(projectRoot, '.retainnote-cache', 'retainnote-notes.log'), `==== ${new Date().toISOString()}\n${what.slice(0, 8000)}\n`);
		return { kept: true };
	});
}
