import { t } from '@blog/i18n/index.mjs';
import { refuse } from '../api.mjs';

/** Local desktop settings only. The control tree has no management or approval operation for skills. */
export function agentToolsRoutes(api, { agentSkills, agentSettings, desktopReview }) {
	function check(request, editing = false) {
		if (request.headers['x-retainnote-remote'] || (editing && desktopReview && !desktopReview(request.headers['x-retainnote-review']))) {
			throw refuse(403, t('请在 RetainNote 的本机主窗口操作'));
		}
	}
	const connections = async () => {
		const { list } = await agentSettings.config();
		return list.map(({ id, name, supportsMcpServers, mcpDisabled }) => ({
			id, name, supported: Boolean(supportsMcpServers), enabled: Boolean(supportsMcpServers && !mcpDisabled),
		}));
	};
	api.get('/agent-tools', async ({ request }) => {
		check(request);
		const [skills, agents] = await Promise.all([agentSkills.load(), connections()]);
		return { skills, agents };
	});
	api.post('/agent-tools/skills', async ({ request, json }) => {
		check(request, true);
		return agentSkills.change(await json());
	});
	api.post('/agent-tools/mcp', async ({ request, json }) => {
		check(request, true);
		const { id, enabled } = (await json()) ?? {};
		if (typeof enabled !== 'boolean' || !(await connections()).some((item) => item.id === id && item.supported)) {
			throw refuse(400, t('这个 AI 不支持转发 MCP'));
		}
		await agentSettings.setMcpEnabled(id, enabled);
		return connections();
	});
}
