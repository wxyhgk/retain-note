import { t } from '@blog/i18n/index.mjs';
import type { RetainNoteHost } from '@blog/kernel/retainnote.ts';

import { JobNotices, RunsFollowed, sayEnded, type JobEnded, type RunSeen } from './job-notices.ts';

/** A run's record in its article: `assets/jobs/<id>/<run>/run.json`. */
const RUN_FILE = /^assets\/jobs\/([^/]+)\/([^/]+)\/run\.json$/u;

/**
 * Calculations that ended, on any page, said to an author who is not looking: with the window behind another app's, in
 * the Mac's Notification Center (RetainNote.app); in front but on another page, a message here with 去看看, which opens
 * that page at its block. The open page's own blocks show theirs. Heard as any change on disk is
 * (`retainnote/disk-changed`): each run.json written as the server follows its run, local, over SSH or on Slurm alike.
 * `reveal`: the block of a job shown in the editor, once its page is open.
 */
export function watchJobEnds(retainnote: RetainNoteHost, reveal: (id: string) => boolean): { changed(changes: Array<{ slug: string; paths: string[] }>): void; dispose(): void } {
	const followed = new RunsFollowed();
	const notices = new JobNotices({ say });
	/** Each run's file read in turn: two changes close together are not read out of order. */
	const reading = new Map<string, Promise<void>>();
	let disposed = false;

	function say(batch: JobEnded[], unseen: JobEnded[]): void {
		if (disposed) return;
		if (!document.hasFocus()) {
			// All those ended since the author last looked, counted in one notice.
			const { title, body } = sayEnded(unseen);
			retainnote.notice(title, body);
			return;
		}
		// In front: seen now, whatever is said.
		notices.seen();
		const away = batch.filter((each) => each.slug !== retainnote.slug());
		if (!away.length) return;
		const { title, body } = sayEnded(away);
		const last = away[away.length - 1];
		retainnote.toast(t('{title}：{body}', { title, body }), { action: { label: t('去看看'), run: () => void go(last) } });
	}

	/** Its page opened (if it is not), its block shown once drawn. */
	async function go(ended: JobEnded): Promise<void> {
		if (retainnote.slug() !== ended.slug) await retainnote.pages.open(ended.slug);
		for (let tries = 0; tries < 20; tries += 1) {
			await new Promise((done) => requestAnimationFrame(() => done(null)));
			if (retainnote.slug() === ended.slug && reveal(ended.id)) return;
			await new Promise((done) => setTimeout(done, 50));
		}
	}

	async function look(slug: string, path: string): Promise<void> {
		let record: RunSeen & { state: JobEnded['state'] };
		try {
			const response = await fetch(retainnote.fileUrl(slug, path), { cache: 'no-store' });
			if (!response.ok) return;
			record = await response.json();
		} catch {
			// Being written, or gone: its next change says.
			return;
		}
		if (disposed || !record || typeof record.state !== 'string' || !followed.seen(slug, record)) return;
		notices.add({ slug, id: record.id, run: record.run, state: record.state, title: record.title ?? '', molecule: record.molecule ?? '', page: retainnote.pages.title(slug) ?? slug });
	}

	const onFocus = () => notices.seen();
	window.addEventListener('focus', onFocus);
	return {
		changed(changes) {
			for (const { slug, paths } of changes) {
				for (const path of paths) {
					if (!RUN_FILE.test(path)) continue;
					const key = `${slug}/${path}`;
					const next = (reading.get(key) ?? Promise.resolve()).then(() => look(slug, path));
					reading.set(key, next);
					void next.finally(() => {
						if (reading.get(key) === next) reading.delete(key);
					});
				}
			}
		},
		dispose() {
			disposed = true;
			notices.dispose();
			window.removeEventListener('focus', onFocus);
		},
	};
}
