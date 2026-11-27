// 整理记忆 (server/ai/memory-dream.mjs) runs at night, by itself: once it has proposed changes, the author is told
// lightly while the RetainNote is open (a toast, once a run, with 看看 to open the 记忆 window at them); not a notification
// of the Mac's. Told once per run: the run whose proposals were seen (the toast, or the window's 整理) kept here.
import { t } from '@blog/i18n/index.mjs';
import { memoryDream, type DreamRun } from '../api/memory';
import { kept, keep } from '../common/kept';
import { showToast } from '../common/toast';
import { openMemory } from '../shell/dialogs/ask';

const SEEN = 'retainnote.memory.dream-seen';
/** How often it asks, and not sooner again when the window comes back to the front. */
const EVERY = 15 * 60_000;
const AGAIN_AFTER = 60_000;
/** The first look, once the RetainNote has settled. */
const FIRST = 8000;

export function watchMemoryDream(): { seen(run: DreamRun | null): void } {
	let lastLook = 0;
	const seen = (run: DreamRun | null) => {
		if (run?.ended && run.ended > kept<number>(SEEN, 0)) keep(SEEN, run.ended);
	};
	async function look(): Promise<void> {
		lastLook = Date.now();
		const shown = await memoryDream().catch(() => null);
		const run = shown?.lastRun;
		if (!shown || shown.running || run?.status !== 'proposed' || !run.ended || !shown.proposals.length || run.ended <= kept<number>(SEEN, 0)) return;
		seen(run);
		showToast(t('整理记忆：有 {count} 条建议等你看', { count: shown.proposals.length }), { action: { label: t('看看'), run: () => openMemory({ tab: 'tidy' }) } });
	}
	window.setTimeout(() => void look(), FIRST);
	window.setInterval(() => void look(), EVERY);
	window.addEventListener('focus', () => {
		if (Date.now() - lastLook > AGAIN_AFTER) void look();
	});
	return { seen };
}
