import assert from 'node:assert/strict';
import test from 'node:test';

import { pictureSize } from '../figures/picture-size.mjs';

test('a picture’s size from the start of its file, as the browser reads it (a Uint8Array, not a Buffer)', () => {
	const png = new Uint8Array(33);
	png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
	new DataView(png.buffer).setUint32(16, 3000);
	new DataView(png.buffer).setUint32(20, 2000);
	assert.deepEqual(pictureSize(png), { width: 3000, height: 2000 });
	const gif = Uint8Array.from('GIF89a\x40\x01\xf0\x00', (char) => char.charCodeAt(0));
	assert.deepEqual(pictureSize(gif), { width: 320, height: 240 });
	assert.deepEqual(pictureSize(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"></svg>')), { width: 120, height: 80 });
	assert.equal(pictureSize(new TextEncoder().encode('hello')), null);
});
