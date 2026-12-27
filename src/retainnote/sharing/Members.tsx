import { useState } from 'react';
import { Check, Crosshair, History, PencilLine } from '@blog/icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { color, roles, type Connection, type Member } from './types';
import { AccessRequest } from './Invites';
import type { PageChannel } from './channel';

type Props = { channel: PageChannel; info: Connection };
export function Avatar({ member }: { member: Member }) {
	const ink = color(member.id);
	return <span className="rn-avatar" title={member.name + ' · ' + roles[member.role]} style={{ color: ink, background: `color-mix(in srgb, ${ink} 12%, transparent)` }}>
		{Array.from(member.name)[0]}
	</span>;
}
export function Members({ channel, info, focus }: Props & { focus: () => void }) {
	const [name, setName] = useState(info.name);
	const [requested, setRequested] = useState(false);
	return <>
		{info.role === 'owner' && info.links.map(link => <AccessRequest channel={channel} link={link} key={link.id} />)}
		{info.people.map(person => <div className="rn-line rn-member" key={person.id}>
			<Avatar member={person} />
			<strong className="rn-grow">{person.name}{person.id === info.id && t('（我）')}</strong>
			<small>{roles[person.role]}</small>
			{person.id !== info.id && <button aria-label={t('跟随 {name}', { name: person.name })} title={t('跟随光标')} aria-pressed={info.following === person.id}
				onClick={() => { channel.follow(info.following === person.id ? undefined : person.id); focus(); }}><Crosshair /></button>}
		</div>)}
		<form onSubmit={e => { e.preventDefault(); channel.command('rename', { name }); }}>
			<label>{t('我的显示名称')}<input maxLength={32} value={name} onChange={e => setName(e.target.value)} /></label>
			<button disabled={!name.trim() || name === info.name}><Check />{t('保存名称')}</button>
		</form>
		{(info.role === 'view' || info.role === 'comment') && <button className="rn-fill" disabled={requested} onClick={() => channel.command('request', {}, () => setRequested(true))}>
			<PencilLine />{requested ? t('申请已发送') : t('申请编辑权限')}
		</button>}
		<small>{t('显示名称由成员自行填写，身份请通过其他渠道确认。')}</small>
	</>;
}

export function Activity({ channel, info }: Props) {
	const [versions, setVersions] = useState(false);
	return <>
		{info.role === 'owner' && <div className="rn-line">
			<button aria-pressed={!versions} onClick={() => setVersions(false)}>{t('活动')}</button>
			<button aria-pressed={versions} onClick={() => setVersions(true)}><History />{t('历史版本')}</button>
		</div>}
		{versions ? <>
			<small>{t('选中一个版本查看修改前的正文。恢复前会保留当前版本。')}</small>
			{info.snapshots.map(item => <button className="rn-record" key={item.id} aria-pressed={info.preview?.id === item.id}
				onClick={() => channel.command('preview', { id: item.id })}>
				{item.name}<time>{new Date(item.at).toLocaleString()}</time>
			</button>)}
		</> : info.log.map((entry, index) => <div className="rn-record" key={index}>
			<span><strong>{entry.name}</strong> {entry.action} {entry.detail}</span>
			<time>{new Date(entry.at).toLocaleString()}</time>
		</div>)}
		{!(versions ? info.snapshots : info.log).length && <p className="rn-empty">{t('暂无记录')}</p>}
	</>;
}
