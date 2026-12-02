import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../api.mjs';
import { checkName } from '../mods/mods.mjs';

/** The RetainNote MCP's mods tools (bin/retainnote-mcp.mjs), each the capability operation it is (mods-capability.mjs). */
export const MODS_TOOLS = { mods_ui_map: 'mods.ui_map', mods_list: 'mods.list', mods_check: 'mods.check', mods_write: 'mods.write', mods_undo: 'mods.undo', mods_toggle: 'mods.toggle' };

/**
 * 改装 (mods/mods.mjs): the page's (each mod, compiled for it; how it loaded each, what it shows: the UI map; one
 * written, undone, turned on or off from 设置 › 插件, or by a card's 撤销), and the RetainNote MCP's mods_* tools (their
 * conversation named, with its token, as the delegation tools: an AI's change asked of the author first).
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {import('./index.mjs').RetainNote & { mods?: import('../mods/mods.mjs').Mods | null, isDesktopTurn?: (session: any) => boolean }} retainnote
 */
export function modsRoutes(api, { mods = null, capabilities, conversations, delegationAccess = null, isDesktopTurn = () => true }) {
	if (!mods) return;
	/** Changes only from this Mac, not another device's page. */
	const here = (request) => {
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('改装只能在这台 Mac 上改'));
	};

	// The fixed addresses first: `/mods/:name…` would take them for a mod's.
	// What the page says: how it loaded a mod (or what went wrong as one drew, or ran); what it shows (the UI map).
	api.post('/mods/report', async ({ json }) => mods.report((await json()) ?? {}));
	api.put('/mods/ui-map', async ({ json }) => {
		mods.setUiMap(await json());
		return { ok: true };
	});

	/** A conversation's card (`mod-change`) 撤销: the mod put back as it was before that change, the card said undone. */
	api.post('/mods/changes/undo', async ({ request, json }) => {
		here(request);
		const { conversation, item: itemId } = (await json()) ?? {};
		const session = conversations.get(String(conversation ?? ''));
		const item = session.item(String(itemId ?? ''));
		if (item?.kind !== 'mod-change') throw refuse(404, t('没有这条改装记录'));
		if (item.undone) throw refuse(409, t('已经撤销过了'));
		const result = await mods.restore(item.mod, item.before ?? 0, { by: 'author', note: t('撤销了对话里的这次改动（第 {n} 版）', { n: item.version }) });
		session.putItem({ ...item, undone: true });
		return { ...result, compile: result.compile ? { ok: result.compile.ok, errors: result.compile.errors } : null };
	});

	api.get('/mods', async () => ({ mods: await mods.list() }));
	api.get('/mods/:name', async ({ params }) => {
		const name = checkName(params.name);
		return { name, files: (await mods.files(name)) ?? null, versions: await mods.history(name) };
	});
	api.put('/mods/:name', async ({ params, request, json }) => {
		here(request);
		const { files, replace = false, note = '' } = (await json()) ?? {};
		const result = await mods.write(params.name, files, { replace: replace === true, by: 'author', note: typeof note === 'string' ? note : '' });
		return { ...result, compile: result.compile ? { ok: result.compile.ok, errors: result.compile.errors } : null };
	});
	api.post('/mods/:name/undo', async ({ params, request, json }) => {
		here(request);
		const { version } = (await json()) ?? {};
		const result = Number.isInteger(version) ? await mods.restore(params.name, version, { by: 'author' }) : await mods.undo(params.name, { by: 'author' });
		return { ...result, compile: result.compile ? { ok: result.compile.ok, errors: result.compile.errors } : null };
	});
	api.put('/mods/:name/enabled', async ({ params, request, json }) => {
		here(request);
		const { enabled } = (await json()) ?? {};
		if (typeof enabled !== 'boolean') throw refuse(400, t('要说打开还是关掉'));
		return mods.setEnabled(params.name, enabled);
	});

	/**
	 * A mod compiled, as the page imports it (by its files' fingerprint: a new one each change, kept by the browser no
	 * longer than that). One that does not compile is a module that throws why.
	 */
	api.get('/mods/:name/module/:hash', async ({ params, response }) => {
		const compiled = await mods.compile(checkName(params.name));
		const code = !compiled
			? `throw new Error(${JSON.stringify(t('没有叫 {name} 的改装', { name: params.name }))});`
			: compiled.ok
				? compiled.code
				: `throw new Error(${JSON.stringify(compiled.errors.map((error) => `${error.file ?? ''}${error.line ? `:${error.line}:${error.column ?? 0}` : ''} ${error.text}`.trim()).join('\n'))});`;
		response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
		response.end(code);
	}, { streams: true });

	/**
	 * The RetainNote MCP's mods_* tools, as an AI of the panel calls them: its conversation named, with its token (in the
	 * header), at work in a turn the author began here. A change goes through the capability's leave asked (the
	 * conversation's 允许/拒绝 card) and leaves its card there.
	 */
	api.post('/mods-tools/call', async ({ request, response, json }) => {
		if (request.headers['x-retainnote-remote']) throw refuse(403, t('改装只能在这台 Mac 上改'));
		const body = (await json()) ?? {};
		const token = request.headers['x-retainnote-delegation-token'];
		const id = body.conversation;
		if (!delegationAccess?.verify(id, typeof token === 'string' ? token : '')) throw refuse(403, t('对话的令牌不对，或者不是这个对话的'));
		const operation = MODS_TOOLS[body.name];
		if (!operation) throw refuse(404, t('没有这个改装工具：{name}', { name: String(body.name ?? '') }));
		const session = conversations.get(id);
		const writes = ['mods.write', 'mods.undo', 'mods.toggle'].includes(operation);
		const desk = () => session.state === 'running' && isDesktopTurn(session);
		if (writes && !desk()) throw refuse(409, t('只有作者在这台 Mac 上开始的、正在做的一轮能改装'));
		const gone = new AbortController();
		response.once('close', () => {
			if (!response.writableEnded) gone.abort();
		});
		return capabilities.invoke(operation, body.arguments ?? {}, {
			session,
			desktop: true,
			readOnly: false,
			signal: gone.signal,
			canWrite: desk,
			requestApproval: (asked) => session.askAuthor(asked, gone.signal),
		});
	});
}
