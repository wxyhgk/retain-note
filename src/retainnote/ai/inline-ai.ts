import { t } from '@blog/i18n/index.mjs';
import { element } from '@blog/ui/dom.ts';
import { writingOptions, type WritingOptions } from './writing-options';
import type { WritingScope } from './inline-targets';
import './inline-ai.css';

/** What the AI in the editor box needs of the RetainNote: to ask (resolving once what the AI wrote is shown), to stop, the old way. */
export type InlineAiHost = {
	/** Asks the AI to do `instruction`; resolves once what it wrote is shown to review, rejects with why not. */
	run(instruction: string, scope: WritingScope, sources: string[], preview: (delta: string) => void): Promise<void>;
	focusEditor(): void;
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
	const field = element('div', 'inline-ai-field');
	const star = element('span', 'inline-ai-star', '✦');
	star.setAttribute('aria-hidden', 'true');
	const button = (className: string, label: string, icon: string) => {
		const control = element('button', className, icon);
		control.type = 'button';
		control.title = label;
		control.setAttribute('aria-label', label);
		return control;
	};
	const submit = button('inline-ai-submit', t('生成草稿'), '↑');
	const dismiss = button('inline-ai-dismiss', t('关闭 AI 写作'), '×');
	const stop = button('inline-ai-stop', t('停止生成'), t('停止'));
	const progress = element('div', 'inline-ai-progress');
	const draft = element('div', 'inline-ai-draft');
	draft.setAttribute('role', 'region');
	draft.setAttribute('aria-label', t('生成中的草稿'));
	draft.hidden = stop.hidden = true;
	dismiss.onclick = stop.onclick = () => close();
	submit.onclick = () => choices[at]?.run();
	field.append(star, input, dismiss, submit);
	const status = element('p', 'inline-ai-status');
	status.setAttribute('role', 'status');
	const list = element('div', 'inline-ai-list');
	list.setAttribute('role', 'listbox');
	progress.append(status, stop);
	root.append(field, progress, draft, list);
	document.body.append(root);

	let choices: Array<{ label: string; custom?: boolean; run: () => void }> = [];
	let at = 0;
	let active: symbol | null = null;
	let last = '';
	let options: ReturnType<typeof writingOptions>;
	const presets = () => options.scope === 'summary'
		? [...new Set([options.summaryPrompt, t('提炼核心观点和结论'), t('列出待办事项与负责人'), t('汇总决定、分歧和下一步')].filter(Boolean))]
		: (options.scope === 'continue' || (root.dataset.mode === 'write' && options.scope === 'block')) ? WRITES : REWRITES;

	function finish(): void {
		active = null;
		root.classList.remove('is-running');
		options.root.inert = false;
		options.root.hidden = input.disabled = false;
		stop.hidden = draft.hidden = true;
		dismiss.hidden = false;
		draft.replaceChildren();
	}
	function close(): void {
		root.hidden = true;
		if (active) {
			host.stop();
			finish();
		}
		host.focusEditor();
	}

	function draw(): void {
		submit.hidden = Boolean(active) || !input.value.trim();
		// A free-form request already has a submit button and Enter. Only echo it
		// in the list when there are also matching presets to choose between.
		list.hidden = !choices.length || (choices.length === 1 && choices[0]?.custom === true);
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
		if (!instruction.trim() || active) return;
		const runId = active = Symbol();
		last = input.value = instruction;
		options.root.hidden = submit.hidden = dismiss.hidden = true;
		stop.hidden = false;
		root.scrollTop = 0;
		root.classList.add('is-running');
		options.root.inert = true;
		status.classList.remove('is-error');
		input.disabled = true;
		list.replaceChildren();
		stop.focus({ preventScroll: true });
		const started = Date.now();
		const tick = () => {
			status.textContent = t('AI 正在写…（{seconds} 秒，Esc 停下）', { seconds: Math.round((Date.now() - started) / 1000) });
		};
		tick();
		const timer = window.setInterval(() => {
			if (active === runId) tick();
			else window.clearInterval(timer);
		}, 1000);
		const text = document.createTextNode('');
		draft.replaceChildren(text);
		let pending = '';
		let frame = 0;
		const preview = (delta: string) => {
			if (active !== runId) return;
			pending += delta;
			if (!frame) frame = requestAnimationFrame(() => {
				frame = 0;
				if (active !== runId) return;
				const follow = draft.scrollTop >= draft.scrollHeight - draft.clientHeight - 20;
				draft.hidden = false;
				text.appendData(pending);
				pending = '';
				if (follow) draft.scrollTop = draft.scrollHeight;
			});
		};
		try {
			await host.run(instruction, options.scope, options.sources, preview);
			if (active !== runId) return;
			if (options.scope === 'summary') options.rememberSummary(instruction);
			root.hidden = true;
		} catch (error) {
			if (active !== runId) return;
			status.textContent = error instanceof Error ? error.message : t('AI 没能写出来');
			status.classList.add('is-error');
			choices = [{ label: t('重试'), run: () => void run(last) }];
			at = 0;
			draw();
		} finally {
			window.clearInterval(timer);
			cancelAnimationFrame(frame);
			if (active === runId) {
				finish();
				if (!root.hidden) input.focus();
			}
		}
	}

	input.addEventListener('input', () => {
		options.inputChanged();
		const typed = input.value.trim();
		const filtered = presets().filter((label) => !typed || label.includes(typed));
		choices = [...(typed ? [{ custom: true, label: t('让 AI：{typed}', { typed }), run: () => void run(typed) }] : []), ...filtered.map((label) => ({ label, run: () => void run(label) }))];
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
			list.children[at]?.scrollIntoView({ block: 'nearest' });
		} else if (event.key === 'Enter') {
			event.preventDefault();
			choices[at]?.run();
		}
	});
	document.addEventListener('keydown', (event) => {
		if (event.key === 'Escape' && !root.hidden && (active || root.contains(event.target as Node))) {
			event.preventDefault();
			close();
		}
	});
	document.addEventListener('mousedown', (event) => {
		if (!root.hidden && !active && !root.contains(event.target as Node)) root.hidden = true;
	});

	return {
		/** Opens under `anchor` (the blocks selected, or the empty line), for them rewritten or something written there. */
		open(mode: 'rewrite' | 'write', anchor: DOMRect | null, config: WritingOptions): void {
			if (active) return;
			options?.root.remove();
			options = writingOptions(input, config, mode === 'write', scope => {
				input.placeholder = scope === 'summary' ? t('小结要突出哪些内容？') : scope === 'page' ? t('让 AI 怎样改整篇笔记？') : scope === 'continue' ? t('想在这一段后面写什么？') : mode === 'rewrite' ? t('让 AI 怎么改这段…') : t('让 AI 在这里写什么…');
				input.dispatchEvent(new Event('input'));
			});
			root.insertBefore(options.root, progress);
			root.dataset.mode = mode;
			root.hidden = false;
			status.textContent = '';
			status.classList.remove('is-error');
			input.value = '';
			input.placeholder = mode === 'rewrite' ? t('让 AI 怎么改这段…') : t('让 AI 在这里写什么…');
			input.dispatchEvent(new Event('input'));
			const width = Math.min(492, window.innerWidth - 24);
			const left = Math.max(12, Math.min(anchor?.left ?? window.innerWidth / 2 - width / 2, window.innerWidth - width - 12));
			const below = (anchor?.bottom ?? window.innerHeight / 3) + 8;
			const above = (anchor?.top ?? 0) - 8;
			const up = window.innerHeight - below < 320 && above > window.innerHeight - below;
			const offset = Math.max(12, Math.min(up ? window.innerHeight - above : below, window.innerHeight - 240));
			root.style.width = `${width}px`;
			root.style.left = `${left}px`;
			root.style.top = up ? 'auto' : `${offset}px`;
			root.style.bottom = up ? `${offset}px` : 'auto';
			root.style.maxHeight = `${window.innerHeight - offset - 12}px`;
			root.scrollTop = 0;
			input.focus();
		},
		get busy() { return Boolean(active); },
		reset(): void {
			if (!root.hidden) close();
			last = input.value = '';
		},
		/** Asks again what was asked last (the review bar's 重试). */
		retry(): void {
			if (!last) return;
			root.hidden = false;
			void run(last);
		},
	};
}
