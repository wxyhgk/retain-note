import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, Check, ChevronRight, Copy, FileText, Folder, Plus, RefreshCw, Upload } from '../../icons/index.ts';
import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import { Input } from '@retainnote/ui/input';
import { Switch } from '@retainnote/ui/switch';
import { agentTools, connectMcp, listControls, saveSkill, type AgentTools, type Control, type Skill, type SkillChange } from '../../api/agent-tools';
import { errorText } from './Frame';
import { SettingRow } from './settings-parts';

const caption = 'text-(length:--retainnote-fs-caption) text-muted-foreground';
const rows = 'grid min-w-0 divide-y divide-border rounded-lg border border-border bg-(--retainnote-card)';
const icon = 'size-(--retainnote-icon-md) shrink-0 text-muted-foreground';
const blank: Skill = { name: '', description: '', body: '', enabled: false };

// Extract hints for the review form, retaining all source, including unsupported YAML fields.
async function draftFrom(file: File): Promise<Skill> {
	if (file.size > 256000 || !/\.md$/iu.test(file.name)) throw Error(t('请选择不超过 64,000 字的 Markdown 文件'));
	const body = (await file.text()).replace(/\r\n?/gu, '\n');
	if (!body.trim() || body.length > 64000 || body.includes('\0')) throw Error(t('文件为空、过长或不是文本'));
	const head = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/u.exec(body)?.[1] ?? '';
	const name = /^name:[ \t]*["']?([a-z][a-z0-9-]{0,63})["']?[ \t]*$/mu.exec(head)?.[1] ?? '';
	const description = /^description:[ \t]*([^\n]+)/mu.exec(head)?.[1]?.trim().replace(/^["']|["']$/gu, '') ?? '';
	return { ...blank, name, body, description: /^[|>][-+]?$/u.test(description) ? '' : description.slice(0, 512) };
}

function CopyPath({ path }: { path: string }) {
	const [state, setState] = useState<'done' | 'failed'>();
	useEffect(() => {
		if (state) {
			const timer = window.setTimeout(() => setState(undefined), 2000);
			return () => window.clearTimeout(timer);
		}
	}, [state]);
	const label = state === 'done' ? t('已复制') : state === 'failed' ? t('复制失败') : t('复制路径 {path}', { path });
	return <Button type="button" variant="ghost" size="sm" aria-label={label} title={label} onClick={async () => {
		try { await navigator.clipboard.writeText(path); setState('done'); }
		catch { setState('failed'); }
	}}>{state === 'done' ? <Check /> : state === 'failed' ? label : <Copy />}</Button>;
}

/** Browse names and access metadata only. A directory click must never invoke or read a tool. */
function ControlBrowser({ generation }: { generation: number }) {
	const [path, setPath] = useState('/');
	const [nodes, setNodes] = useState<Control[]>();
	const [error, setError] = useState('');
	const [revision, setRevision] = useState(0);
	useEffect(() => {
		let current = true;
		setNodes(undefined);
		setError('');
		listControls(path).then(result => {
			if (current) setNodes(result);
		}, (cause: unknown) => {
			if (current) setError(errorText(cause, t('读不到目录')));
		});
		return () => { current = false; };
	}, [path, revision, generation]);
	return <section className="grid min-w-0 gap-2" aria-label={t('只读控制树')}>
		<div className="flex min-w-0 items-center gap-2">
			<Button type="button" size="sm" variant="ghost" aria-label={t('上级目录')} disabled={path === '/'} onClick={() => setPath(path.slice(0, path.lastIndexOf('/')) || '/')}><ArrowLeft /></Button>
			<code className="min-w-0 flex-1 truncate" title={path}>{path}</code>
			<span className={caption}>{t('只读')}</span>
			<Button type="button" size="sm" variant="ghost" aria-label={t('刷新目录')} onClick={() => setRevision(value => value + 1)}><RefreshCw /></Button>
		</div>
		{error ? <span role="alert">{error}</span> : !nodes ? <span role="status" className={caption}>{t('正在读取…')}</span> : !nodes.length ?
			<span className={caption}>{t('空目录')}</span> :
			<div key={path} className={rows + ' max-h-64 overflow-auto'}>
				{nodes.map(node => {
					const directory = node.kind === 'directory';
					const name = node.path.slice(node.path.lastIndexOf('/') + 1);
					return <div key={node.path} className="flex min-w-0 items-center gap-2 px-2 py-1">
						{directory ? <Button variant="ghost" type="button" className="min-w-0 flex-1 justify-start" onClick={() => setPath(node.path)}>
							<Folder className={icon} /><span className="truncate">{name}</span><ChevronRight className="ml-auto" />
						</Button> : <div className="flex min-w-0 flex-1 items-center gap-2 pl-2">
							<FileText className={icon} /><code className="min-w-0 flex-1 truncate" title={node.description}>{name}</code>
							<span className={caption}>{node.kind === 'state' ? t('状态') : t('操作')}</span>
						</div>}
						<CopyPath path={node.path} />
					</div>;
				})}
			</div>}
	</section>;
}

export function AgentToolsSettings({ mode, revision: generation, onChange }: { mode: 'skills' | 'mcp'; revision: number; onChange?(): void }) {
	const [data, setData] = useState<AgentTools>();
	const [busy, setBusy] = useState(false);
	const [revision, refresh] = useState(0);
	const [error, setError] = useState('');
	const [filter, setFilter] = useState('');
	const [editing, setEditing] = useState<{ item: Skill; create: boolean }>();
	const [removing, setRemoving] = useState(false);
	const file = useRef<HTMLInputElement>(null);
	useEffect(() => {
		let current = true;
		setError('');
		setBusy(true);
		agentTools().then(result => {
			if (current) setData(result);
		}, (cause: unknown) => {
			if (current) setError(errorText(cause, t('读不到设置')));
		}).finally(() => { if (current) setBusy(false); });
		return () => { current = false; };
	}, [revision, generation]);
	async function run(task: () => Promise<void>) {
		setBusy(true);
		setError('');
		try { await task(); }
		catch (cause) { setError(errorText(cause, t('操作失败'))); }
		finally { setBusy(false); }
	}
	function edit(item?: Skill, create = false) {
		setError('');
		setRemoving(false);
		setEditing(item && { item, create });
	}
	function change(action: SkillChange) {
		if (!data) return;
		void run(async () => {
			setData({ ...data, skills: await saveSkill(data.skills.revision, action) });
			onChange?.();
			edit();
			if (action.action === 'create') setFilter('');
		});
	}
	const results = data?.skills.items.filter(item => (item.name + ' ' + item.description).toLowerCase().includes(filter.trim().toLowerCase())) ?? [];
	const draft = editing?.item;
	const valid = draft && /^[a-z][a-z0-9-]{0,63}$/u.test(draft.name) && draft.name !== 'catalog' && draft.body.trim() && draft.description.trim();
	return <section className="grid min-w-0 gap-3" aria-busy={busy} data-settings-card={'agent-' + mode}>
		{error && <div role="alert" className="flex items-center gap-2 text-destructive">{error}
			<Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => refresh(value => value + 1)}>{t('刷新')}</Button>
		</div>}
		{!data && !error && <span role="status" className={caption}>{t('正在读取…')}</span>}
		{data && mode === 'mcp' && <>
			<p className={caption}>{t('新会话转发 RetainNote MCP。关闭后不会中断当前会话。')}</p>
			<div className={rows}>{data.agents.map(agent =>
				<SettingRow key={agent.id} title={agent.name}>
					{agent.supported ? <Switch checked={agent.enabled} disabled={busy} aria-label={t('向 {name} 转发 MCP', { name: agent.name })}
						onCheckedChange={enabled => void run(async () => setData({ ...data, agents: await connectMcp(agent.id, enabled) }))} /> :
						<span className={caption}>{agent.id === 'pi' ? t('内置工具') : t('不支持转发')}</span>}
				</SettingRow>)}</div>
			<ControlBrowser generation={generation} />
		</>}
		{data && mode === 'skills' && <>
			{!data.skills.active && <p role="status">{t('技能能力包已关闭，请在高级中启用 skills。')}</p>}
			{editing && draft ? <form className="grid min-w-0 gap-2" onSubmit={event => {
				event.preventDefault();
				if (valid && !busy && !removing) change({ action: editing.create ? 'create' : 'update', item: draft });
			}}>
				<Input required maxLength={64} aria-label={t('技能名称')} placeholder={t('英文小写名称，如 review-note')} value={draft.name} disabled={!editing.create || busy}
					onChange={event => edit({ ...draft, name: event.target.value }, editing.create)} />
				<span className={caption}>{draft.name && (!/^[a-z][a-z0-9-]{0,63}$/u.test(draft.name) || draft.name === 'catalog')
					? t('以小写字母开头，仅含小写字母、数字和短横线，不能用 catalog') : '/skills/' + draft.name}</span>
				<Input required maxLength={512} aria-label={t('技能简介')} placeholder={t('什么时候使用')} value={draft.description} disabled={busy}
					onChange={event => edit({ ...draft, description: event.target.value }, editing.create)} />
				<textarea className="min-h-36 w-full resize-y rounded-md border border-input bg-background p-2 font-mono text-(length:--retainnote-fs-ui) focus-visible:ring-2 focus-visible:ring-ring" aria-label={t('技能内容')}
					placeholder={t('用 Markdown 写下步骤')} required maxLength={64000} disabled={busy} value={draft.body} onChange={event => edit({ ...draft, body: event.target.value }, editing.create)} />
				<SettingRow title={t('在虚拟文件树中启用')} about={t('仅提供 Markdown，不执行脚本。')}>
					<Switch aria-label={t('在虚拟文件树中启用')} disabled={busy} checked={draft.enabled} onCheckedChange={enabled => edit({ ...draft, enabled }, editing.create)} />
				</SettingRow>
				<div className="flex flex-wrap items-center gap-2">
					{!editing.create && <Button type="button" variant={removing ? 'destructive' : 'ghost'} disabled={busy} onClick={() => removing ? change({ action: 'remove', name: draft.name }) : setRemoving(true)}>
						{removing ? t('确认删除此技能') : t('删除技能')}</Button>}
					<Button type="button" className="ml-auto" variant="outline" disabled={busy} onClick={() => removing ? setRemoving(false) : edit()}>{t('取消')}</Button>
					{!removing && <Button type="submit" disabled={busy || !valid}>{t('保存技能')}</Button>}
				</div>
			</form> : <>
				<div className="flex flex-wrap items-center gap-2">
					<Input type="search" className="min-w-32 flex-1" value={filter} aria-label={t('搜索技能')} placeholder={t('搜索技能')} onChange={event => setFilter(event.target.value)} />
					<input ref={file} hidden type="file" accept=".md" aria-label={t('选择技能文件')} onChange={event => {
						const chosen = event.target.files?.[0];
						event.target.value = '';
						if (chosen) void run(async () => edit(await draftFrom(chosen), true));
					}} />
					<Button variant="outline" type="button" disabled={busy} onClick={() => file.current?.click()}><Upload />{t('导入 SKILL.md')}</Button>
					<Button type="button" disabled={busy} onClick={() => edit(blank, true)}><Plus />{t('新建技能')}</Button>
				</div>
				{!results.length ? <p className={caption}>{filter ? t('没有匹配的技能') : t('导入或新建技能，启用后 AI 可按需读取。')}</p> :
					<div className={rows}>{results.map(item => <div key={item.name} className="flex min-w-0 items-center gap-2 px-3 py-2">
						<BookOpen className={icon} />
						<button type="button" className="grid min-w-0 flex-1 rounded-sm text-left hover:underline focus-visible:ring-2 focus-visible:ring-ring" disabled={busy} onClick={() => edit(item)}>
							<strong className="truncate font-medium">{item.name}</strong><span className={caption + ' truncate'} title={item.description}>{item.description}</span>
						</button>
						{data.skills.active && item.enabled && <CopyPath path={'/skills/' + item.name} />}
						<Switch disabled={busy} checked={item.enabled} aria-label={t('启用技能 {name}', { name: item.name })} onCheckedChange={enabled => change({ action: 'update', item: { ...item, enabled } })} />
					</div>)}</div>}
			</>}
		</>}
	</section>;
}
