import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../api.mjs';

/**
 * 助手 (notify/assistant.mjs): its conversation and channels, as the left column's 助手 and its page show them; the
 * conversation opened (made, if there is none). Other devices may open it too, as they chat: what is said there is
 * typed in the RetainNote (the conversation's own prompt route), not from a channel.
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'assistant'>} retainnote
 */
export function assistantRoutes(api, { assistant }) {
	const ready = () => {
		if (!assistant) throw refuse(503, t('RetainNote 还没准备好'));
		return assistant;
	};
	// { conversation: id | null, channels: [{ name, ready }] }
	api.get('/assistant', async () => ready().shown());
	// { conversation }: the one kept, or one made now.
	api.post('/assistant/open', async () => ({ conversation: await ready().open() }));
	const followUps = () => {
		const service = ready().followUps;
		if (!service) throw refuse(503, t('RetainNote 还没准备好'));
		return service;
	};
	api.get('/assistant/follow-ups', async () => followUps().shown());
	api.post('/assistant/follow-ups', async ({ json }) => followUps().change(await json()));
}
