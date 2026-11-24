// 多 agent 群聊的 demo：几个 pi（经 ACP，和 RetainNote 的 AI 面板一样起）在一个群里，@ 谁谁答，它们之间也能 @ 着转交。
// 跑：node demos/multi-agent/server.mjs（PORT 默认 4390），开 http://127.0.0.1:4390。
// --fake：不起 AI，用写好的回答（看界面、不花钱）。
// AI 在一个临时文件夹里干活（不是笔记），用 pi 在这台机器上自己的设置（~/.pi，现在是 Claude Haiku）。

import { mkdtemp, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { AgentSessions } from '@blog/agents/agent-sessions.mjs';

import { GroupChat } from './group.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const binFolder = join(here, '..', '..', 'node_modules', '.bin');
const port = Number(process.env.PORT ?? 4390);
const fake = process.argv.includes('--fake');

const ROLES = [
	{ name: '主持', role: '弄清作者要什么，把事分给合适的人，最后汇总成一个结论。自己不做细的计算。' },
	{ name: '计算', role: '计算化学方法和数值：选方法和基组、估算、需要时在工作目录里写一小段 Python 算出来。' },
	{ name: '审稿', role: '挑毛病：核对别人的说法和数字，指出不确定、需要文献或更高精度方法才能确定的地方。' },
];

/** A member that is a pi conversation of its own: asked, it says the turn's words as they come; resolves with them. */
function piMember(session, { name, role }) {
	return {
		name,
		role,
		ask(text, follow) {
			return new Promise((resolve, reject) => {
				const mine = new Set();
				const tools = new Set();
				let running = false;
				const stop = session.subscribe((event) => {
					if (event.type === 'item' && event.item.kind === 'message' && !mine.has(event.item.id)) {
						mine.add(event.item.id);
						follow({ text: (mine.size > 1 ? '\n\n' : '') + event.item.text });
					} else if (event.type === 'append' && mine.has(event.id)) {
						follow({ text: event.text });
					} else if (event.type === 'item' && event.item.kind === 'tool' && event.item.title && !tools.has(event.item.id)) {
						tools.add(event.item.id);
						follow({ tool: event.item.title });
					} else if (event.type === 'item' && event.item.kind === 'permission' && !event.item.chosen) {
						// A demo: whatever it asks to do in its own folder, yes.
						const allow = event.item.options.find((option) => option.kind === 'allow_once') ?? event.item.options[0];
						if (allow) session.answer(event.item.id, allow.optionId);
					} else if (event.type === 'session') {
						if (event.session.state === 'running') running = true;
						else if (running && ['idle', 'failed', 'closed'].includes(event.session.state)) {
							stop();
							const words = session.items.filter((item) => mine.has(item.id)).map((item) => item.text).join('\n\n');
							if (event.session.state === 'idle') resolve(words);
							else reject(new Error(event.session.error || event.session.state));
						}
					}
				});
				try {
					session.prompt(text);
				} catch (error) {
					stop();
					reject(error);
				}
			});
		},
	};
}

/** A member answering from a script, for --fake. */
function fakeMember({ name, role }) {
	const scripts = {
		主持: (text) => (text.includes('回音') ? '汇总：H₂ 在 HF/cc-pVDZ 下约 −1.129 Eh；审稿认为 HF 缺电子相关，键能要 CCSD(T) 才可信。' : '我分一下：\n@计算 估一下 H₂ 在 HF/cc-pVDZ 下的总能量\n@审稿 这个问题用 HF 够不够？'),
		计算: () => 'HF/cc-pVDZ 下 H₂ 总能量约 −1.1287 Eh（R = 0.74 Å）。',
		审稿: () => '总能量看个大概可以；要键能的话 HF 缺电子相关，误差会很大，至少 MP2，最好 CCSD(T)。',
	};
	return {
		name,
		role,
		async ask(text, follow) {
			const answer = scripts[name](text);
			for (const piece of answer.match(/.{1,6}/gsu) ?? []) {
				await new Promise((done) => setTimeout(done, 40));
				follow({ text: piece });
			}
			return answer;
		},
	};
}

const sessions = fake ? null : new AgentSessions({ binFolder });
let members;
if (fake) {
	members = ROLES.map(fakeMember);
} else {
	const cwd = await mkdtemp(join(tmpdir(), 'multi-agent-demo-'));
	const agent = { id: 'pi', name: 'pi', acp: 'pi-acp' };
	const env = { PI_ACP_PI_COMMAND: join(binFolder, 'pi'), PI_OFFLINE: '1' };
	console.log(`[demo] 工作目录 ${cwd}，起 ${ROLES.length} 个 pi…`);
	const started = await Promise.all(ROLES.map(() => sessions.start({ agent, cwd, env, listed: false })));
	members = ROLES.map((role, at) => piMember(started[at], role));
}
const group = new GroupChat(members);

const followers = new Set();
group.subscribe((event) => {
	for (const reply of followers) reply.write(`data: ${JSON.stringify(event)}\n\n`);
});

const page = await readFile(join(here, 'index.html'), 'utf8');
const server = createServer(async (request, reply) => {
	if (request.method === 'GET' && request.url === '/') {
		reply.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
		return reply.end(page);
	}
	if (request.method === 'GET' && request.url === '/members') {
		reply.writeHead(200, { 'content-type': 'application/json' });
		return reply.end(JSON.stringify({ members: members.map(({ name, role }) => ({ name, role })), fake }));
	}
	if (request.method === 'GET' && request.url === '/events') {
		reply.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
		for (const entry of group.entries) reply.write(`data: ${JSON.stringify({ type: 'entry', entry })}\n\n`);
		followers.add(reply);
		request.on('close', () => followers.delete(reply));
		return;
	}
	if (request.method === 'POST' && request.url === '/say') {
		let body = '';
		for await (const chunk of request) body += chunk;
		const text = String(JSON.parse(body || '{}').text ?? '').trim();
		if (!text) {
			reply.writeHead(400);
			return reply.end();
		}
		void group.say(text).catch((error) => console.warn(`[demo] ${error.message}`));
		reply.writeHead(202);
		return reply.end();
	}
	reply.writeHead(404);
	reply.end();
});
server.listen(port, '127.0.0.1', () => console.log(`[demo] http://127.0.0.1:${port}${fake ? '（--fake）' : ''}`));

const quit = () => {
	sessions?.closeAll();
	server.close();
	process.exit(0);
};
process.on('SIGINT', quit);
process.on('SIGTERM', quit);
