import { useEffect, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { Button } from '@studio/ui/button';
import { Switch } from '@studio/ui/switch';
import { listAgents, memorySuggest, saveAgents, saveMemorySuggest, type AgentsShown, type MemorySuggestShown } from '../../api/client';
import { memoryDream, runMemoryDream, saveMemoryDream, type DreamShown } from '../../api/memory';
import { openMemory } from './ask';
import { errorText, Status } from './Frame';

const ABOUT: Record<string, string> = {
	claude: t('Claude Code：用 Claude 账号，或者说 Anthropic 接口的服务（DeepSeek、Kimi……）。'),
	codex: t('Codex：用 ChatGPT 账号。'),
};

/**
 * 设置 › AI › 高级: Claude Code and Codex, beside pi in the AI panel once turned on (server/ai/agent-settings.mjs). Off,
 * a conversation already had with one goes on with it; a new one is begun with pi.
 */
export function AgentsSettings() {
	const [shown, setShown] = useState<AgentsShown | null>(null);
	const [status, setStatus] = useState({ text: '', error: false });
	const [memory, setMemory] = useState<MemorySuggestShown | null>(null);
	const [dream, setDream] = useState<DreamShown | null>(null);
	useEffect(() => {
		listAgents().then(setShown, (error: unknown) => setStatus({ text: errorText(error, t('读不到设置')), error: true }));
		memorySuggest().then(setMemory, () => {});
		memoryDream().then(setDream, () => {});
	}, []);

	async function turnDream(on: boolean): Promise<void> {
		try {
			setDream(await saveMemoryDream(on));
			setStatus({ text: t('已保存'), error: false });
		} catch (error) {
			setStatus({ text: errorText(error, t('没能保存')), error: true });
		}
	}

	async function dreamNow(): Promise<void> {
		try {
			setDream(await runMemoryDream());
			setStatus({ text: t('开始整理了：要改的会列在「记忆」窗口的「整理」里'), error: false });
		} catch (error) {
			setStatus({ text: errorText(error, t('没能开始整理')), error: true });
		}
	}

	async function turnMemory(on: boolean): Promise<void> {
		try {
			setMemory(await saveMemorySuggest(on));
			setStatus({ text: t('已保存'), error: false });
		} catch (error) {
			setStatus({ text: errorText(error, t('没能保存')), error: true });
		}
	}

	async function turn(id: string, on: boolean): Promise<void> {
		if (!shown) return;
		const wanted = shown.agents.filter((agent) => (agent.id === id ? on : agent.on)).map((agent) => agent.id);
		try {
			setShown(await saveAgents(wanted));
			setStatus({ text: t('已保存；AI 面板下一次读 AI 列表时就是这样（重新打开 Studio 也行）。'), error: false });
		} catch (error) {
			setStatus({ text: errorText(error, t('没能保存')), error: true });
		}
	}

	return (
		<>
			<p className="mb-3 text-xs leading-relaxed text-muted-foreground">{t('AI 面板默认用 pi。想在面板里也用 Claude Code 或 Codex，在这里打开：模型菜单的「程序」里就有它们，账号和模型在「模型和账号」里设。')}</p>
			<ul id="agents-list" className="grid gap-0.5">
				{shown?.agents.map((agent) => (
					<li key={agent.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3.5 rounded-md px-2 py-2.5 hover:bg-muted" data-agent={agent.id}>
						<div className="grid min-w-0 gap-0.5">
							<strong className="text-[13px] font-semibold text-accent-foreground">{agent.name}</strong>
							<span className="text-xs leading-normal text-muted-foreground">{ABOUT[agent.id] ?? ''}</span>
						</div>
						<Switch checked={agent.on} aria-label={t('在 AI 面板里用 {name}', { name: agent.name })} onCheckedChange={(on) => void turn(agent.id, on)} />
					</li>
				))}
			</ul>
			{memory && (
				<div id="memory-suggest" className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3.5 rounded-md px-2 py-2.5 hover:bg-muted">
					<div className="grid min-w-0 gap-0.5">
						<strong className="text-[13px] font-semibold text-accent-foreground">{t('对话后问要不要记住偏好')}</strong>
						<span className="text-xs leading-normal text-muted-foreground">
							{t('你在 AI 面板里说了以后都要这样的话（比如「公式不要自动编号」），这一轮之后问一句「记住这条？」；点了记住才写进 .agents/memory/preferences.md，每个 AI 开始前都会读它。')}
							{memory.model ? t('用 {service} 的 {model} 来找，很便宜。', { service: memory.model.service, model: memory.model.model }) : t('要先在「模型和账号」里填 DeepSeek 的 key（Claude Code 或 pi 的都行），没有就不会问。')}
						</span>
					</div>
					<Switch checked={memory.on} aria-label={t('对话后问要不要记住偏好')} onCheckedChange={(on) => void turnMemory(on)} />
				</div>
			)}
			{dream && (
				<div id="memory-dream" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3.5 rounded-md px-2 py-2.5 hover:bg-muted">
					<div className="grid min-w-0 gap-0.5">
						<strong className="text-[13px] font-semibold text-accent-foreground">{t('每天夜里整理记忆')}</strong>
						<span className="text-xs leading-normal text-muted-foreground">
							{t('夜里 3 点左右（电脑睡着就等醒来后），拿当天的对话把 AI 的记忆（.agents/memory）过一遍：错了的、过时的、重复的、该记下的，提成建议，每条都摘对话里的原话作证据；你在「记忆」窗口里同意了才改。没有新对话就不问模型。')}
							{dream.model ? t('用 {service} 的 {model}，很便宜。', { service: dream.model.service, model: dream.model.model }) : t('要先在「模型和账号」里填 DeepSeek 的 key（Claude Code 或 pi 的都行），没有就不整理。')}
						</span>
						<span className="mt-1 flex gap-2">
							<Button id="memory-open" type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => openMemory({ tab: dream.proposals.length ? 'tidy' : 'files' })}>
								{dream.proposals.length ? t('查看记忆（{count} 条建议）', { count: dream.proposals.length }) : t('查看记忆')}
							</Button>
							<Button id="memory-dream-now" type="button" variant="ghost" size="sm" className="h-7 text-xs" disabled={!dream.model || dream.running} onClick={() => void dreamNow()}>
								{dream.running ? t('整理中…') : t('现在整理')}
							</Button>
						</span>
					</div>
					<Switch checked={dream.on} aria-label={t('每天夜里整理记忆')} onCheckedChange={(on) => void turnDream(on)} />
				</div>
			)}
			<Status id="agents-status" {...status} />
		</>
	);
}
