import { Databases } from '../articles/databases.mjs';
import { AiColumns } from '../articles/ai-columns.mjs';
import { t } from '@blog/i18n/index.mjs';
import { databaseRoutes } from '../routes/databases.mjs';

export const databasesModule = {
	name: 'databases',
	handoff: {
		version: 1,
		methods: {
			databases: ['info', 'config', 'setConfig', 'addOption', 'rows', 'setValue', 'setValues', 'setTitle', 'addRow', 'create', 'movePage', 'detach', 'changeColumns'],
			aiColumns: ['subscribe', 'status', 'fill', 'cancel', 'observe'],
		},
		snapshot: ({ aiColumns }) => aiColumns.snapshot(),
	},
	requires: ['articles', 'history', 'site', 'settingsFile', 'testBlogRoot', 'cheap', 'watcher'],
	provides: ['databases', 'aiColumns', 'migrated'],
	install: installDatabases,
	routes: [
		{ register: databaseRoutes, requires: ['articles', 'templates', 'databases', 'aiColumns', 'migrated'] },
	],
};

function installDatabases({ articles, history, site, settingsFile, testBlogRoot, cheap, watcher }, life) {
	// 数据库 (databases.mjs), one for the routes and AI 列 (ai-columns.mjs: a column whose cells the cheap model fills,
	// again by itself once a row changes; the browser tests' only of a model on this machine).
	const databases = new Databases({ articles, history, site });
	const listeners = life.keep('columnListeners', () => new Set());
	const aiColumns = new AiColumns({ databases, articles, settingsFile, localOnly: Boolean(testBlogRoot), cheap }, listeners, life.state);
	life.onClose(() => aiColumns.close());
	// Only the first assembly subscribes and converts legacy blocks. Pending
	// writes, initial indexing and column jobs must finish before a handoff.
	life.resource('watcher', () => watcher.subscribe(changes => life.services.aiColumns.observe(changes)), stop => stop());
	const { migrated } = life.keep('bootstrap', () => {
		life.track(aiColumns.initialize());
		const migrated = databases.migrate().catch((error) => console.error(t('没能把旧的数据库块改成数据库页面：{error}', { error: error instanceof Error ? error.message : String(error) })));
		return { migrated: life.track(migrated) };
	});
	return { databases, aiColumns, migrated };
}
