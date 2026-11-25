/**
 * Reads one after another in a run of steps, as one (after opencode's CurrentReadToolGroup,
 * packages/session-ui/src/tools/tool-renderer.tsx, MIT, Copyright (c) 2025 opencode; THIRD_PARTY_NOTICES.md): two or
 * more reads in a row grouped, named by the files they read, each once. Pure.
 */

type Step = { id: string; toolKind?: string; title?: string; locations?: Array<{ path: string }> };

/** A step on its own, or reads in a row (two or more). */
export type ReadGroup<T> = { step: T } | { reads: T[] };

/** The steps, reads in a row (two or more) grouped. */
export function readGroups<T extends Step>(steps: T[]): Array<ReadGroup<T>> {
	const groups: Array<ReadGroup<T>> = [];
	let reads: T[] = [];
	const close = () => {
		if (reads.length >= 2) groups.push({ reads });
		else for (const step of reads) groups.push({ step });
		reads = [];
	};
	for (const step of steps) {
		if (step.toolKind === 'read') reads.push(step);
		else {
			close();
			groups.push({ step });
		}
	}
	close();
	return groups;
}

/** The name a read is known by: the file's (its last part), else its title. */
function nameOf(step: Step): string {
	const path = step.locations?.[0]?.path ?? '';
	const name = path.split('/').filter(Boolean).at(-1);
	if (name) return name;
	// A title such as `Read src/a.ts` (Claude Code's): its last word's last part.
	const title = (step.title ?? '').trim();
	const word = title.split(/\s+/u).at(-1) ?? '';
	return word.split('/').filter(Boolean).at(-1) || title;
}

/** The files the reads read, each once, in the order first read. */
export function readNames(steps: Step[]): string[] {
	return [...new Set(steps.map(nameOf).filter(Boolean))];
}
