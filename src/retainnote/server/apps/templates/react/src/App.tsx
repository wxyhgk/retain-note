import { useEffect, useState } from 'react';
import { AppButton, useAppJson } from './sdk';

/**
 * 一个用 React 写的小程序：RetainNote 用它自己的开发服务器跑（app.json 的 dev），改了热更新。
 * window.retainnote 能做什么见技能 retainnote-mini-apps（类型在 retainnote.d.ts）。请求自己的文件和接口要以
 * import.meta.env.BASE_URL 开头。仓库已有的 React/Vite 可直接使用，额外依赖才在这个文件夹里 npm install。
 */
export function App() {
	const [article, setArticle] = useState('…');
	const saved = useAppJson<string>('insert-text');
	const [text, setText] = useState<string>();
	const [saving, setSaving] = useState(false);
	const draft = text ?? saved.value ?? '这是小程序「{{name}}」插进来的一句话。';
	useEffect(() => {
		window.retainnote.article().then(
			(shown) => setArticle(`当前文章：${shown.title}`),
			() => setArticle('还没有打开文章'),
		);
	}, []);
	return (
		<main style={{ padding: 16, fontFamily: 'system-ui, sans-serif', color: 'var(--ink)' }}>
			<h1 style={{ margin: '0 0 8px', fontSize: 18 }}>{{name}}</h1>
			<p>{article}</p>
			<p><label>要插入的文字 <input value={draft} onChange={(event) => setText(event.target.value)} /></label></p>
			<AppButton disabled={!draft.trim()} onClick={() => void window.retainnote.insert(draft)}>
				插一句话进文章
			</AppButton>{' '}
			<AppButton disabled={!saved.ready || saving} onClick={async () => {
				setSaving(true);
				await saved.save(draft).catch(() => {});
				setSaving(false);
			}}>保存常用文字</AppButton>
			{saved.error && <p role="alert">{saved.error.message} <AppButton onClick={() => { setText(undefined); saved.reload(); }}>重新读取</AppButton></p>}
		</main>
	);
}
