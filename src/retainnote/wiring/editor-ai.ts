// The AI in the editor: ⌘J (rewrite or write, reviewed in place), 在终端里问 AI, 识别… (a picture read by the large
// model), OCR 成子页面 (a PDF read into a page); the task tray, which says when the last is over.
import type { EditorView } from '@milkdown/prose/view';
import { t } from '@blog/i18n/index.mjs';
import { Recognizers, type Recognizer } from '@blog/kernel/ui.ts';
import { aiSettings, askInline, cancelInline, putBelowImage, recognizeImage, startOcr, warmInline } from '../api/client';
import { chosenAI } from '../ai/ai-panel';
import { createInlineAi, previewSharedWriting } from '../ai/inline-ai';
import { continuationTarget, documentTarget, markedTarget, proposal, writingInstruction, type WritingTarget } from '../ai/inline-targets';
import { getArticle } from '../api/articles';
import { showContextMenu } from '../common/context-menu';
import { showToast } from '../common/toast';
import { sourceLinesOf } from '@blog/document/source-lines.ts';
import { createTaskTray } from '../panels/task-tray';
import { pluginRecognizers } from '../plugins';
import { aiReady, openAiSettings } from '../shell/dialogs/ask';
import type { RetainNote } from './retainnote';

export function createEditorAi(retainnote: RetainNote) {
	const { shell, session, editor, articleList } = retainnote;

	/** PDFs read before their start was said. */
	const overEarly = new Set<string>();
	createTaskTray(shell.querySelector<HTMLElement>('#task-tray')!, {
		ended(task) {
			if (task.kind === 'ocr') overEarly.add(task.id);
			if (task.state === 'failed') showToast(`${task.title}：${task.error ?? t('出错了')}`, true);
			// A PDF read: its page, to open.
			const page = task.kind === 'ocr' && task.state === 'done' ? (task.result as { page?: string } | null)?.page : undefined;
			if (page) {
				void articleList.load();
				showToast(t('已识别成子页面「{title}」', { title: task.title.replace(/^PaddleOCR：/u, '') }), { action: { label: t('打开'), run: () => void session.open(page) } });
			}
		},
	});

	/**
	 * 在终端里问 AI: the article saved, the lines the selected blocks are in, and a question about them typed into the
	 * terminal for the author to finish and send (what 「问 AI」 did before the AI in the editor).
	 */
	async function askInTerminal(): Promise<void> {
		const slug = session.slug;
		const marked = slug ? editor.markSelection() : null;
		if (!slug || !marked) return;
		if (!(await session.flush())) {
			showToast(t('页面还没保存好，保存后再问 AI'), true);
			return;
		}
		const lines = sourceLinesOf(session.current.source, marked);
		if (!lines) {
			showToast(t('没找到选中的内容在文件里的位置'), true);
			return;
		}
		retainnote.sidePanel.show('terminal');
		retainnote.terminal.ask(slug, lines);
	}

	/** What the AI in the editor is asked about: the blocks selected (or the empty line), what is before and after, kept for 重试. */
	let inlineAsk: { slug: string; block: WritingTarget; words: WritingTarget | null; source: string } | null = null;
	let inlineId = '';
	const inlineAi = createInlineAi({
		async run(instruction, scope, references, preview) {
			const asked = inlineAsk;
			if (!asked || session.slug !== asked.slug) throw new Error(t('已经换了页面'));
			const target = scope === 'words' ? asked.words : scope === 'block' ? asked.block : scope === 'continue' ? continuationTarget(asked.block) : documentTarget(asked.source, scope);
			if (!target) throw new Error(t('请重新选择要改写的文字'));
			const id = inlineId = crypto.randomUUID();
			const check = () => {
				if (inlineId !== id || session.slug !== asked.slug) throw new Error(t('本次写作已取消'));
				if (session.current.source !== asked.source || session.hasUnsavedEdits()) throw new Error(t('AI 写的时候页面改过了：再选一次，重新问'));
			};
			check();
			const sources = await Promise.all(references.map(async slug => {
				const page = articleList.articles().find(entry => entry.slug === slug);
				if (!page || slug === asked.slug) throw new Error(t('参考页已失效，请重新选择'));
				const { source, revision } = await getArticle(slug);
				return { slug, title: page.title, revision, source };
			}));
			check();
			const { agent, options } = chosenAI();
			const { mode, before, after, selected } = target;
			const { markdown } = await askInline({ id, agent, options, mode, instruction: writingInstruction(target, instruction, sources), slug: asked.slug, selected, before, after }, delta => {
				if (inlineId === id && session.slug === asked.slug) preview(delta);
			});
			check();
			await Promise.all(sources.map(async page => {
				if ((await getArticle(page.slug)).revision !== page.revision) throw new Error(t('参考页已变化，请重试以使用最新内容'));
			}));
			check();
			// Shown in place, to accept or reject (the review bar); taken, it is saved as any edit.
			// The review promise settles only after the author decides. Release the composer for retry now.
			void session.reviewProposal(proposal(target, markdown), asked.source, previewSharedWriting).catch(error => {
				showToast(error instanceof Error ? error.message : t('无法打开改写预览'), true);
			});
		},
		stop() {
			if (inlineId) void cancelInline(inlineId).catch(() => {});
			inlineId = '';
		},
		askInTerminal: () => void askInTerminal(),
		focusEditor() {
			if (session.slug === inlineAsk?.slug) editor.view()?.focus();
		},
	});

	session.subscribe(({ article }) => {
		if (inlineAsk && inlineAsk.slug !== article?.slug) {
			inlineAsk = null;
			inlineAi.reset();
		}
	});

	/** Where the selection (or the caret) is on screen, for the AI's box to open under. */
	function selectionRect(): DOMRect | null {
		const selection = window.getSelection();
		if (!selection?.rangeCount) return null;
		const range = selection.getRangeAt(0);
		const rect = range.getBoundingClientRect();
		const node = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
		// A click near the end of a line should not push the composer onto the side panel.
		// Keep the caret's vertical position even in very long paragraphs.
		const block = node?.closest('p, h1, h2, h3, h4, h5, h6, li, pre, td, th')?.getBoundingClientRect();
		if (rect.width || rect.height) return block ? new DOMRect(block.left, rect.top, block.width, rect.height) : rect;
		return block ?? node?.getBoundingClientRect() ?? null;
	}

	/**
	 * The AI in the editor (⌘J, the toolbar, a block's menu; Space on an empty line), as Notion's: the selected blocks
	 * (or the one the caret is in) rewritten, or something written on the empty line, as the author says in its box;
	 * what it writes comes in place as differences to accept or reject. The article is saved first, so what is asked
	 * about is what is on disk.
	 */
	async function askAI(): Promise<void> {
		if (inlineAi.busy) return;
		const slug = session.slug;
		if (!slug) return;
		const marked = editor.markSelection();
		const block = markedTarget(marked, 'block');
		if (!block) return;
		const markedWords = editor.markSelection(true);
		const words = markedTarget(markedWords, 'words');
		const anchor = selectionRect();
		if (!(await session.flush())) {
			showToast(t('页面还没保存好，保存后再问 AI'), true);
			return;
		}
		if (session.slug !== slug || inlineAi.busy) return;
		if (editor.markSelection() !== marked || editor.markSelection(true) !== markedWords) {
			showToast(t('保存时选区已变化，请重新选择'), true);
			return;
		}
		inlineAsk = { slug, block, words, source: session.current.source };
		inlineAi.open(block.mode, anchor, { slug, words: Boolean(words), pages: () => articleList.articles() });
		// The AI made ready while the author says what they want.
		void warmInline(chosenAI().agent).catch(() => {});
	}

	/**
	 * OCR 成子页面: a PDF of the open article (`path` in it) read by PaddleOCR into a page under it (server/tasks/pdf-ocr.mjs),
	 * made at once and filled in as a task; from the line linking to the PDF (`view`, `pos`), the page linked on a line under it.
	 */
	async function ocrPdf(path: string, view?: EditorView, pos?: number): Promise<void> {
		const slug = session.slug;
		if (!slug) return;
		try {
			const { task, page } = await startOcr(slug, path);
			void articleList.load();
			// Already read: what says so (with 打开) stays, not covered by this.
			if (!overEarly.delete(task)) showToast(t('正在用 PaddleOCR 识别 {path}，结果写进子页面「{title}」', { path, title: page.title }));
			const at = view && pos !== undefined && !view.isDestroyed ? view.state.doc.nodeAt(pos) : null;
			const link = view?.state.schema.marks.link;
			// Still the line linking to the PDF: the page under it.
			if (view && at?.textContent && at.isTextblock && link) {
				const line = view.state.schema.nodes.paragraph!.create(null, view.state.schema.text(page.title, [link.create({ href: page.href, title: null })]));
				view.dispatch(view.state.tr.insert(pos! + at.nodeSize, line));
			}
		} catch (error) {
			showToast(error instanceof Error ? error.message : t('没能开始识别'), true);
		}
	}

	/**
	 * 识别…: the picture at `pos` read by the large model of AI 设置, as what the author picks
	 * (`ctx.recognizers`: a formula, text, a table…). What is read is put under the picture on disk,
	 * the article saved first: it comes back as a change to accept or not, the text before it in history.
	 */
	function recognizePicture(view: EditorView, pos: number): void {
		const slug = session.slug;
		const src = String(view.state.doc.nodeAt(pos)?.attrs.src ?? '');
		if (!slug || !src) return;
		const kinds = pluginRecognizers()?.list() ?? [];
		if (!kinds.length) {
			showToast(t('没有可用的识别：插件「recognize」关掉了？'), true);
			return;
		}
		const anchor = view.nodeDOM(pos);
		showContextMenu(
			kinds.map((kind) => ({ label: kind.label, action: () => void readPicture(slug, src, kind) })),
			anchor instanceof HTMLElement ? anchor : { x: innerWidth / 2, y: innerHeight / 3 },
		);
	}

	async function readPicture(slug: string, src: string, kind: Recognizer): Promise<void> {
		let settings = await aiSettings().catch(() => null);
		if (!settings || !aiReady(settings)) settings = await openAiSettings(t('识别图片要用大模型：先选好服务、模型，填上 key。'));
		if (!settings || !aiReady(settings)) return;
		await session.flush();
		showToast(t('正在识别（{label}）…', { label: kind.label }));
		try {
			const answer = await recognizeImage(slug, src, kind.prompt);
			if (!answer.trim()) {
				showToast(t('图里没读出这一类内容'), true);
				return;
			}
			await putBelowImage(slug, src, Recognizers.markdown(kind, answer));
			showToast(t('识别好了，放在图下面：接受或拒绝'));
		} catch (error) {
			showToast(t('没能识别：{error}', { error: error instanceof Error ? error.message : String(error) }), true);
		}
	}

	return { askAI, ocrPdf, recognizePicture, retry: () => inlineAi.retry() };
}
