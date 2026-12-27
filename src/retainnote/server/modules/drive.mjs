import { Drive } from '../drive/drive.mjs';
import { DriveText } from '../drive/drive-text.mjs';
import { driveRoutes } from '../routes/drive.mjs';

export function installDrive({ projectRoot, notesRoot: notes, blogRoot, settingsFile, testDriveRoot }, life) {
	const drive = new Drive({
		settingsFile,
		fixedRoot: testDriveRoot,
		forbidden: [projectRoot, notes, blogRoot],
	});
	// The drive's words, for search and for an AI to read: `.retainnote-text/` in the drive.
	const driveText = new DriveText(drive);
	life.routes(driveRoutes);
	return { drive, driveText };
}
