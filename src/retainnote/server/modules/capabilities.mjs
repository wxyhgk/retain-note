import { dirname, resolve } from 'node:path';
import { RuleExtensions } from '../capabilities/rule-extensions.mjs';
import { CapabilityRegistry } from '../capabilities/registry.mjs';
import { CapabilityAudit } from '../capabilities/audit.mjs';
import { CapabilitySettings } from '../capabilities/package-settings.mjs';
import { AgentSkills } from '../capabilities/skills.mjs';
import { controlTreeRoutes } from '../routes/control-tree.mjs';
import { agentToolsRoutes } from '../routes/agent-tools.mjs';
import { capabilityGovernanceRoutes } from '../routes/capability-governance.mjs';
import { ruleExtensionRoutes } from '../routes/rule-extensions.mjs';

export async function installCapabilities({ settingsFile, privateRoot, desktopReview, warn }, life) {
	const capabilitySettings = new CapabilitySettings(settingsFile);
	const disabledCapabilities = await capabilitySettings.disabled();
	// What the AIs (and the 小程序, plugins, MCP) may use of the RetainNote, each use kept in the audit; whether the
	// author lets one be used, asked of the AI (its conversation's 允许/拒绝 card), once it is made.
	const capabilityAudit = new CapabilityAudit(resolve(dirname(settingsFile), '.retainnote-cache', 'capability-audit.jsonl'));
	let approveCapability = () => false;
	const capabilities = new CapabilityRegistry({
		disabled: disabledCapabilities,
		audit: (event) => capabilityAudit.record(event),
		approve: (request) => approveCapability(request),
	});
	const agentSkills = new AgentSkills(resolve(dirname(settingsFile), '.retainnote-skills.json'), capabilities);
	await agentSkills.load().catch(() => warn('未能加载技能库'));
	const ruleExtensions = new RuleExtensions(capabilities, resolve(privateRoot, '.retainnote-rule-extensions'));
	const ready = Promise.withResolvers();
	life.onStart(() => ruleExtensions.restore().finally(ready.resolve));
	life.onClose(ready.resolve);
	life.routes(api => controlTreeRoutes(api, capabilities));
	life.routes(api => ruleExtensionRoutes(api, ruleExtensions, desktopReview, ready.promise));
	const setApprovalHandler = handler => { approveCapability = handler; };
	life.routes(agentToolsRoutes, capabilityGovernanceRoutes);
	return { capabilities, capabilityAudit, capabilitySettings, agentSkills, ruleExtensions, setApprovalHandler };
}
