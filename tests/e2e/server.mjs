// The RetainNote for browser tests: a dev server of its own, on a copy of the
// fixture articles (RETAINNOTE_BLOG_DIR), so a test can save without touching blog/.
//
// With E2E_ISOLATED=1 it also runs from a folder of its own (src/ and the
// configuration copied, the rest linked): what the tests write there (a plugin,
// a 小程序) stays in the copy, and the blog's own server a test asks for (its
// pages: blog-preview.spec.ts) keeps to its own .astro/.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startRetainNote } from '../../src/retainnote/serve.mjs';
import { desktopReview } from '../../src/retainnote/server/capabilities/desktop-review.mjs';
import { ownEnv } from '../../src/retainnote/server/own-names.mjs';

const repository = fileURLToPath(new URL('../..', import.meta.url));
const articles = ownEnv('BLOG_DIR') || mkdtempSync(join(tmpdir(), 'retainnote-e2e-'));
cpSync(fileURLToPath(new URL('./fixtures/blog', import.meta.url)), articles, { recursive: true });
process.env.RETAINNOTE_BLOG_DIR = articles;
// Who commits, where the machine's git was never told (GitHub's Linux): a repository made in RetainNote has its first commit.
for (const who of ['AUTHOR', 'COMMITTER']) {
	process.env[`GIT_${who}_NAME`] ??= 'RetainNote test';
	process.env[`GIT_${who}_EMAIL`] ??= 'test@example.com';
}

/** A root of its own: what Astro reads as the project's own is copied, the rest linked to the repository. */
function isolatedRoot() {
	// The folder by its real name: on macOS the temporary ones are under a link (/var → /private/var), which Astro would see as two places.
	// Named as the repository is: the terminal shows its folder's name.
	const parent = process.env.E2E_ROOT_PARENT || mkdtempSync(join(tmpdir(), 'retainnote-e2e-root-'));
	// On Windows TEMP can use a short (8.3) name. Vite checks access against the expanded module path.
	const root = join(realpathSync.native(parent), basename(repository));
	mkdirSync(root);
	// Copied: what the server reads and the tests may write in (a 小程序 of apps/ made by a test stays in the copy).
	for (const name of ['src', 'plugins', 'apps', 'package.json', 'tsconfig.json']) if (existsSync(join(repository, name))) cpSync(join(repository, name), join(root, name), { recursive: true });
	for (const name of ['bin', 'node_modules', 'packages', 'public', 'third_party', 'tools', 'vendor']) symlinkSync(join(repository, name), join(root, name));
	mkdirSync(join(root, 'blog'));
	return root;
}

const isolated = process.env.E2E_ISOLATED === '1';
const root = isolated ? isolatedRoot() : repository;
if (isolated) process.chdir(root);
const piFixture = isolated && process.env.E2E_RUNTIME_CONTROLS === '1';
if (piFixture) {
	process.env.PI_CODING_AGENT_DIR = articles + '-pi';
	process.env.PI_OFFLINE = '1';
	// Keep the other adapter fixtures, while letting the built-in Pi run in process.
	process.env.RETAINNOTE_E2E_REAL_PI = '1';
}

const port = Number(process.env.E2E_PORT ?? 4400);
// The editor bundled as the other dependencies are (milkdown-source.mjs): a page loads in some 400 requests, not 1000.
// E2E_MILKDOWN_SOURCE=1: as the author's own server has it (from its source), to measure that.
if (process.env.E2E_MILKDOWN_SOURCE !== '1') process.env.RETAINNOTE_MILKDOWN_BUNDLED = '1';
// The terminal's shell without the author's own startup files (ZDOTDIR, for zsh): a conda or a prompt theme there took
// it ten seconds and more to start with other test servers beside it, and the tests are the same on every machine.
process.env.ZDOTDIR = mkdtempSync(join(tmpdir(), 'retainnote-e2e-zsh-'));
// 剪藏网页 and the AI's web tools read the tests' stand-in for the web (src/retainnote/server/web/fixtures/fake-web.mjs), on this machine.
process.env.RETAINNOTE_WEB_ALLOW_LOCAL = '1';
// 导入其他 AI 的对话 looks for sessions in the fixtures' made-up home (packages/agents/test/fixtures), not the author's.
process.env.RETAINNOTE_SESSIONS_HOME = fileURLToPath(new URL('../../packages/agents/test/fixtures/session-home', import.meta.url));
// DeepSeek Harness (deepseek-account.mjs): a home of its own, not the author's ~/.dsh; no DeepSeek Harness.app, the
// stand-in instead (fake-agents/dsh.mjs, RETAINNOTE_DSH_PROGRAM).
process.env.DSH_HOME = `${articles}-dsh`;
process.env.DEEPSEEK_HARNESS_APP = '';
// OpenCode (opencode-program.mjs): the stand-in, never the author's (~/.opencode/bin, on the PATH): its free models would be
// asked for real.
process.env.RETAINNOTE_OPENCODE_PROGRAM ??= fileURLToPath(new URL('./fake-agents/opencode', import.meta.url));
/**
 * The editor's fork as it is: its commit and what is changed in it. Vite keys its bundle of the dependencies on the
 * lockfile, not on source linked in (the fork's), so a change to the fork was not in the tests till its cache was
 * emptied by hand: kept by this instead, bundled again when it changes.
 */
function forkStamp() {
	const fork = join(repository, 'third_party', 'milkdown');
	try {
		return createHash('sha1')
			.update(execFileSync('git', ['-C', fork, 'rev-parse', 'HEAD']))
			.update(execFileSync('git', ['-C', fork, 'diff', 'HEAD'], { maxBuffer: 64 * 1024 * 1024 }))
			.digest('hex')
			.slice(0, 10);
	} catch {
		return 'npm';
	}
}
// Its own Vite cache too, kept between runs so that only the first one waits for the dependencies to be bundled.
// One per port: servers run side by side (playwright.config.ts), and two bundling into one cache would clash; and one
// per state of the fork (the ones of before taken away).
const cacheName = `.vite-e2e-retainnote-${port}-${forkStamp()}`;
for (const name of readdirSync(join(repository, 'node_modules'))) {
	if ((name === `.vite-e2e-retainnote-${port}` || name.startsWith(`.vite-e2e-retainnote-${port}-`)) && name !== cacheName) rmSync(join(repository, 'node_modules', name), { recursive: true, force: true });
}
const vite = { cacheDir: join(repository, 'node_modules', cacheName), ...(isolated ? { server: { fs: { allow: [root, repository] } } } : {}) };
// The RetainNote's own server (src/retainnote/serve.mjs), as RetainNote.app runs it.
// The sources, as the tests change them; the built RetainNote when asked (RETAINNOTE_CLIENT=built, docs/development.md).
const reviewFixture = piFixture && process.env.E2E_RULE_REVIEW_TOKEN;
const reviewPipe = reviewFixture ? new PassThrough() : null;
const review = reviewPipe ? desktopReview(reviewPipe) : undefined;
if (reviewPipe) reviewPipe.write('retainnote-review ' + reviewFixture + '\n');
const server = await startRetainNote({ root, port, logLevel: 'warn', strictPort: true, desktopReview: review, client: ownEnv('CLIENT') === 'built' ? 'built' : 'dev', vite }).then((started) => ({ stop: started.close }));
console.log(`retainnote e2e server on http://localhost:${port}, articles in ${articles}${isolated ? `, root ${root}` : ''}`);

const stop = async () => {
	await server.stop();
	rmSync(articles, { recursive: true, force: true });
	if (piFixture) rmSync(articles + '-pi', { recursive: true, force: true });
	if (isolated) rmSync(join(root, '..'), { recursive: true, force: true });
	process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
