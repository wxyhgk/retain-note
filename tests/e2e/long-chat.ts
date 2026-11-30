import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A long conversation of before kept in the tests' chats/, each turn as a real one is: its record (times, model, what it
 * used; none, `kept` false), a long thought, six steps (reads, commands with output; or `steps`), an edit every fifth turn, an answer with formulas, a
 * table and code. Its last answer says 第 {turns-1} 个回答. Updated now: among the latest in the list of conversations.
 */
export function richConversation(id: string, title: string, turns: number, { kept = true, steps = 6 }: { kept?: boolean; steps?: number } = {}): void {
	const items: object[] = [];
	const at0 = Date.parse('2026-11-17T04:00:00.000Z');
	const table = `| 构象 | 能量 | ΔE |\n|---|---|---|\n${Array.from({ length: 6 }, (_, at) => `| c${at} | -76.40${at} | ${(at * 0.37).toFixed(2)} |`).join('\n')}\n`;
	for (let turn = 0; turn < turns; turn += 1) {
		const start = at0 + turn * 60_000;
		const record = { startedAt: start, endedAt: start + 42_000, ended: 'done', agent: { id: 'claude', name: 'Claude' }, model: { value: 'small', name: 'Small' }, usage: { input: 800, output: 420, cacheRead: 11200, cacheWrite: 0, tokens: true, cost: { amount: 0.012, currency: 'USD' } } };
		// Not kept (`kept` false): said before turns were (2026-11-25), its stretches each a line of their own.
		items.push({ kind: 'user', id: `u${turn}`, text: `第 ${turn} 个问题：帮我看看这个构象的能量`, context: { article: null, selection: null, mentions: [] }, ...(kept ? { turn: record } : {}) });
		items.push({ kind: 'thought', id: `t${turn}`, text: Array.from({ length: 25 }, (_, at) => `想法第 ${at + 1} 行：先看看这一步要做什么。`).join('\n') });
		for (let step = 0; step < steps; step += 1) {
			const read = step % 2 === 0;
			items.push({ kind: 'tool', id: `c${turn}-${step}`, toolKind: read ? 'read' : 'execute', title: read ? `Read chapter-${step}.md` : `xtb run-${turn}-${step}.xyz`, status: 'completed', locations: read ? [{ path: `/tmp/chapter-${step}.md` }] : [], content: read ? [] : [{ type: 'content', content: { type: 'text', text: 'cycle energy\n'.repeat(30) } }], rawInput: read ? { file_path: `/tmp/chapter-${step}.md` } : { command: `xtb run-${turn}-${step}.xyz` }, output: '', exitCode: read ? null : 0, startedAt: start + step * 1000, endedAt: start + step * 1000 + 800 });
		}
		if (turn % 5 === 0) items.push({ kind: 'tool', id: `e${turn}`, toolKind: 'edit', title: 'Edit index.md', status: 'completed', locations: [{ path: '/tmp/index.md' }], content: [{ type: 'diff', path: '/tmp/index.md', oldText: '旧的一行\n'.repeat(5), newText: '新的一行\n'.repeat(7) }], rawInput: {}, output: '', exitCode: null });
		items.push({ kind: 'message', id: `m${turn}`, text: `第 ${turn} 个回答：能量 $E = \\langle \\Psi | \\hat H | \\Psi \\rangle$。\n\n$$\\Delta G = \\Delta H - T\\Delta S$$\n\n${table}\n\`\`\`python\nprint(${turn})\n\`\`\`\n\n${'说明这一步做了什么。'.repeat(10)}` });
	}
	const folder = join(`${process.env.RETAINNOTE_BLOG_DIR}-chats`, id);
	mkdirSync(join(folder, 'ai'), { recursive: true });
	writeFileSync(join(folder, 'index.md'), `---\ntitle: '${title}'\npubDate: '2026-11-17'\ndraft: true\n---\n`);
	writeFileSync(join(folder, 'ai', 'conversation.json'), JSON.stringify({ id, agent: { id: 'claude', name: 'Claude' }, acpSessionId: null, cwd: '/tmp', slug: null, title, named: true, created: '2026-11-17T04:00:00.000Z', updated: new Date().toISOString(), service: null, configOptions: [], items }));
}

