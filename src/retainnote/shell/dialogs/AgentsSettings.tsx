import { useEffect, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { Switch } from '@retainnote/ui/switch';
import { listAgents, saveAgents, saveGoOnAfterRestart, type AgentsShown } from '../../api/client';
import { errorText, Status } from './Frame';
import { AgentLogo } from '../../ai/logos/AgentLogo';
import { AgentCatalog } from './AgentCatalog';

const ABOUT: Record<string, string> = {
	claude: t('Claude Code：用 Claude 账号，或者说 Anthropic 接口的服务（DeepSeek、Kimi……）。'),
	codex: t('Codex：用 ChatGPT 账号。'),
	'deepseek-harness': t('DeepSeek：用 DeepSeek 账号，在「模型和账号」里登录。'),
};

/**
 * 设置 › AI › 高级: Claude Code and Codex, beside pi in the AI panel once turned on (server/ai/agent-settings.mjs). Off,
 * a conversation already had with one goes on with it; a new one is begun with pi.
 */
export function AgentsSettings() {
	const [shown, setShown] = useState<AgentsShown | null>(null);
	const [status, setStatus] = useState({ text: '', error: false });
	useEffect(() => {
		listAgents().then(setShown, (error: unknown) => setStatus({ text: errorText(error, t('读不到设置')), error: true }));
	}, []);

	async function turn(id: string, on: boolean): Promise<void> {
		if (!shown) return;
		const wanted = shown.agents.filter((agent) => (agent.id === id ? on : agent.on)).map((agent) => agent.id);
		try {
			setShown(await saveAgents(wanted));
			setStatus({ text: t('已保存；AI 面板下一次读 AI 列表时就是这样（重新打开 RetainNote 也行）。'), error: false });
		} catch (error) {
			setStatus({ text: errorText(error, t('没能保存')), error: true });
		}
	}

	async function goOn(on: boolean): Promise<void> {
		try {
			setShown(await saveGoOnAfterRestart(on));
			setStatus({ text: t('已保存。'), error: false });
		} catch (error) {
			setStatus({ text: errorText(error, t('没能保存')), error: true });
		}
	}

	return (
		<>
			<p className="mb-3 text-xs leading-relaxed text-muted-foreground">{t('AI 面板默认用 pi。想在面板里也用别的 AI，在这里打开：选 AI 的地方就有它们，账号和模型在「模型和账号」里设。下面还能接入更多。')}</p>
			<ul id="agents-list" className="grid gap-0.5">
				{shown?.agents.map((agent) => (
					<li key={agent.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3.5 rounded-md px-2 py-2.5 hover:bg-muted" data-agent={agent.id}>
						<div className="grid min-w-0 gap-0.5">
							<strong className="flex items-center gap-1.5 text-[13px] font-semibold text-accent-foreground"><AgentLogo id={agent.id} name={agent.name} />{agent.name}</strong>
							<span className="text-xs leading-normal text-muted-foreground">{ABOUT[agent.id] ?? ''}</span>
						</div>
						<Switch checked={agent.on} aria-label={t('在 AI 面板里用 {name}', { name: agent.name })} onCheckedChange={(on) => void turn(agent.id, on)} />
					</li>
				))}
			</ul>
			{shown && (
				<div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3.5 rounded-md px-2 py-2.5 hover:bg-muted" id="agents-go-on">
					<div className="grid min-w-0 gap-0.5">
						<strong className="text-[13px] font-semibold text-accent-foreground">{t('重启后接着做')}</strong>
						<span className="text-xs leading-normal text-muted-foreground">{t('RetainNote 重启时 AI 正做到一半：重新打开后让它接着做。会叮嘱它先确认做过的步骤（写文件、提交计算），不要重复做。')}</span>
					</div>
					<Switch checked={shown.goOnAfterRestart !== false} aria-label={t('重启后接着做')} onCheckedChange={(on) => void goOn(on)} />
				</div>
			)}
			<Status id="agents-status" {...status} />
			{/* The official ACP registry's AIs, to connect more (AgentCatalog.tsx). */}
			{shown && (
				<AgentCatalog
					connected={new Set(shown.agents.map((agent) => agent.id))}
					onConnected={() => void listAgents().then(setShown, () => {})}
				/>
			)}
		</>
	);
}
