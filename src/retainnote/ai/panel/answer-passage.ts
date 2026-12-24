// From Kettu: src/renderer/src/features/session/passage-range.ts (adapted).
import { t } from '@blog/i18n/index.mjs';
import { showToast } from '../../common/toast';
import { findPassage, passageAt, type AnswerAnchor, type Passage } from './annotations';

export function answerPassage(message: Element, range: Range) {
	const start = range.cloneRange();
	start.selectNodeContents(message);
	start.setEnd(range.startContainer, range.startOffset);
	return passageAt(message.textContent ?? '', start.toString().length, range.toString());
}

function passageRange(message: Element, passage: Passage) {
	const start = findPassage(message.textContent ?? '', passage);
	if (start === null) return null;
	const end = start + passage.selected.length;
	const walker = document.createTreeWalker(message, NodeFilter.SHOW_TEXT);
	const range = document.createRange();
	let offset = 0;
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const next = offset + (node.textContent?.length ?? 0);
		if (offset <= start && start < next) range.setStart(node, start - offset);
		if (offset < end && end <= next) {
			range.setEnd(node, end - offset);
			return range;
		}
		offset = next;
	}
	return null;
}

const jump = 'retainnote-show-annotation';
export function showAnswerPassage(id: string, source: AnswerAnchor) {
	window.dispatchEvent(new CustomEvent(jump, { detail: { id, source } }));
}

/** Virtuoso mounts the requested turn after goToItem has unfolded it. */
export function watchAnswerPassages(id: string | undefined, root: HTMLElement | null, goToItem: (item: string) => void) {
	if (!id || !root) return;
	let timer: number;
	function show(event: Event) {
		const request = (event as CustomEvent<{ id: string; source: AnswerAnchor }>).detail;
		if (request.id !== id) return;
		clearTimeout(timer);
		const { item, passage } = request.source;
		goToItem(item);
		const deadline = Date.now() + 2200;
		const look = () => {
			const message = root?.querySelector(`.ai-answer[data-item="${CSS.escape(item)}"] .ai-message`);
			const range = message && passageRange(message, passage);
			if (!range) {
				if (Date.now() < deadline) timer = window.setTimeout(look, 80);
				else showToast(t('无法确认批注位置，请展开全文并核对原句'));
				return;
			}
			const selection = document.getSelection();
			selection?.removeAllRanges();
			selection?.addRange(range);
			const viewport = root?.querySelector<HTMLElement>('.ai-transcript');
			if (viewport) viewport.scrollTop += range.getBoundingClientRect().top - viewport.getBoundingClientRect().top - viewport.clientHeight / 3;
		};
		timer = window.setTimeout(look, 410);
	}
	window.addEventListener(jump, show);
	return () => {
		clearTimeout(timer);
		window.removeEventListener(jump, show);
	};
}
