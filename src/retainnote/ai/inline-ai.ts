import { t } from '@blog/i18n/index.mjs';
import { element } from '@blog/ui/dom.ts';
import { writingOptions, type WritingOptions } from './writing-options';
import type { WritingScope } from './inline-targets';

/** What the AI in the editor box needs of the RetainNote: to ask (resolving once what the AI wrote is shown), to stop, the old way. */
export type InlineAiHost = {
	/** Asks the AI to do `instruction`; resolves once what it wrote is shown to review, rejects with why not. */
	run(instruction: string, scope: WritingScope, sources: string[]): Promise<void>;
	stop(): void;
	/** 在终端里问: the blocks typed into the terminal for an AI there (as 「问 AI」 did). */
	askInTerminal(): void;
};

/** What the AI is most often asked, with the selection and on an empty line. */
const REWRITES = [t('改得更通顺'), t('改得更简洁'), t('扩写，讲得更清楚'), t('修正错别字和语法'), t('翻译成英文'), t('翻译成中文'), t('改成要点列表')];
const WRITES = [t('接着写下一段'), t('写一个小结'), t('列出要点'), t('举一个相关的例子')];

/** A shared buffer cannot hold a private diff. Show the proposed Markdown separately first. */
export function previewSharedWriting(body: string): Promise<boolean> {
	return new Promise(resolve => {
		const dialog = element('dialog', 'shared-writing');
		const title = t('预览协同页面改写');
		dialog.setAttribute('aria-label', title);
		const preview = element('textarea');
		preview.readOnly = true;
		preview.value = body;
		preview.setAttribute('aria-label', t('改写后正文'));
		const cancel = element('button', '', t('取消'));
		const apply = element('button', '', t('应用到协同页面'));
		cancel.onclick = () => dialog.close();
		apply.onclick = () => dialog.close('accept');
		dialog.append(element('strong', '', title), element('p', '', t('应用后，共同编辑这篇笔记的人会看到改动。')), preview, cancel, apply);
		dialog.onclose = () => {
			dialog.remove();
			resolve(dialog.returnValue === 'accept');
		};
		document.body.append(dialog);
		dialog.showModal();
	});
}

/** ⌘J or Space opens a composer at the selection. Only accepted changes go back into the page. */
export function createInlineAi(host: InlineAiHost) {
	const root = element('div', 'inline-ai');
	root.hidden = true;
	root.setAttribute('role', 'dialog');
	root.setAttribute('aria-label', 'AI');
	const input = element('input', 'inline-ai-input');
	input.type = 'text';
	input.setAttribute('aria-label', t('让 AI 做什么'));
	const status = element('p', 'inline-ai-status');
	status.setAttribute('role', 'status');
	const list = element('div', 'inline-ai-list');
	list.setAttribute('role', 'listbox');
	root.append(input, status, list);
	document.body.append(root);

	let choices: Array<{ label: string; run: () => void }> = [];
	let at = 0;
	let running = false;
	let last = '';
	let options: ReturnType<typeof writingOptions>;
	const presets = () => options.scope === 'summary'
		? [...new Set([options.summaryPrompt, t('提炼核心观点和结论'), t('列出待办事项与负责人'), t('汇总决定、分歧和下一步')].filter(Boolean))]
		: root.dataset.mode === 'write' && options.scope === 'block' ? WRITES : REWRITES;

	function close(): void {
		root.hidden = true;
		if (running) host.stop();
	}

	function draw(): void {
		list.hidden = !choices.length;
		list.replaceChildren(
			...choices.map((choice, index) => {
				const item = element('button', `inline-ai-choice${index === at ? ' is-current' : ''}`, choice.label);
				item.type = 'button';
				item.setAttribute('role', 'option');
				item.setAttribute('aria-selected', String(index === at));
				item.addEventListener('mousedown', (event) => event.preventDefault());
				item.addEventListener('click', () => choice.run());
				return item;
			}),
		);
	}

	async function run(instruction: string): Promise<void> {
		if (!instruction.trim() || running) return;
		last = instruction;
		running = true;
		root.classList.add('is-running');
		options.root.inert = true;
		status.classList.remove('is-error');
		input.disabled = true;
		list.replaceChildren();
		const started = Date.now();
		const tick = () => {
			status.textContent = t('AI 正在写…（{seconds} 秒，Esc 停下）', { seconds: Math.round((Date.now() - started) / 1000) });
		};
		tick();
		const timer = window.setInterval(tick, 1000);
		try {
			await host.run(instruction, options.scope, options.sources);
			if (options.scope === 'summary') options.rememberSummary(instruction);
			root.hidden = true;
		} catch (error) {
			status.textContent = error instanceof Error ? error.message : t('AI 没能写出来');
			status.classList.add('is-error');
			choices = [{ label: t('重试'), run: () => void run(last) }];
			at = 0;
			draw();
		} finally {
			window.clearInterval(timer);
			running = false;
			root.classList.remove('is-running');
			options.root.inert = false;
			input.disabled = false;
			if (!root.hidden) input.focus();
		}
	}

	input.addEventListener('input', () => {
		options.inputChanged();
		const typed = input.value.trim();
		const filtered = presets().filter((label) => !typed || label.includes(typed));
		choices = [...(typed ? [{ label: t('让 AI：{typed}', { typed }), run: () => void run(typed) }] : []), ...filtered.map((label) => ({ label, run: () => void run(label) }))];
		if (!typed && options.scope === 'block') choices.push({ label: t('在终端里问 AI…'), run: () => { root.hidden = true; host.askInTerminal(); } });
		at = 0;
		draw();
	});
	input.addEventListener('keydown', (event) => {
		if (event.isComposing) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			close();
		} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			if (!choices.length) return;
			at = (at + (event.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length;
			draw();
		} else if (event.key === 'Enter') {
			event.preventDefault();
			choices[at]?.run();
		}
	});
	document.addEventListener('keydown', (event) => {
		if (event.key === 'Escape' && !root.hidden && (running || root.contains(event.target as Node))) {
			event.preventDefault();
			close();
		}
	});
	document.addEventListener('mousedown', (event) => {
		if (!root.hidden && !running && !root.contains(event.target as Node)) root.hidden = true;
	});

	return {
		/** Opens under `anchor` (the blocks selected, or the empty line), for them rewritten or something written there. */
		open(mode: 'rewrite' | 'write', anchor: DOMRect | null, config: WritingOptions): void {
			if (running) return;
			options?.root.remove();
			options = writingOptions(input, config, mode === 'write', scope => {
				input.placeholder = scope === 'summary' ? t('小结要突出哪些内容？') : scope === 'page' ? t('让 AI 怎样改整篇笔记？') : mode === 'rewrite' ? t('让 AI 怎么改这段…') : t('让 AI 在这里写什么…');
				input.dispatchEvent(new Event('input'));
			});
			root.insertBefore(options.root, status);
			root.dataset.mode = mode;
			root.hidden = false;
			status.textContent = '';
			status.classList.remove('is-error');
			input.value = '';
			input.placeholder = mode === 'rewrite' ? t('让 AI 怎么改这段…') : t('让 AI 在这里写什么…');
			input.dispatchEvent(new Event('input'));
			const width = Math.min(460, window.innerWidth - 32);
			const left = Math.max(16, Math.min((anchor?.left ?? window.innerWidth / 2 - width / 2), window.innerWidth - width - 16));
			const below = (anchor?.bottom ?? window.innerHeight / 3) + 8;
			root.style.width = `${width}px`;
			root.style.left = `${left}px`;
			root.style.top = `${Math.max(12, Math.min(below, window.innerHeight - 440))}px`;
			root.style.maxHeight = `${window.innerHeight - parseFloat(root.style.top) - 12}px`;
			root.scrollTop = 0;
			input.focus();
		},
		get busy() { return running; },
		/** Asks again what was asked last (the review bar's 重试). */
		retry(): void {
			if (!last) return;
			root.hidden = false;
			void run(last);
		},
	};
}
