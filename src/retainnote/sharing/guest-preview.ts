import DOMPurify from 'dompurify';
import { staticWidgetShadow, widgetFile, widgetIsStatic, widgetOptions, WIDGET_LANGUAGE } from '@blog/markdown/widgets/widgets.mjs';
import { t } from '@blog/i18n/index.mjs';
import { diagramPreview, observeDiagrams } from '../../../plugins/mermaid/diagram-blocks.ts';
import '../../../plugins/mermaid/mermaid.css';
import '../../../plugins/widget/widgets.css';

// The same static widget document as the main editor. Scripted widgets and
// @file references stay in the ordinary code editor on the isolated origin.
const previews = new Map<string, { content: string; title: string }>();
export function guestPreview(language: string, content: string, meta = ''): HTMLElement | null {
	const diagram = diagramPreview(language, content, meta);
	if (diagram) return diagram;
	if (language.toLowerCase() !== WIDGET_LANGUAGE || widgetFile(content) || !widgetIsStatic(content)) return null;
	const figure = document.createElement('figure');
	const id = crypto.randomUUID();
	figure.className = 'note-widget';
	figure.dataset.sharedWidget = id;
	previews.set(id, { content, title: widgetOptions(meta).title || '' });
	if (previews.size > 64) previews.delete(previews.keys().next().value!);
	return figure;
}

export function watchGuestPreviews(host: HTMLElement) {
	function draw() {
		for (const figure of host.querySelectorAll<HTMLElement>('figure[data-shared-widget]')) {
			const item = previews.get(figure.dataset.sharedWidget!);
			delete figure.dataset.sharedWidget;
			if (!item) continue;
			const view = document.createElement('div');
			view.className = 'note-widget-static';
			view.setAttribute('role', 'group');
			view.setAttribute('aria-label', item.title || t('交互模块'));
			const root = view.attachShadow({ mode: 'open' });
			const content = DOMPurify.sanitize(staticWidgetShadow(item.content) ?? '', {
				RETURN_DOM_FRAGMENT: true,
				FORBID_TAGS: ['iframe', 'script', 'object', 'embed', 'meta', 'base', 'link', 'form'],
				FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset', 'srcdoc', 'formaction', 'action', 'autofocus'],
			});
			if (content) root.append(content);
			figure.replaceChildren(view);
			if (item.title) {
				const caption = document.createElement('figcaption');
				caption.textContent = item.title;
				figure.append(caption);
			}
		}
	}
	const observer = new MutationObserver(draw);
	observer.observe(host, { childList: true, subtree: true });
	draw();
	const stopDiagrams = observeDiagrams(host);
	return () => {
		stopDiagrams();
		observer.disconnect();
		previews.clear();
	};
}
