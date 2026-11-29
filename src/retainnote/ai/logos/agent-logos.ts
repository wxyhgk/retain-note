/**
 * The AIs' own logos (the programs, not the models' makers: logos.ts), by the AI's id: RetainNote's own (pi, claude,
 * codex, deepseek-harness) and the official ACP registry's (claude-acp, opencode, …). From codeg
 * (https://github.com/spacering-net/codeg, main of 2026-11-29): docs/images/agents/*.svg as they are, Apache License 2.0
 * (LICENSE here; THIRD_PARTY_NOTICES.md); the one-colour ones with a light-on-dark copy (`dark`) for the dark theme.
 * Shown as images (<img>), never put in the page as markup.
 */

import antigravityDark from './agents/google-antigravity-dark.svg?url';
import antigravity from './agents/google-antigravity.svg?url';
import claudeCode from './agents/claude-code.svg?url';
import clineDark from './agents/cline-dark.svg?url';
import cline from './agents/cline.svg?url';
import codebuddyDark from './agents/codebuddy-dark.svg?url';
import codebuddy from './agents/codebuddy.svg?url';
import codex from './agents/codex.svg?url';
import commandCode from './agents/command-code.svg?url';
import cursorDark from './agents/cursor-dark.svg?url';
import cursor from './agents/cursor.svg?url';
import deepseekHarness from './agents/deepseek-harness.svg?url';
import geminiCli from './agents/gemini-cli.svg?url';
import grokDark from './agents/grok-dark.svg?url';
import grok from './agents/grok.svg?url';
import hermesDark from './agents/hermes-agent-dark.svg?url';
import hermes from './agents/hermes-agent.svg?url';
import kimiCode from './agents/kimi-code.svg?url';
import kiro from './agents/kiro.svg?url';
import minimaxCode from './agents/minimax-code.svg?url';
import openclaw from './agents/openclaw.svg?url';
import opencodeDark from './agents/opencode-dark.svg?url';
import opencode from './agents/opencode.svg?url';
import pi from './agents/pi.svg?url';
import qoderDark from './agents/qoder-dark.svg?url';
import qoder from './agents/qoder.svg?url';
import trae from './agents/trae.svg?url';
import zcode from './agents/zcode.svg?url';

export type AgentLogo = { light: string; dark?: string };

const one = (light: string, dark?: string): AgentLogo => (dark ? { light, dark } : { light });

export const AGENT_LOGOS: Readonly<Record<string, AgentLogo>> = Object.freeze({
	pi: one(pi),
	'pi-acp': one(pi),
	claude: one(claudeCode),
	'claude-acp': one(claudeCode),
	codex: one(codex),
	'codex-acp': one(codex),
	'deepseek-harness': one(deepseekHarness),
	'deepseek-acp': one(deepseekHarness),
	gemini: one(geminiCli),
	opencode: one(opencode, opencodeDark),
	'opencode-v2': one(opencode, opencodeDark),
	cline: one(cline, clineDark),
	'codebuddy-code': one(codebuddy, codebuddyDark),
	kimi: one(kimiCode),
	'kimi-code': one(kimiCode),
	'grok-build': one(grok, grokDark),
	qoder: one(qoder, qoderDark),
	'qoder-cli': one(qoder, qoderDark),
	'antigravity-acp': one(antigravity, antigravityDark),
	antigravity: one(antigravity, antigravityDark),
	cursor: one(cursor, cursorDark),
	kiro: one(kiro),
	'kiro-cli': one(kiro),
	'minimax-code': one(minimaxCode),
	openclaw: one(openclaw),
	'openclaw-acp': one(openclaw),
	hermes: one(hermes, hermesDark),
	trae: one(trae),
	zcode: one(zcode),
	'command-code': one(commandCode),
});

/** The logo of the AI `id`, if there is one. */
export function agentLogo(id: string): AgentLogo | null {
	return AGENT_LOGOS[id] ?? null;
}
