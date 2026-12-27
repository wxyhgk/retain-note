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
	handoff: { version: 1, forward: ['agentSkills', 'capabilityAudit', 'capabilitySettings'], methods: {}, acquire: acquireCapabilities },
	live: { controlTreeRoutes, ruleExtensionRoutes },
	requires: ['settingsFile', 'privateRoot', 'desktopReview', 'warn'],
	provides: ['capabilities', 'capabilityAudit', 'capabilitySettings', 'agentSkills', 'setApprovalHandler'],
	install: installCapabilities,
	routes: [
		{ register: agentToolsRoutes, requires: ['agentSkills', 'agentSettings', 'desktopReview'] },
		{ register: capabilityGovernanceRoutes, requires: ['capabilities', 'capabilityAudit', 'desktopReview'] },
	],
};

async function acquireCapabilities({ settingsFile, privateRoot, warn }, life, previous) {
	const capabilitySettings = new CapabilitySettings(settingsFile);
	const channel = previous?.channel ?? {};
	// What the AIs (and the 小程序, plugins, MCP) may use of the RetainNote, each use kept in the audit; whether the
	// author lets one be used, asked of the AI (its conversation's 允许/拒绝 card), once it is made.
	const capabilityAudit = new CapabilityAudit(resolve(dirname(settingsFile), '.retainnote-cache', 'capability-audit.jsonl'));
	capabilityAudit.adopt(previous?.capabilityAudit);
	const capabilities = previous?.capabilities ?? new CapabilityRegistry({
		disabled: await capabilitySettings.disabled(),
		audit: (event) => (channel.audit ?? capabilityAudit).record(event),
		approve: (request) => channel.approve?.(request) ?? false,
	});
	const agentSkills = new AgentSkills(resolve(dirname(settingsFile), '.retainnote-skills.json'), capabilities);
	if (previous) agentSkills.adopt(previous.agentSkills);
	else await agentSkills.load().catch(() => warn('未能加载技能库'));
	const ruleExtensions = new RuleExtensions(capabilities, resolve(privateRoot, '.retainnote-rule-extensions'), channel);
	const ready = previous?.ready ?? Promise.withResolvers();
	if (!previous) life.onStart(() => ruleExtensions.restore().finally(ready.resolve));
	life.onShutdown(ready.resolve);
	life.onActive(() => {
		channel.current = ruleExtensions;
		channel.audit = capabilityAudit;
	});
	const setApprovalHandler = previous?.setApprovalHandler ?? (handler => { channel.approve = handler; });
	return { channel, capabilities, ruleExtensions, ready, capabilityAudit, capabilitySettings, agentSkills, setApprovalHandler };
}

function installCapabilities({ desktopReview }, life) {
	const { capabilities, ruleExtensions, ready, capabilityAudit, capabilitySettings, agentSkills, setApprovalHandler } = life.acquired;
	life.onRoutes((api, live) => live.controlTreeRoutes(api, capabilities));
	life.onRoutes((api, live) => live.ruleExtensionRoutes(api, ruleExtensions, desktopReview, ready.promise));
	return { capabilities, capabilityAudit, capabilitySettings, agentSkills, setApprovalHandler };
}
