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

export const capabilitiesModule = {
	name: 'capabilities',
	handoff: { version: 1, methods: {}, acquire: acquireCapabilities },
	live: { controlTreeRoutes, ruleExtensionRoutes },
	requires: ['settingsFile', 'privateRoot', 'desktopReview', 'warn'],
	provides: ['capabilities', 'capabilityAudit', 'capabilitySettings', 'agentSkills', 'setApprovalHandler'],
	install: installCapabilities,
	routes: [
		{ register: agentToolsRoutes, requires: ['agentSkills', 'agentSettings', 'desktopReview'] },
		{ register: capabilityGovernanceRoutes, requires: ['capabilities', 'capabilityAudit', 'desktopReview'] },
	],
};

async function acquireCapabilities({ settingsFile, privateRoot, warn }, life) {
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
	const setApprovalHandler = handler => { approveCapability = handler; };
	return { capabilities, ruleExtensions, ready, capabilityAudit, capabilitySettings, agentSkills, setApprovalHandler };
}

function installCapabilities({ desktopReview }, life) {
	const { capabilities, ruleExtensions, ready, capabilityAudit, capabilitySettings, agentSkills, setApprovalHandler } = life.acquired;
	life.onRoutes((api, live) => live.controlTreeRoutes(api, capabilities));
	life.onRoutes((api, live) => live.ruleExtensionRoutes(api, ruleExtensions, desktopReview, ready.promise));
	return { capabilities, capabilityAudit, capabilitySettings, agentSkills, setApprovalHandler };
}
