import { useEffect, useState } from 'react';
import { Coins, RotateCcw, Sparkles, Star } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { Switch } from '@retainnote/ui/switch';
import { listAgents, saveGoOnAfterRestart, savePanelDefault, type AgentsShown } from '../../api/client';
import { CheapModelLine } from './CheapModelSettings';
import { errorText, Status } from './Frame';
import type { ModelsHost } from './ModelsSettings';
import { AgentLogo } from '../../ai/logos/AgentLogo';
import { cn } from '@retainnote/lib/utils';
import { SettingRow, SettingsCard, SettingsGroup } from './settings-parts';

// What is the same for every AI, on 设置 › 通用 (2026-12-03: it was a 「通用」 of its own under the AIs of 设置 › AI, a
// second 通用 beside the column's): 新对话默认用, 便宜的模型 (chosen in 自动帮你做), and 重启后接着做 under 更多.

type Said = { text: string; error: boolean };

/** What the two parts of the page below are given: the AIs, what was said of a save, the two saves. */
export type AgentsGeneral = { agents: AgentsShown | null; said: Said; chooseDefault(agent: string): Promise<void>; goOn(on: boolean): Promise<void> };

/** The AIs as the server says them, and what 新对话默认用 and 重启后接着做 save, for the two parts of the page below. */
export function useAgentsGeneral(host: ModelsHost | null): AgentsGeneral {
	const [agents, setAgents] = useState<AgentsShown | null>(null);
	const [said, setSaid] = useState<Said>({ text: '', error: false });
	useEffect(() => {
		listAgents().then(setAgents, (error: unknown) => setSaid({ text: errorText(error, t('读不到设置')), error: true }));
	}, []);

	/** 新对话默认用: saved, and the panel on it now (a conversation begun afresh with it). */
	async function chooseDefault(agent: string): Promise<void> {
		try {
			setAgents(await savePanelDefault(agent));
			const name = agent === 'pi' ? 'pi' : (agents?.agents.find((entry) => entry.id === agent)?.name ?? agent);
			setSaid({ text: t('已保存：新对话默认用 {name}。', { name }), error: false });
			host?.connected(agent, name, t('新对话默认用 {name}，AI 面板现在用它', { name }));
		} catch (error) {
			setSaid({ text: errorText(error, t('没能保存')), error: true });
		}
	}

	async function goOn(on: boolean): Promise<void> {
		try {
			setAgents(await saveGoOnAfterRestart(on));
			setSaid({ text: t('已保存。'), error: false });
		} catch (error) {
			setSaid({ text: errorText(error, t('没能保存')), error: true });
		}
	}
	return { agents, said, chooseDefault, goOn };
}

/** 通用 › AI: 新对话默认用 (pi and the AIs on in the panel), 便宜的模型 (what it is now, and the way to 自动帮你做). */
export function AiGeneralCard({ state, onCheap }: { state: AgentsGeneral; onCheap?(): void }) {
	const { agents, said, chooseDefault } = state;
	return (
		<SettingsCard id="ai-general" icon={Sparkles} title="AI">
			<SettingsGroup>
				<div id="agents-default" data-settings-card="agents-default">
					<SettingRow icon={Star} title={t('新对话默认用')} className="settings-stack">
						<div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('新对话默认用')}>
							{[{ id: 'pi', name: 'pi' }, ...(agents?.agents ?? []).filter((entry) => entry.on)].map((entry) => {
								const current = (agents?.panelDefault ?? 'pi') === entry.id;
								return (
									<button
										key={entry.id}
										type="button"
										role="radio"
										aria-checked={current}
										disabled={!agents}
										onClick={() => void chooseDefault(entry.id)}
										className={cn(
											'flex min-w-[76px] flex-col items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-(length:--retainnote-fs-caption) text-muted-foreground transition-colors duration-(--retainnote-dur-fast) hover:bg-(--retainnote-hover) disabled:opacity-50',
											current && 'border-foreground font-medium text-foreground shadow-sm',
										)}
									>
										<AgentLogo id={entry.id} name={entry.name} className="text-(length:--retainnote-preview-heading)" />
										{entry.name}
									</button>
								);
							})}
						</div>
					</SettingRow>
				</div>
				{onCheap && (
					<div id="agents-cheap-model" data-settings-card="agents-cheap-model">
						<SettingRow icon={Coins} title={t('便宜的模型')} hint={t('在「自动帮你做」中选择后台任务使用的模型。')}>
							<CheapModelLine onGo={onCheap} />
						</SettingRow>
					</div>
				)}
			</SettingsGroup>
			{said.text && <Status id="agents-status" {...said} />}
		</SettingsCard>
	);
}

/** 通用 › 更多 › 重启后接着做. */
export function GoOnCard({ state }: { state: AgentsGeneral }) {
	const { agents, goOn } = state;
	return (
		<SettingsCard
			id="agents-go-on"
			icon={RotateCcw}
			title={t('重启后接着做')}
			about={t('重启后，AI 会先核对进度再继续未完成的任务。')}
			control={<Switch checked={agents ? agents.goOnAfterRestart !== false : false} disabled={!agents} aria-label={t('重启后接着做')} onCheckedChange={(on) => void goOn(on)} />}
		/>
	);
}
