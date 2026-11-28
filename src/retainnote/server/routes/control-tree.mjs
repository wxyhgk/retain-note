import { refuse } from '../api.mjs';
import { CapabilityError } from '../capabilities/registry.mjs';
import { t } from '@blog/i18n/index.mjs';

const READ_ONLY = { readOnly: true };
const STATUS = { unavailable: 404, denied: 403, invalid_input: 400 };

/** Resolve local MCP calls against the live host, with a host-selected read-only context. */
export function controlTreeRoutes(api, capabilities) {
	for (const method of ['list', 'read', 'write', 'invoke']) {
		api.post('/control-tree/' + method, async ({ request, json }) => {
			if (request.headers['x-retainnote-remote']) throw refuse(403, t('控制树接口仅供本机客户端使用'));
			const input = await json();
			if (!input || typeof input !== 'object' || Array.isArray(input)) throw refuse(400, t('能力调用的参数不符合要求'));
			const context = { readOnly: true };
			try {
				switch (method) {
					case 'list':
						return capabilities.listControls(input.path ?? '/', READ_ONLY);
					case 'read':
						return await capabilities.readControl(input.path, context, READ_ONLY);
					case 'write':
						return await capabilities.writeControl(input.path, input.value, context, READ_ONLY);
					case 'invoke':
						return await capabilities.invoke(input.id, input.args, context, READ_ONLY);
				}
			} catch (error) {
				if (error instanceof CapabilityError) error.statusCode = STATUS[error.code] ?? 400;
				throw error;
			}
		});
	}
}
