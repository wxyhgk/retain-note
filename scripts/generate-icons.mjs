// Keep the website, installed apps and desktop shell on the same artwork.
// Edit public/favicon.svg, then run npm run icons from the repository root.
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const file = path => new URL('../' + path, import.meta.url);
const svg = await readFile(file('public/favicon.svg'), 'utf8');
const png = size => sharp(Buffer.from(svg)).resize(size, size).png().toBuffer();

// Apple clips the icon to its own mask. Extend the gradient to the edges
// without enlarging the R or leaving transparent corners in the source.
const fullBleed = svg.replace(/<rect [^>]*fill="url\(#carbon\)"\s*\/>/, '<rect width="1024" height="1024" fill="url(#carbon)"/>');
if (fullBleed === svg) throw new Error('Expected the carbon background in public/favicon.svg');
const apple = size => sharp(Buffer.from(fullBleed)).resize(size, size).removeAlpha().png().toBuffer();

// ICO directory followed by one PNG per size. A zero width or height encodes 256.
async function ico(sizes) {
	const images = await Promise.all(sizes.map(png));
	const header = Buffer.alloc(6 + 16 * sizes.length);
	header.writeUInt16LE(1, 2);
	header.writeUInt16LE(sizes.length, 4);
	let offset = header.length;
	for (const [i, image] of images.entries()) {
		const entry = 6 + i * 16;
		header[entry] = header[entry + 1] = sizes[i] === 256 ? 0 : sizes[i];
		header.writeUInt16LE(1, entry + 4);
		header.writeUInt16LE(32, entry + 6);
		header.writeUInt32LE(image.length, entry + 8);
		header.writeUInt32LE(offset, entry + 12);
		offset += image.length;
	}
	return Buffer.concat([header, ...images]);
}

await writeFile(file('public/favicon.ico'), await ico([16, 20, 24, 32, 40, 48, 64, 128, 256]));
for (const size of [192, 512]) await writeFile(file(`public/retainnote-${size}.png`), await png(size));
await writeFile(file('public/apple-touch-icon.png'), await apple(180));
await writeFile(file('tools/retainnote-electron/static/icon.png'), await png(256));
await writeFile(file('tools/retainnote-app/icons/icon.png'), await png(1024));
await writeFile(file('tools/retainnote-ipad/RetainNote.swiftpm/App/Assets.xcassets/AppIcon.appiconset/AppIcon.png'), await apple(1024));

// The desktop tray. Windows: the app's own icon, a picture for each display scale from 100% to 400%.
await writeFile(file('tools/retainnote-electron/static/tray.ico'), await ico([16, 20, 24, 28, 32, 40, 48, 64]));
// macOS: a template image, the R alone in black on clear (the menu bar gives it its colour), 18 points with 1 clear above and below.
const mark = svg.match(/<g [^>]*>[\s\S]*<\/g>/)?.[0].replace(/fill="(?:#FAFAF6|url\(#lime\))"/g, 'fill="#000"');
if (!mark || (mark.match(/fill="#000"/g) ?? []).length !== 2) throw new Error('Expected the R in two fills in public/favicon.svg');
const template = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="168.5 147.5 693 693">' + mark + '</svg>';
for (const [size, scale] of [[18, ''], [36, '@2x']]) {
	await writeFile(file(`tools/retainnote-electron/static/trayTemplate${scale}.png`), await sharp(Buffer.from(template), { density: 300 }).resize(size, size).png().toBuffer());
}
