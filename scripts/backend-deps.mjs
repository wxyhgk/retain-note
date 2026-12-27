// Read the same contracts used by both hosts, without installing any services.
import { planModules } from '../src/retainnote/server/core/dependencies.mjs';
import { backendContext, backendModules } from '../src/retainnote/server/modules/index.mjs';

const { order, providers } = planModules(backendModules, backendContext());
const [filter] = process.argv.slice(2);
const provider = key => providers.get(key)?.name ?? 'host';
const list = items => [...new Set(items)].join(', ') || '—';
const handlers = mod => mod.routes ?? [];

if (!filter) {
	console.log('模块按安装顺序排列，表中列出各阶段直接依赖的其他模块。');
	console.table(order.map(mod => ({
		模块: mod.name,
		安装: list(mod.requires.map(provider).filter(name => name !== 'host')),
		路由: list(handlers(mod).flatMap(route => route.requires.map(provider)).filter(name => name !== mod.name && name !== 'host')),
	})));
	console.log('用 npm run backend:deps -- articles 查看具体服务与使用方。');
} else {
	const target = order.find(mod => mod.name === filter);
	if (!target) {
		console.error('没有这个模块。可选模块为', list(order.map(mod => mod.name)));
		process.exitCode = 1;
	} else {
		const sources = keys => list(keys.map(key => `${provider(key)}.${key}`));
		console.log('模块', target.name);
		console.log('安装需要', sources(target.requires));
		for (const route of handlers(target)) console.log('路由', route.register.name, sources(route.requires));
		for (const key of target.provides) {
			const consumers = [];
			for (const mod of order) {
				if (mod.requires.includes(key)) consumers.push(mod.name);
				for (const route of handlers(mod)) {
					if (route.requires.includes(key)) consumers.push(`${mod.name}.${route.register.name}`);
				}
			}
			if (key === 'updateBackend') consumers.push('host');
			console.log('提供', key, '→', list(consumers));
		}
	}
}
