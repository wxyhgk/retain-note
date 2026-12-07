/**
 * Reads a workbook off the page's thread (sheet-parse.ts) and sends back its sheets one by one, their arrays handed
 * over: a sheet of a hundred thousand rows parsed here does not stop the page. Started by sheets.ts.
 */

// From Kettu: src/renderer/src/features/files/sheet-worker.ts (AGPL-3.0, THIRD_PARTY_NOTICES.md)

import { sheetBuffers, type SheetMessage, type SheetRequest } from './sheet-data.ts';
import { failureOf, parseWorkbook } from './sheet-parse.ts';

const scope = self as unknown as {
	onmessage: ((event: MessageEvent<SheetRequest>) => void) | null;
	postMessage(message: SheetMessage, transfer?: Transferable[]): void;
};

scope.onmessage = ({ data }) => {
	try {
		const result = parseWorkbook(data.bytes, (sheet) => scope.postMessage({ kind: 'sheet', sheet }, sheetBuffers(sheet)), { delimiter: data.delimiter });
		scope.postMessage(result ? { kind: 'failed', reason: result.failed } : { kind: 'done' });
	} catch (error) {
		scope.postMessage({ kind: 'failed', reason: failureOf(error) });
	}
};
