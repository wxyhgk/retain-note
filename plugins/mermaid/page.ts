import type { Context } from '@blog/kernel/index.mjs';
import type {} from '@blog/kernel/page.ts';

import { createDiagram } from './diagram.ts';
import './mermaid.css';

/**
 * The blog's pages: the code build.mjs left is drawn as it comes near the screen (Mermaid is loaded with the first
 * one), and stands in the code's place, or under it (`view=both`). One that cannot be drawn stays as its code.
 */
export const name = 'page-mermaid';
export const inject = ['page'];

export function apply(ctx: Context): void {
	ctx.effect(() => {
		const near = new IntersectionObserver((entries) => {
			for (const { isIntersecting, target } of entries) {
				if (!isIntersecting) continue;
				near.unobserve(target);
				draw(target as HTMLElement);
			}
		}, { rootMargin: '600px 0px' });
		for (const code of document.querySelectorAll<HTMLElement>('[data-mermaid="picture"], [data-mermaid="both"]')) near.observe(code.closest('pre') ?? code);
		return () => near.disconnect();
	}, 'mermaid diagrams');
}

function draw(block: HTMLElement): void {
	const code = block.matches('[data-mermaid]') ? block : block.querySelector<HTMLElement>('[data-mermaid]');
	if (!code) return;
	const source = (code.textContent ?? '').replace(/\n$/u, '');
	if (!source.trim()) return;
	const diagram = createDiagram({
		at: block,
		settled({ drawn }) {
			if (!drawn) return console.warn(`[mermaid] ${diagram.element.textContent}`);
			if (diagram.element.isConnected) return;
			block.after(diagram.element);
			block.hidden = code.dataset.mermaid === 'picture';
		},
	});
	diagram.show(source);
}
