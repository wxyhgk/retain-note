import { useState } from 'react';
import { Check, Copy, Link2, LockKeyhole, QrCode, ShieldCheck, Trash2 } from 'lucide-react';
import { renderSVG } from 'uqr';
import { t } from '@blog/i18n/index.mjs';
import { roles, type Connection, type Invitation } from './types';
import type { PageChannel } from './channel';

function Level({ value, change, name }: { value: string; change: (role: string) => void; name: string }) {
	return <select value={value} aria-label={name} onChange={e => change(e.target.value)}>
		{(['view', 'comment', 'edit'] as const).map(role => <option key={role} value={role}>{roles[role]}</option>)}
	</select>;
}

function LinkRow({ channel, link, url }: { channel: PageChannel; link: Invitation; url: string }) {
	const [show, setShow] = useState(false);
	const [copied, setCopied] = useState(false);
	const [fallback, setFallback] = useState(false);
	const address = url + '#' + link.token;
	const change = (action: string, role?: string) => channel.command('access', { action, role, id: link.id });
	async function copy() {
		try {
			await navigator.clipboard.writeText(address);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 2000);
		} catch { setFallback(true); }
	}
	return <div className="rn-link">
		<div className="rn-line">
			<div className="rn-grow"><strong>{link.label}</strong><small>{t('{time} 到期', { time: new Date(link.expires).toLocaleString() })}</small></div>
			<Level name={t('更改链接权限')} value={link.role} change={role => change('role', role)} />
			<button type="button" title={t('复制链接')} aria-label={t('复制链接')} onClick={copy}>{copied ? <Check /> : <Copy />}</button>
			<button type="button" title={t('二维码')} aria-label={t('二维码')} aria-pressed={show} onClick={() => setShow(!show)}><QrCode /></button>
			<button type="button" className="rn-danger" title={t('撤销链接')} aria-label={t('撤销链接')} onClick={() => {
				if (confirm(t('撤销「{label}」并断开使用它的所有访客？', { label: link.label }))) change('revoke');
			}}><Trash2 /></button>
		</div>
		{copied && <small role="status">{t('链接已复制')}</small>}
		{fallback && <input aria-label={t('邀请链接')} value={address} readOnly onFocus={e => e.target.select()} />}
		{show && <img className="rn-qr" alt={t('邀请二维码')} src={'data:image/svg+xml,' + encodeURIComponent(renderSVG(address))} />}
		{link.request && <div className="rn-request">
			{t('{name} 申请编辑权限，允许后此链接的所有访客均可编辑', { name: link.request.name })}
			<div className="rn-line"><button onClick={() => change('decline')}>{t('拒绝')}</button><button className="rn-fill" onClick={() => change('role', 'edit')}>{t('允许编辑')}</button></div>
		</div>}
	</div>;
}

export function Invites({ channel, info }: { channel: PageChannel; info: Connection }) {
	const [label, setLabel] = useState('');
	const [role, setRole] = useState('view');
	const [hours, setHours] = useState(24);
	const [host, setHost] = useState('');
	const url = info.urls.includes(host) ? host : info.urls[0] || '';
	return <div className="rn-invites">
		<div className="rn-line rn-dim"><LockKeyhole />{t('仅共享当前页的标题、正文与协作记录')}</div>
		<form onSubmit={event => {
			event.preventDefault();
			channel.command('access', { action: 'create', label: label.trim() || t('邀请 {n}', { n: info.links.length + 1 }), role, duration: hours }, () => setLabel(''));
		}}>
			<input aria-label={t('链接备注')} maxLength={32} placeholder={t('链接备注，如「设计小组」')} value={label} onChange={e => setLabel(e.target.value)} />
			<div className="rn-line">
				<Level name={t('邀请权限')} value={role} change={setRole} />
				<select value={hours} aria-label={t('有效期')} onChange={e => setHours(Number(e.target.value))}>
					<option value="1">{t('1 小时')}</option><option value="24">{t('1 天')}</option>
					<option value="168">{t('7 天')}</option><option value="720">{t('30 天')}</option>
				</select>
				<span className="rn-grow" />
				<button className="rn-fill" disabled={!info.online}><Link2 />{t('创建链接')}</button>
			</div>
			{role === 'edit' && <small>{t('编辑会直接写入本机笔记，请只发给信任的人。')}</small>}
		</form>
		{info.links.length > 0 && <>
			<div className="rn-line rn-split">
				<strong>{t('有效链接')}</strong>
				<button className="rn-danger" onClick={() => {
					if (confirm(t('停止共享此页并断开所有访客？'))) channel.command('access', { action: 'stop' });
				}}>{t('全部撤销')}</button>
			</div>
			{info.links.slice().reverse().map(link => <LinkRow key={link.id} channel={channel} url={url} link={link} />)}
			<small>{t('持有链接即可加入。更改权限会影响使用该链接的所有人。')}</small>
			<label className="rn-line">{t('访问地址')}<select className="rn-grow" value={url} onChange={e => setHost(e.target.value)}>
				{info.urls.map(address => <option key={address}>{address}</option>)}
			</select></label>
			{url.includes('127.0.0.1') && <small>{t('此地址仅本机可用，请连接局域网后选择网络地址。')}</small>}
			<details><summary><ShieldCheck />{t('核对 HTTPS 证书')}</summary>
				<small>{t('首次访问使用自签名证书。请通过可信渠道与访客核对 SHA-256 指纹，指纹不符请勿继续。')}</small>
				<code>{info.fingerprint}</code>
			</details>
		</>}
		<small>{t('访客需能通过局域网或专用网络访问此设备。请保持 RetainNote 运行。')}</small>
	</div>;
}
