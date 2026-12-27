import { Databases } from '../articles/databases.mjs';
import { AiColumns } from '../articles/ai-columns.mjs';
import { t } from '@blog/i18n/index.mjs';
import { databaseRoutes } from '../routes/databases.mjs';

export const databasesModule = {
	name: 'databases',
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
	const aiColumns = new AiColumns({ databases, articles, settingsFile, localOnly: Boolean(testBlogRoot), cheap });
	const unwatchAiColumns = aiColumns.watch(watcher);
	life.onClose(unwatchAiColumns);
	const migrated = databases.migrate().catch((error) => console.error(t('没能把旧的数据库块改成数据库页面：{error}', { error: error instanceof Error ? error.message : String(error) })));
	return { databases, aiColumns, migrated };
}
