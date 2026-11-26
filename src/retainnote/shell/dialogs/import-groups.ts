// Adapted from ReinAgent (https://github.com/web3claw/ReinAgent), src/lib/import/importGroups.ts, MIT License,
// Copyright (c) 2026 ReinAgent Contributors. (ReinAgent ported it from PI-Desktop.)

import type { ImportableSession } from '@blog/agent-protocol/conversation.ts';

/** 导入其他 AI 的对话's list, by project (the folder each was had in) or by the agent it was had with. */
export type ImportGroupBy = 'path' | 'source';

export type ImportGroupLabels = { noProject: string; sources: Record<ImportableSession['source'], string> };

export type ImportGroup = { id: string; name: string; projectPath: string | null; items: ImportableSession[]; latest: string };

/** A project's name: its folder's (the last part of its path). */
export function projectNameOf(projectPath: string | null): string {
	if (!projectPath) return '';
	const parts = projectPath.replace(/[\\/]+$/u, '').split(/[\\/]/u);
	return parts[parts.length - 1] || projectPath;
}

/**
 * The sessions in groups, each the latest first; the groups the latest first (by project: those of no project last).
 */
export function groupImportCandidates(candidates: ImportableSession[], groupBy: ImportGroupBy, labels: ImportGroupLabels): ImportGroup[] {
	const grouped = new Map<string, ImportableSession[]>();
	for (const candidate of candidates) {
		const key = groupBy === 'path' ? (candidate.projectPath ?? '') : candidate.source;
		grouped.set(key, [...(grouped.get(key) ?? []), candidate]);
	}
	return [...grouped.entries()]
		.map(([key, items]) => {
			const projectPath = groupBy === 'path' && key ? key : null;
			return {
				id: `${groupBy}:${key || '(none)'}`,
				name: groupBy === 'path' ? projectNameOf(projectPath) || labels.noProject : labels.sources[key as ImportableSession['source']],
				projectPath,
				items: [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
				latest: items.reduce((latest, candidate) => (candidate.updatedAt > latest ? candidate.updatedAt : latest), ''),
			};
		})
		.sort((a, b) => {
			if (groupBy === 'path' && Boolean(a.projectPath) !== Boolean(b.projectPath)) return a.projectPath ? -1 : 1;
			return b.latest.localeCompare(a.latest) || a.name.localeCompare(b.name);
		});
}
