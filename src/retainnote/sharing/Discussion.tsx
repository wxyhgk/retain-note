import { useState, type ReactNode } from 'react';
import { AtSign, Check, CornerDownLeft, MessageSquare, RotateCcw, ThumbsUp, Trash2, X } from '@blog/icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import type { PageChannel } from './channel';
import { Select } from './Invites';
import { writable, type Connection, type Thread } from './types';

type Props = { channel: PageChannel; info: Connection };
export type Draft = { range?: ReturnType<PageChannel['selection']>; suggest?: boolean };
function Message({ channel, info, thread, draft, done, children }: Props & {
	thread?: Thread; draft?: Draft; done: () => void; children?: ReactNode;
}) {
	const [text, setText] = useState('');
	const [suggestion, setSuggestion] = useState(draft?.range?.quote || '');
	const [mention, setMention] = useState(false);
	const peers = info.people.filter(person => person.id !== info.id);
	const label = thread ? t('回复') : t('发表评论');
	return <form className="rn-message" onSubmit={event => {
		event.preventDefault();
		if (!text.trim()) return;
		const success = () => { setText(''); done(); };
		if (thread) channel.command('reply', { id: thread.id, text }, success);
		else channel.command('comment', { ...draft?.range, text, suggestion: draft?.suggest ? suggestion : undefined }, success);
	}}>
		{children}
		{draft?.range && <blockquote>{draft.range.quote}</blockquote>}
		{draft?.suggest && <label>{t('建议改为')}<textarea aria-label={t('建议改为')} value={suggestion} onChange={e => setSuggestion(e.target.value)} maxLength={4000} /></label>}
		<textarea autoFocus={!!draft} placeholder={thread ? t('回复…') : t('写下你的想法，@ 提及协作者')} maxLength={2000}
			aria-label={label} rows={thread ? 1 : 3} value={text} onChange={e => {
				setText(e.target.value);
				setMention(e.target.value.endsWith('@'));
			}} onKeyDown={e => {
				if (!e.nativeEvent.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit();
			}} />
		{mention && <div className="rn-line rn-wrap">
			{peers.length ? peers.map(member => <button key={member.id} type="button" onClick={() => {
				setText(text.replace(/@$/u, '') + '@' + member.name + ' ');
				setMention(false);
			}}>{member.name}</button>) : <small>{t('暂无其他在线成员')}</small>}
		</div>}
		<div className="rn-line">
			<button type="button" title={t('提及成员')} aria-label={t('提及成员')} onClick={() => setMention(!mention)}><AtSign /></button>
			<span className="rn-grow" />
			<button className="rn-fill" disabled={!text.trim() || !info.online}>{label}<CornerDownLeft /></button>
		</div>
	</form>;
}

function Topic({ channel, info, thread, locate }: Props & { thread: Thread; locate: () => void }) {
	const { range, posts, resolved, suggestion, id } = thread;
	const mine = posts[0]?.author === info.author;
	const canComment = info.role !== 'view';
	return <section className="rn-topic" id={'thread-' + id}>
		{range && <button className="rn-quote" disabled={range.detached} onClick={locate}>
			{range.detached && !thread.accepted && t('原文已移除 · ')}{range.quote}
		</button>}
		{suggestion !== undefined && <div className="rn-proposal">
			<strong>{thread.accepted ? t('已采纳') : t('修改建议')}</strong>
			<p>{suggestion || t('删除选中文本')}</p>
			{writable(info.role) && !resolved && !thread.accepted && <button className="rn-fill" disabled={range?.detached || info.dirty || !info.online} onClick={() => channel.command('accept', { id })}>{t('采纳建议')}</button>}
		</div>}
		{posts.map(post => <div key={post.id} className="rn-post">
			<div className="rn-line">
				<strong className="rn-grow">{post.name}</strong>
				<time title={new Date(post.at).toLocaleString()}>{new Date(post.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
				<button title={post.reactions.map(r => r.name).join('、') || t('点赞')} aria-label={t('点赞')} disabled={!canComment || !info.online}
					aria-pressed={post.reactions.some(r => r.author === info.author)} onClick={() => channel.command('react', { id, post: post.id })}>
					<ThumbsUp />{post.reactions.length || ''}
				</button>
			</div>
			<p>{post.text}</p>
		</div>)}
		<div className="rn-line">
			{(writable(info.role) || (mine && canComment)) && <button disabled={!info.online} onClick={() => channel.command('resolve', { id, resolved: !resolved })}>
				{resolved ? <RotateCcw /> : <Check />}{resolved ? t('重新打开') : t('解决讨论')}
			</button>}
			{(info.role === 'owner' || (canComment && mine && posts.length === 1)) && <button className="rn-danger" disabled={!info.online} aria-label={t('删除讨论')} title={t('删除讨论')} onClick={() => {
				if (confirm(t('确定删除这条讨论及回复？'))) channel.command('remove', { id });
			}}><Trash2 /></button>}
		</div>
		{!resolved && canComment && <Message channel={channel} info={info} thread={thread} done={() => {}} />}
	</section>;
}

export function Discussion({ channel, info, draft, setDraft, locate }: Props & {
	draft?: Draft; setDraft: (draft?: Draft) => void; locate: (thread: Thread) => void;
}) {
	const [filter, setFilter] = useState('active');
	const visible = info.threads.filter(thread => filter === 'mine' ? thread.posts.some(post => post.text.includes('@' + info.name)) : thread.resolved === (filter === 'resolved'));
	return <>
		<div className="rn-line rn-split">
			<Select><select aria-label={t('筛选讨论')} value={filter} onChange={e => setFilter(e.target.value)}>
				<option value="active">{t('未解决')}</option><option value="resolved">{t('已解决')}</option><option value="mine">{t('提到我')}</option>
			</select></Select>
			{!draft && info.role !== 'view' && <button onClick={() => { setFilter('active'); setDraft({}); }}><MessageSquare />{t('整页评论')}</button>}
		</div>
		{draft && info.role !== 'view' && <Message key={JSON.stringify(draft)} channel={channel} info={info} draft={draft} done={() => { setDraft(); setFilter('active'); }}>
			<div className="rn-line rn-split"><strong>{draft.suggest ? t('修改建议') : draft.range ? t('选区评论') : t('整页评论')}</strong>
				<button type="button" aria-label={t('取消评论')} onClick={() => setDraft()}><X /></button></div>
		</Message>}
		{!visible.length && !draft && <div className="rn-empty"><MessageSquare /><p>{t('这里还没有讨论')}</p>
			{info.role !== 'view' && <small>{t('在正文中选择文字，添加评论或提出修改建议。')}</small>}</div>}
		{visible.map(thread => <Topic key={thread.id} channel={channel} info={info} thread={thread} locate={() => locate(thread)} />)}
	</>;
}
