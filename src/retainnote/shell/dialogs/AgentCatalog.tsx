import { useEffect, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { agentCatalog, connectCatalogAgent, type CatalogAgent } from '../../api/conversations';
import { AgentLogo } from '../../ai/logos/AgentLogo';
import { agentLogo } from '../../ai/logos/agent-logos';
import { errorText } from './Frame';

/** The registry's AIs RetainNote has already, under ids of its own (agent-settings.mjs's presets): not listed again. */
const BUILT_IN = new Set(['claude-acp', 'codex-acp', 'pi-acp', 'opencode']);

/** How the AI is run, the first it offers of npx, uvx and a program for this machine; what that downloads, in words. */
function runWith(agent: CatalogAgent): { choice: Parameters<typeof connectCatalogAgent>[0]; what: string } | null {
	const { id, version, distributions } = agent;
	if (distributions.npx) return { choice: { id, version, distribution: 'npx', package: distributions.npx.package }, what: `npm：${distributions.npx.package}` };
	if (distributions.uvx) return { choice: { id, version, distribution: 'uvx', package: distributions.uvx.package }, what: `uv：${distributions.uvx.package}` };
	const [platform, binary] = Object.entries(distributions.binary ?? {})[0] ?? [];
	if (platform && binary) return { choice: { id, version, distribution: 'binary', platform, archive: binary.archive, command: binary.command, ...(binary.sha256 ? { sha256: binary.sha256 } : {}) }, what: binary.archive };
	return null;
}

/**
 * 设置 › AI › 高级 › 接入更多 AI: the official ACP registry's AIs, codeg's logos on those it has them for, first; one
 * connected once the author says yes to what it downloads and runs (on first use, on this machine). Connected, it is
 * among the AIs above (`connected`), on.
 */
export function AgentCatalog({ connected, onConnected }: { connected: Set<string>; onConnected(name: string): void }) {
	const [agents, setAgents] = useState<CatalogAgent[] | null>(null);
	const [said, say] = useState<{ text: string; error: boolean }>({ text: '', error: false });
	const [busy, setBusy] = useState('');
	const [more, setMore] = useState(false);

	useEffect(() => {
		agentCatalog().then(
			({ agents: found }) => setAgents(found.filter((agent) => !BUILT_IN.has(agent.id))),
			(error: unknown) => say({ text: errorText(error, t('读不到 AI 目录（要联网）')), error: true }),
		);
	}, []);

	async function connect(agent: CatalogAgent): Promise<void> {
		const run = runWith(agent);
		if (!run) return;
		if (!window.confirm(t('接入 {name}？\n\n第一次用它时，会在这台电脑上下载并运行：\n{what}', { name: agent.name, what: run.what }))) return;
		setBusy(agent.id);
		try {
			await connectCatalogAgent(run.choice);
			say({ text: t('已接入 {name}：AI 面板里选 AI 的地方就有它了。', { name: agent.name }), error: false });
			onConnected(agent.name);
		} catch (error) {
			say({ text: errorText(error, t('没能接入')), error: true });
		} finally {
			setBusy('');
		}
	}

	const known = agents?.filter((agent) => agentLogo(agent.id)) ?? [];
	const others = agents?.filter((agent) => !agentLogo(agent.id)) ?? [];
	const row = (agent: CatalogAgent) => {
		const on = connected.has(agent.id);
		return (
			<li key={agent.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3.5 rounded-md px-2 py-2.5 hover:bg-muted" data-catalog-agent={agent.id}>
				<div className="grid min-w-0 gap-0.5">
					<strong className="flex items-center gap-1.5 text-[13px] font-semibold text-accent-foreground">
						<AgentLogo id={agent.id} name={agent.name} />
						{agent.name}
					</strong>
					<span className="line-clamp-2 text-xs leading-normal text-muted-foreground">{agent.description}</span>
				</div>
				{on ? (
					<span className="text-xs text-muted-foreground">{t('已接入')}</span>
				) : (
					<button type="button" className="rounded-md border px-2.5 py-1 text-xs hover:bg-muted disabled:opacity-50" disabled={busy !== '' || !runWith(agent)} onClick={() => void connect(agent)}>
						{busy === agent.id ? t('正在接入…') : t('接入')}
					</button>
				)}
			</li>
		);
	};

	return (
		<section className="mt-6" id="agents-catalog" aria-label={t('接入更多 AI')}>
			<h3 className="text-[13px] font-semibold text-accent-foreground">{t('接入更多 AI')}</h3>
			<p className="mb-2 mt-1 text-xs leading-relaxed text-muted-foreground">{t('从 ACP 官方目录接入别的编程 AI。点「接入」并确认后，第一次用它时会在这台电脑上下载并运行它；接入后在上面打开或关掉。')}</p>
			{!agents && !said.error && <p className="text-xs text-muted-foreground">{t('正在读 AI 目录…')}</p>}
			<ul className="grid gap-0.5">{known.map(row)}</ul>
			{others.length > 0 && (
				<>
					<button type="button" className="mt-1 px-2 py-1 text-xs text-muted-foreground hover:text-accent-foreground" aria-expanded={more} onClick={() => setMore(!more)}>
						{more ? t('收起其他') : t('其他（{count} 个）', { count: others.length })}
					</button>
					{more && <ul className="grid gap-0.5">{others.map(row)}</ul>}
				</>
			)}
			{said.text && (
				<p className="mt-2 text-xs" role="status" data-tone={said.error ? 'error' : 'ok'}>
					{said.text}
				</p>
			)}
		</section>
	);
}
