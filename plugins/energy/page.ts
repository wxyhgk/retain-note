import type { Context } from '@blog/kernel/index.mjs';
import type {} from '@blog/kernel/page.ts';

import './energy.css';
import { bindEnergyStructures } from './energy-structure.ts';

/** The blog's pages: activate the structure controls in the published diagrams. */
export const name = 'page-energy';
export const inject = ['page'];

export function apply(ctx: Context): void {
	ctx.effect(() => bindEnergyStructures(document, ctx.page.fileUrl), 'energy structure controls');
}
