import { t } from '@blog/i18n/index.mjs';
import { toolResult } from './tool-result-policy.mjs';
const LIST = 'list_capabilities';
const INVOKE = 'invoke_capability';
const READ = 'read_control';
const WRITE = 'write_control';

/**
 * Pi's entry points into the registry. The host supplies the session and approval callback. The registry may be the
 * main side's, asked across processes (ai/remote-registry.mjs): each of its answers waited for.
 */
export function capabilityTools(registry, { context, readOnly, requestApproval }) {
	/** The operations last listed: what a tool call's row is titled by (`activity`, which cannot wait). */
	let lastListed = [];
	const readable = (operations, current) => operations.filter((operation) => !(readOnly || current?.readOnly) || operation.access === 'read');
	const listed = async (current) => {
		lastListed = await registry.list();
		return readable(lastListed, current);
	};
	const allowed = async () => {
		const current = await context?.();
		if (!current) throw new Error(t('当前对话无法使用这项能力'));
		return current;
	};
	const callContext = (current, call, signal) => ({
		...current,
		signal,
		requestApproval: (request) => requestApproval(call, request, signal),
	});
	const options = (current) => ({ readOnly: readOnly || current.readOnly });
	const pathParameter = { type: 'string', description: 'Absolute control path from list_capabilities.' };
	const definitions = [
		{
			name: LIST,
			label: t('查看可用能力'),
			description: 'List a RetainNote directory or inspect an exact control path. Start at /settings for application settings or /skills for a requested skill. Omit path to list other operations, or pass an exact operation ID.',
			parameters: { type: 'object', properties: { path: pathParameter, id: { type: 'string', description: 'Operation ID, e.g. settings.read. Omit to list operations without state paths.' } }, additionalProperties: false },
			async execute(_call, { id, path }) {
				const current = await allowed();
				if (path !== undefined) return toolResult(await registry.listControls(path, options(current)));
				const entries = await listed(current);
				if (id !== undefined) {
					const operation = entries.find((entry) => entry.id === id);
					if (!operation) throw new Error(t('这项能力当前不可用'));
					return toolResult(operation);
				}
				const mapped = await registry.controlStateOperations();
				return toolResult(entries.filter(({ id }) => !mapped.has(id)).map(({ id, version, access, permission, description }) => ({ id, version, access, permission, description })));
			},
		},
		{
			name: INVOKE,
			label: t('调用能力'),
			description: 'Call an enabled RetainNote capability using its exact operation ID and arguments from list_capabilities.',
			parameters: {
				type: 'object',
				properties: {
					id: { type: 'string', description: 'Operation ID from list_capabilities.' },
					args: { type: 'object', description: 'Arguments matching the operation schema.', additionalProperties: true },
				},
				required: ['id', 'args'],
				additionalProperties: false,
			},
			async execute(call, { id, args }, signal) {
				const current = await allowed();
				return toolResult(await registry.invoke(id, args, callContext(current, call, signal), options(current)));
			},
		},
		{
			name: READ,
			label: t('查看可用能力'),
			description: 'Read the current JSON value of a RetainNote control node.',
			parameters: { type: 'object', properties: { path: pathParameter }, required: ['path'], additionalProperties: false },
			async execute(call, { path }, signal) {
				const current = await allowed();
				return toolResult(await registry.readControl(path, callContext(current, call, signal), options(current)));
			},
		},
		{
			name: WRITE,
			label: t('调用能力'),
			description: 'Write a value to a RetainNote control path. Match the JSON type in the schema returned by list_capabilities.',
			parameters: {
				type: 'object',
				properties: {
					path: pathParameter,
					value: { description: 'Supply the value directly. For example, use 18 for an integer and "dark" for a string.' },
				},
				required: ['path', 'value'],
				additionalProperties: false,
			},
			async execute(call, { path, value }, signal) {
				const current = await allowed();
				return toolResult(await registry.writeControl(path, value, callContext(current, call, signal), { ...options(current), acceptJsonText: true }));
			},
		},
	];
	return {
		definitions,
		async prompt() {
			const current = await context?.();
			if (!current) return '';
			const entries = await listed(current);
			if (entries.length === 0) return '';
			const mapped = await registry.controlStateOperations();
			const operations = entries.filter(({ id }) => !mapped.has(id)).map(({ id, access }) => `${id} (${access})`).join(', ');
			const delivery = entries.some(({ id }) => id === 'files.workspace') && entries.some(({ id }) => id === 'files.show')
				? ' When generating files for the user (such as PDF, CSV, or ZIP), call files.workspace first, write the requested files in that directory, then call files.show with { "path": "<file name>" } once for each finished file. Deliver the files before your final answer so the user can open or download them in the chat.'
				: '';
			const controls = await registry.listControls('/', options(current));
			const controlSaid = controls.length
				? 'For application state and settings, discover paths with list_capabilities. Start at {"path":"/settings"} for application settings, or {"path":"/"} for other controls. Use read_control and write_control for state paths. Use invoke_capability for action nodes. '
				: '';
			const agentRegistry = entries.some(({ id }) => id === 'acp-agents.search') && entries.some(({ id }) => id === 'acp-agents.connect')
				? 'When asked to add an AI agent, search the ACP Agent catalog and connect a result using its exact ID and version. For npx or uvx include the exact distribution and pinned package. For a binary include distribution "binary" plus the platform, archive URL and command path from the result, and include SHA-256 when the catalog provides one. The desktop approval names the artifact and whether a checksum is available. Keep RetainNote MCP forwarding off unless the user explicitly asks for it. '
				: '';
			const modelSetup = entries.some(({ id }) => id === 'settings.configure_chat_model')
				? ' If asked to configure Pi, OpenCode, Claude Code or Codex, discover /settings/configure-chat-model and invoke settings.configure_chat_model once for the service. These are the four Harnesses RetainNote manages. For another ACP agent, use agents.list to inspect its native config and agents.set_model to configure a declared writer such as Qwen Code. Pass a key only if the user gave it for that endpoint. Both write operations require local approval. Never repeat a key in your reply.'
				: '';
			return controlSaid + (operations ? `Enabled RetainNote capabilities for this turn: ${operations}. Use list_capabilities with an exact ID to read an action’s argument schema.` : '') + agentRegistry + modelSetup + delivery;
		},
		/** Keep operation arguments out of the panel's saved tool call. */
		activity(name, args) {
			if (name === LIST || name === READ) return { title: t('查看可用能力'), kind: 'read' };
			if (name === WRITE) return { title: t('调用能力'), kind: 'edit' };
			if (name !== INVOKE) return null;
			const entry = readable(lastListed).find((operation) => operation.id === args?.id);
			return { title: entry?.id ?? t('调用能力'), kind: entry?.access === 'read' ? 'read' : entry ? 'edit' : 'other' };
		},
	};
}
