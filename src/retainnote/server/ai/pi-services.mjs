import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { retainnoteSettingsFile } from '../locale-settings.mjs';
import { piProvidersIn } from './ai-services.mjs';

/**
 * A pi extension for the pi a subagent is (pi-child.mjs): the services of 设置 › AI › 服务 that pi can use registered as
 * pi's providers (ai-services.mjs `piProviderOf`), read from the RetainNote's settings, so a subagent goes on with the
 * model of the conversation that started it (`service/model`) as the RetainNote's own pi does (pi-agent.mjs). Their keys
 * come from the settings, never from an environment every program the RetainNote starts would see.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export default function retainnoteServices(pi) {
	for (const [id, provider] of piProvidersIn(retainnoteSettingsFile(ROOT))) pi.registerProvider(id, provider);
}

