import assert from 'node:assert/strict';
import test from 'node:test';
import { text } from 'node:stream/consumers';
import { fetchWebPicture, webPictureName } from './web-picture.mjs';

const answer = (body, type, status = 200) => async () => new Response(body, { status, headers: type ? { 'content-type': type } : {} });

test('a picture is kept under the name in its address, with the extension its type has when the address names none', () => {
	assert.equal(webPictureName('https://example.com/a/%E5%88%86%E5%AD%90.png?x=1', 'image/png'), '分子.png');
	assert.equal(webPictureName('https://example.com/photo?id=3', 'image/jpeg; charset=binary'), 'photo.jpg');
	assert.equal(webPictureName('https://example.com/', 'image/webp'), 'picture.webp');
	assert.equal(webPictureName('https://example.com/render.php', 'image/svg+xml'), 'render.svg');
});

test('a picture is fetched as it comes; what is not one, or not there, or not on the web is refused', async () => {
	const picture = await fetchWebPicture('https://example.com/x.png', { fetch: answer('PNG', 'image/png') });
	assert.equal(picture.name, 'x.png');
	assert.equal(await text(picture.body), 'PNG');
	await assert.rejects(fetchWebPicture('https://example.com/page', { fetch: answer('<html>', 'text/html') }), { statusCode: 415 });
	await assert.rejects(fetchWebPicture('https://example.com/x.png', { fetch: answer('gone', 'text/plain', 404) }), { statusCode: 502 });
	await assert.rejects(fetchWebPicture('file:///etc/passwd', { fetch: answer('', 'image/png') }), { statusCode: 400 });
	await assert.rejects(fetchWebPicture('https://example.com/x.png', { fetch: async () => { throw new Error('offline'); } }), { statusCode: 502 });
});
