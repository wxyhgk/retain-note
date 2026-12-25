import assert from 'node:assert/strict';
import test from 'node:test';
import { readInlineDraft } from '../src/retainnote/api/inline-stream.ts';

test('preview survives split UTF-8 and split lines, only the final Markdown can be reviewed', async () => {
	const bytes = new TextEncoder().encode('{"delta":"我"}\n{"delta":"们"}\n{"markdown":"最后的正文"}\n');
	const chunks: string[] = [];
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
			controller.close();
		},
	});
	assert.deepEqual(await readInlineDraft(new Response(stream), part => chunks.push(part)), { markdown: '最后的正文' });
	assert.deepEqual(chunks, ['我', '们']);
});

test('a partial answer, malformed stream or agent error cannot be mistaken for a finished draft', async () => {
	for (const ending of ['', '{"markdown":"丢了换行"}', 'xxx\n', '{}\n', '{"markdown":true}\n']) {
		await assert.rejects(readInlineDraft(new Response('{"delta":"开头"}\n' + ending), () => {}), /中断/u);
	}
	await assert.rejects(readInlineDraft(new Response('{"delta":"开头"}\n{"error":"模型下线"}\n'), () => {}), /模型下线/u);
});
