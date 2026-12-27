import { Repositories } from '../repos/repositories.mjs';
import { reposRootOf } from '../../../articles/bundle-paths.mjs';
import { repoRoutes } from '../routes/repos.mjs';

export function installRepositories({ blogRoot, settingsFile, testBlogRoot }, life) {
	// 代码仓库: the RetainNote's own (repos/ beside blog/) and those of this machine added; the browser tests' own,
	// and no home of the author's looked through for them.
	const repositories = new Repositories({ ownRoot: reposRootOf(blogRoot), settingsFile, home: testBlogRoot ? `${blogRoot}-home` : undefined });
	life.routes(repoRoutes);
	return { repositories };
}
