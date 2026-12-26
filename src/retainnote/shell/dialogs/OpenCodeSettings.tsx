import { useEffect, useRef, useState } from 'react';
import { ShieldAlert } from '../../icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { installOpenCode, opencodeStatus, useOpenCode, type OpenCodeShown } from '../../api/conversations';
import { errorText } from './Frame';

/** The words of what OpenCode is put to use with (the toast, the panel then on it). */
export const OPENCODE_IN_USE = t('AI 面板现在用 OpenCode 的免费模型：不用登录，模型在输入框下面选');

/** How often a download going on is asked about. */
const LOOK_AGAIN = 1000;

const megabytes = (bytes: number) => (bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0);

/**
 * 设置 › AI › OpenCode (server/ai/opencode-program.mjs): free models, no account, no key; RetainNote's own
 * downloaded on first use (as its installer does, from a mirror in China), or the one on this machine; what is given to
 * a free model, said plainly. `begin`: its download begun as it opens, and the panel on it once it is down (免费用
 * OpenCode on the AI panel's welcome: one click). `onShown`: told each time what it knows changes (the page's list of
 * AIs says from it whether OpenCode is there, being downloaded).
 */
export function OpenCodeSettings({ connected, begin = false, enabled = false, inline = false, onShown }: { connected?(agent: string, name: string, said?: string): void; begin?: boolean; enabled?: boolean; inline?: boolean; onShown?(shown: OpenCodeShown): void }) {
	const [shown, setShown] = useState<OpenCodeShown | null>(null);
	const [said, say] = useState('');
	/** Downloaded because it was asked to be used: used once it is down. */
	const useAfter = useRef(false);

	const look = () =>
		opencodeStatus().then(
			(next) => {
				setShown(next);
				return next;
			},
			(error: unknown) => {
				say(errorText(error, t('读不到 OpenCode 的情况')));
				return null;
			},
		);

	async function use(): Promise<void> {
		try {
			const status = await useOpenCode();
			if (!status.installed) {
				useAfter.current = true;
				setShown(status);
				return;
			}
			connected?.('opencode', 'OpenCode', OPENCODE_IN_USE);
			say(t('好了：AI 面板现在用 OpenCode。'));
		} catch (error) {
			say(errorText(error, t('没能打开 OpenCode')));
		}
	}

	async function download(): Promise<void> {
		useAfter.current = !inline;
		say('');
		try {
			setShown(await installOpenCode());
		} catch (error) {
			useAfter.current = false;
			say(errorText(error, t('没能下载 OpenCode')));
		}
	}

	useEffect(() => {
		let current = true;
		void look().then((now) => {
			if (!current || !now || now.installed || !now.downloadable) return;
			if (begin) void download();
			else if (inline && !now.installing && !now.scheduled) {
				// Selecting the built-in agent is enough, including when the host is already running.
				void download();
			}
		});
		// Installed in a terminal meanwhile: seen on coming back to the window.
		const back = () => document.visibilityState === 'visible' && void look();
		window.addEventListener('focus', back);
		return () => { current = false; window.removeEventListener('focus', back); };
	}, [enabled, inline, begin]);

	// While it downloads: asked again; down (and asked to be used), put to use.
	const downloading = shown?.installing?.phase === 'downloading' || (shown?.scheduled && !shown.installed);
	useEffect(() => {
		if (!downloading) return;
		const timer = window.setInterval(() => void look(), LOOK_AGAIN);
		return () => window.clearInterval(timer);
	}, [downloading]);
	useEffect(() => {
		if (shown?.installed && useAfter.current) {
			useAfter.current = false;
			void use();
		}
	}, [shown?.installed]);

	useEffect(() => {
		if (shown) onShown?.(shown);
	}, [shown]);

	const installing = shown?.installing;
	const status = !shown
		? t('正在看有没有 OpenCode…')
		: shown.installed
			? shown.source === 'retainnote' ? t('内置 OpenCode {version} 已就绪。', { version: shown.version ?? '' }) : t('已装好 OpenCode {version}。', { version: shown.version ?? '' })
			: installing?.phase === 'downloading'
				? installing.bytes
					? installing.total
						? t('正在下载 OpenCode：{done} / {total} MB', { done: megabytes(installing.bytes), total: megabytes(installing.total) })
						: t('正在下载 OpenCode：已下 {done} MB', { done: megabytes(installing.bytes) })
					: t('正在准备下载 OpenCode（约 {size}），第一次要等一会儿…', { size: shown.size })
				: installing?.phase === 'failed'
					? t('下载没有完成：{error}', { error: installing.error ?? '' })
					: shown.downloadable
						? downloading || inline ? t('正在准备内置 OpenCode（约 {size}），可以先输入问题。', { size: shown.size }) : t('启用或首次使用时自动下载内置 OpenCode（约 {size}）。', { size: shown.size })
						: t('这台电脑上还没有 OpenCode，RetainNote 也下载不了这种系统的：到 opencode.ai 照说明装一个。');
	const mirror = installing?.phase === 'downloading' && installing.registry === 'npmmirror' ? t('（国内镜像）') : '';
	if (inline) {
		return (
			<section className="ai-opencode-download" data-testid="welcome-opencode">
				<p role="status">{status}{mirror && ` ${mirror}`}</p>
				{downloading ? (
					<progress aria-label={status} max={installing?.total || 1} value={installing?.total ? installing.bytes : undefined} />
				) : shown && !shown.downloadable && !shown.installed ? (
					<a href={shown.site} target="_blank" rel="noreferrer">{t('打开 opencode.ai')}</a>
				) : installing?.phase === 'failed' || said ? (
					<button type="button" onMouseDown={event => event.preventDefault()} onClick={() => void download()}>{t('再下载一次')}</button>
				) : null}
				{said && <p>{said}</p>}
				<p className="ai-opencode-notice"><ShieldAlert aria-hidden />{t('免费模型的提供方可能会用你发过去的内容改进模型')}</p>
			</section>
		);
	}
	// 设置 › AI › OpenCode: under its free models' row of 「用哪个模型来源」 (ServicesSettings.tsx), no card of its own; more of
	// what a free model is in the warning's title rather than ⓘ.
	return (
		<div data-testid="models-opencode" data-settings-card="opencode" className="grid gap-1.5 rounded-md">
			<div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
				<p className="min-w-0 text-(length:--retainnote-fs-caption) leading-relaxed" role="status">
					{status}
					{mirror && <span className="text-muted-foreground"> {mirror}</span>}
				</p>
				<div className="flex flex-wrap items-center gap-2">
					{shown?.installed ? (
						<button type="button" className="inline-flex h-6 items-center rounded-md border border-input px-2 text-(length:--retainnote-fs-caption) hover:bg-(--retainnote-hover)" onClick={() => void use()}>
							{t('在 AI 面板里用它')}
						</button>
					) : shown?.downloadable ? (
						<button type="button" className="inline-flex h-6 items-center rounded-md border border-input px-2 text-(length:--retainnote-fs-caption) hover:bg-(--retainnote-hover) disabled:opacity-50" disabled={downloading} onClick={() => void download()}>
							{downloading ? t('正在下载…') : installing?.phase === 'failed' ? t('再下载一次') : t('下载 OpenCode')}
						</button>
					) : (
						<a className="inline-flex h-6 items-center rounded-md border border-input px-2 text-(length:--retainnote-fs-caption) hover:bg-(--retainnote-hover)" href={shown?.site ?? 'https://opencode.ai'} target="_blank" rel="noreferrer">
							{t('打开 opencode.ai')}
						</a>
					)}
				</div>
			</div>
			<p className="flex items-center gap-1.5 text-(length:--retainnote-fs-caption) leading-relaxed text-muted-foreground">
				<ShieldAlert aria-hidden className="size-(--retainnote-icon-sm) flex-none text-(--warning)" />
				<span className="min-w-0" title={t('模型在 AI 面板输入框下面选，名字带 free 的是免费的，哪几个免费由 OpenCode 定、会变。免费模型的提供方可能会用你发过去的内容改进模型：没发表的论文、隐私内容，换用自己的 key 或账号。')}>
					{t('免费模型的提供方可能会用你发过去的内容改进模型')}
				</span>
			</p>
			{said && <p className="text-(length:--retainnote-fs-caption)">{said}</p>}
		</div>
	);
}
