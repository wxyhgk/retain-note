import { t } from '@blog/i18n/index.mjs';

const RESULT_LIMIT = 60_000;
const LIST = 'list_capabilities';
const INVOKE = 'invoke_capability';

function toolResult(value) {
	const image = value?.image;
	if (image?.mediaType === 'image/png' && typeof image.data === 'string') {
		const { image: _image, ...metadata } = value;
		return { content: [{ type: 'text', text: JSON.stringify(metadata) }, { type: 'image', mimeType: image.mediaType, data: image.data }], details: undefined };
	}
	const text = JSON.stringify(value ?? null, null, 2);
	return { content: [{ type: 'text', text: text.length <= RESULT_LIMIT ? text : `${text.slice(0, RESULT_LIMIT)}\n…` }], details: undefined };
}

/** Pi's entry points into the registry. The host supplies the session and approval callback. */
export function capabilityTools(registry, { context, readOnly, requestApproval }) {
	const listed = (current) => registry.list().filter((operation) => !(readOnly || current?.readOnly) || operation.access === 'read');
	const allowed = async () => {
		const current = await context?.();
		if (!current) throw new Error(t('当前对话无法使用这项能力'));
		return current;
	};
	const definitions = [
		{
			name: LIST,
			label: t('查看可用能力'),
			description: 'List enabled RetainNote capabilities, or look up the argument schema for a single operation by its ID.',
			parameters: { type: 'object', properties: { id: { type: 'string', description: 'Operation ID, e.g. settings.read. Omit to list all operation summaries.' } }, additionalProperties: false },
			async execute(_call, { id }) {
				const entries = listed(await allowed());
				if (id !== undefined) {
					const operation = entries.find((entry) => entry.id === id);
					if (!operation) throw new Error(t('这项能力当前不可用'));
					return toolResult(operation);
				}
				return toolResult(entries.map(({ id, version, access, permission, description }) => ({ id, version, access, permission, description })));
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
				const result = await registry.invoke(id, args, {
					...current,
					signal,
					requestApproval: (request) => requestApproval(call, request, signal),
				}, { readOnly: readOnly || current.readOnly });
				return toolResult(result);
			},
		},
	];
	return {
		definitions,
		async prompt() {
			const current = await context?.();
			if (!current) return '';
			const entries = listed(current);
			if (entries.length === 0) return '';
			const operations = entries.map(({ id, access }) => `${id} (${access})`).join(', ');
			const delivery = entries.some(({ id }) => id === 'files.workspace') && entries.some(({ id }) => id === 'files.show')
				? ' When generating files for the user (such as PDF, CSV, or ZIP), call files.workspace first, write the requested files in that directory, then call files.show with { "path": "<file name>" } once for each finished file. Deliver the files before your final answer so the user can open or download them in the chat.'
				: '';
			return `Enabled RetainNote capabilities for this turn: ${operations}. Use list_capabilities with an exact ID to read its argument schema, then invoke_capability to call it.${delivery}`;
		},
		/** Keep operation arguments out of the panel's saved tool call. */
		activity(name, args) {
			if (name === LIST) return { title: t('查看可用能力'), kind: 'read' };
			if (name !== INVOKE) return null;
			const entry = listed().find((operation) => operation.id === args?.id);
			return { title: entry?.id ?? t('调用能力'), kind: entry?.access === 'read' ? 'read' : entry ? 'edit' : 'other' };
		},
	};
}
