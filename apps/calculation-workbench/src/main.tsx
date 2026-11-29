import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';

import { MAX_BATCH, MAX_CASES, MAX_OUTPUT_BYTES } from '../limits.mjs';
import { comparisonBoard, mergeCases, type Board, type Case, type OutputSummary } from './board';
import { bridge, type ArticleFile } from './bridge';
import './workbench.css';

type Saved = { value: Board; revision: string };
type Article = Awaited<ReturnType<typeof bridge.article>>;

const importing = location.pathname.endsWith('/import.html');
const empty = comparisonBoard([]);
const supported = /\.(?:log|out)$/iu;
const bytes = new TextEncoder();

function status(result: Case): string {
	if (result.converged === false) return '优化未收敛';
	if (!result.terminated || result.error) return '未正常结束';
	return '正常结束';
}

async function parseOutput(text: string): Promise<OutputSummary> {
	if (bytes.encode(text).byteLength > MAX_OUTPUT_BYTES) throw new Error('输出文件超过 8 MiB');
	const response = await fetch('./api/parse', {
		method: 'POST',
		headers: { 'Content-Type': 'text/plain; charset=utf-8' },
		body: text,
	});
	if (response.status === 503) throw new Error('解析服务还未就绪，请稍后重试');
	if (!response.ok) {
		const body = await response.json().catch(() => ({}));
		throw new Error(body.error ?? '解析失败');
	}
	return response.json();
}

function App() {
	const [saved, setSaved] = useState<Saved | null>(null);
	const [ready, setReady] = useState(false);
	const [busy, setBusy] = useState(false);
	const [notice, setNotice] = useState('');
	const [error, setError] = useState('');
	const board = saved?.value ?? empty;

	async function reload() {
		try {
			const stored = await bridge.data.readJson<Board>('board');
			if (stored && (stored.value?.version !== 1 || !Array.isArray(stored.value.cases) || !Array.isArray(stored.value.comparisons))) {
				throw new Error('保存的看板格式无法读取');
			}
			setSaved(stored);
			setReady(true);
			setError('');
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
		}
	}

	useEffect(() => { void reload(); }, []);

	async function update(operation: () => Promise<string>) {
		setBusy(true);
		setError('');
		setNotice('');
		try {
			setNotice(await operation());
		} catch (cause) {
			if ((cause as { code?: unknown }).code === 'changed') {
				await reload();
				setError('看板版本已变化，请核对当前记录后重试。');
			} else {
				setError(cause instanceof Error ? cause.message : String(cause));
			}
		} finally {
			setBusy(false);
		}
	}

	async function save(cases: Case[]) {
		if (cases.length > MAX_CASES) throw new Error('看板最多保留 200 个算例');
		const value = comparisonBoard(cases);
		const { revision } = await bridge.data.writeJson('board', value, saved?.revision ?? null);
		setSaved({ value, revision });
	}

	return (
		<main>
			<header>
				<h1>算例对比看板</h1>
				<nav aria-label="算例页面">
					<a href="./index.html" aria-current={!importing ? 'page' : undefined}>对比看板</a>
					<a href="./import.html" aria-current={importing ? 'page' : undefined}>导入算例</a>
				</nav>
			</header>
			{error && <p className="feedback error" role="alert">{error}</p>}
			{notice && <p className="feedback" role="status">{notice}</p>}
			{!ready && <button type="button" onClick={() => void reload()}>重新读取看板</button>}
			{importing ? <ImportForm busy={busy || !ready} onImport={(inputs, group) => update(async () => {
				const failures: string[] = [];
				const added: Case[] = [];
				for (const input of inputs) {
					try {
						const output = await parseOutput(await input.read());
						added.push({ ...output, id: crypto.randomUUID(), name: input.name, group, source: input.source });
					} catch (cause) {
						failures.push(input.name + '（' + (cause instanceof Error ? cause.message : String(cause)) + '）');
					}
				}
				if (added.length) await save(mergeCases(board.cases, added));
				if (failures.length) setError('导入失败：' + failures.join('、'));
				return added.length ? '已导入 ' + added.length + ' 个算例' : '';
			})} /> : <BoardView board={board} busy={busy || !ready} onRemove={(id) => update(async () => {
				await save(board.cases.filter((result) => result.id !== id));
				return '已移除算例';
			})} onGroup={(id, group) => update(async () => {
				await save(board.cases.map((result) => result.id === id ? { ...result, group } : result));
				return '已更新比较组';
			})} onOpen={(source) => update(async () => {
				await bridge.openPage(source.slug, { find: source.path });
				return '';
			})} />}
		</main>
	);
}

type Input = { name: string; source: Case['source']; read(): Promise<string> };

function ImportForm({ busy, onImport }: { busy: boolean; onImport(inputs: Input[], group: string): Promise<void> }) {
	const [article, setArticle] = useState<Article | null>(null);
	const [files, setFiles] = useState<ArticleFile[]>([]);
	const [paths, setPaths] = useState<string[]>([]);
	const [local, setLocal] = useState<File[]>([]);
	const [group, setGroup] = useState('');
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState('');

	async function listFiles() {
		setArticle(null);
		setFiles([]);
		setPaths([]);
		setLoading(true);
		setError('');
		try {
			const from = await bridge.article();
			const listed = await bridge.files.list();
			if ((await bridge.article()).slug !== from.slug) throw new Error('当前文章已切换，请重新读取附件');
			setArticle(from);
			setFiles(listed.filter(({ path, kind }) => kind !== 'directory' && supported.test(path)));
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
		} finally {
			setLoading(false);
		}
	}

	function submit(event: FormEvent) {
		event.preventDefault();
		setError('');
		if (paths.length + local.length > MAX_BATCH) {
			setError('每批最多导入 12 个文件');
			return;
		}
		const inputs: Input[] = local.map((file) => ({
			name: file.name,
			source: null,
			async read() {
				if (!supported.test(file.name)) throw new Error('请使用 .log 或 .out 文件');
				if (file.size > MAX_OUTPUT_BYTES) throw new Error('输出文件超过 8 MiB');
				return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
			},
		}));
		if (article) for (const path of paths) {
			inputs.push({
				name: path.split('/').at(-1)!,
				source: { slug: article.slug, title: article.title, path },
				async read() {
					if ((files.find((file) => file.path === path)?.size ?? 0) > MAX_OUTPUT_BYTES) throw new Error('输出文件超过 8 MiB');
					if ((await bridge.article()).slug !== article.slug) throw new Error('当前文章已切换，请重新读取附件');
					const text = await bridge.files.read(path);
					if ((await bridge.article()).slug !== article.slug) throw new Error('当前文章已切换，请重新读取附件');
					return text;
				},
			});
		}
		void onImport(inputs, group.trim());
	}

	return (
		<form onSubmit={submit}>
			<fieldset disabled={busy || loading}>
				<legend>选择输出文件</legend>
				<label>本机 Gaussian / ORCA 输出
					<input type="file" accept=".log,.out" multiple onChange={(event) => setLocal(Array.from(event.currentTarget.files ?? []))} />
				</label>
				<button type="button" onClick={() => void listFiles()}>{loading ? '读取中…' : '读取当前文章的附件'}</button>
				{article && <p className="muted">{article.title}{files.length === 0 && ' · 没有 .log 或 .out 附件'}</p>}
				{files.length > 0 && <ul className="files">{files.map(({ path }) => (
					<li key={path}><label><input type="checkbox" checked={paths.includes(path)} onChange={(event) => {
						setPaths(event.currentTarget.checked ? [...paths, path] : paths.filter((selected) => selected !== path));
					}} />{path}</label></li>
				))}</ul>}
				<label>比较组（可选）
					<input type="text" maxLength={80} value={group} onChange={(event) => setGroup(event.currentTarget.value)} placeholder="例如 CO₂ 构型" />
				</label>
				<p className="muted">把采用同一计算设置的算例放进同一组，并核对溶剂、色散、网格等设置。</p>
				{error && <p className="error" role="alert">{error}</p>}
				<button type="submit" className="primary" disabled={!paths.length && !local.length}>导入所选文件</button>
			</fieldset>
		</form>
	);
}

type BoardViewProps = {
	board: Board;
	busy: boolean;
	onRemove(id: string): Promise<void>;
	onGroup(id: string, group: string): Promise<void>;
	onOpen(source: NonNullable<Case['source']>): Promise<void>;
};

function GroupEditor({ result, disabled, save }: { result: Case; disabled: boolean; save(id: string, group: string): Promise<void> }) {
	const [group, setGroup] = useState(result.group);
	useEffect(() => setGroup(result.group), [result]);
	return (
		<form className="group-editor" onSubmit={(event) => {
			event.preventDefault();
			void save(result.id, group.trim());
		}}>
			<input aria-label={'比较组 ' + result.name} maxLength={80} value={group} disabled={disabled} onChange={(event) => setGroup(event.currentTarget.value)} />
			<button type="submit" disabled={disabled || group.trim() === result.group}>保存</button>
		</form>
	);
}

function BoardView({ board, busy, onRemove, onGroup, onOpen }: BoardViewProps) {
	const [query, setQuery] = useState('');
	const [filter, setFilter] = useState('all');
	const cases = board.cases.filter((result) => {
		const terms = [result.name, result.source?.title, result.formula, result.group, result.method, result.basis, result.program];
		return (filter === 'all' || status(result) !== '正常结束') && terms.some((term) => term?.toLowerCase().includes(query.trim().toLowerCase()));
	});
	const byId = new Map(board.cases.map((result) => [result.id, result]));
	return (
		<>
			<section aria-labelledby="cases">
				<h2 id="cases">算例 · {board.cases.length}</h2>
				{board.cases.length ? <>
					<div className="filters">
						<input aria-label="搜索算例" placeholder="搜索文件、页面、方法或比较组" value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
						<select aria-label="筛选状态" value={filter} onChange={(event) => setFilter(event.currentTarget.value)}>
							<option value="all">全部状态</option>
							<option value="issues">只看有问题的算例</option>
						</select>
					</div>
					<div className="table-scroll">
						<table>
							<thead><tr><th>算例 / 来源</th><th>模型化学</th><th>状态</th><th>电子能量 / Eₕ</th><th>虚频</th><th>比较组</th><th>操作</th></tr></thead>
							<tbody>{cases.map((result) => (
								<tr key={result.id}>
									<td><strong>{result.name}</strong>
										{result.source && <button className="link" title={result.source.path} type="button" disabled={busy} onClick={() => void onOpen(result.source!)}>{result.source.title}</button>}
									</td>
									<td><span>{result.method ?? '—'} / {result.basis ?? '—'}</span>
										<small>{result.program === 'gaussian' ? 'Gaussian' : 'ORCA'} {result.version} · {result.formula ?? '—'}</small>
										{result.route && <details><summary>计算关键词</summary><small className="route">{result.route}</small></details>}
									</td>
									<td><span className={status(result) === '正常结束' ? undefined : 'error'}>{status(result)}</span>{result.error && <small>{result.error}</small>}</td>
									<td className="number">{result.energy?.toFixed(8) ?? '—'}</td>
									<td className="number">{result.imaginary ?? '—'}</td>
									<td><GroupEditor result={result} disabled={busy} save={onGroup} /></td>
									<td><button type="button" disabled={busy} aria-label={'移除 ' + result.name} onClick={() => void onRemove(result.id)}>移除</button></td>
								</tr>
							))}</tbody>
						</table>
					</div>
					{cases.length === 0 && <p className="muted">没有符合条件的算例。</p>}
				</> : <p className="muted">导入计算输出后，算例会保存在此看板。</p>}
			</section>
			<section aria-labelledby="comparisons">
				<h2 id="comparisons">组内相对电子能量</h2>
				{board.comparisons.length ? board.comparisons.map((comparison) => (
					<div className="comparison" key={comparison.members[0].id}>
						<h3>{comparison.group}</h3>
						<p className="muted">{comparison.formula} · {comparison.method} / {comparison.basis} · {comparison.program} {comparison.version} · 电荷 {comparison.charge} · 多重度 {comparison.multiplicity}</p>
						<ol aria-label="相对电子能量（kcal/mol）">{comparison.members.map(({ id, deltaKcal }) => (
							<li key={id}><span>{byId.get(id)?.name}</span><output className="number">{deltaKcal.toFixed(2)} kcal/mol</output></li>
						))}</ol>
					</div>
				)) : <p className="muted">同组至少有两个正常结束、模型化学匹配的算例时，以组内最低电子能量为零点。</p>}
			</section>
		</>
	);
}

createRoot(document.getElementById('root')!).render(<App />);
