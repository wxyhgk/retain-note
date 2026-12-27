import type { ChangedFile, ConversationItem } from '@blog/agent-protocol/conversation.ts';

export type ConversationChange = { file: ChangedFile; item: string; where: 'notes' | 'workspace' };

/** The files a conversation changed and did not put back, each once, by the last turn that changed it; the latest first. */
export function changedIn(items: readonly ConversationItem[]): ConversationChange[] {
	const found = new Map<string, ConversationChange>();
	for (const item of items) {
		if (item.kind !== 'changes') continue;
		const places = [
			{ where: 'notes' as const, files: item.files, undone: item.undone },
			{ where: 'workspace' as const, files: item.workspace?.files ?? [], undone: item.workspace?.undone },
		];
		for (const { where, files, undone } of places)
			for (const file of files) {
				// Put back after this turn: an earlier turn's change of it stands, if there was one.
				if (undone?.includes(file.path)) continue;
				const key = `${where}:${file.path}`;
				found.delete(key);
				found.set(key, { file, item: item.id, where });
			}
	}
	return [...found.values()].reverse();
}
