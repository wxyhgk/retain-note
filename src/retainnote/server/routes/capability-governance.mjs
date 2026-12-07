import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../api.mjs';
import { CapabilityError } from '../capabilities/registry.mjs';

/**
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'capabilities' | 'capabilityAudit' | 'desktopReview'>} retainnote
 */
export function capabilityGovernanceRoutes(api, { capabilities, capabilityAudit, desktopReview }) {
	const local = (request) => {
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('请在 RetainNote.app 的主窗口操作'));
	};
	const grants = () => ({ grants: capabilities.grantOptions() });
	api.get('/capability-grants', ({ request }) => {
		local(request);
		return grants();
	});
	api.get('/capability-audit', async ({ request, query }) => {
		local(request);
		return { records: await capabilityAudit.list(query.get('requestId')) };
	});
	api.post('/capability-grants', async ({ request, json }) => {
		local(request);
		if (!desktopReview?.(request.headers['x-retainnote-review'])) throw refuse(403, t('请在 RetainNote.app 的主窗口操作'));
		const { id, minutes } = (await json()) ?? {};
		if (typeof id !== 'string' || ![0, 5, 15, 60].includes(minutes)) throw refuse(400, t('授权参数无效'));
		try {
			if (minutes === 0) capabilities.revoke(id);
			else capabilities.grant(id, { expiresAt: Date.now() + minutes * 60_000 });
		} catch (error) {
			if (error instanceof CapabilityError) throw refuse(403, error.message);
			throw error;
		}
		return grants();
	});
}
