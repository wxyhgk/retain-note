import { useEffect, useState, type FormEvent } from 'react';
import { Bell, BellRing, Bot, Link2, LogOut, QrCode, Send, Unlink } from 'lucide-react';
import { renderSVG } from 'uqr';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { Button } from '@retainnote/ui/button';
import { Input } from '@retainnote/ui/input';
import { Switch } from '@retainnote/ui/switch';
import { notifyShown, qqLogin, qqPairingCode, qqShown, saveNotify, saveQQ, sendTestNotice, stopQQLogin, unbindQQ, type NotifyShown, type QQShown } from '../../api/reach';
import { Field } from './AiSettings';
import { errorText, Status } from './Frame';
import { Fold, Hint, SettingRow, SettingsGroup, StateLine, type Tone } from './settings-parts';
import { TelegramSettings } from './TelegramSettings';

/** The kinds of notices, as the author turns them on or off. */
const kinds = (): Array<{ id: keyof NotifyShown['kinds']; label: string }> => [
	{ id: 'job', label: t('计算跑完或出错') },
	{ id: 'ai-done', label: t('AI 做完了') },
	{ id: 'ai-waiting', label: t('AI 在等你（要你允许、回答问题）') },
	{ id: 'automation', label: t('定时任务有新东西') },
	{ id: 'brief', label: t('每天简报') },
	{ id: 'found', label: t('论文推荐') },
	{ id: 'ai-message', label: t('AI 发来的消息（AI 主动告诉你的事）') },
];

/** How the connection is, in words. */
function stateText(shown: QQShown): string {
	if (shown.state === 'unset') return t('还没有机器人：扫码登录，或者手动填 AppID 和 AppSecret');
	if (shown.state === 'off') return t('已关闭');
	if (shown.state === 'connected') return shown.owner ? t('已连接') : t('已连接，还没绑定你的 QQ');
	if (shown.state === 'connecting') return t('正在连接…');
	if (shown.state === 'error') return shown.error || t('连不上 QQ');
	return t('没有连接');
}

/** What became of a test notice, in words. */
const testText = (result: string) =>
	result === 'sent' ? t('已发出，看看手机 QQ') : result === 'nowhere' ? t('还没有能发的地方：先连上 QQ、绑定你的 QQ') : t('没有发出（{result}）', { result });

/** How the connection stands, as an icon's colour. */
function stateTone(shown: QQShown): Tone {
	if (shown.state === 'connected') return shown.owner ? 'ok' : 'todo';
	if (shown.state === 'connecting') return 'busy';
	if (shown.state === 'error') return 'error';
	if (shown.state === 'unset') return 'todo';
	return 'off';
}

/**
 * 设置 › 连接 › QQ、Telegram 和主动消息: the author's QQ bot (made by scanning a code with phone QQ, or its AppID and
 * AppSecret typed; the secret never read back), on or off, how it is connected, the author's QQ bound to it, a test
 * message (to QQ alone); the Telegram bot likewise (TelegramSettings.tsx); and
 * 主动告诉你: when the RetainNote tells them of itself (away from the Mac only, or always); under 更多, of what (seven
 * kinds), how long away is away, 免打扰 hours.
 */
export function ReachSettings() {
	return (
		<div className="grid gap-5">
			<QQSettings />
			<TelegramSettings />
			<NotifySettings />
		</div>
	);
}

function QQSettings() {
	const [shown, setShown] = useState<QQShown | null>(null);
	const [appId, setAppId] = useState('');
	const [secret, setSecret] = useState('');
	const [status, setStatus] = useState({ text: '', error: false });
	const say = (text: string, error = false) => setStatus({ text, error });
	const show = (next: QQShown) => {
		setShown(next);
		return next;
	};
	const failed = (fallback: string) => (error: unknown) => say(errorText(error, fallback), true);

	useEffect(() => {
		qqShown().then((next) => {
			show(next);
			setAppId(next.appId);
		}, failed(t('读不到 QQ 的设置')));
	}, []);

	// While something is to come from QQ (a code scanned, a connection, the author's QQ bound): asked again now and then.
	const waiting = Boolean(shown && (shown.login?.state === 'waiting' || shown.login?.state === 'starting' || shown.state === 'connecting' || (shown.pairing && !shown.owner)));
	useEffect(() => {
		if (!waiting) return;
		const timer = window.setInterval(() => {
			qqShown().then((next) => {
				show(next);
				if (next.appId) setAppId(next.appId);
			}, () => {});
		}, 2000);
		return () => window.clearInterval(timer);
	}, [waiting]);

	async function save(event: FormEvent): Promise<void> {
		event.preventDefault();
		say(t('正在保存…'));
		try {
			const next = show(await saveQQ({ appId, ...(secret ? { secret } : {}), ...(!shown?.secretSet && secret ? { on: true } : {}) }));
			setSecret('');
			say(next.secretSet ? t('已保存') : t('还要填 AppSecret'));
		} catch (error) {
			failed(t('没能保存'))(error);
		}
	}

	if (!shown) return <Status id="qq-status" {...status} />;
	const set = shown.secretSet && Boolean(shown.appId);
	const login = shown.login;
	const scanning = login && (login.state === 'waiting' || login.state === 'starting');
	return (
		<section className="grid gap-3">
			<SettingsGroup>
				<SettingRow
					icon={Bot}
					title={t('QQ 机器人')}
					about={t('在 QQ 上收 RetainNote 的消息、和 AI 说话。用你自己的 QQ 机器人，只为你服务；AppSecret 只存在这台电脑上')}
					more={
						<StateLine id="qq-state" tone={stateTone(shown)} className="max-w-full">
							{stateText(shown)}
						</StateLine>
					}
				>
					<Switch id="qq-on" aria-label={t('在 QQ 上收 RetainNote 的消息、和 AI 说话')} checked={shown.on && set} disabled={!set} onCheckedChange={(on) => void saveQQ({ on }).then(show, failed(t('没能保存')))} />
				</SettingRow>
				{set &&
					(shown.owner ? (
						<SettingRow icon={Link2} title={<span id="qq-owner">{t('已绑定你的 QQ')}</span>} about={t('只有你发的消息它才理')}>
							<Button id="qq-unbind" type="button" size="xs" variant="outline" onClick={() => void unbindQQ().then(show, failed(t('没能解除')))}>
								{t('解除绑定')}
							</Button>
						</SettingRow>
					) : shown.pairing ? (
						<div id="qq-pairing" className="flex items-center gap-3 px-3 py-2.5">
							<Link2 aria-hidden className="size-(--retainnote-icon-md) flex-none text-muted-foreground" />
							<span className="grid min-w-0 flex-1 gap-0.5">
								<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('在手机 QQ 里给机器人发：')}</span>
								<span className="font-mono text-(length:--retainnote-fs-title) tracking-[0.15em] text-foreground">
									{t('绑定')} <span id="qq-pairing-code">{shown.pairing.code}</span>
								</span>
							</span>
							<Hint text={t('10 分钟内有效；发了以后这里会显示已绑定')} />
						</div>
					) : (
						<SettingRow icon={Unlink} title={t('还没绑定你的 QQ')}>
							<Button id="qq-pair" type="button" size="xs" variant="outline" onClick={() => void qqPairingCode().then(show, failed(t('没能生成绑定码')))}>
								{t('拿绑定码')}
							</Button>
						</SettingRow>
					))}
			</SettingsGroup>

			{scanning ? (
				<div id="qq-login" className="grid justify-items-center gap-2 rounded-lg border border-border p-4">
					{login.code ? <div className="size-[208px] rounded-xs bg-white p-1 [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: renderSVG(login.code, { ecc: 'M', pixelSize: 5, border: 2, whiteColor: '#fff', blackColor: '#000' }) }} /> : <span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('正在向 QQ 要登录码…')}</span>}
					<span className="max-w-[320px] text-center text-(length:--retainnote-fs-caption) leading-relaxed text-muted-foreground">{t('用手机 QQ 扫这个码，按提示建一个机器人（或者选一个已有的）。扫完这里会自己连上，扫码的 QQ 就是它的主人。')}</span>
					<Button id="qq-login-stop" type="button" size="xs" variant="outline" onClick={() => void stopQQLogin().then(show, () => {})}>
						{t('取消')}
					</Button>
				</div>
			) : (
				<div className="flex flex-wrap items-center gap-2">
					<Button id="qq-login-start" type="button" size="sm" className="gap-1.5" variant={set ? 'outline' : 'default'} onClick={() => void qqLogin().then(show, failed(t('没能开始扫码登录')))}>
						<QrCode aria-hidden className="size-(--retainnote-icon-sm)" />
						{set ? t('重新扫码登录') : t('扫码登录')}
					</Button>
					{set && (
						<Button id="qq-test" type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => void sendTestNotice('qq').then((result) => say(testText(result), result !== 'sent'), failed(t('没能发出')))}>
							<Send aria-hidden className="size-(--retainnote-icon-sm)" />
							{t('发一条测试')}
						</Button>
					)}
					{login?.state === 'expired' && <span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('码过期了，再点一次')}</span>}
					{login?.state === 'error' && <span className="text-(length:--retainnote-fs-caption) text-destructive">{login.error}</span>}
				</div>
			)}

			<Fold id="qq-manual" label={t('手动填 AppID 和 AppSecret')}>
				<form id="qq-manual" className="grid gap-3" onSubmit={(event) => void save(event)}>
					<ol className="grid list-decimal gap-1 pl-5 text-(length:--retainnote-fs-caption) leading-relaxed text-muted-foreground">
						<li>
							{t('在电脑上打开')}{' '}
							<a className="text-foreground underline underline-offset-2" href="https://q.qq.com" target="_blank" rel="noreferrer">
								q.qq.com
							</a>
							{t('，用手机 QQ 扫码登录，新建一个机器人。')}
						</li>
						<li>{t('在机器人的「开发设置」里复制 AppID 和 AppSecret，填到下面，保存。')}</li>
						<li>{t('在手机 QQ 里找到这个机器人，给它发「绑定」和下面拿到的绑定码。')}</li>
					</ol>
					<Field label="AppID">
						<Input id="qq-app-id" inputMode="numeric" autoComplete="off" spellCheck={false} value={appId} onChange={(event) => setAppId(event.target.value)} />
					</Field>
					<Field label="AppSecret">
						<Input id="qq-secret" type="password" autoComplete="off" spellCheck={false} value={secret} placeholder={shown.secretSet ? t('已设置（不改就空着）') : ''} onChange={(event) => setSecret(event.target.value)} />
					</Field>
					<Button id="qq-save" type="submit" size="sm" className="justify-self-start" disabled={!appId.trim() || (!secret && appId === shown.appId)}>
						{t('保存')}
					</Button>
				</form>
			</Fold>
			<Status id="qq-status" {...status} />
		</section>
	);
}

function NotifySettings() {
	const [shown, setShown] = useState<NotifyShown | null>(null);
	const [away, setAway] = useState('');
	const [quiet, setQuiet] = useState('');
	const [status, setStatus] = useState({ text: '', error: false });
	/** What the server says now; the fields typed in taken from it only when they were what changed (or at first). */
	const take = (next: NotifyShown, changed?: Parameters<typeof saveNotify>[0]) => {
		setShown(next);
		if (!changed || changed.awayAfter !== undefined) setAway(String(next.awayAfter));
		if (!changed || changed.quiet !== undefined) setQuiet(next.quiet);
	};
	useEffect(() => {
		notifyShown().then(take, (error: unknown) => setStatus({ text: errorText(error, t('读不到设置')), error: true }));
	}, []);
	const change = (what: Parameters<typeof saveNotify>[0]) =>
		void saveNotify(what).then(
			(next) => {
				// Another field being typed in meanwhile (免打扰 as 总是发 is saved) is left as it is.
				take(next, what);
				setStatus({ text: t('已保存'), error: false });
			},
			(error: unknown) => setStatus({ text: errorText(error, t('没能保存')), error: true }),
		);

	if (!shown) return <Status id="notify-status" {...status} />;
	const modes = [
		{ always: false, label: t('离开时发'), full: t('只在我离开电脑时发'), icon: LogOut },
		{ always: true, label: t('总是发'), full: t('总是发'), icon: BellRing },
	];
	return (
		<section className="grid gap-3">
			<SettingsGroup>
				<SettingRow icon={Bell} title={t('主动告诉你')} about={t('在电脑前时 RetainNote 自己提醒你；离开了，发到上面连好的 QQ 或 Telegram。')}>
					<div className="flex gap-1" role="radiogroup" aria-label={t('什么时候发')}>
						{modes.map((mode) => (
							<button
								key={String(mode.always)}
								type="button"
								role="radio"
								data-always={mode.always}
								aria-checked={shown.always === mode.always}
								aria-label={mode.full}
								title={mode.full}
								className={cn('flex h-7 items-center gap-1.5 rounded-md border border-input bg-background px-2.5 text-(length:--retainnote-fs-caption) text-muted-foreground transition-colors duration-(--retainnote-dur-fast) hover:bg-(--retainnote-hover)', shown.always === mode.always && 'border-foreground font-medium text-foreground')}
								onClick={() => change({ always: mode.always })}
							>
								<mode.icon aria-hidden className="size-(--retainnote-icon-sm)" />
								{mode.label}
							</button>
						))}
					</div>
				</SettingRow>
			</SettingsGroup>
			{/* Seldom changed: what is told, how long away is away, the quiet hours. */}
			<Fold id="notify-more" label={t('更多')}>
				<div className="grid gap-4">
					{!shown.always && (
						<label className="flex items-center gap-2 text-(length:--retainnote-fs-ui) text-foreground">
							{t('离开多久算离开')}
							<Input id="notify-away" className="h-8 w-16" inputMode="numeric" value={away} onChange={(event) => setAway(event.target.value)} onBlur={() => Number(away) !== shown.awayAfter && change({ awayAfter: Number(away) })} />
							{t('分钟')}
						</label>
					)}
					<label className="flex items-center gap-2 text-(length:--retainnote-fs-ui) text-foreground">
						{t('免打扰')}
						<Input
							id="notify-quiet"
							className="h-8 w-36"
							placeholder="22:00-08:00"
							value={quiet}
							onChange={(event) => setQuiet(event.target.value)}
							onBlur={() => quiet !== shown.quiet && change({ quiet: quiet.trim() })}
							onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
						/>
						<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('这段时间攒着，过了再发；空着就不限')}</span>
					</label>
					<div className="grid gap-1">
						<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('告诉你这些事')}</span>
						{kinds().map((kind) => (
							<label key={kind.id} className="flex items-center justify-between gap-4 rounded-sm px-1 py-1 hover:bg-(--retainnote-hover)">
								<span className="text-(length:--retainnote-fs-ui) text-foreground">{kind.label}</span>
								<Switch data-kind={kind.id} aria-label={kind.label} checked={shown.kinds[kind.id]} onCheckedChange={(on) => change({ kinds: { [kind.id]: on } })} />
							</label>
						))}
					</div>
				</div>
			</Fold>
			<Status id="notify-status" {...status} />
		</section>
	);
}
