import { useEffect, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import type { PluginStatus } from '@blog/kernel/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Switch } from '@retainnote/ui/switch';
import { listCapabilityPackages, listPlugins, setCapabilityPackageEnabled, setPluginEnabled, type PluginEntry } from '../../api/plugins';
import { RuleExtensionSettings } from './RuleExtensionSettings';
import { CapabilityGovernance } from './CapabilityGovernance';
import { errorText, Status } from './Frame';
import { Fold } from './settings-parts';

/** What 设置 › 插件 asks of the RetainNote's plugins (plugins.ts). */
export type PluginsHost = {
	/** How one is doing here, and what it says it is. */
	info(id: string): { status: PluginStatus; description: string | null };
	/** Takes it out of the RetainNote, or puts it in, at once. */
	setEnabled(id: string, enabled: boolean): Promise<void>;
};

const ENVIRONMENTS: Record<PluginEntry['entries'][number], string> = { 'build.mjs': t('构建'), 'page.ts': t('博客页面'), 'retainnote.ts': 'RetainNote', 'server.mjs': t('开发服务器') };

/** How a plugin is doing, in words; `error` when it is not working. */
function stateOf(plugin: PluginEntry, retainnote: PluginStatus | null): { text: string; error: boolean } {
	if (!plugin.enabled) return { text: t('已关闭'), error: false };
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
			<ul id="plugins-list" className="grid gap-0.5">
				{plugins?.map((plugin) => {
					const inRetainNote = plugin.entries.includes('retainnote.ts') || plugin.entries.includes('server.mjs');
					const info = plugin.entries.includes('retainnote.ts') ? host.info(plugin.id) : null;
					const state = stateOf(plugin, info?.status ?? null);
					return (
						<li key={plugin.id} className="plugin-row grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3.5 rounded-sm px-2 py-2.5 hover:bg-(--retainnote-hover)" data-plugin={plugin.id}>
							<div className="grid min-w-0 gap-0.5">
								<strong className="font-mono text-(length:--retainnote-fs-ui) font-semibold text-accent-foreground">{plugin.id}</strong>
								{info?.description && <span className="text-(length:--retainnote-fs-caption) leading-normal">{info.description}</span>}
								<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{plugin.entries.map((entry) => ENVIRONMENTS[entry]).join(' · ')}</span>
								<span className={cn('plugin-state text-(length:--retainnote-fs-caption) text-muted-foreground', state.error && 'is-error text-destructive')}>{inRetainNote ? state.text : t('只用于博客的构建和页面，这里没有可关的')}</span>
							</div>
							{inRetainNote && <Switch checked={plugin.enabled} disabled={busy === plugin.id} aria-label={t('启用插件 {id}', { id: plugin.id })} onCheckedChange={(on) => void turn(plugin, on)} />}
						</li>
					);
				})}
				{plugins?.length === 0 && <li className="px-2 py-3.5 text-(length:--retainnote-fs-caption) text-muted-foreground">{t('plugins/ 里还没有插件')}</li>}
			</ul>
			<Status id="plugins-status" {...status} />
			{/* What only some need: the AI's capability packages, the CSV rules an AI proposed, grants and their audit. */}
			<Fold id="plugins-advanced" cards={['capability-packages', 'rule-extensions', 'capabilities']}>
				<CapabilitySettings revision={capabilitiesRevision} />
				<RuleExtensionSettings revision={capabilitiesRevision} />
				<CapabilityGovernance revision={capabilitiesRevision} />
			</Fold>
		</>
	);
}

function CapabilitySettings({ revision }: { revision: number }) {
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
