import { randomUUID } from 'node:crypto';
import { link, rename, rm, writeFile } from 'node:fs/promises';

/**
 * A text written whole or not at all: to a file beside it first, then put in its place (a conversation's record and
 * page in chats/, read while they are written). A copy of the RetainNote's own (src/retainnote/server/files/atomic-write.mjs)
 * without its listeners: those are told of the writes in blog/ (disk-backups.mjs), and chats/ is never in it.
 */
export async function atomicWriteText(targetPath, content, { replace = true } = {}) {
	const temporaryPath = `${targetPath}.${randomUUID()}.tmp`;
	try {
		await writeFile(temporaryPath, content, 'utf8');
		if (replace) {
			await rename(temporaryPath, targetPath);
			return;
		}
		// Publish the finished file only if its name is still free.
		await link(temporaryPath, targetPath);
	} catch (error) {
		await rm(temporaryPath, { force: true }).catch(() => {});
		throw error;
	}
	await rm(temporaryPath, { force: true }).catch(() => {});
}
