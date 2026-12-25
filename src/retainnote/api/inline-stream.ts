import { t } from '@blog/i18n/index.mjs';

/** Draft chunks are for display only. Nothing is reviewable until a complete
 * terminal frame arrives, even if the network stops after a convincing draft. */
export async function readInlineDraft(response: Response, onText: (delta: string) => void): Promise<{ markdown: string }> {
	const incomplete = () => new Error(t('AI 写作中断，未改动正文，请重试'));
	const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
	if (!reader) throw incomplete();
	let pending = '';
	try {
		for (;;) {
			const { value, done } = await reader.read();
			if (done) throw incomplete();
			const frames = (pending + value).split('\n');
			pending = frames.pop()!;
			for (const line of frames) {
				let frame: unknown;
				try {
					frame = JSON.parse(line);
				} catch {
					throw incomplete();
				}
				if (!frame || typeof frame !== 'object') throw incomplete();
				if ('error' in frame && typeof frame.error === 'string') throw new Error(frame.error);
				if ('markdown' in frame && typeof frame.markdown === 'string') return { markdown: frame.markdown };
				if (!('delta' in frame) || typeof frame.delta !== 'string') throw incomplete();
				onText(frame.delta);
			}
		}
	} finally {
		void reader.cancel().catch(() => {});
	}
}
