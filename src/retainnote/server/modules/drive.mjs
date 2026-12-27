import { Drive } from '../drive/drive.mjs';
import { DriveText } from '../drive/drive-text.mjs';
import { driveRoutes } from '../routes/drive.mjs';

export const driveModule = {
	name: 'drive',
	requires: ['projectRoot', 'notesRoot', 'blogRoot', 'settingsFile', 'testDriveRoot'],
	provides: ['drive', 'driveText'],
	install: installDrive,
	routes: [
		{ register: driveRoutes, requires: ['drive', 'driveText', 'testing', 'semantic'] },
	],
};

function installDrive({ projectRoot, notesRoot: notes, blogRoot, settingsFile, testDriveRoot }, life) {
	const drive = new Drive({
		settingsFile,
		fixedRoot: testDriveRoot,
		forbidden: [projectRoot, notes, blogRoot],
	});
	// The drive's words, for search and for an AI to read: `.retainnote-text/` in the drive.
	const driveText = new DriveText(drive);
	return { drive, driveText };
}
