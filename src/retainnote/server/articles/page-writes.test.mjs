import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

/**
 * Who changes a page on the disk (docs/plans/article-operations.md). A page's lock protects it only if every program
 * writing it takes the lock, so these lists must match exactly: a new place goes through `ArticleRepository` (`save`,
 * `exclusive`) instead of being added here. Read from the code's text: a path behind another name is not seen.
 */

const root = new URL('../../../../', import.meta.url);
const files = ['src/retainnote', 'src/articles', 'packages', 'plugins'].flatMap((folder) =>
	readdirSync(new URL(`${folder}/`, root), { recursive: true })
		.map((name) => `${folder}/${name.replaceAll('\\', '/')}`)
		.filter((name) => /\.(?:mjs|ts)$/u.test(name) && !/\.(?:test|spec|d)\.|\/(?:test|node_modules)\//u.test(name)));

/** How many times each file has `pattern`. */
function places(pattern) {
	const found = {};
	for (const file of files) {
		const count = readFileSync(fileURLToPath(new URL(file, root)), 'utf8').match(pattern)?.length;
		if (count) found[file] = count;
	}
	return found;
}

const REPOSITORY = 'src/retainnote/server/articles/article-repository.mjs';

test('a page’s index.md is written only in the repository', () => {
	assert.deepEqual(places(/\b(?:writeFile|writeFileSync|appendFile|appendFileSync|atomicWriteText)\([^;\n]*?(?:\bmarkdown\b|index\.md)/gu), {
		// A page made, a save with no revision to compare, and `#replace`, which all the others go through.
		[REPOSITORY]: 3,
	});
});

test('a page is put in the trash and brought back only while its lock is held', () => {
	const every = places(/\bmanager\.(?:trashArticle|restoreArticle)\(/gu);
	const held = places(/\bexclusive\([^\n]*?=> manager\.(?:trashArticle|restoreArticle)\(/gu);
	assert.deepEqual(held, every);
	assert.deepEqual(Object.keys(every).sort(), ['src/retainnote/ops/retainnote-ops.mjs', 'src/retainnote/server/routes/articles.mjs']);
	// As a part of something larger the repository moves it, holding it (`trash`, `merge`): it is only told where to.
	assert.deepEqual(places(/\bmanager\.trashPlace\(/gu), places(/\barticles\.(?:trash|merge)\([^;]*?=> manager\.trashPlace\(/gu));
});

test('an article’s files are written along with it only by who holds it', () => {
	assert.deepEqual(places(/\barticles\.writeSnapshot\(/gu), { 'src/retainnote/server/articles/article-files.mjs': 2 });
});
