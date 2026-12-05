import { useEffect, useState, type FormEvent, type SVGProps } from 'react';
import { Copy, Link2, Send, Unlink, type LucideIcon } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import { Input } from '@retainnote/ui/input';
import { Switch } from '@retainnote/ui/switch';
import { saveTelegram, sendTelegramTest, telegramPairingCode, telegramShown, unbindTelegram, type TelegramShown } from '../../api/reach';
import { Field } from './AiSettings';
import { errorText, Status } from './Frame';
import { Fold, Hint, SettingRow, SettingsGroup, StateLine, type Tone } from './settings-parts';

/** Telegram's logo, in its own colours (drawn here: nothing downloaded). */
function TelegramLogo(props: SVGProps<SVGSVGElement>) {
	return (
		<svg viewBox="0 0 24 24" {...props}>
			<circle cx="12" cy="12" r="12" fill="#2AABEE" />
			<path fill="#fff" d="M5.43 11.87 17 7.41c.54-.2 1.01.13.83.95l-1.97 9.28c-.15.66-.54.82-1.09.51l-3-2.21-1.45 1.39c-.16.16-.29.29-.6.29l.21-3.05 5.56-5.02c.24-.21-.05-.33-.37-.12L8.25 13.8l-2.96-.92c-.64-.2-.66-.64.14-.96Z" />
		</svg>
	);
}

/** How the connection is, in words. */
function stateText(shown: TelegramShown): string {
	if (shown.state === 'unset') return t('还没有机器人：在 @BotFather 里建一个，把 token 填到下面');
	if (shown.state === 'off') return t('已关闭');
	if (shown.state === 'connected') return shown.owner ? t('已连接') : t('已连接，还没绑定你的 Telegram');
	if (shown.state === 'connecting') return t('正在连接…');
	if (shown.state === 'error') return shown.error || t('连不上 Telegram');
	return t('没有连接');
}

function stateTone(shown: TelegramShown): Tone {
	if (shown.state === 'connected') return shown.owner ? 'ok' : 'todo';
	if (shown.state === 'connecting') return 'busy';
	if (shown.state === 'error') return 'error';
	if (shown.state === 'unset') return 'todo';
	return 'off';
}

/** What became of a test notice, in words. */
const testText = (result: string) =>
	result === 'sent' ? t('已发出，看看 Telegram') : result === 'nowhere' ? t('还发不了：先连上 Telegram、绑定你的账号') : t('没有发出（{result}）', { result });

/**
 * 设置 › 连接 › QQ、Telegram 和主动消息 › Telegram: the author's own bot (made with @BotFather; its token typed, never
 * read back), on or off, how it is connected, the author's chat bound to it (a code: the t.me link, or `/start <code>`
 * sent), a test message; the Bot API's address under a fold (a reverse proxy, when api.telegram.org cannot be reached).
 */
export function TelegramSettings() {
	const [shown, setShown] = useState<TelegramShown | null>(null);
	const [token, setToken] = useState('');
	const [apiBase, setApiBase] = useState('');
	const [status, setStatus] = useState({ text: '', error: false });
	const say = (text: string, error = false) => setStatus({ text, error });
	const show = (next: TelegramShown) => {
		setShown(next);
		return next;
	};
	const failed = (fallback: string) => (error: unknown) => say(errorText(error, fallback), true);

	useEffect(() => {
		telegramShown().then((next) => {
			show(next);
			setApiBase(next.apiBase);
		}, failed(t('读不到 Telegram 的设置')));
	}, []);

	// While something is to come (connected, the author's chat bound): asked again now and then.
	const waiting = Boolean(shown && (shown.state === 'connecting' || (shown.on && shown.tokenSet && !shown.username && shown.state !== 'error') || (shown.pairing && !shown.owner)));
	useEffect(() => {
		if (!waiting) return;
		const timer = window.setInterval(() => void telegramShown().then(show, () => {}), 2000);
		return () => window.clearInterval(timer);
	}, [waiting]);

	async function save(event: FormEvent): Promise<void> {
		event.preventDefault();
		say(t('正在保存…'));
		try {
			const next = show(await saveTelegram({ ...(token.trim() ? { token: token.trim() } : {}), apiBase: apiBase.trim() }));
			setToken('');
			setApiBase(next.apiBase);
			say(next.tokenSet ? t('已保存') : t('还要填 token'));
		} catch (error) {
			failed(t('没能保存'))(error);
		}
	}

	async function copy(text: string): Promise<void> {
		try {
			await navigator.clipboard.writeText(text);
			say(t('已复制'));
		} catch {
			say(t('没能复制，请手动选中复制'), true);
		}
	}

	if (!shown) return <Status id="telegram-status" {...status} />;
	const set = shown.tokenSet;
	const pairing = shown.pairing;
	const link = pairing && shown.username ? `https://t.me/${shown.username}?start=${pairing.code}` : '';
	const form = (
		<form id="telegram-form" className="grid gap-3" onSubmit={(event) => void save(event)}>
			<ol className="grid list-decimal gap-1 pl-5 text-(length:--retainnote-fs-caption) leading-relaxed text-muted-foreground">
				<li>
					{t('在 Telegram 里打开')}{' '}
					<a className="text-foreground underline underline-offset-2" href="https://t.me/BotFather" target="_blank" rel="noreferrer">
						@BotFather
					</a>
					{t('，发 /newbot，按提示给机器人起名字。')}
				</li>
				<li>{t('它回给你一串 token（像 123456789:AA…），复制，填到下面，保存。')}</li>
				<li>{t('点「拿绑定码」，在 Telegram 里打开那个链接，按「开始」。')}</li>
			</ol>
			<Field label="Token">
				<Input id="telegram-token" type="password" autoComplete="off" spellCheck={false} value={token} placeholder={set ? t('已设置（不改就空着）') : '123456789:AA…'} onChange={(event) => setToken(event.target.value)} />
			</Field>
			<Field label={t('API 地址')} hint={t('连不上 api.telegram.org 时，填你自己的反向代理地址（https）；空着就是 Telegram 自己的')}>
				<Input id="telegram-api-base" autoComplete="off" spellCheck={false} value={apiBase} placeholder="https://api.telegram.org" onChange={(event) => setApiBase(event.target.value)} />
			</Field>
			<Button id="telegram-save" type="submit" size="sm" className="justify-self-start" disabled={!token.trim() && apiBase.trim() === shown.apiBase}>
				{t('保存')}
			</Button>
		</form>
	);
	return (
		<section id="telegram-settings" className="grid gap-3">
			<SettingsGroup>
				<SettingRow
					icon={TelegramLogo as unknown as LucideIcon}
					title={shown.username ? <span>{t('Telegram 机器人')} <span className="font-normal text-muted-foreground">@{shown.username}</span></span> : t('Telegram 机器人')}
					about={t('在 Telegram 上收 RetainNote 的消息、和 AI 说话。用你自己在 @BotFather 建的机器人，只为你服务；token 只存在这台电脑上')}
					more={
						<StateLine id="telegram-state" tone={stateTone(shown)} className="max-w-full">
							{stateText(shown)}
						</StateLine>
					}
				>
					<Switch id="telegram-on" aria-label={t('在 Telegram 上收 RetainNote 的消息、和 AI 说话')} checked={shown.on && set} disabled={!set} onCheckedChange={(on) => void saveTelegram({ on }).then(show, failed(t('没能保存')))} />
				</SettingRow>
				{set &&
					(shown.owner ? (
						<SettingRow icon={Link2} title={<span id="telegram-owner">{t('已绑定你的 Telegram')}</span>} about={t('只有你发的消息它才理')}>
							<Button id="telegram-unbind" type="button" size="xs" variant="outline" onClick={() => void unbindTelegram().then(show, failed(t('没能解除')))}>
								{t('解除绑定')}
							</Button>
						</SettingRow>
					) : pairing ? (
						<div id="telegram-pairing" className="flex items-start gap-3 px-3 py-2.5">
							<Link2 aria-hidden className="mt-0.5 size-(--retainnote-icon-md) flex-none text-muted-foreground" />
							<span className="grid min-w-0 flex-1 gap-1">
								{link && (
									<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">
										{t('在 Telegram 里打开')}{' '}
										<a id="telegram-pairing-link" className="break-all text-foreground underline underline-offset-2" href={link} target="_blank" rel="noreferrer">
											{link.replace(/^https:\/\//u, '')}
										</a>
										{t('，按「开始」；或者给机器人发：')}
									</span>
								)}
								{!link && <span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('给机器人发：')}</span>}
								<span className="flex items-center gap-2">
									<span id="telegram-pairing-command" className="font-mono text-(length:--retainnote-fs-title) tracking-[0.05em] text-foreground">
										/start <span id="telegram-pairing-code">{pairing.code}</span>
									</span>
									<Button id="telegram-copy" type="button" size="xs" variant="ghost" aria-label={t('复制')} title={t('复制')} onClick={() => void copy(`/start ${pairing.code}`)}>
										<Copy aria-hidden className="size-(--retainnote-icon-sm)" />
									</Button>
								</span>
							</span>
							<Hint text={t('10 分钟内有效；发了以后这里会显示已绑定')} />
						</div>
					) : (
						<SettingRow icon={Unlink} title={t('还没绑定你的 Telegram')}>
							<Button id="telegram-pair" type="button" size="xs" variant="outline" onClick={() => void telegramPairingCode().then(show, failed(t('没能生成绑定码')))}>
								{t('拿绑定码')}
							</Button>
						</SettingRow>
					))}
			</SettingsGroup>
			{set && (
				<div className="flex flex-wrap items-center gap-2">
					<Button id="telegram-test" type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => void sendTelegramTest().then((result) => say(testText(result), result !== 'sent'), failed(t('没能发出')))}>
						<Send aria-hidden className="size-(--retainnote-icon-sm)" />
						{t('发测试消息')}
					</Button>
				</div>
			)}
			<Fold id="telegram-manual" label={set ? t('换 token 或 API 地址') : t('填机器人的 token')}>
				{form}
			</Fold>
			<Status id="telegram-status" {...status} />
		</section>
	);
}
