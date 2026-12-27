import { sendEvents } from '../api.mjs';

export function writeEvent(write, data, name, id) {
	if (name === 'devices') data = { pages: data };
	if (name === 'app-changed') data = { id: data };
	return write(data, name, id);
}

/**
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'watcher' | 'appChanges' | 'semantic' | 'aiEvents' | 'appearanceSettings' | 'authorPrefs' | 'devicesHere' | 'toReview' | 'mods' | 'aiColumns' | 'sendEvent'>} services
 */
export function eventRoutes(api, { watcher, appChanges, semantic, aiEvents, appearanceSettings, authorPrefs, devicesHere, toReview, mods, aiColumns, sendEvent = writeEvent }) {
	// Changes in blog/ have a slug and paths, with optional `writers` per verified article text file.
	// A page app's files changed, `event: app-changed` (`data: {"id":"…"}`); how far 按意思搜's indexing is, `event: semantic-index`
	// (`data: {"state":"indexing","done":3,"total":40}`); the conversations' folders changed (by the author, or the AI that
	// files them), `event: chat-library`: one line for the page, which may keep only a few open.
	api.get('/events', ({ request, response }) =>
		sendEvents(request, response, (write) => {
			const send = (data, name, id) => sendEvent(write, data, name, id);
			const stops = [watcher.subscribe((changes) => send(changes, undefined, watcher.cursor))];
			const since = request.headers['last-event-id'];
			const missed = since ? watcher.changesSince(since) : [];
			if (missed === null) send({}, 'disk-reset', watcher.cursor);
			else if (missed.length) send(missed, undefined, watcher.cursor);
			else send({}, 'disk-cursor', watcher.cursor);
			stops.push(appChanges.subscribe((id) => send(id, 'app-changed')));
			if (semantic) stops.push(semantic.subscribe((progress) => send(progress, 'semantic-index')));
			// The AI side's (ai/assemble.mjs's `events`): `chat-digest`, `chat-library`, `conversation-list` (at once too: the
			// list may have changed while this page was away), `notice` (消息).
			if (aiEvents) stops.push(aiEvents.subscribe((data, name) => send(data, name)));
			if (appearanceSettings) stops.push(appearanceSettings.subscribe((value) => send(value, 'appearance')));
			// What follows the author (author-prefs.mjs): a preference set, `event: prefs` (`{"key":"favorites","value":[…],"from":"…"}`);
			// a conversation's unsent words, `event: chat-draft` (`{"id":"…","text":"…","at":…,"from":"…"}`).
			if (authorPrefs) stops.push(authorPrefs.subscribe(({ kind, ...event }) => send(event, kind === 'draft' ? 'chat-draft' : 'prefs')));
			// Who has the RetainNote open and what each looks at (devices-here.mjs), `event: devices` (`{"pages":[…]}`).
			if (devicesHere) stops.push(devicesHere.subscribe((pages) => send(pages, 'devices')));
			// 待看 (articles/to-review.mjs), `event: review`: a page to look at, changed (`{"type":"page","slug":"…","page":{…}}`) or let go (`page: null`).
			if (toReview) stops.push(toReview.subscribe((event) => send(event, 'review')));
			// 改装 (mods/mods.mjs), `event: mods`: some changed, turned on or off (`{"names":["save-note"]}`): the page loads them again.
			if (mods) stops.push(mods.subscribe((event) => send(event, 'mods')));
			// AI 列 (articles/ai-columns.mjs), `event: ai-column`: a cell being filled, filled (`value`), failed (`error`), let go.
			if (aiColumns) stops.push(aiColumns.subscribe((event) => send(event, 'ai-column')));
			return () => stops.forEach((stop) => stop());
		}), { streams: true });
}
