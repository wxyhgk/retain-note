import { t } from '@blog/i18n/index.mjs';

const PERMISSION_BY_METHOD = new Map([
	['article', 'article'], ['insert', 'insert'], ['openPage', 'article'],
	['files.list', 'files'], ['files.read', 'files'], ['files.write', 'files'],
	['fetch', 'net'], ['run', 'run'], ['data.readJson', 'data'], ['data.writeJson', 'data'],
	['data.readFile', 'data'], ['data.writeFile', 'data'], ['storage.get', 'data'], ['storage.set', 'data'],
]);

/** Enforces a packaged app's declared permission and asks before each privileged bridge call. */
export function approvePackageCall(app, method, args, currentArticle, confirm) {
	if (method === 'toast') return undefined;
	const permission = PERMISSION_BY_METHOD.get(method);
	if (!permission || !app.permissions.includes(permission)) throw new Error(t('小程序没有这项权限'));
	const inArticle = method === 'run' && Boolean(args[1]?.inArticle);
	if (inArticle && !app.permissions.includes('article')) throw new Error(t('小程序没有读取当前文章的权限'));
	const needsArticle = ['article', 'insert', 'files'].includes(permission) || inArticle;
	const article = needsArticle ? currentArticle : undefined;
	if (needsArticle && !article) throw new Error(t('还没有打开页面'));
	let operation;
	switch (method) {
		case 'article': operation = t('读取当前文章正文'); break;
		case 'insert': operation = t('往当前文章插入内容'); break;
		case 'files.list': operation = t('列出当前文章的文件'); break;
		case 'files.read': operation = t('读取当前文章的文件'); break;
		case 'files.write': operation = t('写入当前文章的文件'); break;
		case 'fetch': operation = t('发送网络 GET 请求'); break;
		case 'run': operation = t('在 RetainNote 主机以当前用户权限运行命令'); break;
		case 'openPage': operation = t('打开文章'); break;
		default: operation = t('访问该小程序自己的数据'); break;
	}
	const detail = [article?.title, method === 'run' && Array.isArray(args[0]) ? args[0].map(String).join(' ').slice(0, 500) : typeof args[0] === 'string' ? args[0].slice(0, 200) : ''].filter(Boolean).join('\n');
	if (!confirm(t('允许第三方小程序「{name}」{operation}这一次吗？', { name: app.name, operation }) + (detail ? '\n\n' + detail : ''))) {
		throw new Error(t('这次小程序调用未获批准'));
	}
	return article;
}

/** The window's side of the same check: the article shown, and this window's own confirmation. */
export function approvePackageWindowCall(app, method, args, host, confirm = (message) => window.confirm(message)) {
	return approvePackageCall(app, method, args, host.article(), confirm);
}
