import { useState, type ReactNode } from 'react';
import { Check, ChevronDown, Copy, Globe, Link2, LockKeyhole, Network, QrCode, ShieldCheck, Trash2 } from '@blog/icons/index.ts';
import { renderSVG } from 'uqr';
import { t } from '@blog/i18n/index.mjs';
import { roles, type Connection, type Invitation } from './types';
import type { PageChannel } from './channel';

/** A choice in the browser's own list, with the app's arrow in place of the system's. */
export function Select({ grow, children }: { grow?: boolean; children: ReactNode }) {
	return <span className={grow ? 'rn-select rn-grow' : 'rn-select'}>{children}<ChevronDown aria-hidden /></span>;
}

function Level({ value, change, name }: { value: string; change: (role: string) => void; name: string }) {
	return <Select><select value={value} aria-label={name} onChange={e => change(e.target.value)}>
		{(['view', 'comment', 'edit'] as const).map(role => <option key={role} value={role}>{roles[role]}</option>)}
	</select></Select>;
}

export function AccessRequest({ channel, link }: { channel: PageChannel; link: Invitation }) {
	if (!link.request) return null;
	const answer = (approve: boolean) => channel.command('access', {
		id: link.id, action: approve ? 'role' : 'decline', role: approve ? 'edit' : undefined,
	});
	return <div className="rn-request">
		{t('{name} 申请编辑权限，允许后此链接的所有访客均可编辑', { name: link.request.name })}
		<div className="rn-line">
			<button onClick={() => answer(false)}>{t('拒绝')}</button>
			<button className="rn-fill" onClick={() => answer(true)}>{t('允许编辑')}</button>
		</div>
	</div>;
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
			<div className="rn-grow">
				<strong>{link.label}</strong>
				<small>{link.publicUrl ? t('公网') : t('局域网')} · {t('{time} 到期', { time: new Date(link.expires).toLocaleString() })}</small>
			</div>
			<Level name={t('更改链接权限')} value={link.role} change={role => change('role', role)} />
			<button type="button" title={t('复制链接')} aria-label={t('复制链接')} disabled={!url} onClick={copy}>{copied ? <Check /> : <Copy />}</button>
			<button type="button" title={t('二维码')} aria-label={t('二维码')} disabled={!url} aria-pressed={show} onClick={() => setShow(!show)}><QrCode /></button>
			<button type="button" className="rn-danger" title={t('撤销链接')} aria-label={t('撤销链接')} onClick={() => {
				if (confirm(t('撤销「{label}」并断开使用它的所有访客？', { label: link.label }))) change('revoke');
			}}><Trash2 /></button>
		</div>
		{link.publicUrl && <small className="rn-public-url"><Globe /> {link.publicUrl}</small>}
		{!url && <small className="rn-danger">{t('入口未启动或配置已更改，请检查服务配置或重新创建链接。')}</small>}
		{url && copied && <small role="status">{t('链接已复制')}</small>}
		{url && fallback && <input aria-label={t('邀请链接')} value={address} readOnly onFocus={e => e.target.select()} />}
		{url && show && <img className="rn-qr" alt={t('邀请二维码')} src={'data:image/svg+xml,' + encodeURIComponent(renderSVG(address))} />}
		<AccessRequest channel={channel} link={link} />
	</div>;
}

export function Invites({ channel, info }: { channel: PageChannel; info: Connection }) {
	const [label, setLabel] = useState('');
	const [role, setRole] = useState('view');
	const [hours, setHours] = useState(24);
	const [host, setHost] = useState('');
	const [internet, setInternet] = useState(false);
	const [address, setAddress] = useState('');
	const endpoint = info.publicShare;
	const external = endpoint?.url || address;
	const lan = info.links.some(link => !link.publicUrl);
	const online = (link: Invitation) => link.publicUrl && link.publicUrl === endpoint?.activeUrl &&
		link.publicMode === endpoint.mode && link.managed === endpoint.managed;
	const url = info.urls.includes(host) ? host : info.urls[0] || '';
	return <div className="rn-invites">
		<div className="rn-line rn-dim"><LockKeyhole />{t('仅共享当前页的标题、正文与协作记录')}</div>
		<form onSubmit={event => {
			event.preventDefault();
			channel.patch({ error: '' });
			channel.command('access', {
				action: 'create', label: label.trim() || t('邀请 {n}', { n: info.links.length + 1 }), role, duration: hours,
				scope: internet ? 'public' : 'lan', publicUrl: internet ? external.trim() : undefined,
			}, () => setLabel(''));
		}}>
			{endpoint && endpoint.mode !== 'off' && <div className="rn-network" role="group" aria-label={t('访问范围')}>
				<button type="button" aria-pressed={!internet} onClick={() => setInternet(false)}><Network />{t('局域网')}</button>
				<button type="button" aria-pressed={internet} onClick={() => setInternet(true)}><Globe />{t('公网')}</button>
			</div>}
			{endpoint?.error && <small role="alert">{endpoint.error}</small>}
			{internet && endpoint && <div className="rn-public">
				<label>{t('公网访问地址')}
					<input required readOnly={!!endpoint.url} value={external} autoCapitalize="none" spellCheck={false}
						placeholder={t('公网 IP 或 https://share.example.com')} maxLength={300} onChange={e => setAddress(e.target.value)} />
				</label>
				<small>{endpoint.mode === 'proxy' ?
					t('由反向代理提供 HTTPS，转发到本机端口 {port}。', { port: endpoint.port }) :
					t('访客服务监听 TCP {port}。端口映射时请填写外网 IP 和外部端口。', { port: endpoint.port })}</small>
				<small>{t('只填写自己控制的地址。持有此链接的人可从互联网访问本页。')}</small>
			</div>}
			<input aria-label={t('链接备注')} maxLength={32} placeholder={t('链接备注，如「设计小组」')} value={label} onChange={e => setLabel(e.target.value)} />
			<div className="rn-line">
				<Level name={t('邀请权限')} value={role} change={setRole} />
				<Select><select value={hours} aria-label={t('有效期')} onChange={e => setHours(Number(e.target.value))}>
					<option value="1">{t('1 小时')}</option><option value="24">{t('1 天')}</option>
					<option value="168">{t('7 天')}</option><option value="720">{t('30 天')}</option>
				</select></Select>
				<span className="rn-grow" />
				<button className="rn-fill" disabled={!info.online || (internet && !external.trim())}><Link2 />{internet ? t('创建公网链接') : t('创建链接')}</button>
			</div>
			<small>{t('新链接可查看本页引用的图片，已有链接权限不变。')}</small>
			{role === 'edit' && <small>{t('编辑会直接写入本机笔记，请只发给信任的人。')}</small>}
		</form>
		{info.links.length > 0 && <>
			<div className="rn-line rn-split">
				<strong>{t('有效链接')}</strong>
				<button className="rn-danger" onClick={() => {
					if (confirm(t('停止共享此页并断开所有访客？'))) channel.command('access', { action: 'stop' });
				}}>{t('全部撤销')}</button>
			</div>
			{info.links.slice().reverse().map(link => <LinkRow key={link.id} channel={channel}
				url={link.publicUrl ? (online(link) ? link.publicUrl : '') : url} link={link} />)}
			<small>{t('持有链接即可加入。更改权限会影响使用该链接的所有人。')}</small>
			{lan && <label className="rn-line">{t('局域网访问地址')}<Select grow><select className="rn-grow" value={url} onChange={e => setHost(e.target.value)}>
				{info.urls.map(address => <option key={address}>{address}</option>)}
			</select></Select></label>}
			{lan && url.includes('127.0.0.1') && <small>{t('此地址仅本机可用，请连接局域网后选择网络地址。')}</small>}
			{lan && info.fingerprint && <details><summary><ShieldCheck />{t('核对局域网 HTTPS 证书')}</summary>
				<small>{t('首次访问使用自签名证书。请通过可信渠道与访客核对 SHA-256 指纹，指纹不符请勿继续。')}</small>
				<code>{info.fingerprint}</code>
			</details>}
			{info.links.some(online) && endpoint?.fingerprint && <details>
				<summary><ShieldCheck />{t('核对公网 HTTPS 证书')}</summary>
				<small>{endpoint.customCert ? t('此地址使用服务器提供的证书。') :
					t('首次访问使用自签名证书。请通过可信渠道与访客核对 SHA-256 指纹，指纹不符请勿继续。')}</small>
				<code>{endpoint.fingerprint}</code>
			</details>}
		</>}
		<small>{internet ? t('请保持服务运行。最后一条公网链接失效后，公网入口自动关闭。') :
			t('访客需能通过局域网或专用网络访问此设备。请保持 RetainNote 运行。')}</small>
	</div>;
}
