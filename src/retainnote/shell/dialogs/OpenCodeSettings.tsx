import { useEffect, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { opencodeStatus, useOpenCode, type OpenCodeShown } from '../../api/conversations';
import { AgentLogo } from '../../ai/logos/AgentLogo';
import { AgentPanelCard } from './agent-panel-layout';
import { errorText } from './Frame';

/** The words of what OpenCode is put to use with (the toast, the panel then on it). */
export const OPENCODE_IN_USE = t('AI 面板现在用 OpenCode 的免费模型：不用登录，模型在输入框下面选');

/**
 * 设置 › AI › 模型和账号 › OpenCode (server/ai/opencode-program.mjs): free models, no account, no key, with the OpenCode
 * on this machine; where to get it when there is none; what is given to a free model, said plainly.
 */
export function OpenCodeSettings({ connected }: { connected?(agent: string, name: string, said?: string): void }) {
	const [shown, setShown] = useState<OpenCodeShown | null>(null);
	const [said, say] = useState('');

	const look = () => opencodeStatus().then(setShown, (error: unknown) => say(errorText(error, t('读不到 OpenCode 的情况'))));
	useEffect(() => {
		void look();
		// Installed in a terminal meanwhile: seen on coming back to the window.
		const back = () => document.visibilityState === 'visible' && void look();
		window.addEventListener('focus', back);
		return () => window.removeEventListener('focus', back);
	}, []);

	async function use(): Promise<void> {
		try {
			await useOpenCode();
			connected?.('opencode', 'OpenCode', OPENCODE_IN_USE);
			say(t('好了：AI 面板现在用 OpenCode。'));
		} catch (error) {
			say(errorText(error, t('没能打开 OpenCode')));
		}
	}

	const status = !shown
		? t('正在看这台电脑上有没有 OpenCode…')
		: shown.installed
			? t('已装好 OpenCode {version}。', { version: shown.version ?? '' })
			: t('这台电脑上还没有 OpenCode。到 opencode.ai 照说明装一下（一行命令），装好回来这里就能用。');
	return (
		<AgentPanelCard
			data-testid="models-opencode"
			data-settings-card="opencode"
			icon={<AgentLogo id="opencode" name="OpenCode" />}
			title="OpenCode"
			description={t('免费模型：不用登录，不用填 key，装好就能问。')}
		>
			<p className="text-xs leading-relaxed" role="status">
				{status}
			</p>
			<div className="flex flex-wrap items-center gap-2">
				{shown?.installed ? (
					<button type="button" className="rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground hover:opacity-90" onClick={() => void use()}>
						{t('在 AI 面板里用它')}
					</button>
				) : (
					<a className="rounded-md border px-3 py-1.5 text-xs hover:bg-muted" href={shown?.site ?? 'https://opencode.ai'} target="_blank" rel="noreferrer">
						{t('打开 opencode.ai')}
					</a>
				)}
			</div>
			<p className="text-xs leading-relaxed text-muted-foreground">
				{t('模型在 AI 面板输入框下面选，名字带 free 的是免费的，哪几个免费由 OpenCode 定、会变。免费模型的提供方可能会用你发过去的内容改进模型：没发表的论文、隐私内容，换用自己的 key 或账号。')}
			</p>
			{said && <p className="text-xs">{said}</p>}
		</AgentPanelCard>
	);
}
