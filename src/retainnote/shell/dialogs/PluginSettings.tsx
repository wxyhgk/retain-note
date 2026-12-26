import { useEffect, useState } from 'react';
import { Globe, Hammer, NotebookPen, Puzzle, Server, type LucideIcon } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import type { PluginStatus } from '@blog/kernel/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Switch } from '@retainnote/ui/switch';
import { listCapabilityPackages, listPlugins, setCapabilityPackageEnabled, setPluginEnabled, type PluginEntry } from '../../api/plugins';
import { RuleExtensionSettings } from './RuleExtensionSettings';
import { CapabilityGovernance } from './CapabilityGovernance';
import { AgentToolsSettings } from './AgentToolsSettings';
import { ModSettings, type ModsHost } from './ModSettings';
import { errorText, Status } from './Frame';
import { Fold, StateLine } from './settings-parts';

/** What 设置 › 插件 asks of the RetainNote's plugins (plugins.ts). */
export type PluginsHost = {
	/** How one is doing here, and what it says it is. */
	info(id: string): { status: PluginStatus; description: string | null };
	/** Takes it out of the RetainNote, or puts it in, at once. */
	setEnabled(id: string, enabled: boolean): Promise<void>;
	/** 改装 (mods.ts): the changes to the RetainNote itself, shown apart. */
	mods?: ModsHost;
	/** The plugins' commands (`ctx.commands`): those with keys listed in 设置 › 通用 › 快捷键. */
	commands?(): Array<{ label: string; keys?: string | string[] }>;
};

const ENVIRONMENTS: Record<PluginEntry['entries'][number], string> = { 'build.mjs': t('构建'), 'page.ts': t('博客页面'), 'retainnote.ts': 'RetainNote', 'server.mjs': t('开发服务器') };
/** Where a plugin runs, as small icons (the words on hover). */
const PLACE_ICONS: Record<PluginEntry['entries'][number], LucideIcon> = { 'build.mjs': Hammer, 'page.ts': Globe, 'retainnote.ts': NotebookPen, 'server.mjs': Server };

/** How a plugin is doing, in words; `error` when it is not working. */
function stateOf(plugin: PluginEntry, retainnote: PluginStatus | null): { text: string; error: boolean; off?: boolean } {
	if (!plugin.enabled) return { text: t('已关闭'), error: false, off: true };
	const places = [
		{ status: retainnote, failed: (error: string) => t('RetainNote 里没能启动：{error}', { error }), waiting: () => t('RetainNote 里在等它需要的服务（inject），没有启动') },
		{ status: plugin.server, failed: (error: string) => t('开发服务器上没能启动：{error}', { error }), waiting: () => t('开发服务器上在等它需要的服务（inject），没有启动') },
	];
	for (const { status, failed, waiting } of places) {
		if (status?.state === 'failed') return { text: failed(status.error ?? ''), error: true };
		if (status?.state === 'waiting') return { text: waiting(), error: true };
	}
	return { text: t('运行中'), error: false };
}

/**
 * 设置 › 插件: the project's plugins (plugins/<name>/), each turned on or off in the RetainNote. Off, its retainnote.ts and
 * server.mjs are taken out at once (all they registered undone); the blog's build and its pages use it all the same.
 * Kept in the RetainNote's settings, not in git. Under 高级: AI 能力包, CSV 规则扩展, 能力授权与审计.
 */
export function PluginSettings({ host }: { host: PluginsHost }) {
	const [plugins, setPlugins] = useState<PluginEntry[] | null>(null);
	const [busy, setBusy] = useState<string | null>(null);
	const [capabilitiesRevision, setCapabilitiesRevision] = useState(0);
	const [status, setStatus] = useState({ text: '', error: false });
	const say = (text: string, error = false) => setStatus({ text, error });

	useEffect(() => {
		listPlugins().then(setPlugins, (error: unknown) => say(errorText(error, t('读不到插件')), true));
	}, []);

	async function turn(plugin: PluginEntry, enabled: boolean): Promise<void> {
		setBusy(plugin.id);
		say(enabled ? t('正在打开 {id}…', { id: plugin.id }) : t('正在关闭 {id}…', { id: plugin.id }));
		let serverChanged = false;
		try {
			const listed = await setPluginEnabled(plugin.id, enabled);
			serverChanged = true;
			setCapabilitiesRevision((now) => now + 1);
			setPlugins(listed);
			await host.setEnabled(plugin.id, enabled);
			say(enabled ? t('已打开 {id}', { id: plugin.id }) : t('已关闭 {id}；它在 RetainNote 里注册的东西都撤掉了', { id: plugin.id }));
		} catch (error) {
			if (serverChanged) {
				const message = errorText(error, t('没能改成'));
				try {
					setPlugins(await listPlugins());
					say(t('插件已在服务端更新，但 RetainNote 里的运行状态同步失败：{error}', { error: message }), true);
				} catch (refreshError) {
					say(t('插件已在服务端更新，但列表刷新失败：{error}', { error: errorText(refreshError, message) }), true);
				}
			} else say(errorText(error, t('没能改成')), true);
		} finally {
			setBusy(null);
		}
	}

	return (
		<>
			<Fold id="agent-skills" label={t('技能 · Skills')} cards={['agent-skills']}>
				<AgentToolsSettings mode="skills" revision={capabilitiesRevision} onChange={() => setCapabilitiesRevision(now => now + 1)} />
			</Fold>
			<Fold id="agent-mcp" label={t('MCP · 虚拟文件树')} cards={['agent-mcp']}>
				<AgentToolsSettings mode="mcp" revision={capabilitiesRevision} />
			</Fold>
			<ul id="plugins-list" className="grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-(--retainnote-card)">
				{plugins?.map((plugin) => {
					const inRetainNote = plugin.entries.includes('retainnote.ts') || plugin.entries.includes('server.mjs');
					const info = plugin.entries.includes('retainnote.ts') ? host.info(plugin.id) : null;
					const state = stateOf(plugin, info?.status ?? null);
					return (
						<li key={plugin.id} className="plugin-row flex min-h-11 items-center gap-3 px-3 py-2" data-plugin={plugin.id}>
							<Puzzle aria-hidden className="size-(--retainnote-icon-md) flex-none text-muted-foreground" />
							<div className="grid min-w-0 flex-1 gap-0.5">
								<div className="flex min-w-0 items-center gap-2">
									<strong className="truncate font-mono text-(length:--retainnote-fs-ui) font-medium text-foreground">{plugin.id}</strong>
									<span className="flex flex-none items-center gap-1 text-muted-foreground/70" role="img" aria-label={plugin.entries.map((entry) => ENVIRONMENTS[entry]).join(' · ')}>
										{plugin.entries.map((entry) => {
											const Icon = PLACE_ICONS[entry];
											return (
												<span key={entry} data-entry={entry} title={ENVIRONMENTS[entry]}>
													<Icon aria-hidden className="size-(--retainnote-icon-sm)" />
												</span>
											);
										})}
									</span>
								</div>
								{info?.description && (
									<span className="truncate text-(length:--retainnote-fs-caption) text-muted-foreground" title={info.description}>
										{info.description}
									</span>
								)}
							</div>
							<StateLine tone={!inRetainNote ? 'off' : state.error ? 'error' : state.off ? 'off' : 'ok'} className="max-w-[40%] flex-none">
								<span className={cn('plugin-state block truncate', state.error && 'is-error')} title={inRetainNote ? state.text : t('只用于博客的构建和页面，这里没有可关的')}>
									{inRetainNote ? state.text : t('只用于博客')}
								</span>
							</StateLine>
							{inRetainNote && <Switch checked={plugin.enabled} disabled={busy === plugin.id} aria-label={t('启用插件 {id}', { id: plugin.id })} onCheckedChange={(on) => void turn(plugin, on)} />}
						</li>
					);
				})}
				{plugins?.length === 0 && <li className="px-3 py-3.5 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('plugins/ 里还没有插件')}</li>}
			</ul>
			<Status id="plugins-status" {...status} />
			{/* 改装: the RetainNote's own changes (by its AI, or by hand), apart from the plugins of the code. */}
			{host.mods && <ModSettings host={host.mods} />}
			{/* What only some need: the AI's capability packages, the CSV rules an AI proposed, grants and their audit. */}
			<Fold id="plugins-advanced" cards={['capability-packages', 'rule-extensions', 'capabilities']}>
				<CapabilitySettings revision={capabilitiesRevision} onChange={() => setCapabilitiesRevision(now => now + 1)} />
				<RuleExtensionSettings revision={capabilitiesRevision} />
				<CapabilityGovernance revision={capabilitiesRevision} />
			</Fold>
		</>
	);
}

function CapabilitySettings({ revision, onChange }: { revision: number; onChange(): void }) {
	const [listed, setListed] = useState<Awaited<ReturnType<typeof listCapabilityPackages>> | null>(null);
	const [busy, setBusy] = useState(false);
	const [status, setStatus] = useState({ text: '', error: false });

	useEffect(() => {
		let current = true;
		listCapabilityPackages().then(
			(result) => { if (current) setListed(result); },
			(error: unknown) => { if (current) setStatus({ text: errorText(error, t('读不到能力包')), error: true }); },
		);
		return () => { current = false; };
	}, [revision]);

	async function turn(id: string, enabled: boolean): Promise<void> {
		setBusy(true);
		setStatus({ text: '', error: false });
		try {
			setListed(await setCapabilityPackageEnabled(id, enabled));
			onChange();
		} catch (error) {
			setStatus({ text: errorText(error, t('没能改成')), error: true });
		} finally {
			setBusy(false);
		}
	}

	return (
		<section className="grid gap-1" aria-label={t('AI 能力包')} data-settings-card="capability-packages">
			<h3 className="px-2 text-(length:--retainnote-fs-ui) font-medium">{t('AI 能力包')}</h3>
			{listed && !listed.canManage && <p className="px-2 pt-1 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('能力包只能在这台 Mac 上设置')}</p>}
			{listed?.packages.length === 0 && <p className="px-2 py-2 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('没有已注册的能力包')}</p>}
			<ul className="grid gap-0.5">
				{listed?.packages.map(({ id, version, enabled }) => (
					<li key={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3.5 rounded-sm px-2 py-2.5 hover:bg-(--retainnote-hover)">
						<div className="grid min-w-0 gap-0.5">
							<strong className="break-all font-mono text-(length:--retainnote-fs-ui) font-semibold text-accent-foreground">{id}</strong>
							<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('版本 {version}', { version })}</span>
						</div>
						<Switch checked={enabled} disabled={busy || !listed.canManage} aria-label={t('启用能力包 {id}', { id })} onCheckedChange={(on) => void turn(id, on)} />
					</li>
				))}
			</ul>
			<Status id="capability-settings-status" {...status} />
		</section>
	);
}
