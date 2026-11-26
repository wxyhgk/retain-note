import { t } from '@blog/i18n/index.mjs';
import { renderMathHtml } from '@blog/math/render.ts';
import { showContextMenu } from '../common/context-menu';
import type { Bookmarks } from './bookmarks.ts';

/**
 * 书签 · N in the outline at the editor's right edge, under its headings, as ArcMD lists them (internal/editor/bookmarks.go
 * `bookmarkSection`; MIT, Copyright (c) 2026 ArcMD contributors): in the order of the article, a formula block's drawn
 * small; a click glides there and lights it up, its × or its menu takes it away, its menu (or a double click) names
 * it. In the rail, a small mark for each, so the outline shows (and opens on hover) for an article with bookmarks and
 * no headings.
 */

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>';
const CLOSE =
	'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

export function createBookmarkList(rail: HTMLElement, bookmarks: Bookmarks, redrawOutline: () => void) {
	const pop = rail.querySelector<HTMLElement>('.outline-pop')!;
	const section = document.createElement('section');
	section.className = 'outline-bookmarks';
	section.hidden = true;
	pop.append(section);
	const ticks = document.createElement('div');
	ticks.className = 'outline-bookmark-ticks';
	ticks.setAttribute('aria-hidden', 'true');
	rail.append(ticks);
	/** The bookmark being named, kept through a redraw. */
	let renaming: string | null = null;
	let drawn = '';

	function rename(created: string): void {
		renaming = created;
		drawn = '';
		draw();
	}

	function draw(): void {
		const entries = bookmarks.entries();
		const sign = JSON.stringify([entries, renaming]);
		if (sign === drawn) return;
		drawn = sign;
		const had = rail.hasAttribute('data-bookmarks');
		rail.toggleAttribute('data-bookmarks', entries.length > 0);
		section.hidden = !entries.length;
		ticks.replaceChildren(...entries.map(() => document.createElement('i')));
		if (entries.length) rail.hidden = false;
		else if (had) redrawOutline();
		if (!entries.length) {
			section.replaceChildren();
			return;
		}
		const heading = document.createElement('p');
		heading.className = 'outline-bookmarks-title';
		heading.textContent = t('书签 · {count}', { count: entries.length });
		const list = document.createElement('ul');
		for (const entry of entries) {
			const item = document.createElement('li');
			item.dataset.created = entry.created;
			item.classList.toggle('is-lost', entry.lost);
			if (renaming === entry.created) {
				const field = document.createElement('input');
				field.className = 'outline-bookmark-name';
				field.value = entry.label;
				field.placeholder = entry.excerpt;
				field.setAttribute('aria-label', t('书签名称'));
				let done = false;
				const finish = (keepIt: boolean) => {
					if (done) return;
					done = true;
					renaming = null;
					if (keepIt) bookmarks.rename(entry.created, field.value);
					drawn = '';
					draw();
				};
				field.addEventListener('keydown', (event) => {
					if (event.isComposing) return;
					if (event.key === 'Enter') finish(true);
					if (event.key === 'Escape') {
						event.stopPropagation();
						finish(false);
					}
				});
				// Leaving the field keeps what was typed, as the page tree's rename does.
				field.addEventListener('blur', () => finish(true));
				item.append(field);
				list.append(item);
				requestAnimationFrame(() => {
					field.focus();
					field.select();
				});
				continue;
			}
			const go = document.createElement('button');
			go.type = 'button';
			go.className = 'outline-bookmark';
			go.title = entry.lost ? t('{title}（位置已失效）', { title: entry.title }) : entry.title;
			go.setAttribute('aria-label', t('跳到书签 {title}', { title: entry.title }));
			go.insertAdjacentHTML('afterbegin', ICON);
			const words = document.createElement('span');
			words.className = 'outline-bookmark-text';
			if (entry.formula && !entry.label) {
				words.classList.add('is-formula');
				words.innerHTML = renderMathHtml(entry.formula, false).html;
			} else {
				words.textContent = entry.title;
			}
			go.append(words);
			go.addEventListener('click', () => bookmarks.reveal(entry.created));
			go.addEventListener('dblclick', (event) => {
				event.preventDefault();
				rename(entry.created);
			});
			go.addEventListener('contextmenu', (event) => {
				event.preventDefault();
				showContextMenu(
					[
						{ label: t('重命名…'), action: () => rename(entry.created) },
						{ label: t('移除书签'), action: () => bookmarks.remove(entry.created) },
					],
					{ x: event.clientX, y: event.clientY },
				);
			});
			const remove = document.createElement('button');
			remove.type = 'button';
			remove.className = 'outline-bookmark-remove';
			remove.title = t('移除书签');
			remove.setAttribute('aria-label', t('移除书签'));
			remove.innerHTML = CLOSE;
			remove.addEventListener('click', () => bookmarks.remove(entry.created));
			item.append(go, remove);
			list.append(item);
		}
		section.replaceChildren(heading, list);
	}

	return { draw };
}
