import { editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import type { EditorView } from '@milkdown/prose/view';
import { t } from '@blog/i18n/index.mjs';
import { keep, kept } from '../../common/kept';
import { annotate, selectedAnnotation } from './annotation-mark.ts';
import { annotationBox, DEFAULT_TONE, drawLook, LOOKS, lookLabel, TONE_NAMES, toneLabel, type Look } from './looks.ts';

/**
 * 手绘标注 in the toolbar over selected words, as ArcMD's selection bar has it (internal/editor/annotate.go
 * `annotateSplit`, `annotationPanel`; MIT, Copyright (c) 2026 ArcMD contributors): its button opens a panel of the
 * twelve looks, each drawn on its name, the tones under them, and 移除标注. A look picked marks the words (the one
 * they have takes it off); a tone picked is kept for the next, and changes the mark the words have.
 */

const TONE_KEY = 'retainnote.annotationTone';
const SVG = 'http://www.w3.org/2000/svg';
const ICON_MARK = 'data-annotate-icon';
/** Lucide's pencil-line. */
const ICON = `<svg ${ICON_MARK} xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 21h8"/><path d="m15 5 4 4"/><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/></svg>`;

const toneNow = (): string => {
	const tone = kept<string>(TONE_KEY, DEFAULT_TONE, (value) => typeof value === 'string');
	return TONE_NAMES.includes(tone) ? tone : DEFAULT_TONE;
};

/** A look drawn on a word, as a tile shows it: the word, its mark over (or under) it. */
export function lookSample(look: Look, word: string, tone: string, size = 13): HTMLElement {
	const sample = document.createElement('span');
	sample.className = 'annotation-sample';
	const text = document.createElement('span');
	text.textContent = word;
	sample.append(text);
	// Measured once it is in the page (its words' width), then drawn.
	requestAnimationFrame(() => {
		const width = text.offsetWidth;
		const height = text.offsetHeight;
		if (!width) return;
		const padded = look.pad * size * 2;
		const box = annotationBox(look, { x: -padded / 2, y: 0, w: width + padded, h: height }, size);
		const svg = document.createElementNS(SVG, 'svg');
		svg.setAttribute('class', `annotation-mark is-${look.name}${look.under ? ' is-under' : ''}`);
		svg.dataset.tone = tone;
		svg.setAttribute('width', String(Math.ceil(box.w + 8)));
		svg.setAttribute('height', String(Math.ceil(box.h + 8)));
		svg.style.left = `${Math.floor(box.x - 4)}px`;
		svg.style.top = `${Math.floor(box.y - 4)}px`;
		const group = document.createElementNS(SVG, 'g');
		group.setAttribute('transform', 'translate(4 4)');
		for (const part of drawLook(look, box, size, 7)) {
			if (part.kind === 'bar') {
				const rect = document.createElementNS(SVG, 'rect');
				for (const [key, value] of Object.entries({ x: part.x, y: part.y, width: part.w, height: part.h, rx: 1 })) rect.setAttribute(key, String(value));
				group.append(rect);
			} else if (part.kind === 'dots') {
				for (const cx of part.cx) {
					const dot = document.createElementNS(SVG, 'circle');
					dot.setAttribute('cx', String(cx));
					dot.setAttribute('cy', String(part.cy));
					dot.setAttribute('r', String(part.r));
					group.append(dot);
				}
			} else {
				const path = document.createElementNS(SVG, 'path');
				path.setAttribute('d', part.d);
				path.setAttribute('class', part.kind === 'stroke' ? 'is-stroke' : 'is-fill');
				if (part.kind === 'stroke') path.setAttribute('stroke-width', String(part.width));
				if (part.alpha < 1) path.setAttribute('opacity', String(part.alpha));
				group.append(path);
			}
		}
		svg.append(group);
		if (look.under) sample.prepend(svg);
		else sample.append(svg);
	});
	return sample;
}

let open: { panel: HTMLElement; close(): void } | null = null;

/** The panel under the toolbar's button, for the selection in `view`. */
function openPanel(view: EditorView, anchor: HTMLElement): void {
	if (open) {
		open.close();
		return;
	}
	const panel = document.createElement('div');
	panel.className = 'annotation-panel';
	panel.setAttribute('role', 'dialog');
	panel.setAttribute('aria-label', t('手绘标注'));
	const draw = () => {
		const current = selectedAnnotation(view.state);
		const tone = current?.tone ?? toneNow();
		const title = (text: string) => {
			const heading = document.createElement('p');
			heading.className = 'annotation-panel-title';
			heading.textContent = text;
			return heading;
		};
		const tiles = document.createElement('div');
		tiles.className = 'annotation-tiles';
		for (const look of LOOKS) {
			const tile = document.createElement('button');
			tile.type = 'button';
			tile.className = 'annotation-tile';
			tile.dataset.look = look.name;
			tile.setAttribute('aria-pressed', String(current?.look === look.name));
			tile.title = lookLabel(look.name);
			tile.append(lookSample(look, lookLabel(look.name), tone));
			tile.addEventListener('click', () => {
				const tr = annotate(view.state, current?.look === look.name ? null : look.name, tone);
				if (tr) view.dispatch(tr);
				draw();
			});
			tiles.append(tile);
		}
		const tones = document.createElement('div');
		tones.className = 'annotation-tones';
		for (const name of TONE_NAMES) {
			const button = document.createElement('button');
			button.type = 'button';
			button.className = 'annotation-tone';
			button.dataset.tone = name;
			button.title = toneLabel(name);
			button.setAttribute('aria-label', t('标注颜色：{tone}', { tone: toneLabel(name) }));
			button.setAttribute('aria-pressed', String(tone === name));
			button.addEventListener('click', () => {
				keep(TONE_KEY, name);
				if (current) {
					const tr = annotate(view.state, current.look, name);
					if (tr) view.dispatch(tr);
				}
				draw();
			});
			tones.append(button);
		}
		const remove = document.createElement('button');
		remove.type = 'button';
		remove.className = 'annotation-remove';
		remove.textContent = t('移除标注');
		remove.disabled = !current;
		remove.addEventListener('click', () => {
			const tr = annotate(view.state, null, tone);
			if (tr) view.dispatch(tr);
			close();
		});
		panel.replaceChildren(title(t('手绘标注')), tiles, title(t('颜色')), tones, remove);
	};
	// Pressed in it, the words stay selected and the editor keeps the keys.
	panel.addEventListener('mousedown', (event) => event.preventDefault());
	const away = (event: Event) => {
		if (event.target instanceof Node && (panel.contains(event.target) || anchor.contains(event.target))) return;
		close();
	};
	const keys = (event: KeyboardEvent) => {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		event.stopPropagation();
		close();
	};
	/** The words no longer selected (the toolbar gone): it goes too. */
	const follow = window.setInterval(() => {
		if (view.state.selection.empty || !anchor.isConnected || anchor.closest('[data-show="false"]')) close();
	}, 200);
	function close(): void {
		window.clearInterval(follow);
		document.removeEventListener('mousedown', away, true);
		document.removeEventListener('keydown', keys, true);
		panel.remove();
		open = null;
	}
	draw();
	document.body.append(panel);
	const at = anchor.getBoundingClientRect();
	const width = panel.offsetWidth;
	panel.style.left = `${Math.round(Math.max(8, Math.min(at.left, window.innerWidth - width - 8)))}px`;
	// Under the toolbar, or over it where there is no room under it.
	const height = panel.offsetHeight;
	const below = at.bottom + 8 + height <= window.innerHeight - 8;
	panel.style.top = `${Math.round(below ? at.bottom + 8 : Math.max(8, at.top - 8 - height))}px`;
	document.addEventListener('mousedown', away, true);
	document.addEventListener('keydown', keys, true);
	open = { panel, close };
}

type ToolbarItem = { icon: string; label?: string; active: (ctx: Ctx) => boolean; onRun?: (ctx: Ctx) => void };
type ToolbarBuilder = { getGroup: (key: string) => { addItem: (key: string, item: ToolbarItem) => unknown } };

/** 手绘标注 in the toolbar over selected words, after its marks (highlight, underline…). */
export function buildToolbarAnnotate(builder: ToolbarBuilder): void {
	builder.getGroup('formatting').addItem('annotate', {
		icon: ICON,
		label: t('手绘标注'),
		active: (ctx) => Boolean(selectedAnnotation(ctx.get(editorViewCtx).state)),
		onRun: (ctx) => {
			const view = ctx.get(editorViewCtx);
			const button = document.querySelector(`.milkdown-toolbar [${ICON_MARK}]`)?.closest<HTMLElement>('button');
			if (button && !view.state.selection.empty) openPanel(view, button);
		},
	});
}
