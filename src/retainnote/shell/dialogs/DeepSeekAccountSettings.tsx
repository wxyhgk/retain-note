import { useEffect, useRef, useState } from 'react';
import { UserRound } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { cancelDeepSeekSignIn, deepseekAccount, installDeepSeek, signInDeepSeek, signOutDeepSeek, type DeepSeekAccountShown } from '../../api/conversations';
import { AgentPanelCard } from './agent-panel-layout';

/** How often what is going on (a download, a sign-in) is asked again. */
const LOOK_AGAIN = 1500;

/** How long it has gone on: 「1 分 20 秒」「35 秒」. */
const lasted = (since: number) => {
	const seconds = Math.max(0, Math.round((Date.now() - since) / 1000));
	return seconds >= 60 ? t('{minutes} 分 {seconds} 秒', { minutes: Math.floor(seconds / 60), seconds: seconds % 60 }) : t('{seconds} 秒', { seconds });
};
const sizeOf = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * 设置 › AI › DeepSeek: 用 DeepSeek 账号登录 (server/ai/deepseek-account.mjs). One button for all of it: DeepSeek
 * Harness downloaded the first time (its progress shown), then DeepSeek's login page opened in the browser; back from
 * it, signed in, and DeepSeek the AI panel's AI (`connected`). Signed in: the account's usage and topping up, signing out.
 */
/**
 * `begin`: its sign-in begun as it opens (用 DeepSeek 账号登录 on the AI panel's welcome: one click, not two). `onShown`:
 * told each time what it knows changes (the page's list of AIs says from it whether DeepSeek is signed in).
 */
export function DeepSeekAccountSettings({ connected, begin = false, onShown }: { connected?(agent: string, name: string): void; begin?: boolean; onShown?(shown: DeepSeekAccountShown): void }) {
	const [shown, setShown] = useState<DeepSeekAccountShown | null>(null);
	const [said, say] = useState<{ text: string; error: boolean }>({ text: '', error: false });
	const [busy, setBusy] = useState(false);
	/** Signing in once the download is over (the one click asked for both). */
	const signInAfter = useRef(false);
	const wasSignedIn = useRef<boolean | null>(null);

	const look = async () => {
		try {
			const next = await deepseekAccount();
			setShown(next);
			return next;
		} catch (error) {
			say({ text: message(error), error: true });
			return null;
		}
	};

	async function signIn(): Promise<void> {
		setBusy(true);
		say({ text: t('正在打开 DeepSeek 登录页…'), error: false });
		try {
			const { url } = await signInDeepSeek();
			window.open(url, '_blank', 'noopener');
			say({ text: '', error: false });
		} catch (error) {
			say({ text: message(error), error: true });
		} finally {
			setBusy(false);
			await look();
		}
	}

	async function start(): Promise<void> {
		const now = shown ?? (await look());
		if (!now) return;
		if (now.installed) return signIn();
		signInAfter.current = true;
		setBusy(true);
		try {
			setShown(await installDeepSeek());
		} catch (error) {
			signInAfter.current = false;
			say({ text: message(error), error: true });
		} finally {
			setBusy(false);
		}
	}

	useEffect(() => {
		void look().then((now) => {
			if (begin && now && !now.signedIn && now.nodeOk) void start();
		});
	}, []);

	// While something goes on: asked again; downloaded (asked to sign in after), the sign-in begun; signed in, told.
	const installing = shown?.installing?.phase === 'downloading';
	const signing = Boolean(shown?.signingIn && !['succeeded', 'cancelled', 'expired', 'failed'].includes(shown.signingIn.phase));
	useEffect(() => {
		if (!installing && !signing) return;
		const timer = window.setInterval(() => void look(), LOOK_AGAIN);
		return () => window.clearInterval(timer);
	}, [installing, signing]);
	useEffect(() => {
		if (!shown) return;
		onShown?.(shown);
		if (shown.installed && signInAfter.current) {
			signInAfter.current = false;
			void signIn();
		}
		if (wasSignedIn.current === false && shown.signedIn) connected?.('deepseek-harness', t('DeepSeek 账号'));
		wasSignedIn.current = shown.signedIn;
	}, [shown]);

	const phase = shown?.signingIn?.phase;
	const status = !shown
		? t('正在看是否登录了…')
		: !shown.nodeOk
			? t('这台电脑的 Node.js 是 {node}，DeepSeek 要 24.9 或更新的版本：到 nodejs.org 装一个新的再回来。', { node: shown.node })
			: shown.signedIn
				? t('已登录 DeepSeek 账号。AI 面板里选「DeepSeek」就能用，费用从账号余额里扣。')
				: installing
					? // npm fetches it all into its cache first, then puts it in the folder: what is there shown once it is.
						t('正在{from}下载 DeepSeek（约 {size}，{progress}），下载完会自动打开登录页。只下载这一次。', {
							from: shown.installing!.registry === 'npmmirror' ? t('从国内镜像') : '',
							size: shown.size,
							progress: shown.installing!.bytes ? t('已放好 {done}', { done: sizeOf(shown.installing!.bytes) }) : t('已经 {time}', { time: lasted(shown.installing!.since) }),
						})
					: shown.installing?.phase === 'failed'
						? t('下载没有完成：{error}', { error: shown.installing.error ?? '' })
						: phase === 'waiting-browser'
							? t('在浏览器里登录你的 DeepSeek 账号；登录好了会自动回到这里。')
							: phase === 'starting' || phase === 'initializing' || phase === 'exchanging' || phase === 'committing'
								? t('正在登录…')
								: phase === 'failed' || phase === 'expired'
									? shown.signingIn?.error ?? t('登录没有完成，再试一次')
									: shown.installed
										? t('还没有登录。')
										: t('第一次用要先下载 DeepSeek 的程序（约 {size}），只下载一次，然后在浏览器里登录。', { size: shown.size });
	const failed = shown && (!shown.nodeOk || shown.installing?.phase === 'failed' || phase === 'failed' || phase === 'expired');

	const button = shown?.signedIn ? (
		<button
			type="button"
			disabled={busy}
			onClick={async () => {
				setBusy(true);
				try {
					setShown(await signOutDeepSeek());
					say({ text: '', error: false });
				} catch (error) {
					say({ text: message(error), error: true });
				} finally {
					setBusy(false);
				}
			}}
		>
			{t('退出登录')}
		</button>
	) : signing ? (
		<button type="button" onClick={async () => setShown(await cancelDeepSeekSignIn())}>
			{t('取消')}
		</button>
	) : (
		<button type="button" className="is-primary" disabled={busy || installing || !shown?.nodeOk} onClick={() => void start()}>
			{failed && shown?.nodeOk ? t('再试一次') : t('用 DeepSeek 账号登录')}
		</button>
	);

	// A card of its own (agent-panel-layout.tsx, codeg's): the account, the one button at its right. What DeepSeek is,
	// its name and logo, are above it (the 设置 › AI page's).
	return (
		<AgentPanelCard data-testid="deepseek-account" data-settings-card="deepseek" icon={UserRound} title={t('DeepSeek 账号')} control={button}>
			<p className="ai-sheet-result" role="status" data-tone={failed ? 'error' : shown?.signedIn ? 'ok' : ''}>
				{status}
			</p>
			{phase === 'waiting-browser' && shown?.signingIn?.url && (
				<a className="ai-sheet-link" href={shown.signingIn.url} target="_blank" rel="noopener noreferrer">
					{t('浏览器没有自动打开？点这里打开登录页')}
				</a>
			)}
			{shown?.signedIn && shown.links && (
				<div className="ai-sheet-links">
					<a className="ai-sheet-link" href={shown.links.usageUrl} target="_blank" rel="noopener noreferrer">
						{t('查看用量')}
					</a>
					<a className="ai-sheet-link" href={shown.links.topUpUrl} target="_blank" rel="noopener noreferrer">
						{t('充值')}
					</a>
				</div>
			)}
			{said.text && (
				<p className="ai-sheet-result" role="status" data-tone={said.error ? 'error' : ''}>
					{said.text}
				</p>
			)}
		</AgentPanelCard>
	);
}
