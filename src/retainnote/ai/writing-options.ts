import { t } from '@blog/i18n/index.mjs';
import { element } from '@blog/ui/dom.ts';
import { keptText, keepText } from '../common/kept';
import { MAX_SOURCES, type WritingPage, type WritingScope } from './inline-targets';

const SAVED = 'retainnote.writing.instructions.v1';
const sourceKey = (slug: string) => 'retainnote.writing.sources.v1.' + encodeURIComponent(slug);
const summaryKey = (slug: string) => 'retainnote.writing.summary.v1.' + encodeURIComponent(slug);
const readList = (key: string, limit: number): string[] => {
	try {
		const stored = JSON.parse(keptText(key) ?? '[]');
		return Array.isArray(stored) ? [...new Set<string>(stored.filter(value => typeof value === 'string' && value.trim()))].slice(0, limit) : [];
	} catch {
		return [];
	}
};

function button(label: string, run: () => void) {
	const node = element('button', 'writing-action', label);
	node.type = 'button';
	node.addEventListener('click', run);
	return node;
}

export type WritingOptions = { slug: string; words: boolean; pages: () => WritingPage[] };

export function writingOptions(input: HTMLInputElement, options: WritingOptions, write: boolean, refresh: (scope: WritingScope) => void) {
	const root = element('div', 'writing-options');
	const scopes = element('div', 'writing-scopes');
	scopes.setAttribute('role', 'group');
	scopes.setAttribute('aria-label', t('写作范围'));
	const tools = element('div', 'writing-tools');
	const details = element('div', 'writing-details');
	const summary = element('div', 'writing-hint');
	const sources = new Set(readList(sourceKey(options.slug), MAX_SOURCES));
	let pinned = sources.size > 0;
	let scope: WritingScope = options.words ? 'words' : 'block';
	const labels: Record<WritingScope, string> = { words: t('选中文字'), block: write ? t('在此插入') : t('整段'), continue: t('段后续写'), page: t('整篇'), summary: t('AI 小结') };
	function change(next: WritingScope) {
		scope = next;
		for (const node of scopes.querySelectorAll('button')) node.setAttribute('aria-pressed', String(node.dataset.scope === next));
		summary.textContent = next === 'continue' ? t('保留当前段落，在下方插入新内容。') : next === 'summary' ? t('生成或更新「AI 小结」一节，先预览再接受。') : next === 'page' ? t('将整篇正文交给 AI，保留页面属性。') : '';
		summary.hidden = !summary.textContent;
		details.hidden = true;
		refresh(scope);
		input.focus();
	}
	for (const key of Object.keys(labels) as WritingScope[]) {
		if ((key === 'words' && !options.words) || (key === 'continue' && write)) continue;
		const pick = button(labels[key], () => change(key));
		pick.dataset.scope = key;
		pick.setAttribute('aria-pressed', String(scope === key));
		scopes.append(pick);
	}
	const saveSources = () => keepText(sourceKey(options.slug), JSON.stringify(pinned ? [...sources] : []));
	const references = button('', () => {
		if (!open('sources')) return;
		const filter = element('input', 'writing-filter');
		filter.placeholder = t('搜索页面标题或 slug');
		filter.setAttribute('aria-label', t('搜索参考页'));
		const items = element('div', 'writing-items');
		const pin = element('label', 'writing-pin');
		const remember = element('input');
		remember.type = 'checkbox';
		remember.checked = pinned;
		remember.onchange = () => { pinned = remember.checked; saveSources(); update(); };
		pin.append(remember, t('在这篇笔记固定参考页'));
		const pages = options.pages().filter(page => page.slug !== options.slug);
		const index = new Map(pages.map(page => [page.slug, page]));
		const draw = () => {
			items.replaceChildren();
			const query = filter.value.trim().toLocaleLowerCase();
			const selected = [...sources].map(slug => index.get(slug) ?? { slug, title: t('页面不可用，请移除') });
			const shown = pages.filter(page => !sources.has(page.slug) && (page.title + ' ' + page.slug).toLocaleLowerCase().includes(query)).slice(0, 40);
			for (const page of [...selected, ...shown]) {
				const item = element('label', 'writing-page');
				const check = element('input');
				check.type = 'checkbox';
				check.checked = sources.has(page.slug);
				check.disabled = !check.checked && sources.size >= MAX_SOURCES;
				check.onchange = () => {
					if (check.checked) sources.add(page.slug);
					else sources.delete(page.slug);
					if (pinned) saveSources();
					update();
					draw();
					items.querySelectorAll('input').forEach(box => { if (box.value === page.slug) box.focus(); });
				};
				check.value = page.slug;
				item.append(check, element('span', '', page.title), element('small', '', page.slug));
				items.append(item);
			}
			if (!items.childElementCount) items.append(element('p', 'writing-hint', t('没有匹配的参考页')));
		};
		filter.oninput = draw;
		details.append(filter, items, pin, element('p', 'writing-hint', t('最多 5 页，每页前 6000 字会随指令发送给所选 AI。')));
		draw();
		filter.focus();
	});
	const library = button(t('常用指令'), () => {
		if (open('library')) drawLibrary();
	});
	function drawLibrary() {
		const instructions = readList(SAVED, 16);
		const instruction = input.value.trim();
		const add = button(t('收藏当前指令'), () => {
			keepText(SAVED, JSON.stringify([instruction, ...instructions].slice(0, 16)));
			drawLibrary();
		});
		add.disabled = !instruction || instructions.includes(instruction) || instruction.length > 2000;
		details.replaceChildren(add);
		if (!instructions.length) details.append(element('p', 'writing-hint', t('在上方输入指令后收藏，可在其他笔记复用。')));
		for (const value of instructions) {
			const row = element('div', 'writing-preset');
			const use = button(value, () => {
				input.value = value;
				details.hidden = true;
				input.dispatchEvent(new Event('input'));
				input.focus();
			});
			use.title = value;
			const remove = button(t('移除'), () => {
				keepText(SAVED, JSON.stringify(instructions.filter(other => value !== other)));
				drawLibrary();
			});
			row.append(use, remove);
			details.append(row);
		}
	}
	function open(name: string) {
		const same = !details.hidden && details.dataset.name === name;
		details.hidden = same;
		details.dataset.name = name;
		details.replaceChildren();
		if (same) input.focus();
		return !same;
	}
	function update() {
		references.textContent = (pinned && sources.size ? t('固定参考页') : t('参考页')) + (sources.size ? ' · ' + sources.size : '');
		references.setAttribute('aria-pressed', String(sources.size > 0));
	}
	summary.hidden = details.hidden = true;
	update();
	tools.append(references, library);
	root.append(scopes, summary, tools, details);
	return {
		root,
		get scope() { return scope; },
		get sources() { return [...sources]; },
		get summaryPrompt() { return keptText(summaryKey(options.slug)) ?? ''; },
		rememberSummary(text: string) { keepText(summaryKey(options.slug), text); },
		inputChanged() {
			if (!details.hidden && details.dataset.name === 'library') drawLibrary();
		},
	};
}
