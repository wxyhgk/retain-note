/**
 * A workbook's sheets read off the page's thread: its bytes fetched, handed to the workbook worker (sheet-worker.ts),
 * each sheet handed back as it is read. What the AI panel's file view draws a spreadsheet from (its grid draws only the
 * cells in view: src/retainnote/ai/panel/SheetView.tsx).
 */

import { OFFICE_PREVIEW_LIMIT, type DocumentFailure } from './bytes.ts';
import { officeBytes } from './render.ts';
import type { SheetData, SheetMessage, SheetOptions, SheetRequest } from './sheet-data.ts';

export type SheetReading = {
	sheet(sheet: SheetData): void;
	done(): void;
	failed(reason: DocumentFailure, message?: string): void;
};

/** Reads the workbook at `url` (`delimiter`: a CSV or TSV); stopped (the worker ended) by what it returns. */
export function readSheets(url: string, { delimiter, encoding }: SheetOptions, reading: SheetReading): () => void {
	let stopped = false;
	const worker = new Worker(new URL('./sheet-worker.ts', import.meta.url), { type: 'module', name: 'sheets' });
	worker.onmessage = ({ data }: MessageEvent<SheetMessage>) => {
		if (stopped) return;
		if (data.kind === 'sheet') reading.sheet(data.sheet);
		else if (data.kind === 'done') reading.done();
		else reading.failed(data.reason);
	};
	// The worker stopped without an answer, as it does when the workbook outgrows its memory.
	worker.onerror = () => !stopped && reading.failed('invalid');
	officeBytes(url).then(
		(buffer) => {
			if (stopped) return;
			if (buffer.byteLength > OFFICE_PREVIEW_LIMIT) return reading.failed('unreadable');
			const bytes = new Uint8Array(buffer);
			worker.postMessage({ bytes, delimiter, encoding } satisfies SheetRequest, [bytes.buffer]);
		},
		(error: unknown) => !stopped && reading.failed('unreadable', error instanceof Error ? error.message : undefined),
	);
	return () => {
		stopped = true;
		worker.terminate();
	};
}
