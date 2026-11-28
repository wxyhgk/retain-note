import { HARTREE_IN_KCAL } from '@blog/science/chem/chem.mjs';

export type OutputSummary = {
	program: 'gaussian' | 'orca';
	version: string | null;
	method: string | null;
	reference: string | null;
	basis: string | null;
	route: string | null;
	jobs: string[];
	charge: number | null;
	multiplicity: number | null;
	terminated: boolean;
	error: string | null;
	energy: number | null;
	converged: boolean | null;
	formula: string | null;
	imaginary: number | null;
};

export type Case = OutputSummary & {
	id: string;
	name: string;
	group: string;
	source: { slug: string; title: string; path: string } | null;
};

type Comparison = {
	group: string;
	program: Case['program'];
	version: string;
	formula: string;
	method: string;
	basis: string;
	reference: string;
	charge: number;
	multiplicity: number;
	members: Array<{ id: string; deltaKcal: number }>;
};

export type Board = {
	version: 1;
	cases: Case[];
	comparisons: Comparison[];
};

function sourceKey({ slug, path }: NonNullable<Case['source']>): string {
	return JSON.stringify([slug, path]);
}

/** Update an article attachment in place, keeping the existing group on a blank reimport. */
export function mergeCases(previous: Case[], added: Case[]): Case[] {
	const bySource = new Map(previous.flatMap((result) => result.source ? [[sourceKey(result.source), result] as const] : []));
	const replacements = new Map<string, Case>();
	for (const result of added) {
		const old = result.source && bySource.get(sourceKey(result.source));
		if (old) replacements.set(old.id, { ...result, id: old.id, group: result.group || old.group });
		else replacements.set(result.id, result);
	}
	return [
		...previous.map((result) => replacements.get(result.id) ?? result),
		...[...replacements.values()].filter((result) => !previous.some(({ id }) => id === result.id)),
	];
}

export function comparisonBoard(cases: Case[]): Board {
	const cohorts = new Map<string, { setup: Omit<Comparison, 'members'>; energies: Array<{ id: string; energy: number }> }>();
	for (const result of cases) {
		const { id, group, program, version, formula, method, basis, reference, charge, multiplicity, energy } = result;
		if (!group || !version || !formula || !method || !basis || !reference || charge === null || multiplicity === null
			|| energy === null || !result.terminated || result.error || result.converged === false) continue;
		const setup = { group, program, version, formula, method, basis, reference, charge, multiplicity };
		const key = JSON.stringify([group, program, version, formula, method.toLowerCase(), basis.toLowerCase(), reference, charge, multiplicity]);
		const cohort = cohorts.get(key);
		if (cohort) cohort.energies.push({ id, energy });
		else cohorts.set(key, { setup, energies: [{ id, energy }] });
	}
	const comparisons: Comparison[] = [];
	for (const { setup, energies } of cohorts.values()) {
		if (energies.length < 2) continue;
		const minimum = Math.min(...energies.map(({ energy }) => energy));
		comparisons.push({ ...setup, members: energies.sort((a, b) => a.energy - b.energy).map(({ id, energy }) => ({
			id, deltaKcal: (energy - minimum) * HARTREE_IN_KCAL,
		})) });
	}
	return { version: 1, cases, comparisons };
}
