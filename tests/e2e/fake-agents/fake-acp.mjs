// A stand-in for an agent's ACP adapter (the AI panel's browser tests): an agent that thinks a little, says what it
// will do, asks leave to run a command, runs it (or not) and says how it went, with a plan; told 「慢」 it goes on
// until it is stopped (or, as Claude Code, told something in between); told 「退出」 it exits; told 「环境」 it says the
// service it was started for; told 「问我」 it asks a question (a form); told 「写文件 a.md：…」 it writes the file
// where it works; given pictures, it counts them; a slash command it says back; asked to make a note of a
// conversation (整理成笔记), it writes one; told 「整段」, its answer in one piece; told 「花点钱」 (a 子 AI's task), it says what it cost;
// told 「两处写文件 <where it works> <in the notes>：…」 it writes both; told 「派给 <AI>：<任务>」, it delegates the task by the RetainNote MCP it was given (delegate_to_agent), waits for it
// (get_delegation_status) and says what came back; told 「改装工具 mods_write <base64 JSON>」, it calls that tool of the
// RetainNote MCP (改装) and says what it gave back. Its options: a mode, a model and how hard it thinks; its commands: /compact, /review.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(new URL('../../../package.json', import.meta.url));
// Where its file tools write a note's file, as an agent told the notes' folder does (its conversation works in an empty
// folder of its own since 4ee4fd75: what it wrote there was never in the notes). Only a browser test's notes
// (RETAINNOTE_BLOG_DIR), never found any other way (the author's); where it works when there are none.
const inNotes = (name) => join(process.env.RETAINNOTE_BLOG_DIR || process.cwd(), name);
const { agent, ndJsonStream, PROTOCOL_VERSION, RequestError } = await import(pathToFileURL(require.resolve('@agentclientprotocol/sdk')).href);

// As pi (pi-acp): models of several services, `service/model`. As DeepSeek Harness (started as `dsh --profile acp`:
// fake-agents/dsh.mjs; the test server gives every agent a DSH_HOME, so not by that): grouped by provider, each
// `["provider","model"]`, the API key's route first (as dsh's default).
const asPi = Boolean(process.env.PI_ACP_PI_COMMAND);
/** 回答折叠's sample answer (折叠样张). */
const FOLD_SAMPLE = "好的！下面是 Hartree-Fock 方法的简要说明：\n\nHartree-Fock（HF）方法把多电子波函数近似成一个 Slater 行列式。如果把电子之间的相互作用平均化，每个电子就只感受到其他电子的平均场，因此问题可以化成一组单电子方程。这是量子化学里最基础的近似，后面的方法都从它出发。它忽略了电子之间的瞬时关联，所以算出的能量总是偏高。偏高的那一部分叫做相关能。\n\n## 能量怎么算\n\nHF 能量是这个行列式下哈密顿量的期望值，变分原理保证这个能量不低于真实的基态能量，所以能量越低越好：\n\n$$\nE_{\\mathrm{HF}} = \\langle \\Phi | \\hat H | \\Phi \\rangle\n$$\n\n由于轨道依赖于平均场，而平均场又依赖于轨道，所以必须用自洽场（SCF）迭代求解。每一步用上一步的轨道构造 Fock 矩阵 $F$，对角化得到新的轨道，直到能量变化小于阈值。收敛慢的时候可以加阻尼或者用 DIIS 外推。\n\n- **Fock 算符**：包含动能、核吸引、库仑项 $J$ 和交换项 $K$。交换项来自波函数的反对称性，没有经典对应。它只作用在自旋相同的电子之间。\n- **基组**：轨道用有限的基函数展开。基组越大，结果越接近 HF 极限，但计算量大约随基函数数目的四次方增长。实际计算常先用小基组试跑，再换大基组。\n- **收敛**：一般要求能量变化小于 $10^{-8}$ Hartree。密度矩阵的变化也要足够小。两个条件都满足才算收敛。\n\n## 跑一个例子\n\n用 [PySCF](https://pyscf.org) 算氢分子只要几行代码，脚本在 `work/h2_scf.py`，下面是完整的输入：\n\n```python\nfrom pyscf import gto, scf\nmol = gto.M(atom='H 0 0 0; H 0 0 0.74', basis='cc-pvdz')\nprint(scf.RHF(mol).kernel())\n```\n\n不同基组下的能量对比如下，可以看到基组越大能量越低：\n\n| 基组 | 能量 / Hartree |\n| --- | --- |\n| STO-3G | -1.117 |\n| cc-pVDZ | -1.129 |\n\n希望对你有帮助！如果还需要，我可以继续讲 post-HF 方法。";

const asDsh = process.argv.includes('--profile') && process.argv.includes('acp');
const dshModel = (provider, model) => ({ value: JSON.stringify([provider, model]), name: model });
const DSH_GROUPS = [
	{ group: 'deepseek-official', name: 'DeepSeek', options: [dshModel('deepseek-official', 'deepseek-v4-flash')] },
	{ group: 'deepseek-account', name: 'DeepSeek Account', options: [dshModel('deepseek-account', 'deepseek-v4-pro'), dshModel('deepseek-account', 'deepseek-v4-flash')] },
];
// As OpenCode (fake-agents/opencode, `opencode acp`): its free models, as OpenCode offers them signed in to nothing;
// after them, some had through gateways, named as OpenCode names them (`service/Name`): whose each is, for the menu's logos.
const asOpenCode = process.env.FAKE_ACP_AS === 'opencode';
const OPENCODE_MORE = [
	{ value: 'opencode/nemotron-3-super-free', name: 'Nemotron 3 Super Free' },
	{ value: 'opencode/hy4-free', name: 'Hy4' },
	{ value: 'opencode/ember-1', name: 'Ember 1' },
	{ value: 'cloudflare-ai-gateway/muse-spark', name: 'cloudflare-ai-gateway/Muse Spark' },
	{ value: 'cloudflare-ai-gateway/beam', name: 'cloudflare-ai-gateway/Beam' },
	{ value: 'cloudflare-ai-gateway/mistral-large-3', name: 'cloudflare-ai-gateway/Mistral Large 3 Instruct 2512 Preview' },
	{ value: 'openrouter/meta-llama/llama-4-maverick', name: 'openrouter/Llama 4 Maverick' },
];
// 排版样张: an answer with one of each thing an answer is drawn with (what the AI says).
/** An answer with drawings (画示意图): `<<pause>>` is where it stops a while when asked to be slow. */
const DRAWINGS = [
	'见https://example.com/a。然后看https://example.com/b和https://example.org/c。',
	'',
	'```svg',
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 80"><title>两个圆</title><circle cx="40" cy="40" r="28" fill="none" stroke="#222" stroke-width="4"/><path d="M80 40 H140" stroke="#111" stroke-width="4"/></svg>',
	'```',
	'',
	'流程：',
	'',
	'```mermaid',
	'graph LR',
	'  A[输入] --> B{收敛?}<<pause>>',
	'  B -- 是 --> C[输出]',
	'  B -- 否 --> A',
	'```',
	'',
	'```mermaid',
	'graph LR',
	'  A[没关上 --> -->',
	'```',
	'',
	'画完了。',
].join('\n');

const PROSE_SAMPLE = [
	'# 排版样张：一级标题',
	'',
	'这是一段**中英文混排**的正文：Streamdown renders *Markdown* as it streams，里面有 `inline code`、[一个链接](https://example.com/)、~~删除线~~ 和 *斜体的中文*。能量写在行内：$E = mc^2$，单位 kcal/mol。',
	'',
	'第二段紧跟着第一段，看段落之间的距离。A second paragraph in English, long enough to wrap onto a few lines in a narrow panel so that the line height can be judged.',
	'',
	'## 二级标题：列表',
	'',
	'1. 准备输入文件 `water.xyz`',
	'2. 运行几何优化，看收敛：',
	'   - 能量变化小于 $10^{-6}$ Hartree',
	'   - 梯度的 **RMS** 足够小',
	'3. 看结果，写进笔记',
	'',
	'- 无序列表的第一项',
	'- 第二项，比较长的一项：密度泛函理论用电子密度代替多电子波函数，把能量写成密度的泛函。',
	'  1. 嵌套的有序一',
	'  2. 嵌套的有序二',
	'- 第三项',
	'',
	'### 三级标题：代码',
	'',
	'```python',
	'def rest_energy(mass: float, c: float = 299_792_458.0) -> float:',
	'    """Return the rest energy in joules."""',
	'    return mass * c ** 2  # 质能方程',
	'',
	'print(f"{rest_energy(1e-3):.3e} J")',
	'```',
	'',
	'```bash',
	'xtb water.xyz --opt tight --gfn 2 --chrg 0 --uhf 0 --alpb water --namespace a-very-long-namespace-that-runs-past-the-edge-of-the-panel',
	'```',
	'',
	'```ts',
	'const constants: Record<string, number> = { e: 2.718281828, pi: 3.14159 };',
	'export const named = (key: string) => constants[key] ?? Number.NaN;',
	'```',
	'',
	'```',
	'没有写语言的代码块',
	'```',
	'',
	'#### 四级标题：表格',
	'',
	'| 方法 | 基组 | 能量 (Hartree) | 用时 | 备注 |',
	'|---|---|---:|---:|---|',
	'| B3LYP | 6-31G(d) | -76.408 | 12 s | 常用的杂化泛函 |',
	'| ωB97X-D | def2-TZVP | -76.437 | 48 s | 带色散校正，适合非共价相互作用 |',
	'| CCSD(T) | cc-pVTZ | -76.332 | 15 min | 金标准，但很贵：计算量随体系增大按七次方增长，只适合小分子 |',
	'',
	'| 条件 | 值 |',
	'|---|---|',
	'| 温度 | 298.15 K |',
	'| 压力 | 1 atm |',
	'',
	'> 引用：好的排版让人愿意读下去。',
	'> Typography is what language looks like.',
	'',
	'---',
	'',
	'块公式：',
	'',
	'$$',
	'\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}',
	'$$',
	'',
	'阿司匹林的结构：',
	'',
	'```smiles',
	'CC(=O)Oc1ccccc1C(=O)O',
	'```',
	'',
	'最后一段，收尾。**结论**：排版好了，读起来就顺。',
].join('\n');
// As Codex (fake-agents/codex-acp): OpenAI's models, and the one its config names (CODEX_CONFIG, a service of
// RetainNote's: server/ai/ai-services.mjs) when that is not one of them; a model it does not know refused, as
// codex-acp refuses it. Told anything with a service given (MODEL_PROVIDER), it asks the service's Responses API, as
// Codex does, and says what came back.
const asCodex = process.env.FAKE_ACP_AS === 'codex';
const codexConfig = asCodex && process.env.CODEX_CONFIG ? JSON.parse(process.env.CODEX_CONFIG) : null;
const CODEX_MODELS = [{ value: 'gpt-5.5', name: 'GPT-5.5' }, { value: 'gpt-5.4-mini', name: 'GPT-5.4-Mini' }];
// As OpenCode on a service of RetainNote's (OPENCODE_CONFIG_CONTENT: server/ai/ai-services.mjs): its free models and the
// provider's, beginning on the one its config names. As pi on one (RETAINNOTE_PI_SERVICE): beginning on the model named
// (RETAINNOTE_PI_MODEL), its provider registered there (as pi-agent.mjs does in the RetainNote).
const opencodeConfig = asOpenCode && process.env.OPENCODE_CONFIG_CONTENT ? JSON.parse(process.env.OPENCODE_CONFIG_CONTENT) : null;
const opencodeProvider = opencodeConfig?.provider?.retainnote ?? null;
const OPENCODE_SERVICE = opencodeProvider ? Object.keys(opencodeProvider.models ?? {}).map((id) => ({ value: `retainnote/${id}`, name: id })) : [];
const PI_SERVICE = asPi && process.env.RETAINNOTE_PI_MODEL ? [{ value: process.env.RETAINNOTE_PI_MODEL, name: process.env.RETAINNOTE_PI_MODEL }] : [];
const MODELS = asCodex
	? [...(codexConfig?.model && !CODEX_MODELS.some((model) => model.value === codexConfig.model) ? [{ value: codexConfig.model, name: codexConfig.model }] : []), ...CODEX_MODELS]
	: asDsh
	? DSH_GROUPS.flatMap((group) => group.options)
	: asOpenCode
		? [...OPENCODE_SERVICE, { value: 'opencode/mimo-v2.6-flash-free', name: 'MiMo V2.6 Flash Free' }, { value: 'opencode/big-pickle', name: 'Big Pickle' }, ...OPENCODE_MORE]
		: asPi
		? [...PI_SERVICE, { value: 'other/one', name: 'other/one' }, { value: 'deepseek/deepseek-flash', name: 'deepseek/deepseek-flash' }, { value: 'deepseek/deepseek-v4-pro', name: 'deepseek/deepseek-v4-pro' }]
		: [{ value: 'small', name: 'Small' }, { value: 'large', name: 'Large' }];
const options = () => [
	{ id: 'mode', name: 'Mode', category: 'mode', type: 'select', currentValue: state.mode, options: [{ value: 'default', name: 'Manual' }, { value: 'plan', name: 'Plan' }] },
	{ id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: state.model, options: asDsh ? DSH_GROUPS : MODELS },
	{ id: 'thought_level', name: 'Thinking', category: 'thought_level', type: 'select', currentValue: state.thought_level, options: [{ value: 'low', name: 'Low' }, { value: 'medium', name: 'Medium' }, { value: 'high', name: 'High' }] },
];
const state = { mode: 'default', model: opencodeConfig?.model ?? MODELS[0].value, thought_level: 'medium', turns: 0 };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const recordSession = (method, { cwd, mcpServers }) => {
	state.mcpServers = mcpServers ?? [];
	if (process.env.FAKE_ACP_SESSION_LOG) {
		appendFileSync(process.env.FAKE_ACP_SESSION_LOG, JSON.stringify({ method, cwd, mcpServers }) + '\n');
	}
};

/**
 * The RetainNote MCP it was given (session/new's mcpServers), started as an agent starts it, for `work(call)`: `call(name,
 * args)` calls one of its tools (its result; an error thrown with its message).
 */
async function withMcp(work) {
	const server = (state.mcpServers ?? []).find((entry) => entry.name === 'retainnote');
	if (!server) throw new Error('没有 RetainNote MCP');
	const child = spawn(server.command, server.args, { env: { ...process.env, ...Object.fromEntries((server.env ?? []).map(({ name, value }) => [name, value])) }, stdio: ['pipe', 'pipe', 'inherit'] });
	const waiting = new Map();
	let buffer = '';
	child.stdout.on('data', (chunk) => {
		buffer += chunk;
		for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
			const line = buffer.slice(0, at);
			buffer = buffer.slice(at + 1);
			if (!line.trim()) continue;
			const message = JSON.parse(line);
			waiting.get(message.id)?.(message);
			waiting.delete(message.id);
		}
	});
	let next = 0;
	const ask = (method, params = {}) => new Promise((resolve) => {
		next += 1;
		waiting.set(next, resolve);
		child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: next, method, params })}\n`);
	});
	const call = async (name, args) => {
		const { result, error } = await ask('tools/call', { name, arguments: args });
		if (error) throw new Error(error.message);
		if (result.isError) throw new Error(result.structuredContent?.error?.message ?? result.content?.[0]?.text ?? 'error');
		return result;
	};
	try {
		await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake', version: '1' } });
		call.tools = (await ask('tools/list')).result.tools;
		return await work(call);
	} finally {
		child.kill();
	}
}

/**
 * Each of `tasks` delegated by the RetainNote MCP (as Claude Code would: a delegate_to_agent call each, its answer the
 * task's id), then waited for (get_delegation_status; a paid AI waits for the author's yes), what each said back.
 * `step(id, update)`: each call told as a tool call of the turn.
 */
function delegateByMcp(tasks, step) {
	return withMcp(async (call) => {
		if (!call.tools.some((tool) => tool.name === 'delegate_to_agent')) throw new Error('没有 delegate_to_agent 工具');
		const ids = [];
		for (const [index, { agentId, task }] of tasks.entries()) {
			const id = `delegate-${state.turns}-${index}`;
			await step(id, { sessionUpdate: 'tool_call', toolCallId: id, title: 'mcp__retainnote__delegate_to_agent', kind: 'other', status: 'in_progress', rawInput: { agentId, task, idempotencyKey: `fake-${process.pid}-${state.turns}-${index}` } });
			try {
				const started = await call('delegate_to_agent', { agentId, task, idempotencyKey: `fake-${process.pid}-${state.turns}-${index}` });
				ids.push(started.structuredContent?.taskId);
				await step(id, { sessionUpdate: 'tool_call_update', toolCallId: id, status: 'completed', content: [{ type: 'content', content: { type: 'text', text: started.content?.[0]?.text ?? '' } }] });
			} catch (error) {
				await step(id, { sessionUpdate: 'tool_call_update', toolCallId: id, status: 'failed', content: [{ type: 'content', content: { type: 'text', text: error.message } }] });
				throw error;
			}
		}
		const waitId = `wait-${state.turns}`;
		await step(waitId, { sessionUpdate: 'tool_call', toolCallId: waitId, title: 'mcp__retainnote__get_delegation_status', kind: 'other', status: 'in_progress', rawInput: { taskIds: ids, waitMs: 5000 } });
		const over = new Map();
		for (let round = 0; round < 40 && !state.cancelled && over.size < ids.length; round += 1) {
			const status = await call('get_delegation_status', { taskIds: ids.filter((id) => !over.has(id)), waitMs: 5000 });
			for (const record of status.structuredContent.tasks) {
				if (['completed', 'failed', 'cancelled', 'interrupted'].includes(record.status)) over.set(record.taskId ?? record.id, record.status === 'completed' ? `子 AI 说：${record.result}` : `子 AI ${record.status}：${record.error ?? ''}`);
			}
		}
		await step(waitId, { sessionUpdate: 'tool_call_update', toolCallId: waitId, status: over.size === ids.length ? 'completed' : 'failed' });
		if (over.size < ids.length) throw new Error('等太久了');
		return ids.map((id) => over.get(id)).join('\n\n');
	});
}

const app = agent({ name: 'fake' })
	.onRequest('initialize', async () => {
		// Each adapter started, told (the tests count them).
		if (process.env.FAKE_ACP_LOG) (await import('node:fs')).appendFileSync(process.env.FAKE_ACP_LOG, `${process.pid}\n`);
		if (process.env.FAKE_ACP_INITIALIZE_DELAY_MS) await pause(Number(process.env.FAKE_ACP_INITIALIZE_DELAY_MS));
		// As Claude Code: words taken while it works (ACP's steering extension); as pi-acp, not.
		return { protocolVersion: PROTOCOL_VERSION, agentCapabilities: { loadSession: true, promptCapabilities: { image: true } }, authMethods: [], ...(asPi ? {} : { _meta: { steering: { supported: true } } }) };
	})
	.onRequest('session/new', ({ params, client }) => {
		recordSession('session/new', params);
		const sessionId = `fake-session-${process.pid}`;
		// Its commands, once the session is there.
		setTimeout(() => void client.notify('session/update', { sessionId, update: { sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'compact', description: '压缩上下文' }, { name: 'review', description: '审一遍', input: { hint: '要审的内容' } }] } }), 50);
		return { sessionId, configOptions: options(), modes: { currentModeId: state.mode, availableModes: [{ id: 'default', name: 'Manual' }, { id: 'plan', name: 'Plan' }] } };
	})
	// Words while it works: taken into the turn going on.
	.onRequest('_session/steering', { parse: (params) => params }, ({ params }) => {
		state.steered = params.prompt.map((block) => block.text ?? '').join('');
		return { outcome: 'injected' };
	})
	// A session gone on with (after the RetainNote restarted): what was said in it told again first, as adapters do; one
	// whose id says 「gone」 is not there any more.
	.onRequest('session/load', async ({ params, client }) => {
		recordSession('session/load', params);
		if (params.sessionId.includes('gone')) throw new Error('Session not found');
		state.loaded = params.sessionId;
		await client.notify('session/update', { sessionId: params.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '（重放的历史）' } } });
		return { configOptions: options() };
	})
	.onRequest('session/set_config_option', ({ params }) => {
		if (asCodex && params.configId === 'model' && !MODELS.some((model) => model.value === params.value)) throw RequestError.invalidParams();
		state[params.configId] = params.value;
		return { configOptions: options() };
	})
	.onNotification('session/cancel', () => {
		state.cancelled = true;
	})
	.onRequest('session/prompt', async ({ params, client }) => {
		const sessionId = params.sessionId;
		const said = params.prompt.map((block) => block.text ?? '').join('');
		const pictures = params.prompt.filter((block) => block.type === 'image');
		const update = (value) => client.notify('session/update', { sessionId, update: value });
		// Said a few characters at a time, as a model streams; a long text (what it was told, said back) in larger pieces,
		// so that it takes no longer than a short one would.
		const words = async (kind, text) => {
			const size = Math.max(4, Math.ceil(text.length / 100));
			for (const piece of text.match(new RegExp(`.{1,${size}}`, 'gsu')) ?? []) {
				await update({ sessionUpdate: kind, content: { type: 'text', text: piece }, messageId: `${kind}-${said.length}` });
				await pause(5);
			}
		};
		state.cancelled = false;
		state.turns += 1;
		// Where its memory is, as it was told (told once a session: remembered, as a real agent's context keeps it).
		state.memory = /记忆：(\S+)\/ 是你跨对话的记忆文件夹/u.exec(said)?.[1] ?? state.memory;
		const run = `run-${state.turns}`;
		// The AI panel's welcome asking for its suggestions (welcome-suggestions.mjs): its JSON, of the first page and
		// conversation it was given, and of the page open if it was given one. Before what
		// is looked for in the words below: the titles it is given are of other tests' conversations (「额度用完」).
		if (said.includes('欢迎页的建议')) {
			const recent = /<recent-pages>\n- 《([^》]+)》/u.exec(said)?.[1] ?? '';
			const chat = /<recent-conversations>\n- 「([^」]+)」/u.exec(said)?.[1] ?? '';
			const open = /<open-page title="([^"]+)">/u.exec(said)?.[1] ?? '';
			const daily = recent
				? [{ label: '假 AI：理一理最近', prompt: `把《${recent}》整理成表` }, { label: '假 AI：接着聊', prompt: `接着「${chat || '上次'}」聊` }, { label: '假 AI：出个题', prompt: `就《${recent}》给我出一道题` }]
				: [];
			const page = open ? [{ label: '假 AI：讲这页', prompt: `讲讲《${open}》的思路` }, { label: '假 AI：挑错', prompt: `挑挑《${open}》的错` }] : [];
			await words('agent_message_chunk', `好的：\n\`\`\`json\n${JSON.stringify({ daily, page })}\n\`\`\``);
			return { stopReason: 'end_turn' };
		}
		if (said.startsWith('测试超出上下文')) {
			await words('agent_message_chunk', '已经读到一部分');
			await pause(1200);
			throw new RequestError(-32603, 'context_length_exceeded: maximum context length reached');
		}
		if (said.startsWith('/compact fail-test')) throw new RequestError(-32603, 'compaction failed');
		if (said.includes('退出')) process.exit(3);
		if (asCodex && process.env.MODEL_PROVIDER) {
			const provider = codexConfig.model_providers[process.env.MODEL_PROVIDER];
			const key = provider.env_key ? process.env[provider.env_key] : '';
			const asked = await fetch(`${provider.base_url}/responses`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
				body: JSON.stringify({ model: state.model, input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: said }] }], stream: true, store: false }),
			});
			const body = await asked.text();
			const answered = body.split('\n').filter((line) => line.startsWith('data:')).map((line) => JSON.parse(line.slice(5))).filter((event) => event.type === 'response.output_text.delta').map((event) => event.delta).join('');
			await words('agent_message_chunk', asked.ok ? `${provider.name} 回答：${answered}` : `${provider.name} 出错：${asked.status}`);
			return { stopReason: 'end_turn' };
		}
		// 「问服务」: the service it was started for asked, as the AI asks it (Claude Code: Anthropic's API, by its ANTHROPIC_*
		// variables; OpenCode: its provider's Chat Completions or Anthropic's), what came back said.
		if (said.includes('问服务') && (process.env.ANTHROPIC_BASE_URL || opencodeProvider)) {
			const viaOpenCode = Boolean(opencodeProvider);
			const keyOf = (value) => (typeof value === 'string' ? value.replace(/\{env:([A-Za-z0-9_]+)\}/gu, (_, name) => process.env[name] ?? '') : '');
			const chat = viaOpenCode && opencodeProvider.npm === '@ai-sdk/openai-compatible';
			const key = viaOpenCode ? keyOf(opencodeProvider.options.apiKey) : process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_API_KEY;
			const bearer = viaOpenCode ? chat : Boolean(process.env.ANTHROPIC_AUTH_TOKEN);
			const model = viaOpenCode ? String(state.model).replace(/^retainnote\//u, '') : process.env.ANTHROPIC_MODEL;
			const url = chat ? `${opencodeProvider.options.baseURL}/chat/completions` : viaOpenCode ? `${opencodeProvider.options.baseURL}/messages` : `${process.env.ANTHROPIC_BASE_URL}/v1/messages`;
			const asked = await fetch(url, {
				method: 'POST',
				headers: { 'content-type': 'application/json', ...(chat ? {} : { 'anthropic-version': '2023-06-01' }), ...(key ? (bearer ? { authorization: `Bearer ${key}` } : { 'x-api-key': key }) : {}) },
				body: JSON.stringify({ model, max_tokens: 64, messages: [{ role: 'user', content: said }] }),
			});
			const body = await asked.json().catch(() => ({}));
			const answered = chat ? body.choices?.[0]?.message?.content : body.content?.map((block) => block.text ?? '').join('');
			await words('agent_message_chunk', asked.ok ? `问到：${answered}` : `服务出错：${asked.status}`);
			return { stopReason: 'end_turn' };
		}
		// 「改装工具 mods_write <base64 JSON>」: a mods tool called by the RetainNote MCP (as Claude Code would change the
		// RetainNote itself), its arguments as given; what it gave back said (a change waits for the author's 允许).
		// As Claude Code, it asks leave for the MCP tool first (its toolName and server in _meta): the RetainNote gives it for
		// its own mods tools, asking the author itself. 「别家的改装工具」: a same-named tool of another server, asked as usual.
		const modding = /(别家的)?改装工具 (mods(?:\\?_[a-z]+)+) ([A-Za-z0-9+/=]+)/u.exec(said);
		if (modding) {
			const server = modding[1] ? 'other' : 'retainnote';
			const tool = modding[2].replaceAll('\\', '');
			const args = JSON.parse(Buffer.from(modding[3], 'base64').toString('utf8'));
			const callId = `mods-${state.turns}`;
			const title = `mcp__${server}__${tool}`;
			await update({ sessionUpdate: 'tool_call', toolCallId: callId, title, kind: 'other', status: 'pending', rawInput: args });
			const leave = await client.request('session/request_permission', {
				sessionId,
				toolCall: { toolCallId: callId, title, kind: 'other', _meta: { claudeCode: { toolName: title, mcpServer: { name: server, source: 'config' } } } },
				options: [{ optionId: 'yes', name: 'Yes', kind: 'allow_once' }, { optionId: 'always', name: 'Always', kind: 'allow_always' }, { optionId: 'no', name: 'No', kind: 'reject_once' }],
			});
			if (leave.outcome.outcome !== 'selected' || leave.outcome.optionId === 'no') {
				await update({ sessionUpdate: 'tool_call_update', toolCallId: callId, status: 'failed' });
				await words('agent_message_chunk', `${title}：没有得到允许`);
				return { stopReason: 'end_turn' };
			}
			await update({ sessionUpdate: 'tool_call_update', toolCallId: callId, status: 'in_progress' });
			if (server !== 'retainnote') {
				await update({ sessionUpdate: 'tool_call_update', toolCallId: callId, status: 'completed' });
				await words('agent_message_chunk', `${title}：允许了（${leave.outcome.optionId}）`);
				return { stopReason: 'end_turn' };
			}
			let told = '';
			try {
				const result = await withMcp((call) => call(tool, args));
				told = `改装工具回答：${JSON.stringify(result.structuredContent)}`;
				await update({ sessionUpdate: 'tool_call_update', toolCallId: callId, status: 'completed', content: [{ type: 'content', content: { type: 'text', text: JSON.stringify(result.structuredContent) } }] });
			} catch (error) {
				told = `改装工具失败：${error.message}`;
				await update({ sessionUpdate: 'tool_call_update', toolCallId: callId, status: 'failed', content: [{ type: 'content', content: { type: 'text', text: error.message } }] });
			}
			await words('agent_message_chunk', told);
			return { stopReason: 'end_turn' };
		}
		// 「派给 pi：…」 (a line each, as many as said): by the RetainNote MCP (as Claude Code would), the tasks delegated,
		// waited for, what each said told.
		const handOffs = [...said.matchAll(/派给 ([a-z0-9._-]+)：([^\n]+)/gu)].map(([, agentId, task]) => ({ agentId, task }));
		if (handOffs.length) {
			let told = '';
			try {
				told = await delegateByMcp(handOffs, (_, change) => update(change));
			} catch (error) {
				told = `委派失败：${error.message}`;
			}
			await words('agent_message_chunk', told);
			return { stopReason: 'end_turn' };
		}
		if (said.startsWith('验收漏写：')) {
			// Deliberately report success without touching any page. The panel must check independently.
			const guided = said.includes('read_page 回读保存结果') && said.includes('问答、预览、只给建议时不写入');
			await words('agent_message_chunk', guided ? '笔记已保存，核对无误。' : '本轮缺少操作指引。');
			return { stopReason: 'end_turn' };
		}
		// Only the decision is scripted. Discover and read via the conversation's MCP and write via the real CLI.
		if (said.startsWith('校对海湾观测记录')) {
			try {
				const answer = await withMcp(async (call) => {
					if (!process.env.RETAINNOTE_BLOG_DIR || call.tools.some(tool => tool.name === 'edit_page')) throw Error('需要隔离笔记和只读 MCP');
					const found = (await call('search_pages', { query: 'bay-qa-314' })).structuredContent.items;
					if (found.length !== 1 || found[0].slug !== 'bay-qa-target') throw Error('无法唯一定位测试笔记');
					const { slug } = found[0];
					const read = async () => (await call('read_page', { slug })).structuredContent.source;
					const before = await read();
					const conflict = said.startsWith('校对海湾观测记录，模拟原文过期');
					const edits = [
						{ old: '计划周三复核', new: '计划周四复核' },
						{ old: conflict ? '记录为旧值' : '记录为 13 条', new: '记录为 17 条' },
					];
					if (!before.includes(edits[0].old)) throw Error('原文不匹配');
					const { execFile } = await import('node:child_process');
					const cli = fileURLToPath(new URL('../../../bin/retainnote.mjs', import.meta.url));
					const result = await new Promise(resolve => execFile(process.execPath,
						[cli, 'edit-page', '--slug', slug, '--edits', JSON.stringify(edits)],
						{ encoding: 'utf8', env: { ...process.env, FORCE_COLOR: undefined }, windowsHide: true, timeout: 15000 },
						(error, stdout, stderr) => resolve({ error, stdout, stderr })));
					const after = await read();
					if (result.error) {
						if (conflict && after === before && /正文里没有这段/u.test(JSON.parse(result.stderr).error)) return '第二处原文已过期，整批未写入。';
						throw result.error;
					}
					if (conflict || JSON.parse(result.stdout).changed !== 2 || !edits.every(edit => after.includes(edit.new))) throw Error('回读校验失败');
					return '已通过搜索定位目标页，回读确认两处修改。';
				});
				await words('agent_message_chunk', answer);
			} catch (error) {
				await words('agent_message_chunk', '校对失败：' + error.message);
			}
			return { stopReason: 'end_turn' };
		}
		// 整理成笔记: the note made as it was told, by the `retainnote` command (the panel's RetainNote MCP only reads; an
		// AI's conversation works in its own empty folder, not in blog/), under the page it was told, the conversation it
		// was given counted. This repository's command, and only into a browser test's notes (RETAINNOTE_BLOG_DIR): a test
		// of the conversations alone has none, and the command would find the author's.
		if (said.includes('整理成一篇笔记')) {
			const parent = /parent 是 (\S+?)（/u.exec(said)?.[1];
			const body = `## 问题\n\n整理了 ${(said.match(/^【作者】/gmu) ?? []).length} 句话。\n`;
			if (process.env.RETAINNOTE_BLOG_DIR) {
				const { execFile } = await import('node:child_process');
				// Node on Windows cannot execFile the extensionless POSIX launcher.
				const cli = fileURLToPath(new URL('../../../bin/retainnote.mjs', import.meta.url));
				const slug = /新页面的 slug 必须是 (chat-[a-z0-9-]+)/u.exec(said)?.[1] ?? 'organized-note';
				const args = ['create-page', '--title', 'HF 推导笔记', '--slug', slug, '--body', body, ...(parent ? ['--parent', parent] : [])];
				const failed = await new Promise((resolve) => execFile(process.execPath, [cli, ...args], { env: process.env, encoding: 'utf8' }, (error, _stdout, stderr) => resolve(error ? stderr || error.message : '')));
				if (failed) {
					await words('agent_message_chunk', `出错：${failed}`);
					return { stopReason: 'end_turn' };
				}
			}
			await words('agent_message_chunk', '新页面是《HF 推导笔记》。');
			return { stopReason: 'end_turn' };
		}
		// Files given with it: read where the RetainNote says they are, on this machine.
		const given = said.includes('用户随这条消息给你的文件') ? [...said.matchAll(/^- (.+)$/gmu)].map((match) => match[1]).filter(isAbsolute) : [];
		if (given.length) {
			const { readFileSync } = await import('node:fs');
			await words('agent_message_chunk', given.map((path) => `读到 ${basename(path)}：${readFileSync(path, 'utf8').trim()}`).join('；'));
			return { stopReason: 'end_turn' };
		}
		if (pictures.length) {
			await words('agent_message_chunk', `看到 ${pictures.length} 张图（${pictures.map((block) => block.mimeType).join('、')}）`);
			return { stopReason: 'end_turn' };
		}
		// The model not answering at first: tried again (passing notices, as pi-agent.mjs says them), then it answers.
		if (said.includes('没回应')) {
			for (const attempt of [1, 2]) {
				await update({ sessionUpdate: 'notice', severity: 'info', title: `模型没回应，${attempt} 秒后再试（第 ${attempt}/3 次）`, description: 'server_error: The model failed to generate a response.', _meta: { retainnote: { passing: true } } });
				await pause(said.includes('一直') ? 1500 : 20);
			}
			if (said.includes('一直')) {
				await update({ sessionUpdate: 'notice', severity: 'warning', title: '试了 3 次，模型还是没回应', description: '' });
				throw new Error('server_error: The model failed to generate a response.');
			}
			await words('agent_message_chunk', '这次回应了。');
			return { stopReason: 'end_turn' };
		}
		// Its context compacted: in progress, its summary, done.
		if (said.startsWith('/compact')) {
			await update({ sessionUpdate: 'compaction_update', compactionId: 'c1', status: 'in_progress' });
			await update({ sessionUpdate: 'compaction_summary_chunk', compactionId: 'c1', content: { type: 'text', text: '之前聊了基组的选择。' } });
			await update({ sessionUpdate: 'compaction_update', compactionId: 'c1', status: 'completed' });
			await update({ sessionUpdate: 'usage_update', used: 20000, size: 200000 });
			await words('agent_message_chunk', '压缩好了。');
			return { stopReason: 'end_turn' };
		}
		// A slash command, as it came (nothing added after it).
		if (said.startsWith('/')) {
			await words('agent_message_chunk', `命令 ${said}`);
			return { stopReason: 'end_turn' };
		}
		// How much of its context is used: nearly all; what the conversation has cost so far (as Claude Code says it, the
		// whole of it each time, 0.42 a turn), and the turn's tokens with its answer (ACP's `usage`).
		if (said.startsWith('用量')) {
			state.spent = (state.spent ?? 0) + 0.42;
			await update({ sessionUpdate: 'usage_update', used: 170000, size: 200000, cost: { amount: state.spent, currency: 'USD' } });
			await words('agent_message_chunk', '用了不少。');
			return { stopReason: 'end_turn', usage: { inputTokens: 1200, outputTokens: 300, cachedReadTokens: 5000, cachedWriteTokens: 0, totalTokens: 6500 } };
		}
		// t3code group A. Gone on with after RetainNote restarted (told to check what it did first), after its usage
		// limit reset; its usage limit reached (in seconds, or hours: 很久), as Codex says it, or said as an answer as
		// Claude Code does; work left running in the background (a `sleep`, in its own process group).
		if (said.includes('RetainNote 刚才重启了')) {
			await words('agent_message_chunk', '确认过了，接着做完了');
			return { stopReason: 'end_turn' };
		}
		if (said.includes('额度已经恢复')) {
			await words('agent_message_chunk', '额度恢复后接着做完了');
			return { stopReason: 'end_turn' };
		}
		if (said.includes('额度用完')) {
			throw new RequestError(-32603, `You've hit your usage limit. Upgrade to Pro or try again in ${said.includes('很久') ? '2 hours 30 minutes' : '2 seconds'}.`);
		}
		if (said.includes('额度回答')) {
			await words('agent_message_chunk', "You've hit your 5-hour limit · resets 7:10am (Asia/Shanghai)");
			return { stopReason: 'end_turn' };
		}
		if (said.includes('后台跑')) {
			if (process.platform === 'win32') spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Start-Sleep -Seconds 12'], { stdio: 'ignore', windowsHide: true }).unref();
			else spawn('sleep', ['60'], { stdio: 'ignore' }).unref();
			await words('agent_message_chunk', '在后台跑着');
			return { stopReason: 'end_turn' };
		}
		// A turn gone wrong or stopped, gone on with (重试, 继续: @blog/agents/agent-sessions.mjs again): nothing said again.
		if (said.includes('上一次回答中途出错或被停下了')) {
			await words('agent_message_chunk', '接着做完了');
			return { stopReason: 'end_turn' };
		}
		// Refused by its service for what is in the conversation (as opencode-go refuses): from the turn that read it,
		// set off once it has said something, every request of this conversation after it; a new one (gone back
		// from, its agent started again) is not.
		const refusal = 'opencode-go API error (400): {"code":"content_policy_violation","message":"The response was filtered due to the prompt triggering our content management policy.","param":"prompt","type":"invalid_request_error"}';
		// Its words sent on as pi-agent.mjs sends them (an Error's are not: 「Internal error」).
		if (said.includes('读敏感文件')) {
			(state.refused ??= new Set()).add(sessionId);
			await words('agent_message_chunk', '去读。');
			throw new RequestError(-32603, refusal);
		}
		if (state.refused?.has(sessionId)) throw new RequestError(-32603, refusal);
		// A command that found nothing (pi's way of saying its exit: the last line of what it printed), one not there at all.
		if (said.startsWith('找一下')) {
			const said = (text) => [{ type: 'content', content: { type: 'text', text } }];
			await update({ sessionUpdate: 'tool_call', toolCallId: `grep-${state.turns}`, title: 'grep -c 黎曼 notes.md', kind: 'execute', status: 'failed', rawInput: { command: 'grep -c 黎曼 notes.md' }, content: said('0\n\nCommand exited with code 1') });
			await update({ sessionUpdate: 'tool_call', toolCallId: `nope-${state.turns}`, title: 'mail -s hi', kind: 'execute', status: 'failed', rawInput: { command: 'mail -s hi' }, content: said('zsh:1: command not found: mail\n\nCommand exited with code 127') });
			await words('agent_message_chunk', '没找到。');
			return { stopReason: 'end_turn' };
		}
		// Long work: a long thought, a run of reads (one at a time, slowly with 慢慢), another thought, a run of searches
		// (the AI panel's stuck row and runs of steps of a height of their own).
		if (said.startsWith('查很多')) {
			const gap = said.includes('慢慢') ? 250 : 0;
			const lines = (what, count) => Array.from({ length: count }, (_, at) => `${what}第 ${at + 1} 行：先看看这一步要做什么，再决定下一步。`).join('\n');
			await update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: lines('想法', 40) }, messageId: `thought-a-${state.turns}` });
			// A read and a command by turns (reads in a row would be one row: 读很多 below).
			// Slowly: more of them (a run long enough to be scrolled in while it goes on).
			for (let at = 1; at <= (gap ? 30 : 14); at += 1) {
				if (at % 2) await update({ sessionUpdate: 'tool_call', toolCallId: `read-${state.turns}-${at}`, title: `Read chapter-${at}.md`, kind: 'read', status: 'completed', locations: [{ path: `${process.cwd()}/chapter-${at}.md` }] });
				else await update({ sessionUpdate: 'tool_call', toolCallId: `read-${state.turns}-${at}`, title: `wc -l chapter-${at - 1}.md`, kind: 'execute', status: 'completed', rawInput: { command: `wc -l chapter-${at - 1}.md` } });
				if (gap) await pause(gap);
			}
			await update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: lines('再想', 30) }, messageId: `thought-b-${state.turns}` });
			for (let at = 1; at <= 8; at += 1) await update({ sessionUpdate: 'tool_call', toolCallId: `search-${state.turns}-${at}`, title: `grep 能量 ${at}`, kind: 'search', status: 'completed' });
			await words('agent_message_chunk', '查完了。');
			return { stopReason: 'end_turn' };
		}
		// A turn with work, and what it used (turns' rows, clocks and details): a thought, two reads, a little wait (with
		// 久一点: a while, for the clock at the end), an answer; its cost said apart, with the model (as Claude Code says
		// them), its tokens with its answer.
		// 计算台账 (ai-chat-tidy.spec.ts): a turn that works (a command), changes files, answers at length (bold right after a
		// Chinese stop: what 关键句 once folded into 「。****」), and says what it used.
		if (said.startsWith('计算台账')) {
			await update({ sessionUpdate: 'tool_call', toolCallId: `ledger-run-${state.turns}`, title: 'squeue -u me', kind: 'execute', status: 'completed', rawInput: { command: 'squeue -u me' } });
			// (Named anew each time: a file left by a test before, written the same, would be no change.)
			const stamp = `${Date.now()}-${state.turns}`;
			for (const name of ['ledger.md', 'ledger-notes.md']) writeFileSync(inNotes(`${stamp}-${name}`), `第 ${state.turns} 轮\n${'一行记录\n'.repeat(6)}`);
			await update({ sessionUpdate: 'tool_call', toolCallId: `ledger-write-${state.turns}`, title: 'Write ledger.md', kind: 'edit', status: 'completed', locations: [{ path: inNotes(`${stamp}-ledger.md`) }] });
			await words('agent_message_chunk', [
				'刚才看到的 **505 nm** 主要来自溶剂响应设置。把同一个二醇结构从平衡切到非平衡，峰位就变了 **66.2 nm**。这说明溶剂模型的选择对激发能影响很大，比几何上的小差别影响大得多。',
				'',
				'甲基版各自重新优化的作业 **1477、1478** 仍在跑。**571.9 nm 是固定几何的单点值**，甲基版弛豫后能否维持这个波长，还要看这两项结果。如果弛豫后波长明显移动，就要回头检查基态结构是不是找对了构象。',
				'',
				'至少说明在这套几何和溶剂设置下，二醇侧链不是得到约 570 nm 亮跃迁的必要条件。甲基版重新优化的作业仍在运行，所以目前是很好的线索，还不能说完整优化后也能复现 570 nm。刚才优化日志里出现的波长是中间步骤的值，不能当最终结果。',
			].join('\n'));
			return { stopReason: 'end_turn', usage: { inputTokens: 1_200_000, outputTokens: 400_000, cachedReadTokens: 10_000_000, cachedWriteTokens: 0, totalTokens: 11_600_000 } };
		}
		if (said.startsWith('缓存样例')) {
			const cachedReadTokens = said.includes('首轮') ? 45000 : 0;
			await words('agent_message_chunk', '统计完成。');
			return { stopReason: 'end_turn', usage: { inputTokens: 50000 - cachedReadTokens, outputTokens: 100,
				...(said.includes('缺报') ? {} : { cachedReadTokens }), totalTokens: 50100 } };
		}
		if (said.startsWith('干点活')) {
			await update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: '先读两个文件。' }, messageId: `work-thought-${state.turns}` });
			for (const name of ['a.md', 'b.md']) await update({ sessionUpdate: 'tool_call', toolCallId: `work-read-${state.turns}-${name}`, title: `Read ${name}`, kind: 'read', status: 'completed', locations: [{ path: `${process.cwd()}/${name}` }] });
			await pause(said.includes('久一点') ? 3200 : 1100);
			state.spent = (state.spent ?? 0) + 0.0123;
			await update({ sessionUpdate: 'usage_update', used: 30000, size: 200000, cost: { amount: state.spent, currency: 'USD' }, _meta: { '_claude/model': 'claude-small-20261101' } });
			await words('agent_message_chunk', '读完了，两个文件都在。');
			return { stopReason: 'end_turn', usage: { inputTokens: 800, outputTokens: 420, cachedReadTokens: 11200, cachedWriteTokens: 0, totalTokens: 12420 } };
		}
		// Reads one after another (one row in the panel, naming the files), then a search.
		if (said.startsWith('读很多')) {
			for (const [at, name] of ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'a.ts'].entries()) await update({ sessionUpdate: 'tool_call', toolCallId: `many-${state.turns}-${at}`, title: `Read src/${name}`, kind: 'read', status: 'completed', locations: [{ path: `${process.cwd()}/src/${name}` }] });
			await update({ sessionUpdate: 'tool_call', toolCallId: `many-${state.turns}-grep`, title: 'grep 能量', kind: 'search', status: 'completed' });
			await words('agent_message_chunk', '读完了。');
			return { stopReason: 'end_turn' };
		}
		// Thinking in paragraphs, slowly (what the stretch's row says as it goes: the latest whole paragraph's first line,
		// a heading), a file read going on (by what it was asked), then the answer in one large piece (shown in slices).
		// A thought, over, then the answer written slowly (nothing between): the thought folds as the answer begins.
		// 插话中途: two commands and a thought whose heading comes twice (Codex's summary parts, the same two: 2026-12-03),
		// then it waits for words in between; taken, a thought, its words, three commands, the third held running till
		// words in between come again; then it finishes that one and goes on, nothing new, till it is stopped.
		if (said.startsWith('插话中途')) {
			const turn = state.turns;
			const command = (id, line, status) => update({ sessionUpdate: 'tool_call', toolCallId: `mid-${id}-${turn}`, title: line, kind: 'execute', status, rawInput: { command: line } });
			const until = async () => {
				while (!state.cancelled && !state.steered) await pause(20);
				state.steered = '';
				return !state.cancelled;
			};
			await command('ls', 'ls logs', 'completed');
			await command('tail', 'tail -3 logs/run.log', 'completed');
			await update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: '\n\n**Waiting for process logs**' }, messageId: `mid-thought-a-${turn}` });
			await pause(50);
			await update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: '\n\n**Waiting for process logs**' }, messageId: `mid-thought-a-${turn}` });
			if (!(await until())) return { stopReason: 'cancelled' };
			await update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: '\n\n**Checking the connection**' }, messageId: `mid-thought-b-${turn}` });
			await words('agent_message_chunk', '上次超时的是那条连接，我先复查一遍再接着做。');
			await command('date', 'date', 'completed');
			await command('grep', 'grep -c done logs/run.log', 'completed');
			await command('ssh', 'ssh -o ConnectTimeout=10 compute-node true', 'in_progress');
			if (!(await until())) return { stopReason: 'cancelled' };
			await update({ sessionUpdate: 'tool_call_update', toolCallId: `mid-ssh-${turn}`, status: 'completed' });
			while (!state.cancelled) await pause(20);
			return { stopReason: 'cancelled' };
		}
		if (said.startsWith('想完再答')) {
			await update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: '**先想清楚**\n这道题要先算能量，再比较。' }, messageId: `fold-thought-${state.turns}` });
			await pause(300);
			for (let at = 1; at <= 30; at += 1) {
				if (state.cancelled) return { stopReason: 'cancelled' };
				await update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `第 ${at} 句回答。` }, messageId: `fold-answer-${state.turns}` });
				await pause(100);
			}
			return { stopReason: 'end_turn' };
		}
		if (said.startsWith('慢慢想')) {
			const think = (text) => update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text }, messageId: `slow-thought-${state.turns}` });
			await think('先看看配置文件里有什么');
			await pause(700);
			await think('\n读一下 settings。\n\n');
			await pause(700);
			await think('**再看测试为什么挂了**\n可能是路径');
			await pause(700);
			await update({ sessionUpdate: 'tool_call', toolCallId: `slow-read-${state.turns}`, title: 'Read', kind: 'read', status: 'in_progress', rawInput: { file_path: `${process.cwd()}/config.json` } });
			await pause(700);
			await update({ sessionUpdate: 'tool_call_update', toolCallId: `slow-read-${state.turns}`, status: 'completed' });
			await update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '这是很长的一段回答，一次来了很多字。'.repeat(40) }, messageId: `slow-answer-${state.turns}` });
			await pause(400);
			return { stopReason: 'end_turn' };
		}
		// A preference said (以后……): taken, in a word (memory-suggest's tests).
		if (said.startsWith('以后')) {
			await words('agent_message_chunk', '好的，以后照这样做。');
			return { stopReason: 'end_turn' };
		}
		// A calculation talked over: a method and basis set, energies, a command, an error put right (要点's tests).
		if (said.startsWith('算一下')) {
			await words('agent_message_chunk', said.includes('频率')
				? '频率算完了。一开始 SCF 不收敛，加上 SCF=XQC 才过；没有虚频，ZPE 是 0.0213 Hartree。溶剂校正还没做。'
				: '用 B3LYP/6-31G* 优化，收敛标准 Opt=Tight，优化后能量 -76.408 Hartree。\n\n```bash\ng16 < water.gjf > water.log\n```');
			return { stopReason: 'end_turn' };
		}
		// A long answer streamed as a model does (a few characters every 15 ms for some seconds): a long thought, runs of
		// steps, then words with tables, formulas and code (webkit-perf's measures).
		if (said.startsWith('压测')) {
			const drip = async (kind, text, id) => {
				for (const piece of text.match(/.{1,6}/gsu) ?? []) {
					if (state.cancelled) return;
					await update({ sessionUpdate: kind, content: { type: 'text', text: piece }, messageId: id });
					await pause(15);
				}
			};
			await drip('agent_thought_chunk', Array.from({ length: 12 }, (_, at) => `**第 ${at + 1} 步**\n先看看这一步要做什么，再决定下一步，顺便检查一下能量是否收敛。\n\n`).join(''), `perf-thought-${state.turns}`);
			for (let at = 1; at <= 12; at += 1) {
				await update({ sessionUpdate: 'tool_call', toolCallId: `perf-${state.turns}-${at}`, title: at % 3 ? `Read chapter-${at}.md` : `xtb mol-${at}.xyz --opt`, kind: at % 3 ? 'read' : 'execute', status: 'completed', rawInput: at % 3 ? { file_path: `${process.cwd()}/chapter-${at}.md` } : { command: `xtb mol-${at}.xyz --opt` }, content: at % 3 ? [] : [{ type: 'content', content: { type: 'text', text: '  cycle  energy\n'.repeat(30) } }] });
				await pause(40);
			}
			const table = `| 构象 | 能量 / Hartree | ΔE / kcal·mol⁻¹ |\n|---|---|---|\n${Array.from({ length: 8 }, (_, at) => `| c${at} | -76.40${at} | ${(at * 0.37).toFixed(2)} |`).join('\n')}\n`;
			const part = (at) => `## 第 ${at} 部分\n\n能量 $E = \\langle \\Psi | \\hat H | \\Psi \\rangle$，修正后\n\n$$\\Delta G = \\Delta H - T\\Delta S$$\n\n${table}\n\`\`\`python\nfor i in range(${at}):\n    print(i)\n\`\`\`\n\n${'这一部分说明计算的做法和结果。'.repeat(6)}\n\n`;
			await drip('agent_message_chunk', Array.from({ length: said.includes('短') ? 1 : 6 }, (_, at) => part(at + 1)).join(''), `perf-answer-${state.turns}`);
			return { stopReason: 'end_turn', usage: { inputTokens: 800, outputTokens: 4200, cachedReadTokens: 11200, cachedWriteTokens: 0, totalTokens: 16200 } };
		}
		if (said.startsWith('你好')) {
			await words('agent_message_chunk', '你好。');
			return { stopReason: 'end_turn' };
		}
		// Thinking that goes on till it is stopped (the live thought's window: its latest lines, scrolling).
		if (said.startsWith('一直想')) {
			const think = (text) => update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text }, messageId: `long-thought-${state.turns}` });
			for (let at = 1; at <= 12; at += 1) {
				await think(`第 ${at} 步：先把配置读一遍，看看测试为什么在这台机器上挂了，再决定改哪里。\n`);
				await pause(60);
			}
			while (!state.cancelled) await pause(20);
			return { stopReason: 'cancelled' };
		}
		// A turn of every kind of step (the steps' rows, icons and figures): a thought, reads in a row, a command that took
		// a while and printed, an edit, a search, a page looked up, a command that only exited 1, another thought, the answer.
		// A page looked up and refused twice, said between the steps, then a command (the timeline of a turn: thoughts,
		// a tool, pages failed with their errors, words between them, a command with its description). 慢: the command
		// going on till it is stopped.
		if (said.startsWith('抓取')) {
			const think = (id, text) => update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text }, messageId: `fetch-${id}-${state.turns}` });
			const printed = (text) => [{ type: 'content', content: { type: 'text', text } }];
			const page = 'https://linux.do/t/topic/3102523/6';
			await think('a', `用户想让我看看一个链接：${page}`);
			await update({ sessionUpdate: 'tool_call', toolCallId: `fetch-tool-${state.turns}`, title: 'ToolSearch: select:web_fetch', kind: 'other', status: 'completed', rawInput: { query: 'select:web_fetch' }, content: printed('web_fetch') });
			await think('b', '让我抓取这个页面。linux.do 是一个论坛，帖子内容可能比较长。让我用 web_fetch 来获取');
			await update({ sessionUpdate: 'tool_call', toolCallId: `fetch-a-${state.turns}`, title: `Fetch ${page}`, kind: 'fetch', status: 'failed', rawInput: { url: page }, content: printed(`Error during fetch for ${page}: Request failed with status code 403`) });
			await think('c', '我遇到了 403 错误，linux.do 可能是 Discourse 论坛，通常支持 .json 后缀或 /print 路径，让我试试这些办法看看能不能拿到内容。');
			await words('agent_message_chunk', '403 被反爬了。Discourse 论坛有 JSON API，试试换个路径。');
			await update({ sessionUpdate: 'tool_call', toolCallId: `fetch-b-${state.turns}`, title: `Fetch ${page}.json`, kind: 'fetch', status: 'failed', rawInput: { url: `${page}.json` }, content: printed(`Error during fetch for ${page}.json: Request failed with status code 403`) });
			await think('d', '.json 后缀也是 403。linux.do 可能用了 Cloudflare 之类的反爬机制。让我试试用 node-fetch 或者 curl 带上浏览器的 User-Agent。');
			await update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'JSON 也被 403 了，可能是 Cloudflare 反爬。我用 curl 带浏览器 UA 试试。' }, messageId: `fetch-m2-${state.turns}` });
			await update({ sessionUpdate: 'tool_call', toolCallId: `fetch-curl-${state.turns}`, title: 'curl', kind: 'execute', status: 'in_progress', rawInput: { command: `curl -sL -A 'Mozilla/5.0' ${page}.json | head -c 2000`, description: 'Fetch linux.do topic JSON with browser user agent' } });
			if (said.includes('慢')) {
				while (!state.cancelled) await pause(20);
				return { stopReason: 'cancelled' };
			}
			await pause(300);
			await update({ sessionUpdate: 'tool_call_update', toolCallId: `fetch-curl-${state.turns}`, status: 'completed', content: printed('{"post_stream":{"posts":[{"cooked":"<p>帖子正文</p>"}]}}') });
			await words('agent_message_chunk', '拿到了：这一帖讲的是帖子正文。');
			return { stopReason: 'end_turn' };
		}
		if (said.startsWith('全套')) {
			const cwd = process.cwd();
			const printed = (text) => [{ type: 'content', content: { type: 'text', text } }];
			await update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: '**先看看代码**\n读几个文件，再跑测试。' }, messageId: `all-thought-a-${state.turns}` });
			for (const [at, name] of ['panel.ts', 'items.ts', 'words.ts', 'style.css', 'notes.md'].entries()) await update({ sessionUpdate: 'tool_call', toolCallId: `all-read-${state.turns}-${at}`, title: `Read src/${name}`, kind: 'read', status: 'completed', locations: [{ path: `${cwd}/src/${name}` }] });
			await update({ sessionUpdate: 'tool_call', toolCallId: `all-run-${state.turns}`, title: 'npm test', kind: 'execute', status: 'in_progress', rawInput: { command: 'npm test -- --reporter=dot' } });
			// 慢: the command going on till it is stopped (what a turn going on shows; a step left unfinished).
			if (said.includes('慢')) {
				while (!state.cancelled) await pause(20);
				return { stopReason: 'cancelled' };
			}
			await pause(2100);
			await update({ sessionUpdate: 'tool_call_update', toolCallId: `all-run-${state.turns}`, status: 'completed', content: printed('```console\n12 passing (1.8s)\n```') });
			await update({ sessionUpdate: 'tool_call', toolCallId: `all-edit-${state.turns}`, title: 'Edit src/panel.ts', kind: 'edit', status: 'completed', locations: [{ path: `${cwd}/src/panel.ts` }], content: [{ type: 'diff', path: `${cwd}/src/panel.ts`, oldText: 'a\nb\nc\nd', newText: 'a\nB\nc\nd\ne\nf' }] });
			await update({ sessionUpdate: 'tool_call', toolCallId: `all-search-${state.turns}`, title: 'grep -rn WorkRow src', kind: 'search', status: 'completed', rawInput: { pattern: 'WorkRow', path: 'src' } });
			await update({ sessionUpdate: 'tool_call', toolCallId: `all-fetch-${state.turns}`, title: 'Fetch https://lucide.dev/icons', kind: 'fetch', status: 'completed', rawInput: { url: 'https://lucide.dev/icons' } });
			await update({ sessionUpdate: 'tool_call', toolCallId: `all-grep-${state.turns}`, title: 'grep -c TODO notes.md', kind: 'execute', status: 'failed', rawInput: { command: 'grep -c TODO notes.md' }, content: printed('0\n\nCommand exited with code 1') });
			await update({ sessionUpdate: 'tool_call', toolCallId: `all-mail-${state.turns}`, title: 'mail -s hi', kind: 'execute', status: 'failed', rawInput: { command: 'mail -s hi' }, content: printed('zsh:1: command not found: mail\n\nCommand exited with code 127') });
			await update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: '测试都过了，改动也小。' }, messageId: `all-thought-b-${state.turns}` });
			await words('agent_message_chunk', '改好了：测试都过了。');
			return { stopReason: 'end_turn' };
		}
		// An error in the words a service says it in (报错：401 …), as pi sends them on (troubles.ts tells them apart).
		if (said.startsWith('报错：')) throw new RequestError(-32603, said.slice('报错：'.length).trim());
		// Fails the first time it is asked, answers the next.
		if (said.startsWith('出错')) {
			state.failures = (state.failures ?? 0) + 1;
			if (state.failures === 1) throw new Error('服务忙');
			await words('agent_message_chunk', `第 ${state.failures} 次好了`);
			return { stopReason: 'end_turn' };
		}
		// 让另一个 AI 看看 (an answer looked at): what it was asked, the mode and model it looks in, and what it was told.
		if (said.startsWith('作者在和另一个 AI 对话') || said.includes('接着上面的复核')) {
			const question = /^作者的话：(.*)$/mu.exec(said)?.[1] ?? said.split('\n')[0];
			const looked = said.includes('要复核的是这一轮的回答') ? `，看了回答${said.includes('这一轮它改过的文件') ? '和改过的文件' : ''}` : '';
			await words('agent_message_chunk', `复核：${question}（${state.mode} 模式，${state.model}${looked}）`);
			return { stopReason: 'end_turn' };
		}
		// 问问 (a question beside a conversation): its question answered, and how much of the conversation it was told.
		if (said.startsWith('作者在读一段对话') || said.includes('接着上面的旁支问答')) {
			const question = /^作者的问题：(.*)$/mu.exec(said)?.[1] ?? said.split('\n')[0];
			const told = (said.match(/【作者】/gu) ?? []).length;
			const selected = /^选中的是：「(.*)」$/mu.exec(said)?.[1];
			const before = (said.match(/^问：/gmu) ?? []).length;
			await words('agent_message_chunk', `旁支回答：${question}${told ? `（看到了 ${told} 句作者的话，选中「${selected}」${before ? `，之前问过 ${before} 次` : ''}）` : ''}`);
			return { stopReason: 'end_turn' };
		}
		// A file of the notes written (「写文件 a.md：words」), as its tools would: what the turn changed.
		if (said.startsWith('写文件')) {
			const [, name, text] = /^写文件 (\S+)：(.*)$/mu.exec(said) ?? [];
			if (name) writeFileSync(inNotes(name), `${text}\n`);
			await words('agent_message_chunk', `写好了 ${name}`);
			return { stopReason: 'end_turn' };
		}
		// A file where it works (its conversation's own folder) and one of the notes written (「两处写文件 out/r.txt note.md：
		// words」), as its tools would: the turn's changes list both, the folder's under 对话文件夹 (ai-workspace-changes.spec.ts).
		if (said.startsWith('两处写文件')) {
			const [, own, note, text] = /^两处写文件 (\S+) (\S+)：(.*)$/mu.exec(said) ?? [];
			if (own && note) {
				const here = join(process.cwd(), own);
				mkdirSync(dirname(here), { recursive: true });
				writeFileSync(here, `${text}\n`);
				await update({ sessionUpdate: 'tool_call', toolCallId: `own-write-${state.turns}`, title: `Write ${own}`, kind: 'edit', status: 'completed', locations: [{ path: here }] });
				writeFileSync(inNotes(note), `${text}\n`);
				await update({ sessionUpdate: 'tool_call', toolCallId: `note-write-${state.turns}`, title: `Write ${note}`, kind: 'edit', status: 'completed', locations: [{ path: inNotes(note) }] });
			}
			await words('agent_message_chunk', `写好了 ${own} 和 ${note}`);
			return { stopReason: 'end_turn' };
		}
		// Something remembered (「记一条 words」), as an agent told of its memory would: a line added to the index of the
		// folder the RetainNote told it (from where it works), the folder and the index begun if there are none.
		if (said.startsWith('记一条')) {
			const folder = state.memory;
			const text = said.split('\n')[0].replace(/^记一条\s*/u, '');
			if (folder) {
				const index = resolve(process.cwd(), folder, 'MEMORY.md');
				mkdirSync(dirname(index), { recursive: true });
				appendFileSync(index, `${existsSync(index) ? '' : '# 记忆\n\n'}- ${text}\n`);
			}
			await words('agent_message_chunk', folder ? `记下了：${text}` : '没告诉我记忆在哪');
			return { stopReason: 'end_turn' };
		}
		// Changes to two files: a long one changed in two places (hunks with a line around each), a new one.
		if (said.startsWith('改长文件')) {
			const old = Array.from({ length: 20 }, (_, at) => `第 ${at + 1} 行`);
			const now = old.map((line, at) => (at === 4 ? '第 5 行（改过）' : at === 14 ? '第 15 行（改过）' : line));
			const content = [
				{ type: 'diff', path: `${process.cwd()}/notes/long.md`, oldText: old.join('\n'), newText: now.join('\n') },
				{ type: 'diff', path: `${process.cwd()}/notes/new.md`, oldText: null, newText: '新的\n文件' },
			];
			await update({ sessionUpdate: 'tool_call', toolCallId: `long-${state.turns}`, title: 'Edit notes', kind: 'edit', status: 'completed', content });
			await words('agent_message_chunk', '改好了两个文件。');
			return { stopReason: 'end_turn' };
		}
		// The model tried again, as pi tells it (pi-agent.mjs auto_retry_start): how long it waits, counted down; then it answers.
		if (said.startsWith('重试倒计时')) {
			await update({ sessionUpdate: 'notice', severity: 'info', title: '模型没回应，3 秒后再试（第 1/3 次）', description: 'server_error: overloaded', _meta: { retainnote: { passing: true, retry: { attempt: 1, max: 3, delayMs: 3000, at: Date.now() } } } });
			// Longer than the wait told: the countdown seen going down however late the panel draws it.
			await pause(5000);
			await words('agent_message_chunk', '这次回应了。');
			return { stopReason: 'end_turn' };
		}
		// A plan to approve before it builds, as Claude Code asks it (ExitPlanMode, claude-agent-acp's options): 写计划 its
		// first, 改计划 another with a step changed and one added.
		if (said.startsWith('写计划') || said.startsWith('改计划')) {
			const plan = said.startsWith('写计划') ? '# 计划\n\n1. 读 index.md\n2. 改 **标题**\n3. 跑测试' : '# 计划\n\n1. 读 index.md\n2. 改标题和摘要\n3. 跑测试\n4. 写进更新日志';
			const id = `plan-${state.turns}`;
			await update({ sessionUpdate: 'tool_call', toolCallId: id, title: 'Ready to code?', kind: 'switch_mode', status: 'pending', rawInput: { plan } });
			const leave = await client.request('session/request_permission', {
				sessionId,
				toolCall: { toolCallId: id, title: 'Ready to code?', kind: 'switch_mode' },
				options: [
					{ optionId: 'exit-plan-clear-auto', name: 'Yes, clear context (12% used) and use auto mode', kind: 'allow_always' },
					{ optionId: 'exit-plan-accept-edits', name: 'Yes, auto-accept edits', kind: 'allow_always' },
					{ optionId: 'exit-plan-default', name: 'Yes, manually approve edits', kind: 'allow_once' },
					{ optionId: 'plan', name: 'No, keep planning', kind: 'reject_once' },
				],
			});
			const chosen = leave.outcome.outcome === 'selected' ? leave.outcome.optionId : 'none';
			await update({ sessionUpdate: 'tool_call_update', toolCallId: id, status: chosen === 'plan' ? 'failed' : 'completed' });
			await words('agent_message_chunk', chosen === 'plan' ? '好，接着计划。' : `开始做（${chosen}）。`);
			return { stopReason: 'end_turn' };
		}
		// Leave asked to change a file: the change in the asking.
		if (said.startsWith('改文件')) {
			const diff = { type: 'diff', path: '/tmp/note.md', oldText: '旧的一行', newText: '新的一行' };
			await update({ sessionUpdate: 'tool_call', toolCallId: 'change', title: 'Edit note.md', kind: 'edit', status: 'pending', content: [diff] });
			const leave = await client.request('session/request_permission', { sessionId, toolCall: { toolCallId: 'change', title: 'Edit note.md', kind: 'edit' }, options: [{ optionId: 'yes', name: 'Yes', kind: 'allow_once' }, { optionId: 'no', name: 'No', kind: 'reject_once' }] });
			await words('agent_message_chunk', leave.outcome.optionId === 'yes' ? '改好了。' : '不改了。');
			return { stopReason: 'end_turn' };
		}
		// A question whose choice is written recommended, as Claude Code's AskUserQuestion writes it: (推荐) after it.
		if (said.startsWith('推荐着问我')) {
			const asked = await client.request('elicitation/create', {
				mode: 'form',
				sessionId,
				message: '用哪个泛函？',
				requestedSchema: { type: 'object', properties: { question_0: { type: 'string', title: '泛函', oneOf: [{ const: 'B3LYP', title: 'B3LYP' }, { const: 'ωB97X-D (推荐)', title: 'ωB97X-D (推荐)' }, { const: 'PBE0', title: 'PBE0' }] }, question_0_custom: { type: 'string', title: 'Other' } } },
			});
			await words('agent_message_chunk', asked.action === 'accept' ? `就用 ${asked.content.question_0_custom || asked.content.question_0}` : `没答（${asked.action}）`);
			return { stopReason: 'end_turn' };
		}
		// A question, as Claude Code's AskUserQuestion is asked: a form.
		if (said.startsWith('问我')) {
			const asked = await client.request('elicitation/create', {
				mode: 'form',
				sessionId,
				message: '用哪个基组？',
				requestedSchema: { type: 'object', properties: { question_0: { type: 'string', title: '基组', oneOf: [{ const: 'def2-SVP', title: 'def2-SVP', description: '快' }, { const: 'def2-TZVP', title: 'def2-TZVP' }] }, question_0_custom: { type: 'string', title: 'Other' } } },
			});
			await words('agent_message_chunk', asked.action === 'accept' ? `就用 ${asked.content.question_0_custom || asked.content.question_0}` : `没答（${asked.action}）`);
			return { stopReason: 'end_turn' };
		}
		// The AI in the editor's asks: a paragraph rewritten, or one written where the caret is.
		if (said.includes('只输出改好的这一段')) {
			await words('agent_message_chunk', `这是 AI 改写后的段落（第 ${state.turns} 次）。`);
			return { stopReason: 'end_turn' };
		}
		if (said.includes('只输出要放进去的') && said.includes('分步展示草稿')) {
			await words('agent_thought_chunk', '这里是思考，不能显示在草稿里。');
			await words('agent_message_chunk', '第一句');
			await words('agent_message_chunk', '草稿。');
			await new Promise(resolve => setTimeout(resolve, 2000));
			await words('agent_message_chunk', '最后一句。');
			return { stopReason: 'end_turn' };
		}
		if (said.includes('只输出要放进去的')) {
			await words('agent_message_chunk', 'AI 写的新段落。');
			return { stopReason: 'end_turn' };
		}
		// An answer of several blocks, to put in the article (dragged, or clicked).
		if (said.startsWith('几块')) {
			await words('agent_message_chunk', '能量和质量的关系：\n\n$$\nE = mc^2\n$$\n\n- 要点一\n- 要点二');
			return { stopReason: 'end_turn' };
		}
		// An answer of every kind of thing an answer may have, to look at how it is laid out (排版样张): headings, words
		// bold, slanted, linked, lists in lists, code in a line and in blocks (one with a long line), a wide table and a
		// narrow one, a quote, a rule, formulas, a molecule; Chinese and English mixed.
		if (said.startsWith('排版样张')) {
			await words('agent_message_chunk', PROSE_SAMPLE);
			return { stopReason: 'end_turn' };
		}
		// The plugins' blocks in what it says: molecules (2D, 3D), an energy diagram, a widget, a bookmark.
		if (said.startsWith('组件')) {
			const blocks = [
				'```smiles\nCC(=O)Oc1ccccc1C(=O)O\n```',
				'```xyz\n3\nwater\nO   0.000000   0.000000   0.117300\nH   0.000000   0.757200  -0.469200\nH   0.000000  -0.757200  -0.469200\n```',
				'```energy\n反应物 0\nTS1 12.3\n产物 -15.2\n```',
				'```widget title="问候" height=120\n<p id="hello">你好，交互模块</p>\n```',
				'```bookmark\nhttps://example.com/\ntitle: 例子网页\ndescription: 一个书签\n```',
			];
			await words('agent_message_chunk', `这些块：\n\n${blocks.join('\n\n')}`);
			return { stopReason: 'end_turn' };
		}
		// Files to look at (the AI panel's file view, chat-file-view.spec.ts): a file read at lines 10–40, one outside the
		// notes (an absolute path), a picture read, a file of the notes changed (its change, listed as the turn's: by its
		// whole path, where it works being a folder of its own), a command whose output names files; the answer names them
		// in code and by a link, and a folder of a 子 AI's output.
		if (said.startsWith('看文件')) {
			const { tmpdir } = await import('node:os');
			const demo = join(process.cwd(), 'view-demo.ts');
			const edited = inNotes('view-edit.md');
			const folder = join(process.cwd(), 'view-out');
			const outside = join(tmpdir(), `retainnote-outside-${process.pid}`, 'deep', 'nested', 'folder', 'preferences.md');
			const plot = new URL('../fixtures/plot.png', import.meta.url).pathname;
			const lines = Array.from({ length: 60 }, (_, at) => `export const line${at + 1} = ${at + 1}; // 第 ${at + 1} 行`);
			writeFileSync(demo, `${lines.join('\n')}\n`);
			mkdirSync(dirname(outside), { recursive: true });
			writeFileSync(outside, '# 偏好\n\n- 回复用中文\n- 先查功能清单\n');
			// A PowerPoint outside the notes (a zip's first bytes: the panel cannot show it), and a file it never names.
			const slides = join(dirname(outside), '组会_瑞士风格.pptx');
			writeFileSync(slides, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00, 0x08, 0x00, 0x00, 0x00]));
			writeFileSync(join(dirname(outside), 'unsaid.md'), '# 没提到的文件\n');
			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, 'report.md'), '# 子 AI 的报告\n\n算完了。\n');
			writeFileSync(join(folder, 'data.csv'), 'a,b\n1,2\n');
			const before = '# 标题\n\n旧的一行\n结尾\n';
			const after = '# 标题\n\n新的一行\n加了一行\n结尾\n';
			const text = (value) => [{ type: 'content', content: { type: 'text', text: value } }];
			await update({ sessionUpdate: 'tool_call', toolCallId: `view-read-${state.turns}`, title: 'Read view-demo.ts', kind: 'read', status: 'completed', locations: [{ path: demo, line: 10 }], rawInput: { file_path: demo, offset: 10, limit: 31 }, content: text(lines.slice(9, 40).join('\n')) });
			await update({ sessionUpdate: 'tool_call', toolCallId: `view-outside-${state.turns}`, title: `Read ${outside}`, kind: 'read', status: 'completed', locations: [{ path: outside }], rawInput: { file_path: outside }, content: text('# 偏好') });
			await update({ sessionUpdate: 'tool_call', toolCallId: `view-plot-${state.turns}`, title: 'read', kind: 'read', status: 'completed', locations: [{ path: plot }], rawInput: { path: plot }, content: text('Read image file [image/png]') });
			writeFileSync(edited, after);
			await update({ sessionUpdate: 'tool_call', toolCallId: `view-edit-${state.turns}`, title: 'Edit view-edit.md', kind: 'edit', status: 'completed', locations: [{ path: edited }], content: [{ type: 'diff', path: edited, oldText: before, newText: after }] });
			await update({ sessionUpdate: 'tool_call', toolCallId: `view-grep-${state.turns}`, title: 'grep -n line12 view-demo.ts', kind: 'execute', status: 'completed', rawInput: { command: 'grep -n line12 view-demo.ts' }, content: text(`view-demo.ts:12:14: export const line12 = 12;\n${outside}`) });
			await words('agent_message_chunk', `看了 \`view-demo.ts:12\`，改了 [编辑后的文件](${edited})，偏好在 \`${outside}\`，幻灯片在 \`${slides}\`，子 AI 的输出在 \`view-out/\`。`);
			return { stopReason: 'end_turn' };
		}
		// A Word document, a workbook (two sheets shown, one hidden), a long CSV: drawn in the file view (FileView.tsx).
		if (said.startsWith('看表格')) {
			const { copyFileSync } = await import('node:fs');
			const folder = join(process.cwd(), 'view-office');
			mkdirSync(folder, { recursive: true });
			for (const name of ['report.docx', 'sheets.xlsx']) copyFileSync(new URL(`../fixtures/office/${name}`, import.meta.url), join(folder, name));
			writeFileSync(join(folder, 'rows.csv'), `名字,值\n${Array.from({ length: 50_000 }, (_, at) => `第${at + 1}行,${at + 1}`).join('\n')}\n`);
			await words('agent_message_chunk', '报告在 `view-office/report.docx`，表格在 `view-office/sheets.xlsx`，数据在 `view-office/rows.csv`。');
			return { stopReason: 'end_turn' };
		}
				// A picture it looked at with its read tool (seen only by it), and one it sends as an attachment.
		if (said.startsWith('看图')) {
			const plot = new URL('../fixtures/plot.png', import.meta.url).pathname;
			await update({ sessionUpdate: 'tool_call', toolCallId: 'look', title: 'read', kind: 'read', status: 'completed', locations: [{ path: plot }], rawInput: { path: plot }, content: [{ type: 'content', content: { type: 'text', text: 'Read image file [image/png]' } }] });
			await update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '附上的图：' } });
			await update({ sessionUpdate: 'agent_message_chunk', content: { type: 'image', mimeType: 'image/png', data: (await import('node:fs')).readFileSync(plot).toString('base64') } });
			return { stopReason: 'end_turn' };
		}
				// A numbered list, a table with formulas, code and two pictures: a part selected and copied as Markdown, the
		// pictures shown large one after the other (after t3code's).
		if (said.startsWith('图表')) {
			const plot = new URL('../fixtures/plot.png', import.meta.url).pathname;
			const { writeFileSync } = await import('node:fs');
			const { join } = await import('node:path');
			const { tmpdir } = await import('node:os');
			const square = join(tmpdir(), `retainnote-square-${process.pid}.svg`);
			writeFileSync(square, '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#888"/></svg>');
			const text = ['步骤：', '', '1. 优化结构', '2. 算频率', '3. 算单点', '', '| 方法 | 能量 $E$ |', '| --- | --- |', '| B3LYP | $-76.4$ |', '| PBE0 | $-76.3$ |', '', '```python', 'print(1)', '```', '', `![势能曲线](${plot})`, '', `![方块](${square})`, '', '完了。'].join('\n');
			await words('agent_message_chunk', text);
			return { stopReason: 'end_turn' };
		}
		// A picture it drew on this machine, shown by its path.
		if (said.startsWith('画图')) {
			const plot = new URL('../fixtures/plot.png', import.meta.url).pathname;
			await words('agent_message_chunk', `图画好了：\n\n![势能曲线](${plot})`);
			return { stopReason: 'end_turn' };
		}
				// Drawings in what it says (ai/drawings/, ai-drawings.spec.ts): bare links glued to Chinese, an SVG in dark ink, a
		// Mermaid diagram and one Mermaid cannot read. `慢`: it stops a while inside the diagram, still being written.
		if (said.startsWith('画示意图')) {
			const [before, after] = DRAWINGS.split('<<pause>>');
			await words('agent_message_chunk', before);
			if (said.includes('慢')) await pause(1500);
			await words('agent_message_chunk', after);
			return { stopReason: 'end_turn' };
		}
		// A plugin's block in what it says (an energy diagram): drawn as the editor draws it.
		if (said.startsWith('能量图')) {
			await words('agent_message_chunk', '路径如下：\n\n```energy\n反应物 0\nTS1 12.3\n产物 -15.2\n```');
			return { stopReason: 'end_turn' };
		}
		// A turn over after thinking, nothing said (as some models end one).
		if (said.startsWith('只想不说')) {
			await words('agent_thought_chunk', '想了很多，结论是……');
			return { stopReason: 'end_turn' };
		}
		if (said.startsWith('接着说')) {
			await words('agent_message_chunk', '结论是这样的。');
			return { stopReason: 'end_turn' };
		}
		// A turn over after thinking, nothing said (as some models end one); asked to go on, it says it.
		if (said.startsWith('只想不说')) {
			await words('agent_thought_chunk', '想了很多，结论是……');
			return { stopReason: 'end_turn' };
		}
		if (said.startsWith('接着说')) {
			await words('agent_message_chunk', '结论是这样的。');
			return { stopReason: 'end_turn' };
		}
		// Which session it goes on with: the one loaded, if one was.
		if (said.startsWith('接上了吗')) {
			await words('agent_message_chunk', state.loaded ? `接上了 ${state.loaded}` : `新的会话 ${sessionId}`);
			return { stopReason: 'end_turn' };
		}
		// The blog's articles named: by title, by a link to the file, by its path; and one not there.
		if (said.startsWith('提到')) {
			await words('agent_message_chunk', '参见《另一篇笔记》，还有[这篇夹具](retainnote-fixture/index.md)和 `other-note/index.md`；《没有这篇》不是。');
			return { stopReason: 'end_turn' };
		}
		// Where in the notes what it says comes from (ai-cite.spec.ts writes cite-note): lines, a range in a formula, one far
		// down; an article there is not, lines it has not, and one in code (not a citation).
		if (said.startsWith('出处')) {
			await words('agent_message_chunk', 'HF 用平均场近似 [cite-note#L9]。收敛判据是能量变化够小 [cite-note#L13-L15]，最后迭代到自洽 [cite-note#L80]。\n\n没有的笔记 [no-such-note#L3]，没有的行 [cite-note#L999]，代码里的 `[cite-note#L9]` 照原样。');
			return { stopReason: 'end_turn' };
		}
		if (said.startsWith('公式宽表')) {
			await words('agent_message_chunk', '证据甲。重复原句。证据乙。重复原句。\n\n');
			const rows = ['| 编号 | $P(A|B)$ | 说明 | 备注 |', '|---|---|---|---|', '| A | $|x|$ | 绝对值 | ' + 'W'.repeat(180) + ' |', '| B | $P(A|B)$ | 条件概率 | 测试 |'];
			for (const row of rows) await words('agent_message_chunk', row + '\n');
			return { stopReason: 'end_turn' };
		}
		// A table with a formula and a | in its cells, to copy as Markdown, CSV, TSV.
		if (said.startsWith('表格')) {
			await words('agent_message_chunk', '结果：\n\n| 构象 | 能量 $E$ / Hartree | 备注 |\n|---|---|---|\n| c0 | -76.40 | 最低 |\n| c1 | -76.38 | a\\|b, c |\n\n就这些。');
			return { stopReason: 'end_turn' };
		}
		// Code, and formulas in a line and on their own, to copy.
		if (said.startsWith('代码')) {
			await words('agent_message_chunk', '```python\nprint(1)\n```\n\n行内 $a+b$ 和\n\n$$\nE = mc^2\n$$');
			return { stopReason: 'end_turn' };
		}
		// A formula with its $$ against it, as answers write it.
		if (said.startsWith('积分')) {
			await words('agent_message_chunk', '分部积分。\n\n$$\\begin{aligned}\n\\int \\ln x\\, dx &= x\\ln x - \\int dx \\\\\n&= x\\ln x - x + C\n\\end{aligned}$$\n\n验算一下：$(x\\ln x - x)\' = \\ln x$，对的。');
			return { stopReason: 'end_turn' };
		}
		if (said.startsWith('窄屏重排')) {
			const text = Array.from({ length: 45 }, (_, at) => `第 ${at + 1} 段：${'这一句在窄屏上需要换行。'.repeat(6)}`).join('\n\n');
			await update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text }, messageId: 'reflow' });
			return { stopReason: 'end_turn' };
		}
		// A long answer, streamed slowly: paragraphs with formulas, then a list (the panel kept quick, a selection in it kept).
		if (said.startsWith('长回答')) {
			const paragraph = (at) => `第 ${at} 段：能量 $E_{${at}} = \\frac{1}{2} m v^2 + \\int_0^{${at}} F\\,dx$，再看 $\\sum_{i=1}^{n} x_i^2$。\n\n`;
			const text = Array.from({ length: 60 }, (_, at) => paragraph(at + 1)).join('') + '- 要点一\n- 要点二\n';
			for (const piece of text.match(/.{1,6}/gsu) ?? []) {
				if (state.cancelled) return { stopReason: 'cancelled' };
				await update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: piece }, messageId: 'long' });
				await pause(8);
			}
			return { stopReason: 'end_turn' };
		}
		// Words with a formula in them, to quote.
		if (said.startsWith('公式')) {
			await words('agent_message_chunk', '质能关系 $E = mc^2$ 说明质量就是能量。\n\n第二段。');
			return { stopReason: 'end_turn' };
		}
		// Subagents at work, as the RetainNote's pi reports them (pi-agent.mjs subagentsOf): one calling a command while the
		// other waits; then one done, one failed.
		if (said.startsWith('子代理')) {
			const begun = Date.now() - 65_000;
			const agent = (over) => ({ id: 'sub/0', name: 'scout', task: '找认证代码', status: 'running', model: 'fake/m1', step: null, steps: [], toolUses: 0, turns: 0, tokens: 0, cost: 0, doing: '', output: '', error: '', startedAt: begun, endedAt: null, ...over });
			const scoutGoing = agent({ steps: [{ title: 'grep -rn auth src', kind: 'execute', failed: false }], toolUses: 1, turns: 1, tokens: 1800, doing: 'grep -rn auth src' });
			const plannerWaiting = agent({ id: 'sub/1', name: 'planner', task: '定计划', status: 'waiting' });
			await update({ sessionUpdate: 'tool_call', toolCallId: 'sub', title: '2 个子代理并行', kind: 'other', status: 'in_progress' });
			await update({ sessionUpdate: 'tool_call_update', toolCallId: 'sub', status: 'in_progress', _meta: { retainnote: { subagents: [scoutGoing, plannerWaiting] } } });
			await pause(2500);
			const scoutDone = agent({ ...scoutGoing, status: 'completed', doing: '', turns: 2, tokens: 3500, cost: 0.004, output: '认证代码在 **src/auth.ts**。', endedAt: begun + 72_000 });
			const plannerFailed = agent({ id: 'sub/1', name: 'planner', task: '定计划', status: 'failed', error: '模型拒绝了请求', endedAt: begun + 66_000 });
			await update({ sessionUpdate: 'tool_call_update', toolCallId: 'sub', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'Parallel: 1/2 succeeded' } }], _meta: { retainnote: { subagents: [scoutDone, plannerFailed] } } });
			await words('agent_message_chunk', '分头做完了。');
			return { stopReason: 'end_turn' };
		}
		// A widget that speaks to it (note.ask, note.tell), written slowly: the panel waits for it whole.
		// A widget of links and a form (tests/e2e/widget-links.spec.ts): none of them may take its frame anywhere.
		// A widget with nothing that runs (tests/e2e/widget-native.spec.ts): drawn in the page, not in a frame.
		if (said.startsWith('静态模块')) {
			const source = readFileSync(new URL('../fixtures/widget-static.html', import.meta.url), 'utf8').trim();
			await words('agent_message_chunk', `一张表：\n\n\`\`\`widget title="静态"\n${source}\n\`\`\`\n`);
			return { stopReason: 'end_turn' };
		}
		if (said.startsWith('链接模块')) {
			const source = readFileSync(new URL('../fixtures/widget-links.html', import.meta.url), 'utf8').trim();
			await words('agent_message_chunk', `点一点：\n\n\`\`\`widget title="链接"\n${source}\n\`\`\`\n`);
			return { stopReason: 'end_turn' };
		}
		if (said.startsWith('小模块')) {
			const widget = [
				'```widget title="参数" height=140',
				'<input id="a" type="range" min="1" max="10" value="3"> <button id="go">重算</button> <span id="shown"></span> <span id="self"></span>',
				'<script>',
				'const a = document.querySelector("#a");',
				'if (note.state) a.value = note.state.a;',
				'const show = () => { document.querySelector("#shown").textContent = (note.canAsk ? "能问" : "不能问") + " a=" + a.value; };',
				'a.addEventListener("input", () => { note.tell({ a: Number(a.value) }); show(); });',
				'document.querySelector("#go").addEventListener("click", () => note.ask("上下文：用 a=" + a.value + " 重算"));',
				'show();',
				'note.ask("上下文：自己问的").then((said) => { document.querySelector("#self").textContent = said ? "自己问了" : "自己问不了"; });',
				'</script>',
				'```',
			].join('\n');
			for (const piece of `调一调：\n\n${widget}`.match(/.{1,8}/gsu) ?? []) {
				await update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: piece }, messageId: 'widget' });
				await pause(25);
			}
			return { stopReason: 'end_turn' };
		}
		// A scheduled task's run (told to begin with [quiet] when there is nothing new): nothing new, said so; not told
		// how, it says it plainly.
		if (said.startsWith('看看有没有新的')) {
			await words('agent_message_chunk', said.includes('[quiet]') ? '[quiet] 查过了 ChemRxiv，没有新的。' : '没有新的。');
			return { stopReason: 'end_turn' };
		}
		// What it was told, as it came (with what the RetainNote adds of where the author is; what was quoted, before).
		if (said.startsWith('上下文') || said.startsWith('> ')) {
			await words('agent_message_chunk', `收到的是：\n\n~~~~~~text\n${said}\n~~~~~~`);
			return { stopReason: 'end_turn' };
		}
		// 告诉作者：标题｜正文 — as an agent with a shell does: `retainnote tell` (bin/, on its PATH), the RetainNote it is of
		// (RETAINNOTE_URL) and its conversation (RETAINNOTE_CONVERSATION) from its environment; what it said back, said.
		const telling = /^告诉作者：([^｜\n]+)(?:｜([^\n]*))?/u.exec(said);
		if (telling) {
			await update({ sessionUpdate: 'tool_call', toolCallId: 'tell', title: `retainnote tell ${telling[1]}`, kind: 'execute', status: 'in_progress' });
			const { execFile } = await import('node:child_process');
			// Like create-page, invoke the repository CLI directly. Windows cannot
			// execFile the POSIX wrapper or .cmd shim. Only address the fixture host.
			if (!process.env.RETAINNOTE_BLOG_DIR || !/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+\/?$/u.test(process.env.RETAINNOTE_URL ?? '')) {
				throw new Error('The test agent requires an isolated local service');
			}
			const cli = fileURLToPath(new URL('../../../bin/retainnote.mjs', import.meta.url));
			const args = [cli, 'tell', telling[1], '--yes', ...(telling[2] ? ['--body', telling[2]] : [])];
			const out = await new Promise((resolve) => execFile(process.execPath, args, { env: process.env, encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) => resolve(error ? `出错：${stderr || error.message}` : stdout)));
			await update({ sessionUpdate: 'tool_call_update', toolCallId: 'tell', status: 'completed', rawOutput: { output: out } });
			await words('agent_message_chunk', `告诉了：${JSON.parse(out.startsWith('出错') ? '{}' : out).said ?? out}`);
			return { stopReason: 'end_turn' };
		}
		// 这个结果怎么样 — about the notice the RetainNote told it of (put in the 助手's conversation, notify/assistant.mjs).
		if (said.startsWith('这个结果怎么样')) {
			const told = /告诉作者的通知[\s\S]*?\n- [\d-]+ [\d:]+ ([^（\n]+)/u.exec(said)?.[1]?.trim();
			await words('agent_message_chunk', told ? `你说的是刚才那条「${told}」吧：没有虚频，结构是极小点，可以接着算 IRC。` : '不知道你说的是哪个结果。');
			return { stopReason: 'end_turn' };
		}
		// A 子 AI's tasks (its words come after what the RetainNote tells it first: matched anywhere in them).
		// 子任务报错：words — fails with them (as a service says them), after a step of its own (慢慢: a while after).
		const failing = /子任务报错：(.+)$/mu.exec(said);
		if (failing) {
			await update({ sessionUpdate: 'tool_call', toolCallId: `fail-${state.turns}`, title: 'xtb input.xyz --opt', kind: 'execute', status: 'in_progress', rawInput: { command: 'xtb input.xyz --opt' } });
			await pause(said.includes('慢慢') ? 1500 : 30);
			await update({ sessionUpdate: 'usage_update', used: 13900, size: 200000 });
			throw new RequestError(-32603, failing[1].trim());
		}
		// 子任务写文件 name：text — written in the notes (its +N), said done.
		const writing = /子任务写文件 (\S+)：(.*)$/mu.exec(said);
		if (writing) {
			const [, name, text] = writing;
			const path = inNotes(name);
			await update({ sessionUpdate: 'tool_call', toolCallId: `write-${state.turns}`, title: `Write ${name}`, kind: 'edit', status: 'in_progress', locations: [{ path }], content: [{ type: 'diff', path, oldText: null, newText: text }] });
			writeFileSync(path, `${text}\n第二行\n`);
			await update({ sessionUpdate: 'tool_call_update', toolCallId: `write-${state.turns}`, status: 'completed' });
			await words('agent_message_chunk', `写好了 **${name}**。`);
			return { stopReason: 'end_turn' };
		}
		// 子任务慢慢算 — reads its input, then runs xtb until it is stopped (its latest step: the command).
		if (said.includes('子任务慢慢算')) {
			await update({ sessionUpdate: 'tool_call', toolCallId: `read-${state.turns}`, title: 'Read input.xyz', kind: 'read', status: 'completed', locations: [{ path: join(process.cwd(), 'input.xyz') }] });
			await words('agent_thought_chunk', '**先优化结构**\n\n用 xtb 跑一下。');
			await update({ sessionUpdate: 'tool_call', toolCallId: `xtb-${state.turns}`, title: 'xtb input.xyz --opt', kind: 'execute', status: 'in_progress', rawInput: { command: 'xtb input.xyz --opt --gfn 2' } });
			while (!state.cancelled) await pause(20);
			await update({ sessionUpdate: 'tool_call_update', toolCallId: `xtb-${state.turns}`, status: 'failed' });
			return { stopReason: 'cancelled' };
		}
		// 回答折叠's sample (AnswerFold.tsx): a long answer with pleasantries around it, headings, paragraphs, a list, a
		// formula, code and a table; told 慢慢, written slowly (to see it is not folded while it is written).
		if (said.includes('折叠样张')) {
			const sample = FOLD_SAMPLE;
			const size = 24;
			for (let at = 0; at < sample.length; at += size) {
				await update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: sample.slice(at, at + size) }, messageId: `fold-${state.turns}` });
				await pause(said.includes('慢慢') ? 60 : 2);
			}
			return { stopReason: 'end_turn' };
		}
		// Its answer whole in one piece, the turn over at once: as DeepSeek Harness's ACP sends one (told 「整段」).
		if (said.includes('整段')) {
			const whole = `密度泛函理论用电子密度代替多电子波函数，${'把能量写成密度的泛函，再用自洽场方法求出基态。'.repeat(12)}算完了。`;
			await update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: whole }, messageId: `whole-${said.length}` });
			return { stopReason: 'end_turn' };
		}
		// The service it was started for (AI 面板 ⚙): what Claude Code would be told.
		// A 子 AI's task that costs something (delegation-manager.mjs writes what it used back to its task): its context,
		// what the conversation cost (as Claude Code says it), the turn's tokens with its answer.
		if (said.includes('花点钱')) {
			await pause(said.includes('慢慢') ? 1500 : 50);
			await update({ sessionUpdate: 'usage_update', used: 9000, size: 200000, cost: { amount: 0.42, currency: 'USD' } });
			await words('agent_message_chunk', `结论：**${said.includes('甲') ? '甲' : '乙'}方案**更好。`);
			return { stopReason: 'end_turn', usage: { inputTokens: 1200, outputTokens: 300, cachedReadTokens: 0, cachedWriteTokens: 0, totalTokens: 1500 } };
		}
		if (said.includes('环境')) {
			if (asOpenCode) {
				await words('agent_message_chunk', `OpenCode 模型 ${state.model}`);
				return { stopReason: 'end_turn' };
			}
			if (asDsh) {
				await words('agent_message_chunk', `DeepSeek 模型 ${JSON.parse(state.model).join(' ')} 家 ${process.env.DSH_HOME ? '有' : '无'}`);
				return { stopReason: 'end_turn' };
			}
			await words('agent_message_chunk', asPi ? `pi 模型 ${state.model} 服务 ${process.env.RETAINNOTE_PI_SERVICE ?? '无'}` : `地址 ${process.env.ANTHROPIC_BASE_URL ?? '无'} 模型 ${process.env.ANTHROPIC_MODEL ?? '无'} key ${process.env.ANTHROPIC_AUTH_TOKEN ? '有' : '无'}`);
			return { stopReason: 'end_turn' };
		}
		// A step whose end is never told (an update lost): the turn over all the same.
		if (said.startsWith('漏掉')) {
			await update({ sessionUpdate: 'tool_call', toolCallId: 'lost', title: 'ls', kind: 'execute', status: 'in_progress' });
			await words('agent_message_chunk', '做完了。');
			return { stopReason: 'end_turn' };
		}
		// Stuck: told to stop, does not.
		if (said.startsWith('卡住')) {
			await update({ sessionUpdate: 'tool_call', toolCallId: 'stuck', title: 'sleep 1000', kind: 'execute', status: 'in_progress' });
			await new Promise(() => {});
		}
		if (said.includes('慢')) {
			await update({ sessionUpdate: 'tool_call', toolCallId: 'slow', title: 'sleep 100', kind: 'execute', status: 'in_progress' });
			// Words in between kept till taken (they may come before this turn has begun to be handled: not cleared here).
			while (!state.cancelled && !state.steered) await pause(20);
			if (state.steered) {
				const steered = state.steered;
				state.steered = '';
				await update({ sessionUpdate: 'tool_call_update', toolCallId: 'slow', status: 'completed' });
				await words('agent_message_chunk', `插话收到：${steered}`);
				return { stopReason: 'end_turn' };
			}
			await update({ sessionUpdate: 'tool_call_update', toolCallId: 'slow', status: 'failed' });
			return { stopReason: 'cancelled' };
		}
		await update({ sessionUpdate: 'session_info_update', title: `问：${said.slice(0, 10)}` });
		await words('agent_thought_chunk', '先看看要做什么。');
		await words('agent_message_chunk', `收到（模型 ${state.model}）。我来运行命令。`);
		await update({ sessionUpdate: 'plan', entries: [{ content: '运行 echo', priority: 'high', status: 'in_progress' }, { content: '说结果', priority: 'medium', status: 'pending' }] });
		await update({ sessionUpdate: 'tool_call', toolCallId: run, title: 'echo hi', kind: 'execute', status: 'pending', rawInput: { command: 'echo hi' } });
		const leave = await client.request('session/request_permission', {
			sessionId,
			toolCall: { toolCallId: run, title: 'echo hi', kind: 'execute' },
			options: [{ optionId: 'yes', name: 'Yes', kind: 'allow_once' }, { optionId: 'always', name: 'Always', kind: 'allow_always' }, { optionId: 'no', name: 'No', kind: 'reject_once' }],
		});
		const allowed = leave.outcome.outcome === 'selected' && leave.outcome.optionId !== 'no';
		if (!allowed) {
			await update({ sessionUpdate: 'tool_call_update', toolCallId: run, status: 'failed' });
			await words('agent_message_chunk', '好，不运行了。');
			return { stopReason: state.cancelled ? 'cancelled' : 'end_turn' };
		}
		await update({ sessionUpdate: 'tool_call_update', toolCallId: run, status: 'in_progress' });
		await update({ sessionUpdate: 'tool_call_update', toolCallId: run, status: 'completed', content: [{ type: 'content', content: { type: 'text', text: '```console\nhi\n```' } }] });
		await update({ sessionUpdate: 'tool_call', toolCallId: `edit-${state.turns}`, title: 'Edit index.md', kind: 'edit', status: 'completed', locations: [{ path: `${process.cwd()}/index.md` }], content: [{ type: 'diff', path: `${process.cwd()}/index.md`, oldText: '旧的一行', newText: '新的一行' }] });
		await update({ sessionUpdate: 'plan', entries: [{ content: '运行 echo', priority: 'high', status: 'completed' }, { content: '说结果', priority: 'medium', status: 'completed' }] });
		await words('agent_message_chunk', '运行完了，输出是 **hi**。能量 $E = mc^2$。');
		return { stopReason: 'end_turn' };
	});

app.connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
