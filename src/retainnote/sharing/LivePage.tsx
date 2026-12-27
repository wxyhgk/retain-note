import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CloudOff, Copy, History, MessageSquare, PencilLine, UsersRound, X } from '@blog/icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { Invites } from './Invites';
import { Discussion, type Draft } from './Discussion';
import { Activity, Avatar, Members } from './Members';
import { Reading } from './Reading';
import { PageTitle } from '../pages/header/PageTitle';
import { CurrentPage } from '../shell/CurrentPage';
import { SkeletonLines } from '../ui/SkeletonLines';
import { roles, writable } from './types';
import type { PageChannel } from './channel';
import './sharing.css';

const panels = { people: t('在线成员'), comments: t('讨论'), history: t('活动记录') };
type Panel = keyof typeof panels;
type Props = {
	channel: PageChannel;
	owner?: { columns: HTMLElement; requests: number; close(): Promise<boolean>; flush(): Promise<boolean> };
	mountGuest?: (element: HTMLElement, channel: PageChannel) => () => void;
};

function Modal({ label, close, children }: { label: string; close: () => void; children: ReactNode }) {
	const ref = useRef<HTMLDialogElement>(null);
	useLayoutEffect(() => {
		const element = ref.current!;
		element.showModal();
		return () => element.close();
	}, []);
	return createPortal(<dialog ref={ref} className="rn-dialog" aria-label={label}
		onCancel={event => { event.preventDefault(); close(); }} onKeyDown={event => event.stopPropagation()}>
		<div className="rn-live rn-center" onClick={event => { if (event.target === event.currentTarget) close(); }}>
			{children}
		</div>
	</dialog>, document.body);
}

export function LivePage({ channel, owner, mountGuest }: Props) {
	const info = useSyncExternalStore(channel.subscribe, channel.state);
	const [dismissed, dismiss] = useState(0);
	const inviting = owner && owner.requests > dismissed;
	const [panel, setPanel] = useState<Panel>();
	const [draft, setDraft] = useState<Draft>();
	const [retrying, setRetrying] = useState(false);
	const [copied, setCopied] = useState(false);
	const content = useRef<HTMLDivElement>(null);
	const rail = useRef<HTMLDivElement>(null);
	const view = channel.editor();
	const pending = info.links.filter(link => link.request).length;
	const [mentions, setMentions] = useState(0);
	const [notice, setNotice] = useState('');
	const canEdit = writable(info.role);
	const toggle = (next: Panel) => setPanel(panel === next ? undefined : next);
	const follow = info.people.find(person => person.id === info.following);
	const blocked = info.writeback === 'failed' || info.writeback === 'conflict';
	const status = !info.online ? (view ? t('离线 · 正在重连') : t('连接中…')) : info.dirty ? t('同步中…') : blocked ? t('写回异常') : info.writeback === 'pending' ? t('已同步 · 写回中') : canEdit ? t('已保存') : roles[info.role];

	useEffect(() => {
		channel.connect();
		const guard = (e: BeforeUnloadEvent) => {
			if (channel.state().dirty || channel.state().writeback === 'failed') e.preventDefault();
		};
		window.addEventListener('beforeunload', guard);
		return () => {
			window.removeEventListener('beforeunload', guard);
			channel.close();
		};
	}, [channel]);

	useLayoutEffect(() => {
		if (owner || !view || info.ended || document.body.classList.contains('retainnote-body')) return;
		document.body.classList.add('retainnote-body');
		return () => document.body.classList.remove('retainnote-body');
	}, [owner, view, info.ended]);

	useLayoutEffect(() => {
		if (!view || !content.current || !mountGuest || info.ended) return;
		return mountGuest(content.current, channel);
	}, [channel, view, mountGuest, info.ended]);

	useEffect(() => {
		const host = owner ? document.getElementById('crepe-editor') : content.current;
		if (!host || !view) return;
		const select = (event: MouseEvent) => {
			const id = (event.target as HTMLElement).closest<HTMLElement>('[data-thread]')?.dataset.thread;
			if (!id) return;
			setPanel('comments');
			requestAnimationFrame(() => document.getElementById('thread-' + id)?.scrollIntoView({ block: 'nearest' }));
		};
		host.addEventListener('click', select);
		return () => host.removeEventListener('click', select);
	}, [owner, view]);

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
		const width = owner?.columns.clientWidth ?? window.innerWidth;
		if (width <= 760) setPanel(undefined);
	}
	async function retry() {
		setRetrying(true);
		try { if (await (owner?.flush() ?? channel.flush())) channel.patch({ error: '' }); }
		finally { setRetrying(false); }
	}
	function dismissInvite() {
		if (!owner) return;
		dismiss(owner.requests);
		if (!info.links.length && info.people.length <= 1) void owner.close();
	}
	const writing = blocked && <div className="rn-error rn-line rn-split" role="alert">
		<span>{info.writebackError || (info.writeback === 'conflict' ? t('磁盘内容已更改，请检查历史版本。') : t('写回文件失败，修改仍保存在协作记录中。'))}</span>
		{canEdit && info.writeback === 'failed' && <button onClick={retry} disabled={!info.online || retrying}>{retrying ? t('重试中…') : t('重试写回')}</button>}
	</div>;
	const warning = (notice || info.error) && <div role="alert" className="rn-error rn-line rn-split">
		{info.error || notice}<button aria-label={t('关闭提示')} onClick={() => { setNotice(''); channel.patch({ error: '' }); }}><X /></button>
	</div>;

	if (info.ended) {
		const ended = <div className="rn-card">
			<h2>{t('已离开协作')}</h2>
			<p role="alert">{info.error}</p>
			{info.dirty && <><textarea aria-label={t('未同步草稿')} rows={8} readOnly value={view?.state.doc.toString()} onFocus={e => e.target.select()} />
				<button className="rn-fill" onClick={async () => {
					try { await navigator.clipboard.writeText(view!.state.doc.toString()); setCopied(true); }
					catch { setNotice(t('请选中上方草稿，手动复制')); }
				}}><Copy />{copied ? t('已复制') : t('复制未同步草稿')}</button>{notice}</>}
			{owner ? <button onClick={() => void owner.close()}>{t('返回笔记')}</button> : <button onClick={() => location.reload()}>{t('重新进入')}</button>}
		</div>;
		return owner ? <Modal label={t('已离开协作')} close={() => void owner.close()}>{ended}</Modal> : <div className="rn-live rn-center">{ended}</div>;
	}

	const invite = (inviting || (!view && !owner)) && <div className="rn-card">
		<div className="rn-line rn-split" aria-live="polite">
			<h2>{view ? t('共享「{title}」', { title: info.title }) : status}</h2>
			{owner && <button aria-label={t('关闭共享窗口')} title={t('关闭共享窗口')} onClick={dismissInvite}><X /></button>}
		</div>
		{!view && !info.error && <SkeletonLines />}
		{writing}
		{warning}
		{view && info.role === 'owner' && <Invites channel={channel} info={info} />}
		{!info.online && <button onClick={() => channel.connect()}>{t('立即重连')}</button>}
	</div>;
	if (!owner && !view) return <div className="rn-live rn-center">{invite}</div>;

	const controls = <>
		<button aria-label={t('在线成员')} title={t('在线成员') + ' · ' + status} aria-pressed={panel === 'people'} onClick={() => toggle('people')}>
			{!info.online ? <CloudOff /> : !info.people.length ? <UsersRound /> : info.people.slice(0, 3).map(person => <Avatar key={person.id} member={person} />)}
			{info.people.length > 3 && '+' + (info.people.length - 3)}
			{pending > 0 && <b className="rn-badge">{pending}</b>}
		</button>
		<button title={t('讨论')} aria-label={t('讨论')} aria-pressed={panel === 'comments'} onMouseDown={e => e.preventDefault()} onClick={() => toggle('comments')}>
			<MessageSquare />{mentions > 0 ? <b className="rn-badge">{mentions}</b> : info.threads.filter(thread => !thread.resolved).length || ''}
		</button>
	</>;
	const problems = (blocked || warning || follow || !info.online) && <>
		{writing}
		{warning}
		{follow && <div className="rn-line rn-notice">{t('正在跟随 {name}', { name: follow.name })}<button onClick={() => channel.follow()}>{t('停止跟随')}</button></div>}
		{!info.online && <div className="rn-line rn-notice">{view ? t('重新连接前，请勿关闭此页。未同步的文字仅保留在当前窗口。') : status}<button onClick={() => channel.connect()}>{t('立即重连')}</button></div>}
	</>;

	const side = panel && <aside className="rn-side" aria-label={panels[panel]} onKeyDown={event => {
		if (event.key === 'Escape' && !event.nativeEvent.isComposing) setPanel(undefined);
		event.stopPropagation();
	}}>
		<div className="rn-line rn-split">
			<strong className="rn-grow">{panels[panel]}</strong>
			{panel !== 'history' && <button title={t('活动记录')} aria-label={t('活动记录')} onClick={() => toggle('history')}><History /></button>}
			{panel !== 'comments' && <button title={t('讨论')} aria-label={t('查看讨论')} onClick={() => toggle('comments')}><MessageSquare /></button>}
			<button aria-label={t('关闭侧栏')} onClick={() => setPanel(undefined)}><X /></button>
		</div>
		<div className="rn-rail" key={panel} ref={rail}>
			{panel === 'people' && <Members channel={channel} info={info} focus={focus} />}
			{panel === 'history' && <Activity channel={channel} info={info} />}
			{panel === 'comments' && <>
				{!draft && info.role !== 'view' && <div className="rn-line rn-compose">
					<button disabled={info.dirty || !info.online} onMouseDown={e => e.preventDefault()} onClick={() => compose()}><MessageSquare />{t('评论')}</button>
					<button disabled={info.dirty || !info.online} onMouseDown={e => e.preventDefault()} onClick={() => compose(true)}><PencilLine />{t('建议')}</button>
				</div>}
				<Discussion channel={channel} info={info} draft={draft} setDraft={setDraft} locate={thread => {
					focus();
					requestAnimationFrame(() => channel.jump(thread.range!, true));
				}} />
			</>}
		</div>
	</aside>;

	const peers = <div className="rn-live rn-peers">
		<span className="rn-status" role="status">{status}</span>
		{controls}
	</div>;
	const dock = side && <div className="rn-live rn-dock">{side}</div>;
	const issues = problems && <div className="rn-live rn-issues">{problems}</div>;
	if (owner) {
		const closePreview = () => channel.patch({ preview: undefined });
		const preview = info.preview;
		return <>
			{!inviting && peers}
			{!inviting && issues && createPortal(issues, owner.columns)}
			{dock && createPortal(dock, owner.columns)}
			{inviting && <Modal label={t('共享页面')} close={dismissInvite}>{invite}</Modal>}
			{!inviting && preview && <Modal label={t('版本预览')} close={closePreview}>
				<div className="rn-card rn-history">
					<div className="rn-line rn-split">
						<strong>{t('版本预览')}</strong>
						<button onClick={closePreview}>{t('返回当前版本')}</button>
					</div>
					<Reading source={preview.body} />
					<button className="rn-fill" disabled={!info.online || info.dirty} onClick={() => {
						if (confirm(t('用此版本替换当前正文？所有在线成员会同时看到变更。'))) channel.command('restore', {
							id: preview.id, version: preview.version,
						}, closePreview);
					}}>{t('恢复此版本')}</button>
				</div>
			</Modal>}
		</>;
	}

	const { wide, icon } = info.appearance ?? {};
	return <main className="retainnote-shell sidebar-collapsed panel-collapsed rn-work" data-ready="">
		<header className="retainnote-bar" data-ui="">
			<nav className="page-breadcrumb rn-title" aria-label={t('所在位置')}>
				<CurrentPage title={info.title} icon={icon} />
			</nav>
			{peers}
		</header>
		<section className="workspace-main">
			<div className="article-columns">
				<section className={wide ? 'editor-panel is-wide' : 'editor-panel'} aria-label={t('正文')}>
					<div className="editor-scroll rn-paper">
						<header className={icon ? 'document-header has-icon' : 'document-header'}>
							<div className="page-head">
								{icon && <span className="page-emoji" aria-hidden>{icon}</span>}
								<div className="page-head-actions" aria-hidden />
								<PageTitle value={info.title} />
							</div>
						</header>
						<div ref={content} className="rn-source" />
					</div>
				</section>
				{issues}
				{dock}
			</div>
		</section>
	</main>;
}
