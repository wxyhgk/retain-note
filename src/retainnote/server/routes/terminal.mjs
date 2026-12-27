import { refuse } from '../api.mjs';
import { t } from '@blog/i18n/index.mjs';

/**
 * @param {import('../api.mjs').RetainNoteApi} api
 * @param {Pick<import('./index.mjs').RetainNote, 'drive' | 'driveText' | 'notesRoot' | 'articleFolder' | 'terminals' | 'programEnv' | 'manager'>} services
 */
export function terminalRoutes(api, { drive, driveText, notesRoot, articleFolder, terminals, programEnv, manager }) {
	// A shell for the 终端 tab: in the notes' folder, the open article's folder, or the drive.
	api.post('/terminal', async ({ json }) => {
		const { cwd, slug } = await json();
		const driveRoot = await drive.root();
		if (cwd === 'drive' && !driveRoot) throw refuse(409, t('还没有选择资料库文件夹'));
		const folder = cwd === 'article' ? articleFolder(slug) : cwd === 'drive' ? driveRoot : notesRoot;
		if (cwd === 'article') await manager.locate(slug, '');
		const env = programEnv(cwd === 'article' ? slug : null, driveRoot);
		// The drive's text brought up to date for what the AI may read.
		if (driveRoot) void driveText.refresh().catch(() => {});
		return { ...(await terminals.open(folder, env)), cwd: folder };
	});
}
