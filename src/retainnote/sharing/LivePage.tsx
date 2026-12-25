import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { undo, redo } from '@codemirror/commands';
import {
	ArrowRight, Bold, BookOpen, Check, ChevronLeft, CloudOff, CodeXml, Copy, Heading2, History, Italic, Link2,
	List, ListChecks, MessageSquare, PencilLine, Redo2, Undo2, UsersRound, X,
} from 'lucide-react';
import { t } from '@blog/i18n/index.mjs';
import { format } from './editor';
import { Invites } from './Invites';
import { Discussion, type Draft } from './Discussion';
import { Activity, Avatar, Members } from './Members';
import { Reading } from './Reading';
import { SkeletonLines } from '../ui/SkeletonLines';
import { roles, writable } from './types';
import type { PageChannel } from './channel';
import './sharing.css';

const panels = { people: t('在线成员'), access: t('共享设置'), comments: t('讨论'), history: t('活动记录') };
type Panel = keyof typeof panels;

export function LivePage({ channel, exit }: { channel: PageChannel; exit?: () => void }) {
	const info = useSyncExternalStore(channel.subscribe, channel.state);
	const [compact, setCompact] = useState(Boolean(exit));
	const [panel, setPanel] = useState<Panel>();
	const [draft, setDraft] = useState<Draft>();
	const [read, setRead] = useState(false);
	const [copied, setCopied] = useState(false);
	const content = useRef<HTMLDivElement>(null);
	const rail = useRef<HTMLDivElement>(null);
	const view = channel.editor();
	const pending = info.links.filter(link => link.request).length;
	const [mentions, setMentions] = useState(0);
	const [notice, setNotice] = useState('');
	const owner = info.role === 'owner';
	const canEdit = writable(info.role);
	const toggle = (next: Panel) => setPanel(panel === next ? undefined : next);
	const follow = info.people.find(person => person.id === info.following);
	const status = !info.online ? (view ? t('离线 · 正在重连') : t('连接中…')) : info.dirty ? t('保存中…') : canEdit ? t('已保存') : roles[info.role];

	useEffect(() => {
		channel.connect();
		const guard = (e: BeforeUnloadEvent) => {
			if (channel.state().dirty) e.preventDefault();
		};
		window.addEventListener('beforeunload', guard);
		return () => {
			window.removeEventListener('beforeunload', guard);
			channel.close();
		};
	}, [channel]);

	useLayoutEffect(() => {
		if (!view || !content.current || compact) return;
		content.current.append(view.dom);
		view.requestMeasure();
	}, [view, compact, read]);

	useEffect(() => {
		if (!info.author) return;
		const key = 'rn-read-' + info.author;
		const last = Number(localStorage.getItem(key) || 0);
		const posts = info.threads.flatMap(thread => thread.posts).filter(post =>
			post.author !== info.author && post.at > last && post.text.includes('@' + info.name));
		if (panel === 'comments' && posts.length) localStorage.setItem(key, String(Math.max(...posts.map(post => post.at))));
		setMentions(panel === 'comments' ? 0 : posts.length);
	}, [panel, info.author, info.name, info.threads]);

	function compose(suggest = false) {
		const range = channel.selection();
		if (suggest && !range) {
			setNotice(t('先在正文中选中要修改的文字'));
			return;
		}
		setNotice('');
		setDraft({ range, suggest });
		setPanel('comments');
		rail.current?.scrollTo(0, 0);
	}

	function focus() {
		setRead(false);
		if (matchMedia('(max-width: 760px)').matches) setPanel(undefined);
	}
	const close = exit && <button aria-label={t('关闭共享窗口')} title={t('关闭共享窗口')} onClick={exit}><X /></button>;
	const warning = (notice || info.error) && <div role="alert" className="rn-error rn-line rn-split">
		{info.error || notice}<button aria-label={t('关闭提示')} onClick={() => { setNotice(''); channel.patch({ error: '' }); }}><X /></button>
	</div>;

	if (info.ended) return <div className="rn-live rn-center">
		<div className="rn-card">
			<div className="rn-line rn-split"><h2>{t('已离开协作')}</h2>{close}</div>
			<p role="alert">{info.error}</p>
			{info.dirty && <><textarea aria-label={t('未同步草稿')} rows={8} readOnly value={view?.state.doc.toString()} onFocus={e => e.target.select()} />
				<button className="rn-fill" onClick={async () => {
					try { await navigator.clipboard.writeText(view!.state.doc.toString()); setCopied(true); }
					catch { setNotice(t('请选中上方草稿，手动复制')); }
				}}><Copy />{copied ? t('已复制') : t('复制未同步草稿')}</button>{notice}</>}
			{!exit && <button onClick={() => location.reload()}>{t('重新进入')}</button>}
		</div>
	</div>;

	if (compact || !view) return <div className="rn-live rn-center">
		<div className="rn-card">
			<div className="rn-line rn-split" aria-live="polite"><h2>{view ? t('共享「{title}」', { title: info.title }) : status}</h2>{close}</div>
			{!view && !info.error && <SkeletonLines />}
			{warning}
			{view && <>
				<Invites channel={channel} info={info} />
				<button className="rn-enter" onClick={() => setCompact(false)}>
					<UsersRound />{t('进入协作编辑')}<span className="rn-grow" />{t('{count} 人在线', { count: info.people.length })}<ArrowRight />
				</button>
			</>}
			{!info.online && <button onClick={() => channel.connect()}>{t('立即重连')}</button>}
		</div>
	</div>;

	return <div className="rn-live rn-work">
		<header className="rn-line">
			{exit && <button aria-label={t('返回分享设置')} onClick={() => setCompact(true)}><ChevronLeft /></button>}
			<strong className="rn-grow rn-title">{info.title}</strong>
			<span className="rn-line rn-status" role="status">{info.online ? !info.dirty && <Check /> : <CloudOff />}{status}</span>
			<button aria-label={t('在线成员')} title={t('在线成员')} aria-pressed={panel === 'people'} onClick={() => toggle('people')}>
				{info.people.slice(0, 3).map(person => <Avatar key={person.id} member={person} />)}{info.people.length > 3 && '+' + (info.people.length - 3)}
			</button>
			<button title={t('讨论')} aria-label={t('讨论')} aria-pressed={panel === 'comments'} onClick={() => toggle('comments')}>
				<MessageSquare />{mentions > 0 ? <b className="rn-badge">{mentions}</b> : info.threads.filter(thread => !thread.resolved).length || ''}
			</button>
			<button title={t('活动记录')} aria-label={t('活动记录')} aria-pressed={panel === 'history'} onClick={() => toggle('history')}><History /></button>
			{owner && <button className="rn-fill" aria-label={t('共享设置')} onClick={() => toggle('access')}><UsersRound /><span className="rn-wide">{t('共享')}</span>{pending || ''}</button>}
			{close}
		</header>
		{warning}
		{follow && <div className="rn-line rn-notice">{t('正在跟随 {name}', { name: follow.name })}<button onClick={() => channel.follow()}>{t('停止跟随')}</button></div>}
		{!info.online && <div className="rn-line rn-notice">{t('重新连接前，请勿关闭此页。未同步的文字仅保留在当前窗口。')}<button onClick={() => channel.connect()}>{t('立即重连')}</button></div>}
		<div className="rn-main">
			<main>
				{info.preview ? <div className="rn-line rn-toolbar">
					<strong>{t('版本预览')}</strong><div className="rn-grow" />
					<button onClick={() => channel.patch({ preview: undefined })}>{t('返回当前版本')}</button>
					<button className="rn-fill" disabled={!info.online || info.dirty} onClick={() => {
						if (confirm(t('用此版本替换当前正文？所有在线成员会同时看到变更。'))) channel.command('restore', {
							id: info.preview!.id, version: info.preview!.version,
						}, () => channel.patch({ preview: undefined }));
					}}>{t('恢复此版本')}</button>
				</div> : <div className="rn-line rn-toolbar">
					<button onClick={() => setRead(!read)} aria-pressed={read}>{read ? <CodeXml /> : <BookOpen />}{read ? t('正文') : t('阅读')}</button>
					{!read && canEdit && <>
						<i />
						{([
							[t('撤销'), Undo2, () => undo(view)], [t('重做'), Redo2, () => redo(view)],
							[t('标题'), Heading2, () => format(view, '## ')], [t('粗体'), Bold, () => format(view, '**', '**')],
							[t('斜体'), Italic, () => format(view, '*', '*')], [t('列表'), List, () => format(view, '- ')],
							[t('待办'), ListChecks, () => format(view, '- [ ] ')], [t('链接'), Link2, () => format(view, '[', '](https://)')],
						] as const).map(([label, Icon, action]) => <button key={label} aria-label={label} title={label} onMouseDown={e => e.preventDefault()} onClick={action}><Icon /></button>)}
					</>}
					{!read && info.role !== 'view' && <>
						<i />
						<button disabled={info.dirty || !info.online} onMouseDown={e => e.preventDefault()} onClick={() => compose()}><MessageSquare />{t('评论')}</button>
						<button disabled={info.dirty || !info.online} onMouseDown={e => e.preventDefault()} onClick={() => compose(true)}><PencilLine />{t('建议')}</button>
					</>}
				</div>}
				<div className="rn-paper">
					<h1>{info.title}</h1>
					{(read || info.preview) && <Reading source={info.preview?.body ?? view.state.doc.toString()} />}
					<div hidden={read || !!info.preview} ref={content} className="rn-source" onClick={event => {
						const id = (event.target as HTMLElement).closest<HTMLElement>('[data-thread]')?.dataset.thread;
						if (id) {
							setPanel('comments');
							requestAnimationFrame(() => document.getElementById('thread-' + id)?.scrollIntoView({ block: 'nearest' }));
						}
					}} />
				</div>
			</main>
			{panel && <aside>
				<div className="rn-line rn-split"><strong>{panels[panel]}</strong><button aria-label={t('关闭侧栏')} onClick={() => setPanel(undefined)}><X /></button></div>
				<div className="rn-rail" key={panel} ref={rail}>
					{panel === 'access' && owner && <Invites channel={channel} info={info} />}
					{panel === 'people' && <Members channel={channel} info={info} focus={focus} />}
					{panel === 'history' && <Activity channel={channel} info={info} />}
					{panel === 'comments' && <Discussion channel={channel} info={info} draft={draft} setDraft={setDraft} locate={thread => {
						channel.patch({ preview: undefined });
						focus();
						requestAnimationFrame(() => channel.jump(thread.range!, true));
					}} />}
				</div>
			</aside>}
		</div>
	</div>;
}
