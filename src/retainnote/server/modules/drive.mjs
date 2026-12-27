import { Drive } from '../drive/drive.mjs';
import { DriveText } from '../drive/drive-text.mjs';
import { driveRoutes } from '../routes/drive.mjs';

export const driveModule = {
	name: 'drive',
	handoff: {
		version: 1,
		methods: {
			drive: ['root', 'describe', 'choose', 'locate', 'list', 'stream', 'upload', 'createFolder', 'move', 'trash', 'restore'],
			driveText: ['refresh', 'texts', 'text', 'search'],
		},
		fields: { drive: ['uploadSizeLimit'] },
	},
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
	const index = life.resource('textIndex', () => ({ refreshing: null, finished: new Map(), cache: new Map() }));
	const driveText = new DriveText(drive, { index });
	return { drive, driveText };
}
