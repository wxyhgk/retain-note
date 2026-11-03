// A book read beside its notes: the note in the middle (the Studio's editor, the page as any other), RetainPDF's reader
// (翻译's frame) on its right; between them a line to drag (the book's width kept in this browser) and 收起原书. The
// shell says `data-book="open"`, and the page's CSS lays them side by side in the editor's view (studio-page.css).
import { t } from '@blog/i18n/index.mjs';

const WIDTH_KEY = 'retainpdf-book-width';
/** The book narrower than this, or the note narrower than this, is not let happen while dragging. */
const NARROWEST = 360;

function keptWidth(): number | null {
	try {
		const width = Number(localStorage.getItem(WIDTH_KEY));
		return Number.isFinite(width) && width >= NARROWEST ? width : null;
	} catch {
		return null;
	}
}

export function createBookDock(shell: HTMLElement, translateView: HTMLElement, host: { close(): void }) {
	const width = keptWidth();
	if (width) shell.style.setProperty('--book-width', `${width}px`);
	const divider = document.createElement('div');
	divider.className = 'book-divider';
	divider.setAttribute('role', 'separator');
	divider.setAttribute('aria-orientation', 'vertical');
	divider.setAttribute('aria-label', t('拖动改原书的宽度'));
	const close = document.createElement('button');
	close.type = 'button';
	close.id = 'book-close';
	close.className = 'book-close';
	close.title = t('收起原书');
	close.setAttribute('aria-label', t('收起原书'));
	close.textContent = '›';
	close.addEventListener('click', () => host.close());
	close.addEventListener('pointerdown', (event) => event.stopPropagation());
	divider.append(close);
	translateView.append(divider);

	// Dragged: the pointer kept by the line (not lost into the frame), the frame not taking it meanwhile.
	divider.addEventListener('pointerdown', (event) => {
		event.preventDefault();
		divider.setPointerCapture(event.pointerId);
		shell.dataset.resizingBook = '';
		const right = shell.querySelector<HTMLElement>('.workspace-main')!.getBoundingClientRect().right;
		const move = (moved: PointerEvent) => {
			const room = translateView.parentElement!.getBoundingClientRect().width;
			const next = Math.round(Math.min(Math.max(right - moved.clientX, NARROWEST), room - NARROWEST));
			shell.style.setProperty('--book-width', `${next}px`);
		};
		const done = () => {
			divider.removeEventListener('pointermove', move);
			delete shell.dataset.resizingBook;
			try {
				const kept = parseInt(shell.style.getPropertyValue('--book-width'), 10);
				if (kept) localStorage.setItem(WIDTH_KEY, String(kept));
			} catch {
				// Not kept: this time only.
			}
		};
		divider.addEventListener('pointermove', move);
		divider.addEventListener('lostpointercapture', done, { once: true });
	});

	return {
		get open(): boolean {
			return shell.dataset.book === 'open';
		},
		set open(open: boolean) {
			if (open) shell.dataset.book = 'open';
			else delete shell.dataset.book;
		},
	};
}
