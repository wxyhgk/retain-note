import { timingSafeEqual } from 'node:crypto';
import { createInterface } from 'node:readline';

/** Page credentials arrive from the desktop parent through its existing private stdin pipe. */
export function desktopReview(input) {
	let current = null;
	const lines = createInterface({ input, terminal: false });
	lines.on('line', (line) => {
		const token = /^retainnote-review ([a-f0-9]{64})$/u.exec(line)?.[1];
		if (token) current = Buffer.from(token, 'hex');
	});
	lines.once('close', () => { current = null; });
	return (token) => Boolean(current && typeof token === 'string' && /^[a-f0-9]{64}$/u.test(token) &&
		timingSafeEqual(current, Buffer.from(token, 'hex')));
}
