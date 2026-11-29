// 按意思搜 indexing in the background: how far, under the search in the left column; not for the moment an edit takes
// (one page indexed again), only once it has gone on a while.
import { semanticStatus, type SemanticProgress } from '../api/semantic';
import { watchSemanticIndex } from '../common/disk-events';
import { shell } from '../shell/shell-state';

/** How long indexing goes on before it is shown (ms). */
const SHOWN_AFTER = 1500;

export function showIndexingProgress(): void {
	let since = 0;
	let timer = 0;
	const shown = (progress: SemanticProgress) => {
		window.clearTimeout(timer);
		if (progress.state !== 'indexing' || !progress.total) {
			since = 0;
			shell.set({ indexing: null });
			return;
		}
		since ||= Date.now();
		const show = () => shell.set({ indexing: { done: progress.done, total: progress.total } });
		const wait = since + SHOWN_AFTER - Date.now();
		if (wait <= 0) show();
		else timer = window.setTimeout(show, wait);
	};
	watchSemanticIndex(shown);
	void semanticStatus().then(shown, () => {});
}
