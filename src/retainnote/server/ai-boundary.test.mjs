import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * The AI side and the main side (docs/plans/agent-process.md): each uses the other only through what is meant for it
 * (ai/assemble.mjs's MainSide, the AI side it returns), so that the AI can be given a process of its own. Here, by what
 * each file imports: the AI side imports of the rest only shared pieces (no state of their own: a helper, a settings
 * file's class), and the main side imports nothing of the AI side but what is named below, each with why.
 */

const root = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const server = 'src/retainnote/server';

/** The AI routes (routes/ai-index.mjs lists them), and the addresses they answer. */
const aiRoutes = new Set([
	`${server}/core/ai-prefixes.mjs`,
	...[...readFileSync(join(root, server, 'routes/ai-index.mjs'), 'utf8').matchAll(/from '\.\/([a-z-]+\.mjs)'/gu)].map((match) => `${server}/routes/${match[1]}`),
	`${server}/routes/ai-index.mjs`,
]);

/** The AI side: its folders, its routes, and the capabilities it registers that are kept with the others. */
function isAi(path) {
	return path.startsWith(`${server}/ai/`) || path.startsWith(`${server}/notify/`) || path.startsWith('packages/agents/') || aiRoutes.has(path)
		|| path === `${server}/capabilities/files.mjs` || path === `${server}/capabilities/settings.mjs`;
}

/** Of the main side, what the AI side may import: shared pieces, with no state of their own. */
const SHARED_FOR_AI = new Map([
	[`${server}/core/notice-policy.mjs`, 'notice settings and upload limits shared with capability validation'],
	[`${server}/api.mjs`, 'the API router and its helpers, each process its own'],
	[`${server}/refusal.mjs`, 'an error with its HTTP status'],
	[`${server}/rpc.mjs`, 'how the two processes ask each other'],
	[`${server}/program-env.mjs`, 'the environment of a program run for an AI, the same on both sides'],
	[`${server}/project-root.mjs`, 'the stateless package root resolver shared by the desktop server and its AI entry'],
	[`${server}/capabilities/remote-package.mjs`, 'a package described as data, run where it was registered'],
	[`${server}/routes/index.mjs`, 'the RetainNote typedef only (JSDoc)'],
	[`${server}/capabilities/registry.mjs`, 'CapabilityError, and the registry’s type (JSDoc); the registry itself is the main side’s, given in MainSide'],
	[`${server}/files/atomic-write.mjs`, 'writing a file whole'],
	[`${server}/files/file-repository.mjs`, 'the pages’ files read from disk, no state'],
	[`${server}/articles/attached-names.mjs`, 'the names of a page’s files, for an AI’s context, no state'],
	[`${server}/drive/drive.mjs`, 'the drive’s type (JSDoc) and DriveNotChosen; given in MainSide'],
	[`${server}/own-names.mjs`, 'the RETAINNOTE_ environment names'],
	[`${server}/on-this-machine.mjs`, 'whether an address is this machine’s'],
	[`${server}/day-and-cut.mjs`, 'the day’s start, text cut short'],
	[`${server}/locale-settings.mjs`, 'a settings file’s class'],
	[`${server}/appearance-settings.mjs`, 'a settings file’s class'],
	[`${server}/plugin-settings.mjs`, 'a settings file’s class'],
	[`${server}/semantic/embedding-settings.mjs`, 'a settings file’s class'],
	[`${server}/articles/page-lock.mjs`, 'a page’s lock, a file both processes take'],
	[`${server}/articles/to-review.mjs`, 'filesByPage, a function of a turn’s changes; ToReview itself is in MainSide'],
	[`${server}/mods/mods-capability.mjs`, 'modsApprovalTitle and modsLeave: how a mod change is asked of the author'],
	[`${server}/system/shell-audit.mjs`, 'appends what the AIs’ commands did to a file of its own'],
	[`${server}/system/reveal.mjs`, 'shows a file in Finder'],
	[`${server}/web/web-clip.mjs`, 'a web page read as Markdown'],
	[`${server}/web/web-search.mjs`, 'a web search'],
]);

/** Of the AI side, what the main side may import (besides where the two are put together, below). */
const SHARED_FOR_MAIN = new Map([
	['packages/agents/attachments.mjs', 'a conversation’s files opened from its folder on disk'],
	[`${server}/ai/ai-vision.mjs`, 'a picture read by the model of 设置 › AI (routes/ai.mjs), no state'],
	[`${server}/ai/conversation-handle.mjs`, 'the shape of a conversation as the main side sees it (JSDoc)'],
	[`${server}/core/ai-prefixes.mjs`, 'the AI’s addresses, to pass them on to its process'],
]);

/** Where the two are put together: only these import the AI side as a whole. */
const PUT_TOGETHER = new Set([`${server}/modules/ai.mjs`, `${server}/routes/index.mjs`]);

function files(folder) {
	return readdirSync(join(root, folder)).flatMap((name) => {
		const path = `${folder}/${name}`;
		if (statSync(join(root, path)).isDirectory()) return name === 'templates' || name === 'test' ? [] : files(path);
		return path.endsWith('.mjs') && !path.includes('.test.') ? [path] : [];
	});
}

/** What `file` imports of the project (relative, @blog/), comments left out, JSDoc's `import('…')` in. */
function imports(file) {
	const text = readFileSync(join(root, file), 'utf8');
	const found = [];
	for (const match of text.matchAll(/(?:^|\n)\s*(?:import|export)[^'"\n;]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/gu)) {
		const spec = match[1] ?? match[2];
		if (spec.startsWith('.')) found.push(relative(root, resolve(dirname(join(root, file)), spec)).replaceAll('\\', '/'));
		else if (spec.startsWith('@blog/')) found.push(`packages/${spec.slice('@blog/'.length)}`);
	}
	return found;
}

const everything = [...files(server), ...files('packages/agents'), 'src/plugins/retainnote-dev.mjs'];

test('the AI side imports of the main side only shared pieces, each named with why', () => {
	const wrong = [];
	for (const file of everything.filter(isAi)) {
		for (const target of imports(file)) {
			if (isAi(target) || !target.startsWith(`${server}/`) || SHARED_FOR_AI.has(target)) continue;
			wrong.push(`${file} → ${target}`);
		}
	}
	assert.deepEqual(wrong, [], 'the AI side uses the main side through MainSide (ai/assemble.mjs), or a shared piece added to SHARED_FOR_AI with why');
});

test('the main side imports nothing of the AI side but where the two are put together, and shared pieces named with why', () => {
	const wrong = [];
	for (const file of everything.filter((path) => !isAi(path) && !PUT_TOGETHER.has(path))) {
		for (const target of imports(file)) {
			if (isAi(target) && !SHARED_FOR_MAIN.has(target)) wrong.push(`${file} → ${target}`);
		}
	}
	assert.deepEqual(wrong, [], 'the main side uses the AI side through what ai/assemble.mjs returns (aiSide, aiEvents), or a shared piece added to SHARED_FOR_MAIN with why');
});

test('each shared piece named is still imported (one no longer is: taken off the list)', () => {
	const used = new Set(everything.flatMap((file) => imports(file).map((target) => `${isAi(file) ? 'ai' : 'main'}:${target}`)));
	assert.deepEqual([...SHARED_FOR_AI.keys()].filter((path) => !used.has(`ai:${path}`)), []);
	assert.deepEqual([...SHARED_FOR_MAIN.keys()].filter((path) => !used.has(`main:${path}`)), []);
});
