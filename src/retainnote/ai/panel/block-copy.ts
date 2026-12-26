import { t } from '@blog/i18n/index.mjs';
import { COPY_ICON } from '../copy-icon';
import { showCopied } from './copy-button';
import { copyAs, htmlOfSelection } from './selection-copy';
import './block-copy.css';

/** Both renderers keep the source on the block. Read it at the moment of
 * copying, including any updates to the streamed text or expanded fold. */
export async function copyBlock(block: HTMLElement): Promise<void> {
	const text = block.dataset.markdown;
	if (!text) return;
	const range = block.ownerDocument.createRange();
	range.selectNodeContents(block);
	// An interactive preview's controls and a folded summary don't represent
	// the original. Offer the source to HTML-only paste targets as well.
	let html: string;
	if (block.hasAttribute('data-copy-original') || block.querySelector('.ai-preview, .ai-drawing')) {
		const source = block.ownerDocument.createElement('pre');
		source.textContent = text;
		html = source.outerHTML;
	} else {
		html = htmlOfSelection(range);
	}
	const button = block.querySelector<HTMLElement>(':scope > .ai-block-copy');
	if (await copyAs(text, html) && button?.isConnected) showCopied(button);
}

/** A button shared by React's live blocks and the installed server HTML.
 * Keep it out of the text flow and of the native mouse selection. */
export function prepareBlockCopy(button: HTMLButtonElement | null): void {
	if (!button) return;
	button.type = 'button';
	button.className = 'ai-block-copy';
	button.title = t('复制此块');
	button.setAttribute('aria-label', button.title);
	button.innerHTML = COPY_ICON;
	button.onmousedown = (event) => event.preventDefault();
	button.onmouseup = (event) => event.stopPropagation();
	button.onclick = () => {
		const block = button.parentElement;
		if (block) void copyBlock(block);
	};
}
