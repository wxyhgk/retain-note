import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { undo, redo } from '@codemirror/commands';
import {
	ArrowRight, Bold, BookOpen, Check, CloudOff, CodeXml, Copy, Heading2, History, Italic, Link2,
	List, ListChecks, MessageSquare, PencilLine, Redo2, Undo2, UsersRound, X,
} from 'lucide-react';
import { t } from '@blog/i18n/index.mjs';
import { format } from './editor';
import { mountRich } from './rich-editor';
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

export function LivePage({ channel, exit, switchMode }: { channel: PageChannel; exit?: () => void; switchMode?: (compact: boolean) => void }) {
	const info = useSyncExternalStore(channel.subscribe, channel.state);
	const [compact, setCompact] = useState(Boolean(exit));
	const [panel, setPanel] = useState<Panel>();
	const [draft, setDraft] = useState<Draft>();
	const [read, setRead] = useState(false);
	const [sourceMode, setSourceMode] = useState(false);
	const rich = useRef<ReturnType<typeof mountRich> | undefined>(undefined);
	const [retrying, setRetrying] = useState(false);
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

	useLayoutEffect(() => { switchMode?.(compact); }, [compact, switchMode]);
	// Keep the document mounted through preview and reading. A permission change
	// updates the existing view without rebuilding it or losing its selection.
	useLayoutEffect(() => {
		if (!view || !content.current || compact || info.ended) return;
		if (sourceMode) {
			content.current.append(view.dom);
			view.requestMeasure();
			return () => view.dom.remove();
		}
		const mounted = mountRich(content.current, channel, view);
		rich.current = mounted;
		return () => {
			rich.current = undefined;
			mounted.destroy();
		};
	}, [channel, view, compact, sourceMode, info.ended]);

	function apply(prefix: string, suffix = '') {
		if (!view) return;
		if (!rich.current) { format(view, prefix, suffix); return; }
		rich.current.style(prefix === '**' ? 'strong' : prefix === '*' ? 'em' : prefix === '[' ? 'link' : prefix);
	}
	async function retry() {
		setRetrying(true);
		try { if (await channel.flush()) channel.patch({ error: '' }); }
		finally { setRetrying(false); }
	}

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
		rich.current?.captureSelection();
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
	const writing = blocked && <div className="rn-error rn-line rn-split" role="alert">
		<span>{info.writebackError || (info.writeback === 'conflict' ? t('磁盘内容已更改，请检查历史版本。') : t('写回文件失败，修改仍保存在协作记录中。'))}</span>
		{canEdit && info.writeback === 'failed' && <button onClick={retry} disabled={!info.online || retrying}>{retrying ? t('重试中…') : t('重试写回')}</button>}
	</div>;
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
			{writing}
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

	const controls = info.preview ? <div className="rn-line rn-toolbar">
		<strong>{t('版本预览')}</strong><div className="rn-grow" />
		<button onClick={() => channel.patch({ preview: undefined })}>{t('返回当前版本')}</button>
		<button className="rn-fill" disabled={!info.online || info.dirty} onClick={() => {
			if (confirm(t('用此版本替换当前正文？所有在线成员会同时看到变更。'))) channel.command('restore', {
				id: info.preview!.id, version: info.preview!.version,
			}, () => channel.patch({ preview: undefined }));
		}}>{t('恢复此版本')}</button>
	</div> : <div className="rn-line rn-toolbar">
		<button onClick={() => setRead(!read)} aria-pressed={read}>{read ? <CodeXml /> : <BookOpen />}{read ? t('正文') : t('阅读')}</button>
		{!read && <button aria-label={sourceMode ? t('切换至富文本') : t('切换至 Markdown')} title={sourceMode ? t('切换至富文本') : t('切换至 Markdown')} aria-pressed={sourceMode} onClick={() => {
			setSourceMode(!sourceMode);
			requestAnimationFrame(() => content.current?.querySelector<HTMLElement>('[contenteditable]')?.focus({ preventScroll: true }));
		}}><CodeXml /><span className="rn-wide">{sourceMode ? t('富文本') : 'Markdown'}</span></button>}
		{!read && canEdit && <>
			<i />
			{([
				[t('撤销'), Undo2, () => undo(view)], [t('重做'), Redo2, () => redo(view)],
				[t('标题'), Heading2, () => apply('## ')], [t('粗体'), Bold, () => apply('**', '**')],
				[t('斜体'), Italic, () => apply('*', '*')], [t('列表'), List, () => apply('- ')],
				[t('待办'), ListChecks, () => apply('- [ ] ')], [t('链接'), Link2, () => apply('[', '](https://)')],
			] as const).map(([label, Icon, action]) => <button key={label} aria-label={label} title={label} onMouseDown={e => e.preventDefault()} onClick={action}><Icon /></button>)}
		</>}
		{!read && info.role !== 'view' && <>
			<i />
			<button disabled={info.dirty || !info.online} onMouseDown={e => e.preventDefault()} onClick={() => compose()}><MessageSquare />{t('评论')}</button>
			<button disabled={info.dirty || !info.online} onMouseDown={e => e.preventDefault()} onClick={() => compose(true)}><PencilLine />{t('建议')}</button>
		</>}
	</div>;

	return <div className="rn-live rn-work">
		<header className="rn-line">
			{owner ? controls : <strong className="rn-grow rn-title">{info.title}</strong>}
			<span className="rn-line rn-status" role="status">{info.online ? !info.dirty && <Check /> : <CloudOff />}{status}</span>
			<button aria-label={t('在线成员')} title={t('在线成员')} aria-pressed={panel === 'people'} onClick={() => toggle('people')}>
				{info.people.slice(0, 3).map(person => <Avatar key={person.id} member={person} />)}{info.people.length > 3 && '+' + (info.people.length - 3)}
			</button>
			<button title={t('讨论')} aria-label={t('讨论')} aria-pressed={panel === 'comments'} onClick={() => toggle('comments')}>
				<MessageSquare />{mentions > 0 ? <b className="rn-badge">{mentions}</b> : info.threads.filter(thread => !thread.resolved).length || ''}
			</button>
			<button title={t('活动记录')} aria-label={t('活动记录')} aria-pressed={panel === 'history'} onClick={() => toggle('history')}><History /></button>
			{owner && <button className="rn-share-settings" hidden={!pending} aria-label={t('共享设置')} onClick={() => toggle('access')}><UsersRound />{pending || ''}</button>}
			{close}
		</header>
		{writing}
		{warning}
		{follow && <div className="rn-line rn-notice">{t('正在跟随 {name}', { name: follow.name })}<button onClick={() => channel.follow()}>{t('停止跟随')}</button></div>}
		{!info.online && <div className="rn-line rn-notice">{t('重新连接前，请勿关闭此页。未同步的文字仅保留在当前窗口。')}<button onClick={() => channel.connect()}>{t('立即重连')}</button></div>}
		<div className="rn-main">
			<main>
				{!owner && controls}
				<div className="rn-paper">
					<h1>{info.title}</h1>
					{(read || info.preview) && <Reading source={info.preview?.body ?? view.state.doc.toString()} />}
					<div hidden={read || !!info.preview} ref={content} className={sourceMode ? 'rn-source is-markdown' : 'rn-source is-rich'} onClick={event => {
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
