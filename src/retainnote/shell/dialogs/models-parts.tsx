import type { ReactNode } from 'react';

import { t } from '@blog/i18n/index.mjs';

// What the forms of 设置 › AI share (ModelsSettings.tsx, ServicesSettings.tsx): a field with its label, what a
// save or a check said, where a key is got, an account's login. Styled by ai-panel.css's .ai-sheet rules.

/** The logins, with the project's own Claude Code and Codex (their commands as the dependencies install them). */
export const CLAUDE_LOGIN = 'npx --no-install claude-agent-acp --cli auth login --claudeai';
export const CODEX_LOGIN = 'npx --no-install codex login';

export type Said = { text: string; tone: '' | 'ok' | 'error' };
export const quiet: Said = { text: '', tone: '' };
export const failure = (error: unknown, fallback: string): Said => ({ text: error instanceof Error ? error.message : fallback, tone: 'error' });

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
	return (
		<label className="ai-sheet-field">
			<span className="ai-sheet-label">{label}</span>
			{children}
			{hint}
		</label>
	);
}

export function Result({ said }: { said: Said }) {
	return (
		<p className="ai-sheet-result" role="status" data-tone={said.tone}>
			{said.text}
		</p>
	);
}

export function KeyLink({ url }: { url?: string | null }) {
	return (
		<a className="ai-sheet-link" target="_blank" rel="noopener noreferrer" href={url || '#'} hidden={!url}>
			{t('去哪里拿 key')}
		</a>
	);
}

/** An account's state in words, with its login (`command`, run in the 终端 tab); a plain line while it is looked at (ModelsSettings.tsx accountRow). */
export type Line = { text: string; button: string; command: string; missing: boolean } | string;
