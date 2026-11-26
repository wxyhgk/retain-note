import { useEffect, useState } from 'react';

/**
 * 一个用 React 写的小程序：RetainNote 用它自己的开发服务器跑（app.json 的 dev），改了热更新。
 * window.retainnote 能做什么见技能 retainnote-mini-apps（类型在 retainnote.d.ts）。请求自己的文件和接口要以
 * import.meta.env.BASE_URL 开头。要别的 npm 包，在这个文件夹里 npm install。
 */
export function App() {
	const [article, setArticle] = useState('…');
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
			<button type="button" onClick={() => void window.retainnote.insert('这是小程序「{{name}}」插进来的一句话。')}>
				插一句话进文章
			</button>
		</main>
	);
}
